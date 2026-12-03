"use server";

// Private Payment Calculator — the MD's server calls (revised brief §4.2, §8).
// Every one is MD-only on the server and refuses to run while the trial flag
// is off. None accepts or returns a rupee figure: the deal value and the
// payments live in the MD's browser and never arrive here.

import { revalidatePath } from "next/cache";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { db } from "@/lib/db";
import { actionErrorText } from "@/lib/action-error";
import { requireStaff } from "@/lib/security/current-actor";
import { beginCalculatorPasskey, finishCalculatorPasskey, paymentCalculatorAccess } from "@/lib/security/payment-calculator-access";
import { PAYMENT_DECISION_REASONS, readApproval, validPlotTokens } from "@/lib/domain/payment-percent";
import { decryptSensitive, encryptSensitive } from "@/lib/security/identity";
import { lockBooking } from "@/lib/services/command";
import { activeSchedule, reversePaymentReceived } from "@/lib/services/payment-service";
import { approveVerifiedPayment } from "@/lib/services/payment-verification-service";
import { istDay } from "@/lib/tasks";
import {
  listProjectCommission,
  payWorksheetCommission,
  removeWorksheetCommission,
  saveCommissionPayout,
  startableCommissionBookings,
  startWorksheetCommission,
  type WorksheetCommission,
} from "@/lib/services/worksheet-commission-service";


export type CalculatorResult = { ok: true; message: string } | { ok: false; error: string };

async function mdOnly() {
  const actor = await requireStaff("PAYMENT_CALCULATOR_APPROVE");
  if ((await paymentCalculatorAccess(actor))?.step !== "unlocked") {
    throw new Error("Worksheet locked. Reopen it from the header search and use your passkey.");
  }
  return actor;
}

export async function beginCalculatorPasskeyAction(key: string | null) {
  return beginCalculatorPasskey(await requireStaff("PAYMENT_CALCULATOR_APPROVE"), key);
}

export async function finishCalculatorPasskeyAction(response: RegistrationResponseJSON | AuthenticationResponseJSON) {
  return finishCalculatorPasskey(await requireStaff("PAYMENT_CALCULATOR_APPROVE"), response);
}

export async function savePlotTokensAction(bookingId: string, plotId: string, tokens: string, setOn: string): Promise<CalculatorResult> {
  const actor = await mdOnly();
  if (typeof tokens !== "string" || !validPlotTokens(tokens) || typeof bookingId !== "string" || typeof plotId !== "string") {
    return { ok: false, error: "Check the plot and token quantity." };
  }
  // Owner 30 Nov 2026 — the day the plot price was fixed, kept on the booking's history (no amount).
  if (typeof setOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(setOn) || setOn > istDay(new Date())) {
    return { ok: false, error: "Choose today or an earlier price date." };
  }
  return db.$transaction(async (tx) => {
    await lockBooking(tx, bookingId);
    const booking = await tx.booking.findUnique({ where: { id: bookingId }, select: {
      plotId: true, status: true, activeProcess: true, calculatorBasis: true,
    } });
    if (!booking || booking.plotId !== plotId || booking.status !== "BOOKED" || booking.activeProcess !== "NONE") {
      return { ok: false, error: "Reopen the current booked plot to set its tokens." };
    }
    if (booking.calculatorBasis) {
      if (decryptSensitive(booking.calculatorBasis.tokenCipher) !== tokens) {
        return { ok: false, error: "This booking already has saved tokens. Its saved quantity has been loaded." };
      }
    } else {
      await tx.calculatorPriceBasis.create({ data: { bookingId, tokenCipher: encryptSensitive(tokens) } });
      await tx.bookingEvent.create({ data: { bookingId, actorRef: actor.staffAccountId, action: "PLOT_PRICE_SET", detail: { setOn } } });
    }
    return { ok: true, message: "Plot tokens saved." };
  });
}

/** One call for many rows: the worksheet fills a whole project's pending plots at once. */
export async function loadCalculatorBookingsAction(bookingIds: string[]) {
  await mdOnly();
  if (!Array.isArray(bookingIds) || bookingIds.some((id) => typeof id !== "string")) return [];
  return Promise.all(bookingIds.map(bookingView));
}

