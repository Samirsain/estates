// Worksheet commission (owner, 30 Nov 2026): the MD sets each sale commission
// (Direct and Loyalty) in rupees and pays it from the payment worksheet. The
// rupees are stored encrypted per commission slot and are never written into an
// event, audit row or task; staff see the record's status only.

import type { BeneficiaryRole, CommissionHoldReason, CommissionPaymentState, EligibilityState } from "@prisma/client";
import { db } from "@/lib/db";
import { MONETARY_TEXT_REFUSAL, monetaryText, parseRupees, saleCommissionPrivate } from "@/lib/domain/payment-percent";
import { decryptSensitive, encryptSensitive } from "@/lib/security/identity";
import { blocked, type Tx } from "./command";
import { BEFORE_RECOVERY_PURPOSE, COMMISSION_PAYMENT_PURPOSE, markCommissionPaid, PAID_EARLY_PURPOSE, reassessCommission } from "./commission-service";
import { closeTasksFor } from "./task-service";

export type WorksheetCommission = {
  recordId: string;
  bookingId: string;
  plot: string;
  plotType: string;
  /** "CODE · Name" of the plot's project. */
  project: string;
  type: "DIRECT" | "LOYALTY";
  beneficiary: string;
  /** Member ID for Direct, Customer ID for Loyalty (the other one when that is missing). */
  beneficiaryRef: string | null;
  beneficiaryRole: BeneficiaryRole;
  /** The booking's frozen rate from the Project's commission settings ("1" = 1%); the worksheet's default CM (owner, 2 Dec 2026). Null: no rate — the MD sets the CM (3 Dec 2026). */
  percent: string | null;
  milestonePercent: string;
  eligibility: EligibilityState;
  holdReason: CommissionHoldReason | null;
  payment: CommissionPaymentState;
  paidOn: string | null;
  reference: string | null;
  /** Decrypted rupees, "50000.00", or null when the MD has not set it. */
  amount: string | null;
};

const slotKey = (bookingId: string, type: string, role: string) => `${bookingId}:${type}:${role}`;

function mdOnly(actorRole: string) {
  if (actorRole !== "MD") blocked("Only MD manages sale commission.");
}

/** The current sale-commission record behind a worksheet line, or a refusal. */
async function saleRecord(tx: Tx, recordId: string) {
  const record = await tx.commissionRecord.findUnique({ where: { id: recordId } });
  if (!record || !record.isCurrent || !record.bookingId || !saleCommissionPrivate(record.type)) {
    blocked("This commission line has changed. Reopen the worksheet.");
  }
  const slot = { bookingId: record.bookingId, type: record.type, beneficiaryRole: record.beneficiaryRole };
  return { record, slot };
}

export async function listProjectCommission(projectId: string): Promise<WorksheetCommission[]> {
  const records = await db.commissionRecord.findMany({
    // A line the MD removed stays listed (owner, 2 Dec 2026): the worksheet is where a plot's
    // commission is decided, so it can be set again there.
    where: {
      isCurrent: true,
      type: { in: ["DIRECT", "LOYALTY"] },
      OR: [{ payment: { not: "CANCELLED" } }, { closedReason: COMMISSION_REMOVED }],
      booking: { projectId },
    },
    select: {
      id: true,
      bookingId: true,
      type: true,
      beneficiaryRole: true,
      percent: true,
      milestonePercent: true,
      eligibility: true,
      holdReason: true,
      payment: true,
      paidOn: true,
      beneficiaryPerson: {
        select: { fullName: true, memberProfile: { select: { memberId: true } }, customerProfile: { select: { customerId: true } } },
      },
      externalReference: { select: { rawValue: true } },
      booking: { select: { plot: { select: { plotNumber: true, plotType: true } }, project: { select: { projectCode: true, name: true } } } },
    },
  });
  const bookingIds = [...new Set(records.flatMap((r) => (r.bookingId ? [r.bookingId] : [])))];
  const bases = await db.commissionPayoutBasis.findMany({ where: { bookingId: { in: bookingIds } } });
  const amounts = new Map(bases.map((b) => [slotKey(b.bookingId, b.type, b.beneficiaryRole), decryptSensitive(b.payoutCipher)]));

  return records
    .flatMap((r) => (r.bookingId && r.booking && (r.type === "DIRECT" || r.type === "LOYALTY") ? [{
      recordId: r.id,
      bookingId: r.bookingId,
      plot: r.booking.plot.plotNumber,
      plotType: r.booking.plot.plotType,
      project: `${r.booking.project.projectCode} · ${r.booking.project.name}`,
      type: r.type,
      beneficiary: r.beneficiaryPerson.fullName,
      beneficiaryRef: r.type === "DIRECT"
        ? r.beneficiaryPerson.memberProfile?.memberId ?? r.beneficiaryPerson.customerProfile?.customerId ?? null
        : r.beneficiaryPerson.customerProfile?.customerId ?? r.beneficiaryPerson.memberProfile?.memberId ?? null,
      beneficiaryRole: r.beneficiaryRole,
      percent: r.percent?.toString() ?? null,
      milestonePercent: r.milestonePercent.toFixed(0),
      eligibility: r.eligibility,
      holdReason: r.holdReason,
      payment: r.payment,
      paidOn: r.paidOn?.toISOString() ?? null,
      reference: r.externalReference?.rawValue ?? null,
      amount: amounts.get(slotKey(r.bookingId, r.type, r.beneficiaryRole)) ?? null,
    }] : []))
    .sort((a, b) => a.plot.localeCompare(b.plot, undefined, { numeric: true }) || (a.type === b.type ? 0 : a.type === "DIRECT" ? -1 : 1));
}

