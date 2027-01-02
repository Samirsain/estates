// Everything the Bookings screen needs, list or one Booking — design.md §10.
// Both routes render the same client, so both load the same props; a page file
// may not export anything but a page, hence this module.

import { db } from "@/lib/db";
import { projectLabel } from "@/lib/utils";
import { requireStaff } from "@/lib/security/current-actor";
import { can } from "@/lib/security/permissions";
import { maskMobile } from "@/lib/security/identity";
import { listBookings } from "@/lib/services/booking-service";
import { locationChargeLabel } from "@/lib/domain/inventory";
import { paymentTrialEnabled, saleCommissionPrivate, shownPaid } from "@/lib/domain/payment-percent";
import type { BookableView, BookingRowView } from "./bookings-client";

/**
 * What the Booking form needs wherever it opens — the Bookings screen, and Plot
 * Inventory's own Book button. It lives here rather than in two loaders so the
 * bookable-Plot rule is written once.
 */
export async function loadBookingFormData() {
  const [bookable, people, members] = await Promise.all([
    // A Booking Request starts from an Available Plot or from a live Hold
    // (PRD §11.1). Anything else is already committed.
    db.plot.findMany({
      where: {
        status: { in: ["AVAILABLE", "HOLD"] },
        restriction: "NONE",
        project: { status: { not: "SETUP_NOT_ACTIVE" } },
      },
      include: {
        project: {
          include: {
            // v2.1 §9 — the terms are disclosed before the Booking is submitted.
            commissionVersions: { where: { status: "ACTIVE" }, take: 1 },
          },
        },
        boundaries: true,
        holds: {
          where: { status: "ACTIVE" },
          include: {
            person: true,
            // Primary first: the Booking form's first row is the Primary.
            parties: { select: { personId: true, role: true, sharePercent: true }, orderBy: { role: "asc" } },
          },
          take: 1,
        },
      },
      // No cap: a Plot or a Customer past it could not be booked, and nothing said so.
      orderBy: [{ project: { name: "asc" } }, { plotNumber: "asc" }],
    }),
    db.person.findMany({
      where: { mergeStatus: { not: "MERGED_AWAY" } },
      select: {
        id: true,
        fullName: true,
        primaryMobile: true,
        customerProfile: { select: { customerId: true } },
        memberProfile: { select: { memberId: true } },
      },
      orderBy: { fullName: "asc" },
    }),
    db.memberProfile.findMany({
      where: { status: "ACTIVE" },
      include: { person: true },
      orderBy: { memberId: "asc" },
    }),
  ]);

  const bookablePlots: BookableView[] = bookable.map((p) => ({
    id: p.id,
    projectId: p.projectId,
    projectName: projectLabel(p.project),
    plotNumber: p.plotNumber,
    plotType: p.plotType.replaceAll("_", " "),
    status: p.status,
    widthFt: p.widthFt?.toString() ?? null,
    lengthFt: p.lengthFt?.toString() ?? null,
    areaSqFt: p.areaSqFt.toDecimalPlaces(2).toString(),
    areaSqYd: p.areaSqYd.toDecimalPlaces(2).toString(),
    locationCharge: locationChargeLabel(p.boundaries),
    commissionTerms: p.project.commissionVersions[0]
      ? {
          version: p.project.commissionVersions[0].version,
          direct: p.project.commissionVersions[0].directEnabled
            ? (p.project.commissionVersions[0].directPercent?.toString() ?? null)
            : null,
          loyalty: p.project.commissionVersions[0].loyaltyEnabled
            ? (p.project.commissionVersions[0].loyaltyPercent?.toString() ?? null)
            : null,
        }
      : null,
    holdId: p.holds[0]?.id ?? null,
    holdPersonId: p.holds[0]?.personId ?? null,
    holdPersonName: p.holds[0]?.person.fullName ?? null,
    holdParties: (p.holds[0]?.parties ?? []).map((h) => ({
      personId: h.personId,
      role: h.role,
      sharePercent: h.sharePercent?.toString() ?? "",
    })),
  }));

  return {
    bookable: bookablePlots,
    people: people.map((p) => ({
      id: p.id,
      fullName: p.fullName,
      mobileMasked: maskMobile(p.primaryMobile),
      customerId: p.customerProfile?.customerId ?? null,
      memberId: p.memberProfile?.memberId ?? null,
    })),
    members: members.map((m) => ({
      personId: m.personId,
      memberId: m.memberId,
      fullName: m.person.fullName,
    })),
  };
}

