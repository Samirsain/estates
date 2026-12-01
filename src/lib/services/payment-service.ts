// Payment Received, corrections, schedule revision and the rolling follow-up
// task. prd-corrections.md §10, §12, §20, §24; design.md §11.
// Percentages only — no rupee value is stored or calculated anywhere here.

import { selfReviewRefused } from "@/lib/security/permissions";
import { Prisma } from "@prisma/client";
import {
  allocatePayment,
  carryReceived,
  assertProcessFree,
  instalmentStatus,
  isPaymentComplete,
  normaliseReference,
  notFutureDated,
  PAYMENT_PLACES,
  paymentPercentInputError,
  progressAfter,
  validateSchedule,
  validateScheduleRevision,
  type ScheduleLine,
} from "@/lib/domain/booking";
import { formatIstDate, istDay } from "@/lib/tasks";
import { paymentTrialEnabled } from "@/lib/domain/payment-percent";
import { blocked, lockBooking, lockKey, runCommand, type Tx } from "./command";
import { reassessCommission } from "./commission-service";
import { syncTripForBooking } from "./trip-service";
import { syncRoyaltyLink } from "./network-service";
import { closeCompletionTasks, ensureCompletionTasks } from "./completion-service";
import { closeTasksFor, ensureTask, reviseTask } from "./task-service";

const D = Prisma.Decimal;

export type ScheduleInput = { seq: number; percent: string; dueDate: Date };

/* ------------------------------------------------------------- schedules */

export async function activeSchedule(tx: Tx, bookingId: string) {
  return tx.paymentScheduleVersion.findFirst({
    where: { bookingId, status: "ACTIVE" },
    include: { instalments: { orderBy: { seq: "asc" } } },
  });
}

type Instalment = { seq: number; scheduledPercent: Prisma.Decimal; dueDate: Date; receivedPercent: Prisma.Decimal };

export function toLines(instalments: readonly Instalment[]): ScheduleLine[] {
  return instalments.map((i) => ({
    seq: i.seq,
    scheduledPercent: i.scheduledPercent.toString(),
    dueDate: i.dueDate,
    receivedPercent: i.receivedPercent.toString(),
  }));
}

/**
 * Creates a schedule version and its instalments after the domain check passes.
 *
 * PRD §11.2 — "Payment Given mirrors the protected mechanics of Payment
 * Received", so one schedule builder serves both sides. Exactly one of
 * `bookingId` and `acquisitionId` is set; the database enforces that too.
 */
export async function createScheduleVersion(
  tx: Tx,
  args: {
    bookingId?: string;
    acquisitionId?: string;
    lines: readonly ScheduleInput[];
    /** Booking Date, or Purchase Date on the acquisition side. */
    bookingDate: Date;
    status: "PENDING" | "ACTIVE";
    createdByRef: string;
    reason?: string | null;
    /** Received portions carried forward from the version being replaced. */
    carryForward?: ReadonlyMap<number, string>;
  }
) {
  if (!args.bookingId === !args.acquisitionId) {
    throw new Error("A schedule version belongs to exactly one Booking or one Acquisition.");
  }
  const proposed: ScheduleLine[] = args.lines.map((line) => ({
    seq: line.seq,
    scheduledPercent: line.percent,
    dueDate: line.dueDate,
    receivedPercent: args.carryForward?.get(line.seq) ?? "0",
  }));

  const check = validateSchedule(proposed, args.bookingDate);
  if (!check.ok) blocked(check.reason);

  const version = await tx.paymentScheduleVersion.count({
    where: args.bookingId ? { bookingId: args.bookingId } : { acquisitionId: args.acquisitionId },
  });
  return tx.paymentScheduleVersion.create({
    data: {
      bookingId: args.bookingId ?? null,
      acquisitionId: args.acquisitionId ?? null,
      version: version + 1,
      status: args.status,
      reason: args.reason ?? null,
      createdByRef: args.createdByRef,
      instalments: {
        create: proposed.map((line) => ({
          seq: line.seq,
          scheduledPercent: String(line.scheduledPercent),
          dueDate: line.dueDate,
          receivedPercent: String(line.receivedPercent ?? "0"),
        })),
      },
    },
    include: { instalments: { orderBy: { seq: "asc" } } },
  });
}

/* --------------------------------------------------- rolling follow-up task */

/**
 * PRD §20 — one rolling Payment Follow-up task per Booking, due on the next
 * unpaid instalment. Its due date moves as instalments are completed or validly
 * rescheduled, and it closes only when the required percentage is fully
 * received or the process is formally closed.
 */