export async function saveCommissionPayout(args: { actorRef: string; actorRole: string; recordId: string; amount: string }): Promise<{ amount: string }> {
  mdOnly(args.actorRole);
  const parsed = parseRupees(args.amount);
  if ("error" in parsed) blocked(parsed.error);
  const amount = `${parsed.paise / 100n}.${String(parsed.paise % 100n).padStart(2, "0")}`;

  return db.$transaction(async (tx) => {
    // The same row lock markCommissionPaid takes, so an amount never changes mid-payment.
    await tx.$queryRaw`SELECT id FROM "CommissionRecord" WHERE id = ${args.recordId} FOR UPDATE`;
    const { record, slot } = await saleRecord(tx, args.recordId);
    // Owner, 2 Dec 2026: a CM typed for a plot whose commission the MD removed brings it back,
    // then the reassessment works out where it stands (Ready, waiting, held) as for any line.
    const removedByMd = record.payment === "CANCELLED" && record.closedReason === COMMISSION_REMOVED;
    if (record.payment !== "NOT_PAID" && !removedByMd) blocked("Only an unpaid commission can be changed.");
    if (removedByMd) {
      await tx.commissionRecord.update({ where: { id: record.id }, data: { payment: "NOT_PAID", closedReason: null } });
      await tx.commissionEvent.create({
        data: { recordId: record.id, actorRef: args.actorRef, action: "COMMISSION_RESTORED", fromState: "CANCELLED", toState: "NOT_PAID", reason: COMMISSION_RESTORED },
      });
      await tx.auditEvent.create({
        data: { actorRef: args.actorRef, actorRole: args.actorRole, entity: "CommissionRecord", entityId: record.id, action: "COMMISSION_RESTORED" },
      });
      await reassessCommission(tx, slot.bookingId, args.actorRef);
    }
    const payoutCipher = encryptSensitive(amount);
    await tx.commissionPayoutBasis.upsert({
      where: { bookingId_type_beneficiaryRole: slot },
      create: { ...slot, payoutCipher, setByRef: args.actorRef },
      update: { payoutCipher, setByRef: args.actorRef, setAt: new Date() },
    });
    await tx.commissionEvent.create({ data: { recordId: record.id, actorRef: args.actorRef, action: "COMMISSION_PAYOUT_SET" } });
    await tx.auditEvent.create({
      data: { actorRef: args.actorRef, actorRole: args.actorRole, entity: "CommissionRecord", entityId: record.id, action: "COMMISSION_PAYOUT_SET" },
    });
    return { amount };
  });
}

export const COMMISSION_REMOVED = "Commission removed by MD.";
export const COMMISSION_RESTORED = "Commission set again by MD.";

/**
 * Owner 2 Dec 2026 — after a Project's default commission, MD may remove one plot's sale
 * commission (unpaid only). The record closes as Cancelled: reassessment never reopens a
 * Cancelled record, and regeneration keeps an unchanged one, so it stays removed.
 */
export async function removeWorksheetCommission(args: { actorRef: string; actorRole: string; recordId: string }) {
  mdOnly(args.actorRole);
  await db.$transaction(async (tx) => {
    // The same row lock markCommissionPaid takes, so a removal never races a payment.
    await tx.$queryRaw`SELECT id FROM "CommissionRecord" WHERE id = ${args.recordId} FOR UPDATE`;
    const { record } = await saleRecord(tx, args.recordId);
    if (record.payment !== "NOT_PAID") blocked("Only an unpaid commission can be removed.");
    await tx.commissionRecord.update({ where: { id: record.id }, data: { payment: "CANCELLED", closedReason: COMMISSION_REMOVED } });
    await tx.commissionEvent.create({
      data: { recordId: record.id, actorRef: args.actorRef, action: "COMMISSION_REMOVED", fromState: "NOT_PAID", toState: "CANCELLED", reason: COMMISSION_REMOVED },
    });
    await tx.auditEvent.create({
      data: { actorRef: args.actorRef, actorRole: args.actorRole, entity: "CommissionRecord", entityId: record.id, action: "COMMISSION_REMOVED" },
    });
    for (const purpose of [COMMISSION_PAYMENT_PURPOSE, PAID_EARLY_PURPOSE, BEFORE_RECOVERY_PURPOSE]) {
      await closeTasksFor(tx, "Commission", record.id, args.actorRef, COMMISSION_REMOVED, purpose);
    }
  });
}

export async function payWorksheetCommission(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  recordId: string;
  /** The rupees on the MD's screen; Pay refuses when it is not the saved amount. */
  amount: string;
  paidOn: Date;
  reference: string;
  early: boolean;
  reason: string;
}) {
  mdOnly(args.actorRole);
  const reference = args.reference.trim();
  const reason = args.reason.trim();
  if ([reference, reason].some((text) => text && monetaryText(text))) blocked(MONETARY_TEXT_REFUSAL);
  if (args.early && !reason) blocked("Paid Early needs a reason.");
  const { slot } = await saleRecord(db, args.recordId);
  const basis = await db.commissionPayoutBasis.findUnique({ where: { bookingId_type_beneficiaryRole: slot } });
  if (!basis) blocked("Set the commission amount first.");
  const shown = parseRupees(args.amount);
  const saved = parseRupees(decryptSensitive(basis.payoutCipher));
  if ("error" in shown || "error" in saved || shown.paise !== saved.paise) {
    blocked("The amount on screen is not the saved one. Save it before paying.");
  }
  return markCommissionPaid({
    idempotencyKey: args.idempotencyKey,
    actorRef: args.actorRef,
    actorRole: args.actorRole,
    recordId: args.recordId,
    early: args.early,
    paidOn: args.paidOn,
    reference,
    remarks: reason,
    viaWorksheet: true,
  });
}