async function bookingView(bookingId: string) {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      calculatorBasis: { select: { tokenCipher: true } },
      status: true,
      activeProcess: true,
      paymentReceivedPercent: true,
      plotId: true,
      project: { select: { name: true, projectCode: true } },
      primaryPerson: { select: { fullName: true, customerProfile: { select: { customerId: true } } } },
      paymentEntries: {
        orderBy: [{ paidOn: "desc" }, { recordedAt: "desc" }],
        select: {
          id: true,
          percent: true,
          paidOn: true,
          recordedAt: true,
          status: true,
          externalReference: { select: { rawValue: true } },
        },
      },
      scheduleVersions: { where: { status: "PENDING" }, select: { id: true } },
      events: { where: { action: "PLOT_PRICE_SET" }, orderBy: { at: "desc" }, take: 1, select: { detail: true } },
    },
  });
  if (!booking) return null;
  const schedule = await activeSchedule(db, booking.id);
  // Change Plot carried the verified % across; entries before it are the old Plot's history.
  const moved = await db.paymentScheduleVersion.findFirst({
    where: { bookingId: booking.id, reason: { startsWith: "Change Plot" } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });

  return {
    id: booking.id,
    tokens: booking.calculatorBasis ? decryptSensitive(booking.calculatorBasis.tokenCipher) : null,
    priceSetOn: (booking.events[0]?.detail as { setOn?: string } | null)?.setOn ?? null,
    plotId: booking.plotId,
    project: `${booking.project.projectCode} · ${booking.project.name}`,
    customer: booking.primaryPerson
      ? `${booking.primaryPerson.fullName}${booking.primaryPerson.customerProfile ? ` · ${booking.primaryPerson.customerProfile.customerId}` : ""}`
      : "Customer Pending",
    status: booking.status,
    activeProcess: booking.activeProcess,
    received: booking.paymentReceivedPercent.toFixed(),
    scheduleRevisionWaiting: booking.scheduleVersions.length > 0,
    instalments: (schedule?.instalments ?? []).map((i) => ({
      seq: i.seq,
      scheduled: i.scheduledPercent.toString(),
      received: i.receivedPercent.toFixed(),
      dueDate: i.dueDate.toISOString(),
    })),
    entries: booking.paymentEntries.map((e) => ({
      id: e.id,
      percent: e.percent.toFixed(),
      paidOn: e.paidOn.toISOString(),
      reference: e.externalReference.rawValue,
      status: e.status,
      oldPlot: !!moved && e.recordedAt < moved.createdAt,
    })),
  };
}

export type CalculatorBookingView = NonNullable<Awaited<ReturnType<typeof bookingView>>>;

/* Worksheet commission (owner, 30 Nov 2026) — MD sets and pays sale commission in rupees. */

export async function loadProjectCommissionAction(projectId: string): Promise<WorksheetCommission[]> {
  await mdOnly();
  return typeof projectId === "string" ? listProjectCommission(projectId) : [];
}

/** Owner 3 Dec 2026 (A) — booked Plots with no sale line whose CM the worksheet can start. */
export async function loadStartableCommissionAction(projectId: string): Promise<string[]> {
  await mdOnly();
  return typeof projectId === "string" ? startableCommissionBookings(projectId) : [];
}

/** Owner 3 Dec 2026 (A) — the MD's first CM for such a Booking re-freezes it and saves the CM. */
export async function startCommissionAction(bookingId: string, amount: string): Promise<CalculatorResult> {
  try {
    const actor = await mdOnly();
    if (typeof bookingId !== "string" || typeof amount !== "string") return { ok: false, error: "Check the commission amount." };
    await startWorksheetCommission({ actorRef: actor.staffAccountId, actorRole: actor.role, bookingId, amount });
    return { ok: true, message: "Commission saved." };
  } catch (error) {
    return { ok: false, error: actionErrorText(error) };
  }
}