export async function syncPaymentFollowUp(tx: Tx, bookingId: string, actorRef: string) {
  const booking = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    include: { plot: true, project: true },
  });
  const schedule = await activeSchedule(tx, bookingId);
  const unpaid = (schedule?.instalments ?? []).filter((i) => i.receivedPercent.lt(i.scheduledPercent));

  if (unpaid.length === 0) {
    await closeTasksFor(
      tx,
      "Booking",
      bookingId,
      actorRef,
      "Payment Received reached 100%.",
      "PAYMENT_FOLLOW_UP"
    );
    return null;
  }

  // PRD §12.4 — the follow-up shows previous unpaid + current instalment as one
  // total due by the next due date. "Next" is the first unpaid instalment not
  // yet past due; measured from the oldest unpaid one, the total only ever
  // held that one instalment.
  const today = istDay(new Date());
  const upcoming = unpaid.find((i) => istDay(i.dueDate) >= today) ?? unpaid[unpaid.length - 1];
  const owing = unpaid.filter((i) => i.dueDate.getTime() <= upcoming.dueDate.getTime());
  const totalDue = owing.reduce((sum, i) => sum.add(i.scheduledPercent.sub(i.receivedPercent)), new D(0));
  const next = upcoming;
  const which = owing.length > 1 ? `Instalments ${owing[0].seq}–${upcoming.seq}` : `Instalment ${upcoming.seq}`;

  const recordName = `${booking.bookingNumber ?? booking.requestNo} · ${booking.project.name} ${booking.plot.plotNumber}`;
  // The row has one truncated line for this, so it leads with the two things
  // being read: how much is due, and which instalment it is. Trailing zeros go
  // — 30% reads as 30%, and a 30.5% split still keeps the half it needs.
  const due = totalDue.toFixed(2).replace(/\.?0+$/, "");
  let result = `Due ${due}% · ${which}`;
  let followUpDue = next.dueDate;

  if (paymentTrialEnabled()) {
    // Payment trial (owner review, 25 Nov 2026): staff read two places — paid
    // rounds down and due rounds up, so 24.99999999% never reads as 25%.
    const paid = booking.paymentReceivedPercent.toDecimalPlaces(2, D.ROUND_DOWN).toString();
    const owed = (v: Prisma.Decimal) => v.toDecimalPlaces(2, D.ROUND_UP).toString();
    const late = unpaid.filter((i) => istDay(i.dueDate) < today);
    if (late.length > 0) {
      // An overdue instalment never drops out because a later one fell due:
      // the follow-up stays on the oldest one and shows the whole overdue total.
      const lateTotal = late.reduce((sum, i) => sum.add(i.scheduledPercent.sub(i.receivedPercent)), new D(0));
      const lateWhich = late.length > 1 ? `Instalments ${late[0].seq}–${late[late.length - 1].seq}` : `Instalment ${late[0].seq}`;
      result = `${owed(lateTotal)}% late · ${lateWhich} · late since ${formatIstDate(late[0].dueDate)} · ${paid}% paid so far`;
      followUpDue = late[0].dueDate;
    } else {
      const target = owing.length === 1 ? ` (of ${upcoming.scheduledPercent.toString()}%)` : "";
      result = `${owed(totalDue)}% left to pay · ${which}${target} · ${paid}% paid so far`;
    }
  }

  const existing = await tx.task.findFirst({
    where: { recordKind: "Booking", recordId: bookingId, purpose: "PAYMENT_FOLLOW_UP", status: "PENDING" },
  });
  if (existing) {
    // Reuse the same task; the business purpose has not changed (PRD §4.5).
    if (existing.dueAt.getTime() !== followUpDue.getTime() || existing.latestResult !== result) {
      await reviseTask(tx, existing.id, actorRef, followUpDue, result);
      // The balance moved, so the customer's last promise is spent.
      if (existing.promisedOn) await tx.task.update({ where: { id: existing.id }, data: { promisedOn: null } });
    }
    return existing;
  }

  return ensureTask(tx, {
    recordKind: "Booking",
    recordId: bookingId,
    recordName,
    purpose: "PAYMENT_FOLLOW_UP",
    title: "Payment Follow-Up",
    assigneeRole: "CRM",
    dueAt: followUpDue,
    latestResult: result,
  });
}

/* --------------------------------------------------------- external reference */

/**
 * PRD §10.3, §24 — one active reference value globally, normalised for spaces
 * and case. A correction supersedes and links the original; nothing is deleted.
 */
export async function createReference(
  tx: Tx,
  args: {
    rawValue: string;
    purpose: "PAYMENT_RECEIVED" | "PAYMENT_GIVEN" | "REFUND" | "COMMISSION" | "BUYBACK" | "OTHER";
    actionDate: Date;
    actorRef: string;
    replacesId?: string | null;
    reason?: string | null;
  }
) {
  const normalisedKey = normaliseReference(args.rawValue);
  // Under a lock on the value: two Bookings, each holding only its own lock,
  // both found no clash and both stored the same UTR as active.
  await lockKey(tx, `external-reference:${normalisedKey}`);
  const clash = await tx.externalReference.findFirst({
    where: { normalisedKey, status: "ACTIVE" },
  });
  if (clash) {
    blocked(
      `Payment Reference No. "${args.rawValue.trim()}" is already recorded against another entry. ` +
        `References are unique across Payment Received and Payment Given — correct the existing ` +
        `entry instead of adding a second one.`
    );
  }

  return tx.externalReference.create({
    data: {
      rawValue: args.rawValue.trim(),
      normalisedKey,
      purpose: args.purpose,
      actionDate: args.actionDate,
      actorRef: args.actorRef,
      replacesId: args.replacesId ?? null,
      reason: args.reason ?? null,
    },
  });
}

