// Worksheet commission (owner, 30 Nov 2026): the MD sets each sale commission
// (Direct and Loyalty) in rupees and pays it from the payment worksheet. The
// rupees are stored encrypted per commission slot and are never written into an
// event, audit row or task; staff see the record's status only.

import type { BeneficiaryRole, CommissionHoldReason, CommissionPaymentState, EligibilityState } from "@prisma/client";
import { db } from "@/lib/db";
import { MONETARY_TEXT_REFUSAL, monetaryText, parseRupees, saleCommissionPrivate } from "@/lib/domain/payment-percent";
import { decryptSensitive, encryptSensitive } from "@/lib/security/identity";
import { blocked, type Tx } from "./command";
import { markCommissionPaid } from "./commission-service";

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
    where: { isCurrent: true, type: { in: ["DIRECT", "LOYALTY"] }, payment: { not: "CANCELLED" }, booking: { projectId } },
    select: {
      id: true,
      bookingId: true,
      type: true,
      beneficiaryRole: true,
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
    if (record.payment !== "NOT_PAID") blocked("Only an unpaid commission can be changed.");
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
