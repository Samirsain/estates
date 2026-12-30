"use server";

// Member and bank server actions — design.md §12.2, §13; prd-corrections.md §13, §14.3.
// Every action re-checks permission on the server (DESIGN §1).

import { cityFromList } from "@/lib/services/city-service";
import { actionErrorText } from "@/lib/action-error";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/security/current-actor";
import { canViewField } from "@/lib/security/permissions";
import { decryptSensitive } from "@/lib/security/identity";
import { recordAudit } from "@/lib/security/audit";
import { CommandError } from "@/lib/services/command";
import { decideBankDetails, enterBankDetails, listBankDetails } from "@/lib/services/bank-service";
import { applyMemberCommissionHold } from "@/lib/services/commission-service";
import { db } from "@/lib/db";
import { projectLabel } from "@/lib/utils";
import { cleanMemberBusiness, type MemberBusinessInput } from "@/lib/domain/member-business";
import { isValidEmail } from "@/lib/domain/land-inquiry";
import {
  activateMember,
  deleteMember,
  setMemberStatus,
  updateMemberRera,
} from "@/lib/services/network-service";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

function toResult(error: unknown): ActionResult {
  if (error instanceof CommandError) return { ok: false, error: error.message };
  return { ok: false, error: actionErrorText(error, "Action failed.") };
}

function refresh() {
  revalidatePath("/members");
  revalidatePath("/dashboard");
}

// Add Member always types the Person in (owner, 10 Nov 2026: "Select Existing
// Person" removed). Someone already on file — a Customer, say — is still
// matched on name and mobile by linkOrCreatePerson and activated as themselves.
export async function createAndActivateMemberAction(
  input: {
    fullName: string;
    /** Optional. */
    nickname: string;
    mobile: string;
    city: string;
    email: string;
    /** Optional; written once, like a final buyer's (completion-service). */
    aadhaar: string;
    /** Optional; written once, like the Aadhaar. */
    pan: string;
    /** Optional; ten digits when given. */
    altMobile: string;
    /** Optional. */
    addressLine: string;
    /** Optional; yyyy-mm-dd from the date input. */
    dateOfBirth: string;
    /** "Photo Received" — the office has the Member's photo. */
    photoReceived: boolean;
    invitedByMemberId: string;
    reraStatus: "REGISTERED" | "PENDING" | "EXPIRED" | "NOT_APPLICABLE";
    reraNumber: string;
    reraExpiryDate: string;
    reraNotApplicableReason: string;
  } & MemberBusinessInput,
  key: string
): Promise<ActionResult & { memberId?: string }> {
  const actor = await requireStaff("MEMBER_ACTIVATE");
  try {
    // Name and Address are kept in capitals, like the Firm Name (owner, 17 Nov 2026).
    const fullName = input.fullName.trim().toUpperCase();
    const primaryMobile = input.mobile.replace(/\s/g, "");
    const city = await cityFromList(input.city);
    if (!fullName || !primaryMobile || !city) {
      throw new Error("Enter the member's full name, WhatsApp number and city.");
    }
    // The mobile is checked where the Person is made (linkOrCreatePerson).
    if (input.email.trim() && !isValidEmail(input.email)) {
      throw new Error("Enter a valid email address, e.g. name@example.com.");
    }
    // Checked as Edit details checks it (people/actions.ts).
    const dateOfBirth = input.dateOfBirth.trim() ? new Date(`${input.dateOfBirth.trim()}T00:00:00.000Z`) : null;
    if (dateOfBirth && Number.isNaN(dateOfBirth.getTime())) throw new Error("That date of birth is not a real date.");
    if (dateOfBirth && dateOfBirth > new Date()) throw new Error("A date of birth cannot be in the future.");
    // The Person, its Aadhaar and PAN and the activation are one command: a
    // refused Aadhaar, PAN, RERA number or inviter leaves no half-made Person behind.
    const result = await activateMember({
      idempotencyKey: key,
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      newPerson: {
        fullName,
        nickname: input.nickname.trim() || null,
        mobile: primaryMobile,
        city,
        email: input.email.trim() || null,
        ...cleanMemberBusiness(input),
        aadhaar: input.aadhaar.trim() || null,
        pan: input.pan.trim() || null,
        altMobile: input.altMobile.trim() || null,
        addressLine: input.addressLine.trim().toUpperCase() || null,
        dateOfBirth,
      },
      invitedByMemberId: input.invitedByMemberId || null,
      reraStatus: input.reraStatus,
      reraNumber: input.reraNumber || null,
      reraExpiryDate: input.reraExpiryDate ? new Date(input.reraExpiryDate) : null,
      reraNotApplicableReason: input.reraNotApplicableReason || null,
      photoReceived: input.photoReceived,
    });

    refresh();
    return {
      ok: true,
      memberId: result.memberId,
      message: `Created & Activated as ${result.memberId}.`,
    };
  } catch (error) {
    return toResult(error);
  }
}