/* ------------------------------------------------------- payment received */

/** Applies an allocation to the live schedule and returns the new progress. */
export async function applyAllocation(
  tx: Tx,
  scheduleVersionId: string,
  allocations: readonly { seq: number; percent: string }[],
  direction: 1 | -1
) {
  for (const allocation of allocations) {
    const instalment = await tx.paymentInstalment.findFirstOrThrow({
      where: { scheduleVersionId, seq: allocation.seq },
    });
    const next =
      direction === 1
        ? instalment.receivedPercent.add(new D(allocation.percent))
        : instalment.receivedPercent.sub(new D(allocation.percent));
    await tx.paymentInstalment.update({
      where: { id: instalment.id },
      data: { receivedPercent: next.toFixed(PAYMENT_PLACES) },
    });
  }
}

/**
 * PRD §12.2 — Confirm Payment Received. The percentage is incremental, lands on
 * the oldest unpaid instalment first, and can never take progress above 100%.
 */
export async function confirmPaymentReceived(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  bookingId: string;
  percent: string;
  paidOn: Date;
  reference: string;
  remark?: string;
  /** SSOT §22; CP §15 — when someone other than the named buyer paid. Optional. */
  payerName?: string;
  payerReference?: string;
  /**
   * Payment trial — the verified percentage the MD's calculator worked from. Checked
   * under the Booking lock, so a payment saved meanwhile refuses this one
   * instead of both landing on the same starting point.
   */
  expectedProgress?: string;
  verification?: {
    plotId: string;
    requestId: string | null;
    completeClaim?: (tx: Tx, entryId: string) => Promise<void>;
  };
}) {
  const verification = args.verification;
  if (verification && (args.actorRole !== "MD" || !paymentTrialEnabled())) blocked("Invalid private payment approval.");
  const payerName = args.payerName?.trim() || null;
  const payerReference = args.payerReference?.trim() || null;
  if (payerReference && !payerName) blocked("Name the third-party payer whose reference this is.");
  const badPercent = paymentPercentInputError(args.percent);
  if (badPercent) blocked(badPercent);

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "PAYMENT_RECEIVED_CONFIRM",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: {
        bookingId: args.bookingId, percent: args.percent, reference: args.reference,
        ...(verification && { plotId: verification.plotId, requestId: verification.requestId, paidOn: istDay(args.paidOn) }),
      },
    },
    async (tx) => {
      await lockBooking(tx, args.bookingId);
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: args.bookingId } });
      if (verification && booking.plotId !== verification.plotId) blocked("The plot changed. Reopen the worksheet for the current plot.");
      if (args.expectedProgress !== undefined && !booking.paymentReceivedPercent.eq(args.expectedProgress)) {
        blocked(
          `This Booking changed since you opened it: ${booking.paymentReceivedPercent.toString()}% is verified now, ` +
            `not ${args.expectedProgress}%. Nothing was saved — reload it and check the figures again.`
        );
      }

      if (!["BOOKED", "PAYMENT_COMPLETED"].includes(booking.status)) {
        blocked(
          `Payment can only be confirmed on an approved Booking. This one is ` +
            `${booking.status.replaceAll("_", " ").toLowerCase()}.`
        );
      }
      if (booking.activeProcess !== "NONE") {
        blocked(
          `Payment confirmation is blocked while this Booking is under ` +
            `${booking.activeProcess.replaceAll("_", " ").toLowerCase()}.`
        );
      }

      const dated = notFutureDated("Payment Received Date", args.paidOn);
      if (!dated.ok) blocked(dated.reason);

      const schedule = await activeSchedule(tx, args.bookingId);
      if (!schedule) blocked("This Booking has no live payment schedule.");

      let allocations;
      let progress;
      try {
        allocations = allocatePayment(toLines(schedule.instalments), args.percent).allocations;
        progress = progressAfter(booking.paymentReceivedPercent.toString(), args.percent);
      } catch (error) {
        blocked(error instanceof Error ? error.message : "Payment could not be allocated.");
      }

      const reference = await createReference(tx, {
        rawValue: args.reference,
        purpose: "PAYMENT_RECEIVED",
        actionDate: args.paidOn,
        actorRef: args.actorRef,
      });

      const entry = await tx.paymentReceivedEntry.create({
        data: {
          bookingId: args.bookingId,
          percent: new D(args.percent).toFixed(PAYMENT_PLACES),
          paidOn: args.paidOn,
          externalReferenceId: reference.id,
          allocations: allocations as never,
          confirmedByRef: args.actorRef,
          remark: args.remark ?? null,
          payerName,
          payerReference,
        },
      });

      await verification?.completeClaim?.(tx, entry.id);
      await applyAllocation(tx, schedule.id, allocations, 1);
      const completed = isPaymentComplete(progress);
      await tx.booking.update({
        where: { id: args.bookingId },
        data: {
          paymentReceivedPercent: progress.toFixed(PAYMENT_PLACES),
          status: completed ? "PAYMENT_COMPLETED" : "BOOKED",
        },
      });
      if (completed) {
        await tx.plot.update({ where: { id: booking.plotId }, data: { status: "PAYMENT_COMPLETED" } });
        await tx.plotEvent.create({
          data: {
            plotId: booking.plotId,
            actorRef: args.actorRef,
            action: "PAYMENT_COMPLETED",
            fromStatus: "BOOKED",
            toStatus: "PAYMENT_COMPLETED",
          },
        });
        // prd-complete §18.1 — 100% creates the final-buyer and Allotment/Registry
        // work, once per Booking.
        await ensureCompletionTasks(tx, args.bookingId);
      }

      await tx.bookingEvent.create({
        data: {
          bookingId: args.bookingId,
          actorRef: args.actorRef,
          action: "PAYMENT_RECEIVED",
          fromStatus: booking.status,
          toStatus: completed ? "PAYMENT_COMPLETED" : "BOOKED",
          detail: { percent: args.percent, progress: progress.toFixed(PAYMENT_PLACES), reference: reference.rawValue },
        },
      });
      await syncPaymentFollowUp(tx, args.bookingId, args.actorRef);
      await reassessCommission(tx, args.bookingId, args.actorRef);
      // CR-002 — 100% verified Payment Received on a first qualifying purchase
      // is what makes its Royalty Linked Member final.
      await syncRoyaltyLink(tx, booking.primaryPersonId, args.actorRef);
      await syncTripForBooking(tx, booking.id, args.actorRef);

      return {
        result: {
          entryId: entry.id,
          progressPercent: progress.toFixed(PAYMENT_PLACES),
          paymentCompleted: completed,
        },
        audit: {
          entity: "Booking",
          entityId: args.bookingId,
          action: "PAYMENT_RECEIVED_CONFIRMED",
          before: { progress: booking.paymentReceivedPercent.toFixed(PAYMENT_PLACES) },
          after: { progress: progress.toFixed(PAYMENT_PLACES), reference: reference.rawValue },
          reason: args.remark,
        },
      };
    }
  );
}