/** One Booking as every list prints it. */
export const bookingRow = (b: Awaited<ReturnType<typeof listBookings>>[number]): BookingRowView => ({
    id: b.id,
    requestNo: b.requestNo,
    bookingNumber: b.bookingNumber,
    project: b.project.name,
    projectCode: b.project.projectCode,
    plotId: b.plot.id,
    plotNumber: b.plot.plotNumber,
    plotType: b.plot.plotType,
    plotWidthFt: b.plot.widthFt?.toString() ?? null,
    plotLengthFt: b.plot.lengthFt?.toString() ?? null,
    plotAreaSqFt: b.plot.areaSqFt.toDecimalPlaces(2).toString(),
    // CR-029 — booked before the buyer is known: "Customer Pending", no link.
    primaryCustomer: b.primaryPerson?.fullName ?? "Customer Pending",
    primaryCustomerId: b.primaryPerson?.customerProfile?.customerId ?? null,
    primaryCustomerPersonId: b.primaryPersonId,
    // AC-01, v2.1 §20 — frozen with the Booking Request, permanent after approval.
    originalClassification: b.originalClassification,
    // v2.1 §15, §16 — the commission terms frozen on the request.
    commissionTerms: b.commissionVersion
      ? {
          version: b.commissionVersion.version,
          // null = Disabled; "" = enabled but private (trial: MD sets it in rupees in the worksheet).
          direct:
            b.commissionVersion.directEnabled && b.commissionVersion.directPercent
              ? saleCommissionPrivate("DIRECT") ? "" : b.commissionVersion.directPercent.toString()
              : null,
          loyalty:
            b.commissionVersion.loyaltyEnabled && b.commissionVersion.loyaltyPercent
              ? saleCommissionPrivate("LOYALTY") ? "" : b.commissionVersion.loyaltyPercent.toString()
              : null,
        }
      : null,
    // docss/11 — the Royalty token rate the request froze.
    royaltyTokens: b.royaltyTokensPerAward,
    // The buyer's Member ID only where they hold an Active Member profile now.
    // Null keeps an ordinary Booking silent about a distinction it does not have.
    buyerMemberIdNow:
      b.primaryPerson?.memberProfile?.status === "ACTIVE"
        ? b.primaryPerson.memberProfile.memberId
        : null,
    soldByType: b.soldByType,
    soldByName: b.soldByPerson?.fullName ?? null,
    soldByCode:
      b.soldByType === "MEMBER"
        ? (b.soldByPerson?.memberProfile?.memberId ?? null)
        : b.soldByType === "CUSTOMER"
          ? (b.soldByPerson?.customerProfile?.customerId ?? null)
          : null,
    soldByPersonId: b.soldByPersonId ?? null,
    status: b.status,
    activeProcess: b.activeProcess,
    // As stored (four places): 99.996 rounded to 100.00 hid Record Payment, and
    // 0.004 rounded to 0.00 ticked No Payment Received.
    paymentReceivedPercent: b.paymentReceivedPercent.toString(),
    // Payment trial: staff read two places (owner review, 25 Nov 2026).
    paymentShown: shownPaid(b.paymentReceivedPercent.toString()),
    bookingDate: b.bookingDate.toISOString(),
    submittedAt: b.submittedAt.toISOString(),
    submittedByRef: b.submittedByRef,
    pendingReviewVersion: b.reviewVersions[0]?.version ?? null,
});

export async function loadBookingsProps() {
  const actor = await requireStaff();
  const [bookings, form] = await Promise.all([listBookings(), loadBookingFormData()]);

  return {
    role: actor.role,
    actorName: actor.name,
    staffAccountId: actor.staffAccountId,
    staffRef: actor.staffAccountId,
    rows: bookings.map(bookingRow),
    ...form,
    permissions: {
      submit: can(actor.role, "BOOKING_REQUEST_SUBMIT", actor.extraPermissions),
      decide: can(actor.role, "BOOKING_DECIDE", actor.extraPermissions),
      cancel: can(actor.role, "BOOKING_CANCEL_REQUEST", actor.extraPermissions),
      correctPayment: !paymentTrialEnabled() && can(actor.role, "PAYMENT_CORRECT", actor.extraPermissions),
      reviseSchedule: can(actor.role, "SCHEDULE_REVISE", actor.extraPermissions),
      decideSchedule: can(actor.role, "SCHEDULE_DECIDE", actor.extraPermissions),
      changeShares: can(actor.role, "OWNERSHIP_SHARE_CHANGE", actor.extraPermissions),
      decideCancellation: can(actor.role, "CANCELLATION_DECIDE", actor.extraPermissions),
      raiseChangePlot: can(actor.role, "CHANGE_PLOT_RAISE", actor.extraPermissions),
      decideChangePlot: can(actor.role, "CHANGE_PLOT_DECIDE", actor.extraPermissions),
      raiseCustomerChange: can(actor.role, "PRIMARY_CUSTOMER_CHANGE_RAISE", actor.extraPermissions),
      approveCustomerChange: can(actor.role, "PRIMARY_CUSTOMER_CHANGE_APPROVE", actor.extraPermissions),
      processCommission: can(actor.role, "COMMISSION_PROCESS", actor.extraPermissions),
      // AC-03 — MD alone, not Admin. Paid Early bypasses the eligibility
      // conditions, so the approval is deliberately narrower than full access.
      approvePaidEarly: actor.role === "MD",
      // CP §53 — Accounts initiates; the service refuses anyone else.
      requestPaidEarly: actor.role === "ACCOUNTS",
      // CP §77 — Accounts creates and handles Recovery.
      handleRecovery: actor.role === "ACCOUNTS",
      raiseSoldBy: can(actor.role, "SOLD_BY_CORRECTION_RAISE", actor.extraPermissions),
      approveSoldBy: can(actor.role, "SOLD_BY_CORRECTION_APPROVE", actor.extraPermissions),
      recordFinalBuyers: can(actor.role, "FINAL_BUYER_RECORD", actor.extraPermissions),
      recordCompletion: can(actor.role, "COMPLETION_RECORD", actor.extraPermissions),
      reopenDelivered: can(actor.role, "DELIVERY_REOPEN", actor.extraPermissions),
      // Payment trial (revised brief §4.1, §5): Payment & Instalments.
      paymentTrial: paymentTrialEnabled(),
    },
  };
}