export async function setMemberStatusAction(
  memberProfileId: string,
  active: boolean,
  reason: string,
  key: string
): Promise<ActionResult> {
  const actor = await requireStaff(active ? "MEMBER_ACTIVATE" : "MEMBER_DEACTIVATE");
  try {
    await setMemberStatus({
      idempotencyKey: key,
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      memberProfileId,
      active,
      reason,
    });
    refresh();
    return {
      ok: true,
      message: active
        ? "Reactivated. Unpaid commission eligibility has been rechecked."
        : "Deactivated. Every unpaid commission is On Hold — Member Deactivated. Paid records stay historical.",
    };
  } catch (error) {
    return toResult(error);
  }
}

/** Owner, 30 Dec 2026 — MD deletes a Member with no work behind them, for good. */
export async function deleteMemberAction(memberProfileId: string, reason: string, key: string): Promise<ActionResult> {
  const actor = await requireStaff("MEMBER_DELETE");
  try {
    const result = await deleteMember({
      idempotencyKey: key,
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      memberProfileId,
      reason,
    });
    refresh();
    revalidatePath("/customers");
    return { ok: true, message: `${result.memberId} deleted.` };
  } catch (error) {
    return toResult(error);
  }
}

export async function setCommissionHoldAction(
  memberProfileId: string,
  hold: boolean,
  reason: string,
  key: string
): Promise<ActionResult> {
  const actor = await requireStaff("MEMBER_DEACTIVATE");
  try {
    await applyMemberCommissionHold({
      idempotencyKey: key,
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      memberProfileId,
      hold,
      reason,
    });
    refresh();
    return {
      ok: true,
      message: hold
        ? "Commission Hold applied to every unpaid record. Paid history is untouched."
        : "Commission Hold removed. Affected records were reassessed and the same task resumes.",
    };
  } catch (error) {
    return toResult(error);
  }
}

export async function updateMemberReraAction(
  input: {
    memberProfileId: string;
    status: "REGISTERED" | "PENDING" | "EXPIRED" | "NOT_APPLICABLE";
    reraNumber: string;
    expiryDate: string;
    notApplicableReason: string;
  },
  key: string
): Promise<ActionResult> {
  const actor = await requireStaff("MEMBER_ACTIVATE");
  try {
    await updateMemberRera({
      idempotencyKey: key,
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      memberProfileId: input.memberProfileId,
      status: input.status,
      reraNumber: input.reraNumber || null,
      expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
      notApplicableReason: input.notApplicableReason || null,
    });
    refresh();
    return { ok: true };
  } catch (error) {
    return toResult(error);
  }
}

/* -------------------------------------------------------------------- bank */

export async function enterBankDetailsAction(
  input: {
    personId: string;
    accountHolder: string;
    bankName: string;
    branchName: string;
    accountNumber: string;
    ifsc: string;
    jointAccountProof?: string;
  },
  key: string
): Promise<ActionResult> {
  const actor = await requireStaff("BANK_DETAILS_ENTER");
  try {
    const result = await enterBankDetails({
      idempotencyKey: key,
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      personId: input.personId,
      accountHolder: input.accountHolder,
      bankName: input.bankName,
      branchName: input.branchName,
      accountNumber: input.accountNumber,
      ifsc: input.ifsc,
      jointAccountProof: input.jointAccountProof,
    });
    refresh();
    return {
      ok: true,
      message: result.jointExceptionPending
        ? `Joint account ending ${result.accountLastFour} sent for a separate Accounts/MD approval. ` +
          `Any existing verified bank stays active until it is decided.`
        : `Bank details ending ${result.accountLastFour} saved and verified.`,
    };
  } catch (error) {
    return toResult(error);
  }
}

export async function decideBankDetailsAction(
  bankDetailId: string,
  approve: boolean,
  note: string,
  key: string
): Promise<ActionResult> {
  const actor = await requireStaff("BANK_VERIFY");
  try {
    await decideBankDetails({
      idempotencyKey: key,
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      bankDetailId,
      approve,
      note,
    });
    refresh();
    return {
      ok: true,
      message: approve
        ? "Bank details verified. They are now the active account and the previous one stays in History."
        : "Bank details rejected. The previously verified account is unchanged.",
    };
  } catch (error) {
    return toResult(error);
  }
}