/**
 * PRD §12.6, §24 — the original entry is never deleted. The correction marks it
 * Superseded, supersedes its reference, links the replacement, and recalculates
 * progress. Maker and checker must be different staff accounts.
 */
export async function correctPaymentReceived(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  entryId: string;
  percent: string;
  paidOn: Date;
  reference: string;
  reason: string;
}) {
  if (!args.reason.trim()) blocked("A compulsory reason is required to correct a payment entry.");
  const badPercent = paymentPercentInputError(args.percent);
  if (badPercent) blocked(badPercent);

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "PAYMENT_RECEIVED_CORRECT",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { entryId: args.entryId, percent: args.percent, reference: args.reference },
    },
    async (tx) => {
      // Locked before the entry is checked: checked first, two corrections of
      // one entry both passed, and the second reversed it a second time.
      const { bookingId } = await tx.paymentReceivedEntry.findUniqueOrThrow({
        where: { id: args.entryId },
        select: { bookingId: true },
      });
      await lockBooking(tx, bookingId);
      const original = await tx.paymentReceivedEntry.findUniqueOrThrow({
        where: { id: args.entryId },
        include: { externalReference: true },
      });
      if (original.status !== "CONFIRMED") blocked("This entry has already been corrected.");
      if (selfReviewRefused(original.confirmedByRef, args.actorRef, args.actorRole)) {
        blocked("A payment correction must be verified by a different staff account.");
      }

      const booking = await tx.booking.findUniqueOrThrow({ where: { id: original.bookingId } });
      // A correction re-derives Booked / Payment Completed, so it belongs only
      // there. On a Cancelled, Refund Pending or Delivered Booking it brought
      // the Booking and its Plot back as Booked.
      if (booking.status !== "BOOKED" && booking.status !== "PAYMENT_COMPLETED") {
        blocked(
          `A payment on a ${booking.status.replaceAll("_", " ").toLowerCase()} Booking cannot be corrected.`
        );
      }
      if (booking.activeProcess !== "NONE") {
        blocked(
          `This Booking is under ${booking.activeProcess.replaceAll("_", " ").toLowerCase()}. ` +
            `Correct the payment once that is decided.`
        );
      }
      // Change Plot reset Payment Received to the applied percentage, so an
      // entry from before it no longer adds into the total it would correct.
      const replanned = await tx.paymentScheduleVersion.findFirst({
        where: { bookingId, reason: { startsWith: "Change Plot" }, createdAt: { gt: original.recordedAt } },
        select: { id: true },
      });
      if (replanned) {
        blocked(
          "This payment was recorded before a Change Plot, which reset Payment Received. " +
            "Record the difference as a new payment or an Accounts adjustment instead."
        );
      }
      const dated = notFutureDated("Payment Received Date", args.paidOn);
      if (!dated.ok) blocked(dated.reason);

      const schedule = await activeSchedule(tx, original.bookingId);
      if (!schedule) blocked("This Booking has no live payment schedule.");

      // Reverse the original first, then allocate the corrected percentage
      // against the restored schedule. Taken back from the live schedule's
      // latest received money, not by the original's instalment numbers: after
      // a revision those name other instalments, which went negative or missed.
      let left = new D(original.percent);
      const takeBack: { seq: number; percent: string }[] = [];
      for (const i of [...schedule.instalments].reverse()) {
        if (left.lte(0)) break;
        const take = i.receivedPercent.lt(left) ? i.receivedPercent : left;
        if (take.gt(0)) takeBack.push({ seq: i.seq, percent: take.toString() });
        left = left.sub(take);
      }
      if (left.gt(0)) {
        blocked("The live schedule holds less received money than this entry. Raise an Accounts adjustment.");
      }
      await applyAllocation(tx, schedule.id, takeBack, -1);
      const reversed = await activeSchedule(tx, original.bookingId);

      let allocations;
      let progress;
      try {
        allocations = allocatePayment(toLines(reversed!.instalments), args.percent).allocations;
        progress = progressAfter(
          booking.paymentReceivedPercent.sub(original.percent).toString(),
          args.percent
        );
      } catch (error) {
        blocked(error instanceof Error ? error.message : "The corrected payment could not be allocated.");
      }

      await tx.externalReference.update({
        where: { id: original.externalReferenceId },
        data: { status: "SUPERSEDED", reason: args.reason },
      });
      const reference = await createReference(tx, {
        rawValue: args.reference,
        purpose: "PAYMENT_RECEIVED",
        actionDate: args.paidOn,
        actorRef: args.actorRef,
        replacesId: original.externalReferenceId,
        reason: args.reason,
      });

      const replacement = await tx.paymentReceivedEntry.create({
        data: {
          bookingId: original.bookingId,
          percent: new D(args.percent).toFixed(PAYMENT_PLACES),
          paidOn: args.paidOn,
          externalReferenceId: reference.id,
          allocations: allocations as never,
          confirmedByRef: args.actorRef,
          reason: args.reason,
          correctsEntryId: original.id,
          // The payer is a fact about the money, not the figures being corrected.
          payerName: original.payerName,
          payerReference: original.payerReference,
        },
      });
      await tx.paymentReceivedEntry.update({
        where: { id: original.id },
        data: { status: "SUPERSEDED" },
      });

      await applyAllocation(tx, schedule.id, allocations, 1);

      // PRD §12.7 — a reversal below 100% returns Payment Completed to Booked
      // and pauses the final workflow.
      const completed = isPaymentComplete(progress);
      const nextStatus = completed ? "PAYMENT_COMPLETED" : "BOOKED";
      await tx.booking.update({
        where: { id: original.bookingId },
        data: { paymentReceivedPercent: progress.toFixed(PAYMENT_PLACES), status: nextStatus },
      });
      if (booking.status !== nextStatus) {
        if (completed) {
          await ensureCompletionTasks(tx, original.bookingId);
        } else {
          await closeCompletionTasks(
            tx,
            original.bookingId,
            args.actorRef,
            `Payment Received fell to ${progress.toFixed(2)}% — completion work paused.`
          );
        }
        await tx.plot.update({ where: { id: booking.plotId }, data: { status: nextStatus } });
        await tx.plotEvent.create({
          data: {
            plotId: booking.plotId,
            actorRef: args.actorRef,
            action: "PAYMENT_PROGRESS_CORRECTED",
            fromStatus: booking.status === "PAYMENT_COMPLETED" ? "PAYMENT_COMPLETED" : "BOOKED",
            toStatus: nextStatus,
            reason: args.reason,
          },
        });
      }

      await tx.bookingEvent.create({
        data: {
          bookingId: original.bookingId,
          actorRef: args.actorRef,
          action: "PAYMENT_CORRECTED",
          fromStatus: booking.status,
          toStatus: nextStatus,
          detail: {
            supersededEntryId: original.id,
            supersededReference: original.externalReference.rawValue,
            replacementReference: reference.rawValue,
            progress: progress.toFixed(PAYMENT_PLACES),
          },
          reason: args.reason,
        },
      });
      await syncPaymentFollowUp(tx, original.bookingId, args.actorRef);
      await reassessCommission(tx, original.bookingId, args.actorRef);
      await syncRoyaltyLink(tx, booking.primaryPersonId, args.actorRef);
      await syncTripForBooking(tx, booking.id, args.actorRef);

      return {
        result: {
          replacementEntryId: replacement.id,
          supersededEntryId: original.id,
          progressPercent: progress.toFixed(PAYMENT_PLACES),
        },
        audit: {
          entity: "Booking",
          entityId: original.bookingId,
          action: "PAYMENT_RECEIVED_CORRECTED",
          before: { percent: original.percent.toFixed(PAYMENT_PLACES), reference: original.externalReference.rawValue },
          after: { percent: new D(args.percent).toFixed(PAYMENT_PLACES), reference: reference.rawValue },
          reason: args.reason,
        },
      };
    }
  );
}