export async function saveCommissionPayoutAction(recordId: string, amount: string): Promise<CalculatorResult> {
  try {
    const actor = await mdOnly();
    if (typeof recordId !== "string" || typeof amount !== "string") return { ok: false, error: "Check the commission amount." };
    await saveCommissionPayout({ actorRef: actor.staffAccountId, actorRole: actor.role, recordId, amount });
    return { ok: true, message: "Commission saved." };
  } catch (error) {
    return { ok: false, error: actionErrorText(error) };
  }
}

/** Owner 2 Dec 2026 — MD removes one plot's unpaid sale commission (CM 0 in the worksheet). */
export async function removeCommissionAction(recordId: string): Promise<CalculatorResult> {
  try {
    const actor = await mdOnly();
    if (typeof recordId !== "string") return { ok: false, error: "This commission line has changed. Reopen the worksheet." };
    await removeWorksheetCommission({ actorRef: actor.staffAccountId, actorRole: actor.role, recordId });
    revalidatePath("/bookings");
    revalidatePath("/dashboard");
    return { ok: true, message: "Commission removed." };
  } catch (error) {
    return { ok: false, error: actionErrorText(error) };
  }
}

export async function payCommissionAction(
  input: { recordId: string; amount: string; paidOn: string; reference: string; early: boolean; reason: string },
  key: string
): Promise<CalculatorResult> {
  try {
    const actor = await mdOnly();
    if (!input || typeof input.recordId !== "string" || typeof input.amount !== "string" || typeof input.reference !== "string" || typeof input.reason !== "string"
      || typeof input.early !== "boolean" || typeof input.paidOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn) || typeof key !== "string") {
      return { ok: false, error: "Check the paid date and reference." };
    }
    await payWorksheetCommission({
      idempotencyKey: key,
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      recordId: input.recordId,
      amount: input.amount,
      paidOn: new Date(`${input.paidOn}T00:00:00+05:30`),
      reference: input.reference,
      early: input.early,
      reason: input.reason,
    });
    revalidatePath("/bookings");
    revalidatePath("/dashboard");
    return { ok: true, message: input.early ? "Commission marked paid early." : "Commission marked paid." };
  } catch (error) {
    return { ok: false, error: actionErrorText(error) };
  }
}

/**
 * Approve a verified payment as a percentage. Strict allowlist (readApproval):
 * any other field — a price, an amount — refuses the whole call unlogged.
 */
export async function approveVerifiedPaymentAction(input: unknown): Promise<CalculatorResult> {
  try {
    const actor = await mdOnly();
    const read = readApproval(input);
    if (!read.ok) return read;
    const { paidOn, ...rest } = read.value;
    if (!await db.calculatorPriceBasis.count({ where: { bookingId: rest.bookingId } })) {
      return { ok: false, error: "Save the plot tokens before recording a receipt." };
    }

    const result = await approveVerifiedPayment({
      ...rest,
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      paidOn: new Date(`${paidOn}T00:00:00+05:30`),
    });
    revalidatePath("/bookings");
    revalidatePath("/dashboard");
    const now = result.progressPercent.replace(/\.?0+$/, "");
    return {
      ok: true,
      message: result.paymentCompleted
        ? `Saved ${rest.percent}% as paid. The booking is now fully paid.`
        : `Saved ${rest.percent}% as paid. ${now}% of the booking is paid now.`,
    };
  } catch (error) {
    return { ok: false, error: actionErrorText(error) };
  }
}

/**
 * Owner review, 25 Nov 2026 — MD reverses a whole payment (a bounced cheque, a
 * returned transfer). The entry and its history stay; the reason has no amount.
 */
export async function reversePaymentAction(entryId: string, reason: string, key: string): Promise<CalculatorResult> {
  try {
    const actor = await mdOnly();
    if (!PAYMENT_DECISION_REASONS.some((item) => item === reason)) return { ok: false, error: "Choose a reason." };
    const result = await reversePaymentReceived({ idempotencyKey: key, actorRef: actor.staffAccountId, actorRole: actor.role, entryId, reason });
    revalidatePath("/bookings");
    revalidatePath("/dashboard");
    return { ok: true, message: `Payment reversed. ${result.progressPercent.replace(/\.?0+$/, "")}% of the booking is paid now. The old entry stays in the history.` };
  } catch (error) {
    return { ok: false, error: actionErrorText(error) };
  }
}
