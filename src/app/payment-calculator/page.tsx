import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { db } from "@/lib/db";
import { currentStaff } from "@/lib/security/current-actor";
import { paymentCalculatorAccess } from "@/lib/security/payment-calculator-access";
import { PasskeyForm } from "./passkey-form";
import PaymentCalculatorClient from "./payment-calculator-client";

export const dynamic = "force-dynamic";

export default async function PaymentCalculatorPage({
  searchParams,
}: {
  searchParams: Promise<{ booking?: string }>;
}) {
  const actor = await currentStaff();
  if (!actor || actor.role !== "MD") notFound();
  const access = await paymentCalculatorAccess(actor);
  if (!access) notFound();
  const { booking } = await searchParams;
  if (access.step === "challenge") {
    return (
      <AppShell role={actor.role} actorName={actor.name} staffAccountId={actor.staffAccountId}>
        <Card className="mx-auto mt-8 max-w-sm p-5">
          <h1 className="text-lg font-semibold">Unlock Payment Calculator</h1>
          <PasskeyForm setup={access.setup} canAdd={access.canAdd} />
        </Card>
      </AppShell>
    );
  }

  // Approved Bookings only — a request has no live plan to pay against. A
  // Plot can carry several historic Bookings, so the Booking is the choice.
  const bookings = await db.booking.findMany({
    where: { bookingNumber: { not: null } },
    orderBy: { bookingNumber: "asc" },
    select: {
      id: true,
      bookingNumber: true,
      projectId: true,
      status: true,
      project: { select: { name: true, projectCode: true } },
      plot: { select: { plotNumber: true, plotType: true, areaSqFt: true } },
      // Owner, 2 Dec 2026: one rate per sq ft fills the Amt with the booking's frozen PLC (browser only).
      plcSnapshot: { select: { totalPercent: true } },
      primaryPerson: { select: { fullName: true, customerProfile: { select: { customerId: true } } } },
      soldByPerson: { select: { fullName: true, memberProfile: { select: { memberId: true } } } },
    },
  });

  return (
    <PaymentCalculatorClient
      role={actor.role}
      actorName={actor.name}
      staffAccountId={actor.staffAccountId}
      initialBookingId={booking ?? null}
      expiresAt={access.expiresAt}
      bookings={bookings.map((b) => {
        // Owner 2 Dec 2026: the booking's Customer, or its Member when booked without a Customer (24 Nov rule).
        const member = b.primaryPerson ? null : b.soldByPerson;
        return {
          id: b.id,
          bookingNumber: b.bookingNumber ?? "",
          projectId: b.projectId,
          project: `${b.project.projectCode} · ${b.project.name}`,
          plot: b.plot.plotNumber,
          plotType: b.plot.plotType.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
          status: b.status.toLowerCase().replaceAll("_", " "),
          person: b.primaryPerson?.fullName ?? member?.fullName ?? "Customer Pending",
          personId: b.primaryPerson ? b.primaryPerson.customerProfile?.customerId ?? null : member?.memberProfile?.memberId ?? null,
          personType: member ? "Member" as const : "Customer" as const,
          areaSqFt: b.plot.areaSqFt.toString(),
          plcPercent: b.plcSnapshot?.totalPercent.toString() ?? "0",
        };
      })}
    />
  );
}