/**
 * Payment trial (owner review, 25 Nov 2026) — MD reverses a whole payment: a
 * cheque that bounced, a transfer the bank returned. Nothing is deleted: the
 * entry stays, marked REVERSED, its reference is retired with the reason, and
 * progress, instalments, follow-ups, commission, Royalty and Trip are worked
 * out again exactly as a correction does. MD only, with a compulsory reason.
 */
export async function reversePaymentReceived(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  entryId: string;
  reason: string;
}) {
  if (args.actorRole !== "MD") blocked("Only MD can reverse a payment.");
  if (!args.reason.trim()) blocked("A compulsory reason is required to reverse a payment.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "PAYMENT_RECEIVED_REVERSE",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { entryId: args.entryId },
    },
    async (tx) => {
      const { bookingId } = await tx.paymentReceivedEntry.findUniqueOrThrow({ where: { id: args.entryId }, select: { bookingId: true } });
      await lockBooking(tx, bookingId);
      const entry = await tx.paymentReceivedEntry.findUniqueOrThrow({ where: { id: args.entryId }, include: { externalReference: true } });
      if (entry.status !== "CONFIRMED") blocked("This payment was already corrected or reversed.");

      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
      if (booking.status !== "BOOKED" && booking.status !== "PAYMENT_COMPLETED") {
        blocked(`A payment on a ${booking.status.replaceAll("_", " ").toLowerCase()} Booking cannot be reversed.`);
      }
      if (booking.activeProcess !== "NONE") {
        blocked(`This Booking is under ${booking.activeProcess.replaceAll("_", " ").toLowerCase()}. Reverse the payment once that is decided.`);
      }
      const replanned = await tx.paymentScheduleVersion.findFirst({
        where: { bookingId, reason: { startsWith: "Change Plot" }, createdAt: { gt: entry.recordedAt } },
        select: { id: true },
      });
      if (replanned) blocked("This payment was recorded before a Change Plot, which reset Payment Received. Ask Accounts to adjust it instead.");

      const schedule = await activeSchedule(tx, bookingId);
      if (!schedule) blocked("This Booking has no live payment schedule.");
      // Taken back from the latest received money, as a correction does.
      let left = new D(entry.percent);
      const takeBack: { seq: number; percent: string }[] = [];
      for (const i of [...schedule.instalments].reverse()) {
        if (left.lte(0)) break;
        const take = i.receivedPercent.lt(left) ? i.receivedPercent : left;
        if (take.gt(0)) takeBack.push({ seq: i.seq, percent: take.toString() });
        left = left.sub(take);
      }
      if (left.gt(0)) blocked("The live schedule holds less received money than this payment. Ask Accounts to adjust it.");
      const progress = booking.paymentReceivedPercent.sub(entry.percent);
      if (progress.lt(0)) blocked("Reversing this payment would take Payment Received below 0%.");

      await applyAllocation(tx, schedule.id, takeBack, -1);
      await tx.paymentReceivedEntry.update({ where: { id: entry.id }, data: { status: "REVERSED", reason: args.reason.trim() } });
      await tx.externalReference.update({ where: { id: entry.externalReferenceId }, data: { status: "SUPERSEDED", reason: `Reversed: ${args.reason.trim()}` } });

      const nextStatus = isPaymentComplete(progress) ? "PAYMENT_COMPLETED" : "BOOKED";
      await tx.booking.update({ where: { id: bookingId }, data: { paymentReceivedPercent: progress.toFixed(PAYMENT_PLACES), status: nextStatus } });
      if (booking.status !== nextStatus) {
        await closeCompletionTasks(tx, bookingId, args.actorRef, `Payment reversed — Payment Received is ${progress.toFixed(2)}%.`);
        await tx.plot.update({ where: { id: booking.plotId }, data: { status: nextStatus } });
        await tx.plotEvent.create({
          data: { plotId: booking.plotId, actorRef: args.actorRef, action: "PAYMENT_PROGRESS_CORRECTED", fromStatus: "PAYMENT_COMPLETED", toStatus: nextStatus, reason: args.reason },
        });
      }
      await tx.bookingEvent.create({
        data: {
          bookingId,
          actorRef: args.actorRef,
          action: "PAYMENT_REVERSED",
          fromStatus: booking.status,
          toStatus: nextStatus,
          detail: { reversedEntryId: entry.id, reference: entry.externalReference.rawValue, percent: entry.percent.toString(), progress: progress.toFixed(PAYMENT_PLACES) },
          reason: args.reason,
        },
      });
      await syncPaymentFollowUp(tx, bookingId, args.actorRef);
      await reassessCommission(tx, bookingId, args.actorRef);
      await syncRoyaltyLink(tx, booking.primaryPersonId, args.actorRef);
      await syncTripForBooking(tx, booking.id, args.actorRef);

      return {
        result: { reversedEntryId: entry.id, progressPercent: progress.toFixed(PAYMENT_PLACES) },
        audit: {
          entity: "Booking",
          entityId: bookingId,
          action: "PAYMENT_RECEIVED_REVERSED",
          before: { percent: entry.percent.toString(), progress: booking.paymentReceivedPercent.toString(), reference: entry.externalReference.rawValue },
          after: { progress: progress.toFixed(PAYMENT_PLACES) },
          reason: args.reason,
        },
      };
    }
  );
}