/**
 * PRD §14.3, ARCHITECTURE §9.3 — the full account number is available only to
 * an authorised role, and every access is logged.
 */
export async function revealBankAccountAction(
  bankDetailId: string
): Promise<{ ok: true; accountNumber: string } | { ok: false; error: string }> {
  const actor = await requireStaff();
  if (!canViewField(actor.role, "BANK_FULL")) {
    await recordAudit({
      actorRef: actor.staffAccountId,
      actorRole: actor.role,
      entity: "BankDetail",
      entityId: bankDetailId,
      action: "BANK_REVEAL_DENIED",
    });
    return { ok: false, error: `${actor.role} is not permitted to view a full bank account number.` };
  }

  const detail = await db.bankDetail.findUnique({
    where: { id: bankDetailId },
    select: { accountCipher: true, personId: true },
  });
  if (!detail) return { ok: false, error: "Bank details not found." };

  await recordAudit({
    actorRef: actor.staffAccountId,
    actorRole: actor.role,
    entity: "Person",
    entityId: detail.personId,
    action: "BANK_REVEALED",
  });
  return { ok: true, accountNumber: decryptSensitive(detail.accountCipher) };
}

/** Bank history for one Person. Lists always show the last four only. */
export async function loadBankDetails(personId: string) {
  await requireStaff();
  const rows = await listBankDetails(personId);
  return rows.map((r) => ({
    id: r.id,
    accountHolder: r.accountHolder,
    bankName: r.bankName,
    branchName: r.branchName,
    accountLastFour: r.accountLastFour,
    ifsc: r.ifsc,
    status: r.status,
    enteredByRef: r.enteredByRef,
    verifiedByRef: r.verifiedByRef,
    verifiedAt: r.verifiedAt?.toISOString() ?? null,
    reason: r.reason,
    jointAccountProof: r.jointAccountProof,
    createdAt: r.createdAt.toISOString(),
  }));
}

export type BankDetailView = Awaited<ReturnType<typeof loadBankDetails>>[number];

/** Network and commission detail for one Member (DESIGN §13.1, §13.2). */
export async function loadMemberDetail(memberProfileId: string) {
  await requireStaff();
  const member = await db.memberProfile.findUnique({
    where: { id: memberProfileId },
    include: {
      person: true,
      invitedByMember: { include: { person: true } },
      invitedMembers: { include: { person: true }, orderBy: { activationDate: "asc" } },
      royaltyLinkedCustomers: { include: { person: true }, orderBy: { royaltyLinkFinalAt: "asc" } },
    },
  });
  if (!member) return null;

  const commissions = await db.commissionRecord.findMany({
    where: { beneficiaryPersonId: member.personId },
    include: {
      booking: { include: { project: true, plot: true } },
      // Buying Commission hangs off an Acquisition, not a Booking (PRD §11.7).
      acquisition: { include: { plot: { include: { project: true } } } },
    },
    orderBy: [{ isCurrent: "desc" }, { createdAt: "desc" }],
    take: 100,
  });

  return {
    id: member.id,
    personId: member.personId,
    invitedMembers: member.invitedMembers.map((m) => ({
      id: m.id,
      memberId: m.memberId,
      name: m.person.fullName,
      activationDate: m.activationDate?.toISOString() ?? null,
      status: m.status,
    })),
    royaltyLinkedCustomers: member.royaltyLinkedCustomers.map((c) => ({
      id: c.id,
      customerId: c.customerId,
      name: c.person.fullName,
      provisional: c.royaltyLinkFinalAt === null,
    })),
    commissions: commissions.map((c) => ({
      id: c.id,
      bookingNumber:
        c.booking ? (c.booking.bookingNumber ?? "Booking Request") : c.acquisition ? "Buyback / Resale" : "—",
      project: c.booking
        ? projectLabel(c.booking.project)
        : c.acquisition?.plot
          ? projectLabel(c.acquisition.plot.project)
          : (c.acquisition?.propertyName ?? "—"),
      plot: c.booking?.plot.plotNumber ?? c.acquisition?.plot?.plotNumber ?? c.acquisition?.propertyNumber ?? "—",
      plotType: c.booking?.plot.plotType ?? c.acquisition?.plot?.plotType ?? null,
      type: c.type,
      percent: c.percent?.toFixed(2) ?? null,
      milestonePercent: c.milestonePercent.toFixed(0),
      eligibility: c.eligibility,
      holdReason: c.holdReason,
      payment: c.payment,
      isCurrent: c.isCurrent,
      closedReason: c.closedReason,
    })),
  };
}

export type MemberDetail = NonNullable<Awaited<ReturnType<typeof loadMemberDetail>>>;