/* -------------------------------------------------------- schedule revision */

/**
 * PRD §10.2 — CRM may revise the unpaid schedule. Received portions are locked,
 * the revised total is still exactly 100%, and Accounts approves the change.
 */
export async function reviseSchedule(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  bookingId: string;
  lines: ScheduleInput[];
  reason: string;
}) {
  if (!args.reason.trim()) blocked("A compulsory reason is required to revise a payment schedule.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "PAYMENT_SCHEDULE_REVISE",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { bookingId: args.bookingId, lines: args.lines },
    },
    async (tx) => {
      await lockBooking(tx, args.bookingId);
      const booking = await tx.booking.findUniqueOrThrow({
        where: { id: args.bookingId },
        include: { plot: true, project: true },
      });
      // ARCHITECTURE §6.3 — rescheduling future instalments while the Booking is
      // being cancelled or moved is meaningless work on a frozen record.
      const free = assertProcessFree(booking.activeProcess, "Revise payment schedule");
      if (!free.ok) blocked(free.reason);
      if (booking.status !== "BOOKED" && booking.status !== "PAYMENT_COMPLETED") {
        blocked(`A ${booking.status.replaceAll("_", " ").toLowerCase()} Booking's schedule cannot be revised.`);
      }

      const current = await activeSchedule(tx, args.bookingId);
      if (!current) blocked("This Booking has no live payment schedule to revise.");

      const pending = await tx.paymentScheduleVersion.findFirst({
        where: { bookingId: args.bookingId, status: "PENDING" },
      });
      if (pending) blocked("A schedule revision is already waiting for the Accounts decision.");

      // Owner 1 Dec 2026: the received money is laid oldest first, so all of it
      // sits on instalment 1 — which the revision must make exactly that (fixed).
      const receivedTotal = current.instalments.reduce((sum, i) => sum.add(i.receivedPercent), new D(0));
      const carryForward = carryReceived(
        args.lines.map((line) => ({ seq: line.seq, scheduledPercent: line.percent, dueDate: line.dueDate })),
        receivedTotal
      );
      const proposed: ScheduleLine[] = args.lines.map((line) => ({
        seq: line.seq,
        scheduledPercent: line.percent,
        dueDate: line.dueDate,
        receivedPercent: carryForward.get(line.seq) ?? "0",
      }));

      const check = validateScheduleRevision(toLines(current.instalments), proposed, booking.bookingDate);
      if (!check.ok) blocked(check.reason);

      const version = await createScheduleVersion(tx, {
        bookingId: args.bookingId,
        lines: args.lines,
        bookingDate: booking.bookingDate,
        status: "PENDING",
        createdByRef: args.actorRef,
        reason: args.reason,
        carryForward,
      });

      await ensureTask(tx, {
        recordKind: "Booking",
        recordId: args.bookingId,
        recordName: `${booking.bookingNumber ?? booking.requestNo} · ${booking.project.name} ${booking.plot.plotNumber}`,
        purpose: "PAYMENT_SCHEDULE_REVIEW",
        title: "Verify — Payment Schedule",
        assigneeRole: "ACCOUNTS",
        dueAt: new Date(),
        decision: true,
        latestResult: args.reason,
      });

      return {
        result: { scheduleVersionId: version.id, version: version.version },
        audit: {
          entity: "Booking",
          entityId: args.bookingId,
          action: "PAYMENT_SCHEDULE_REVISION_SUBMITTED",
          before: { version: current.version },
          after: { version: version.version },
          reason: args.reason,
        },
      };
    }
  );
}

/** Accounts approves or rejects the revision. Old and new both stay in History. */
export async function decideScheduleRevision(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  bookingId: string;
  approve: boolean;
  note: string;
}) {
  if (!args.note.trim()) blocked("A compulsory remark is required to decide a schedule revision.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "PAYMENT_SCHEDULE_DECIDE",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { bookingId: args.bookingId, approve: args.approve },
    },
    async (tx) => {
      await lockBooking(tx, args.bookingId);
      const pending = await tx.paymentScheduleVersion.findFirst({
        where: { bookingId: args.bookingId, status: "PENDING" },
        include: { instalments: { orderBy: { seq: "asc" } } },
      });
      if (!pending) blocked("There is no schedule revision waiting for a decision.");
      if (selfReviewRefused(pending.createdByRef, args.actorRef, args.actorRole)) {
        blocked("A schedule revision must be approved by a different staff account.");
      }

      const decision = { decidedByRef: args.actorRef, decidedAt: new Date(), decisionNote: args.note };

      if (!args.approve) {
        await tx.paymentScheduleVersion.update({
          where: { id: pending.id },
          data: { status: "REJECTED", ...decision },
        });
      } else {
        const booking = await tx.booking.findUniqueOrThrow({ where: { id: args.bookingId }, select: { status: true } });
        if (booking.status !== "BOOKED" && booking.status !== "PAYMENT_COMPLETED") {
          blocked(`A ${booking.status.replaceAll("_", " ").toLowerCase()} Booking's schedule cannot be revised. Reject this revision.`);
        }
        const current = await activeSchedule(tx, args.bookingId);
        if (current) {
          // Received money is carried again now. A payment confirmed while this
          // waited landed on the live schedule only, and approval made the copy
          // taken at submission live: the money vanished from the instalments.
          // Laid oldest first again (owner, 1 Dec 2026), as at submission: money
          // received since then fills the instalments after the paid instalment 1.
          const total = current.instalments.reduce((sum, i) => sum.add(i.receivedPercent), new D(0));
          const carry = carryReceived(toLines(pending.instalments), total);
          let carried = new D(0);
          for (const line of pending.instalments) {
            const got = new D(carry.get(line.seq) ?? 0);
            if (!got.eq(line.receivedPercent)) {
              await tx.paymentInstalment.update({ where: { id: line.id }, data: { receivedPercent: got.toFixed(PAYMENT_PLACES) } });
            }
            carried = carried.add(got);
          }
          if (!carried.eq(total)) {
            blocked("This revision schedules less than has been received. Reject it and revise again.");
          }
          await tx.paymentScheduleVersion.update({
            where: { id: current.id },
            data: { status: "SUPERSEDED" },
          });
        }
        await tx.paymentScheduleVersion.update({
          where: { id: pending.id },
          data: { status: "ACTIVE", ...decision },
        });
        await syncPaymentFollowUp(tx, args.bookingId, args.actorRef);
      }

      await closeTasksFor(
        tx,
        "Booking",
        args.bookingId,
        args.actorRef,
        args.approve ? `Approved — ${args.note}` : `Rejected — ${args.note}`,
        "PAYMENT_SCHEDULE_REVIEW"
      );
      await tx.bookingEvent.create({
        data: {
          bookingId: args.bookingId,
          actorRef: args.actorRef,
          action: args.approve ? "PAYMENT_SCHEDULE_APPROVED" : "PAYMENT_SCHEDULE_REJECTED",
          detail: { version: pending.version },
          reason: args.note,
        },
      });

      return {
        result: { scheduleVersionId: pending.id, status: args.approve ? "ACTIVE" : "REJECTED" },
        audit: {
          entity: "Booking",
          entityId: args.bookingId,
          action: args.approve ? "PAYMENT_SCHEDULE_APPROVED" : "PAYMENT_SCHEDULE_REJECTED",
          after: { version: pending.version },
          reason: args.note,
        },
      };
    }
  );
}

/* -------------------------------------------------------------- read model */

/** DESIGN §11.1 — Scheduled / Received / Remaining / Due date, plus the status. */
export function scheduleView(
  instalments: readonly Instalment[],
  now: Date = new Date()
): Array<{ seq: number; scheduled: string; received: string; remaining: string; dueDate: Date; status: string }> {
  return toLines(instalments).map((line) => ({
    seq: line.seq,
    scheduled: new D(line.scheduledPercent).toFixed(2),
    received: new D(line.receivedPercent ?? 0).toFixed(2),
    remaining: new D(line.scheduledPercent).sub(new D(line.receivedPercent ?? 0)).toFixed(2),
    dueDate: line.dueDate,
    status: instalmentStatus(line, now),
  }));
}
