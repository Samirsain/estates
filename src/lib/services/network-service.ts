// Member activation, who invited whom, and the Royalty relationship.
// SSOT §37, §67–§71; prd-complete §7.1, §14.3.
//
// The Invite and Royalty positions, bands and cycles are gone (Removal Audit
// OL-02 to OL-14). What stays is the relationship itself: the inviting Member
// (Part 3, Reference Credit) and the Royalty Linked Member (Royalty Tokens, docss/11).

import type { Prisma } from "@prisma/client";
import { BUYBACK_MIN_SOURCE_PAYMENT } from "@/lib/domain/commission";
import { blocked, nextReference, runCommand, type Tx } from "./command";
import { CLOSING_LIMIT_PURPOSE, reassessCommission } from "./commission-service";
import {
  originalPurchasesOf,
  refreshAwardsOfMember,
  reverseLiveAward,
  syncRoyaltyReward,
} from "./royalty-service";
import { refreshTripOfMember, refuseInviteLoop } from "./trip-service";
import { closeTasksFor, ensureTask } from "./task-service";
import { linkOrCreatePerson } from "./enquiry-service";
import { recordAadhaar, recordPan } from "./completion-service";
import { blindIndex, normaliseAadhaar, normalisePan } from "@/lib/security/identity";
import { normaliseMobile } from "@/lib/domain/land-inquiry";
import { ACTION_LABELS, can, type Action } from "@/lib/security/permissions";

/** Add Member's Person, made inside the activation so a refused activation leaves nothing behind. */
export type NewMemberPerson = {
  fullName: string;
  nickname: string | null;
  instagram: string | null;
  facebook: string | null;
  youtube: string | null;
  mobile: string;
  city: string;
  email: string | null;
  firmName: string | null;
  dealsIn: string[];
  businessExperience: string | null;
  aadhaar: string | null;
  pan: string | null;
  altMobile: string | null;
  addressLine: string | null;
  dateOfBirth: Date | null;
};

/**
 * The same Person typed again is matched on name and mobile; only blanks are
 * filled, nothing is overwritten. A typed value that differs from what is on
 * file is refused by name — it used to be dropped while Add Member said it worked.
 */
async function addMemberPerson(tx: Tx, input: NewMemberPerson) {
  // linkOrCreatePerson refuses an alternate mobile that is not ten digits.
  const found = await linkOrCreatePerson(tx, { fullName: input.fullName, mobile: input.mobile, altMobile: input.altMobile ?? undefined, city: input.city });
  const differs = (onFile: string | null, typed: string | null) =>
    !!onFile?.trim() && !!typed?.trim() && onFile.trim().toLowerCase() !== typed.trim().toLowerCase();
  const typedAadhaar = input.aadhaar?.trim();
  const typedPan = input.pan?.trim();
  const altMobile = input.altMobile?.trim() ? normaliseMobile(input.altMobile) : null;
  const clashes = [
    differs(found.nickname, input.nickname) && "Nickname",
    differs(found.instagram, input.instagram) && "Instagram",
    differs(found.facebook, input.facebook) && "Facebook",
    differs(found.youtube, input.youtube) && "YouTube",
    differs(found.email, input.email) && "Email",
    differs(found.altMobile, altMobile) && "Alternate Mobile",
    differs(found.addressLine, input.addressLine) && "Address",
    found.dateOfBirth &&
      input.dateOfBirth &&
      found.dateOfBirth.getTime() !== input.dateOfBirth.getTime() &&
      "Date of Birth",
    typedAadhaar &&
      found.aadhaarStatus !== "PENDING" &&
      found.aadhaarBlindIndex !== blindIndex(normaliseAadhaar(typedAadhaar)) &&
      "Aadhaar Number",
    typedPan &&
      found.panStatus !== "NOT_AVAILABLE" &&
      found.panBlindIndex !== blindIndex(normalisePan(typedPan)) &&
      "PAN Number",
    differs(found.firmName, input.firmName) && "Firm Name",
    found.dealsIn.length > 0 &&
      input.dealsIn.length > 0 &&
      [...found.dealsIn].sort().join() !== [...input.dealsIn].sort().join() &&
      "Deals In",
    differs(found.businessExperience, input.businessExperience) && "Experience",
  ].filter(Boolean);
  if (clashes.length > 0) {
    blocked(
      `${found.fullName} (${found.primaryMobile}) is already on file with a different ${clashes.join(", ")}. ` +
        `Leave ${clashes.length > 1 ? "those fields" : "it"} blank to keep what is on file, or change it first with Edit details on their profile.`
    );
  }
  await tx.person.update({
    where: { id: found.id },
    data: {
      nickname: found.nickname ?? input.nickname,
      instagram: found.instagram ?? input.instagram,
      facebook: found.facebook ?? input.facebook,
      youtube: found.youtube ?? input.youtube,
      city: found.city ?? input.city,
      email: found.email ?? input.email,
      altMobile: found.altMobile ?? altMobile,
      addressLine: found.addressLine ?? input.addressLine,
      dateOfBirth: found.dateOfBirth ?? input.dateOfBirth,
      firmName: found.firmName ?? input.firmName,
      dealsIn: found.dealsIn.length ? found.dealsIn : input.dealsIn,
      businessExperience: found.businessExperience ?? input.businessExperience,
    },
  });
  await recordAadhaar(tx, found.id, input.aadhaar);
  await recordPan(tx, found.id, input.pan);
  return found.id;
}

/**
 * The Royalty relationship — SSOT §67–§71; CP §40–§42 — recomputed from the
 * Bookings themselves, then the Royalty Award (tokens) it may lead to (SSOT §72).
 *
 * One idempotent function: every event that could move the link (approval, a
 * payment, a Buyback approved or unwound, a cancellation, a Sold By
 * Correction) calls this, and the answer is derived from current state.
 *
 * - the first qualifying purchase is the Customer's earliest approved Booking
 *   as original Primary Customer; an exact tie goes to the lower Booking Number;
 * - Sold By Member on it is the Provisional Royalty Linked Member; Sold By
 *   3% Club or Sold By Customer means no Member relationship (SSOT §71);
 * - it becomes Final at 100% verified Payment Received, or at an Approved
 *   Buyback on that Booking once it has 25% received (SSOT §68, §59);
 * - a Final link is not recomputed by later sales or cancellations, except
 *   that a link made final only by a Buyback goes back to Provisional if that
 *   Buyback unwinds before 100% and the opportunity is still unused (SSOT §62),
 *   and a Sold By Correction on the first purchase re-links it (CP §59; see
 *   `relinkAfterSoldByCorrection`).
 */
export async function syncRoyaltyLink(tx: Tx, personId: string | null, actorRef: string) {
  // A Booking with no Customer yet has no first purchase to link; Royalty waits
  // until the Customer is added (owner, 24 Nov 2026).
  if (!personId) return null;
  const linked = await syncLink(tx, personId, actorRef);
  await syncRoyaltyReward(tx, personId, actorRef);
  return linked;
}

/** The first qualifying purchase's Buyback-or-payment milestone, if reached. */
async function finalisationRoute(
  tx: Tx,
  booking: { id: string; paymentReceivedPercent: Prisma.Decimal }
): Promise<"PAYMENT_100" | "APPROVED_BUYBACK" | null> {
  if (booking.paymentReceivedPercent.gte(100)) return "PAYMENT_100";
  if (booking.paymentReceivedPercent.lt(BUYBACK_MIN_SOURCE_PAYMENT)) return null;
  const buyback = await tx.acquisition.count({
    where: { sourceBookingId: booking.id, type: "BUYBACK", status: "APPROVED" },
  });
  return buyback > 0 ? "APPROVED_BUYBACK" : null;
}

async function syncLink(tx: Tx, personId: string, actorRef: string) {
  let customer = await tx.customerProfile.findUnique({ where: { personId } });
  if (!customer) return null;

  // SSOT §62 — a Buyback-only finalisation unwinds with its Buyback.
  if (
    customer.royaltyLinkFinalAt &&
    customer.royaltyLinkFinalRoute === "APPROVED_BUYBACK" &&
    !customer.royaltyOpportunityConsumedAt &&
    customer.royaltyLinkFirstBookingId
  ) {
    const first = await tx.booking.findUniqueOrThrow({ where: { id: customer.royaltyLinkFirstBookingId } });
    if ((await finalisationRoute(tx, first)) === null) {
      customer = await tx.customerProfile.update({
        where: { id: customer.id },
        data: { royaltyLinkFinalAt: null, royaltyLinkFinalRoute: null },
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: first.id,
          actorRef,
          action: "ROYALTY_LINK_PROVISIONAL_AGAIN",
          reason:
            "The Approved Buyback that made this Royalty relationship final has unwound before 100% " +
            "Payment Received, so the relationship is provisional again (SSOT §62).",
        },
      });
    }
  }
  if (customer.royaltyLinkFinalAt) return customer.royaltyLinkedMemberId;

  const candidates = (await originalPurchasesOf(tx, personId)).sort(
    (a, b) =>
      a.approvedAt!.getTime() - b.approvedAt!.getTime() || (a.bookingNumber! < b.bookingNumber! ? -1 : 1)
  );
  const first = candidates[0];

  if (!first) {
    // SSOT §70 — every candidate is gone, so the provisional link goes with
    // them. History stays on the Booking events; nothing was consumed.
    if (customer.royaltyLinkFirstBookingId) {
      await tx.bookingEvent.create({
        data: {
          bookingId: customer.royaltyLinkFirstBookingId,
          actorRef,
          action: "ROYALTY_LINK_REMOVED",
          reason:
            "The Booking that held the provisional Royalty relationship is no longer a qualifying first " +
            "purchase. The opportunity was not consumed (SSOT §70).",
        },
      });
      await tx.customerProfile.update({
        where: { id: customer.id },
        data: { royaltyLinkedMemberId: null, royaltyLinkFirstBookingId: null },
      });
    }
    return null;
  }

  const linkedMember =
    first.soldByType === "MEMBER" && first.soldByPersonId
      ? await tx.memberProfile.findUnique({ where: { personId: first.soldByPersonId } })
      : null;

  if (
    customer.royaltyLinkFirstBookingId !== first.id ||
    customer.royaltyLinkedMemberId !== (linkedMember?.id ?? null)
  ) {
    await tx.customerProfile.update({
      where: { id: customer.id },
      data: { royaltyLinkFirstBookingId: first.id, royaltyLinkedMemberId: linkedMember?.id ?? null },
    });
    await tx.bookingEvent.create({
      data: {
        bookingId: first.id,
        actorRef,
        action: "ROYALTY_LINK_PROVISIONAL",
        reason: linkedMember
          ? `Provisional Royalty Linked Member — ${linkedMember.memberId}, Sold By Member on this first ` +
            `qualifying purchase. It becomes final when this purchase is paid in full (SSOT §68).`
          : `No Royalty Linked Member — this first qualifying purchase was ${
              first.soldByType === "CUSTOMER" ? "Sold By Customer" : "Sold By 3% CLUB"
            } (SSOT §71).`,
      },
    });
  }

  const route = await finalisationRoute(tx, first);
  if (!route) return linkedMember?.id ?? null;

  await tx.customerProfile.update({
    where: { id: customer.id },
    data: { royaltyLinkFinalAt: new Date(), royaltyLinkFinalRoute: route },
  });
  await tx.bookingEvent.create({
    data: {
      bookingId: first.id,
      actorRef,
      action: "ROYALTY_LINK_FINAL",
      reason: linkedMember
        ? `Royalty Linked Member final — ${linkedMember.memberId}, on ${
            route === "PAYMENT_100" ? "100% Payment Received" : "an Approved Buyback"
          } (SSOT §68).`
        : `No Royalty Linked Member, now final on ${
            route === "PAYMENT_100" ? "100% Payment Received" : "an Approved Buyback"
          }. No later sale can create one (SSOT §71).`,
    },
  });
  return linkedMember?.id ?? null;
}

/**
 * CP §59 — a Sold By Correction on the Customer's first qualifying purchase
 * re-links the relationship to the corrected closer, final or not. The old
 * Member's live Royalty award is reversed. An unused one reopens the
 * opportunity, so the reward sync gives the corrected Member the award under
 * the same rules; a consumed one keeps it consumed (SSOT §98; docss/11), so
 * nothing transfers.
 */
export async function relinkAfterSoldByCorrection(tx: Tx, bookingId: string, actorRef: string) {
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
  const customer = await tx.customerProfile.findFirst({ where: { royaltyLinkFirstBookingId: bookingId } });
  if (customer) {
    const member =
      booking.soldByType === "MEMBER" && booking.soldByPersonId
        ? await tx.memberProfile.findUnique({ where: { personId: booking.soldByPersonId } })
        : null;
    if (customer.royaltyLinkedMemberId !== (member?.id ?? null)) {
      await tx.customerProfile.update({ where: { id: customer.id }, data: { royaltyLinkedMemberId: member?.id ?? null } });
      await tx.bookingEvent.create({
        data: {
          bookingId,
          actorRef,
          action: "ROYALTY_LINK_CORRECTED",
          reason: member
            ? `Sold By corrected — Royalty Linked Member is now ${member.memberId} (CP §59).`
            : "Sold By corrected — this first purchase now has no Royalty Linked Member (CP §59).",
        },
      });
      await reverseLiveAward(tx, customer.id, actorRef, "Sold By corrected on the first purchase (CP §59).");
    }
    await syncRoyaltyReward(tx, customer.personId, actorRef);
  }
  // The corrected Booking may itself be a reward trigger (its Sold By moved).
  await syncRoyaltyLink(tx, booking.primaryPersonId, actorRef);
}

/**
 * Owner, 17 Nov 2026 — each staff account's ticks decide what it may do (MD
 * holds everything). Read from the account itself, so a request that merely
 * names a role is still refused here, not only by the hidden button.
 */
async function requireTick(tx: Tx, actorRef: string, actorRole: string, action: Action) {
  if (actorRole === "MD") return;
  const account = await tx.staffAccount.findUnique({
    where: { staffAccountId: actorRef },
    select: { role: true, status: true, extraPermissions: true },
  });
  if (!account || account.status !== "ACTIVE" || account.role !== actorRole || !can(account.role, action, account.extraPermissions)) {
    blocked(`You need the "${ACTION_LABELS[action]}" tick for this. Ask MD to give it.`);
  }
}

/**
 * prd-complete §7.1 — MD, or staff MD has ticked to add Members, activates a Member. The Member ID becomes
 * active at activation, and activation cannot be backdated. The inviting Member
 * is recorded with it (v2.1 §26).
 */
export async function activateMember(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  /** An existing Person — or `newPerson` for Add Member, never both. */
  personId?: string;
  newPerson?: NewMemberPerson;
  invitedByMemberId?: string | null;
  reraStatus?: "REGISTERED" | "PENDING" | "EXPIRED" | "NOT_APPLICABLE";
  reraNumber?: string | null;
  reraExpiryDate?: Date | null;
  reraNotApplicableReason?: string | null;
  /** Add Member's "Photo Received" tick; left out, the profile keeps its own. */
  photoReceived?: boolean;
}) {
  if (!args.personId === !args.newPerson) blocked("Choose the Person to activate.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "MEMBER_ACTIVATE",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: {
        personId: args.personId ?? null,
        newPerson: args.newPerson ?? null,
        invitedByMemberId: args.invitedByMemberId ?? null,
      },
    },
    async (tx) => {
      await requireTick(tx, args.actorRef, args.actorRole, "MEMBER_ACTIVATE");
      // Inside the command: any refusal below rolls the new Person and its
      // write-once Aadhaar back with it.
      const personId = args.newPerson ? await addMemberPerson(tx, args.newPerson) : args.personId!;
      const person = await tx.person.findUniqueOrThrow({
        where: { id: personId },
        include: { memberProfile: true, customerProfile: { select: { id: true } } },
      });
      if (person.memberProfile?.activationDate) {
        blocked(`${person.fullName} is already an activated Member.`);
      }
      if (person.mergeStatus === "MERGED_AWAY") {
        blocked("This Person has been merged into another identity.");
      }

      const rera = args.reraStatus ?? "PENDING";
      if (rera === "NOT_APPLICABLE" && !args.reraNotApplicableReason?.trim()) {
        blocked("Not Applicable requires a compulsory reason.");
      }
      if (rera === "REGISTERED" && !args.reraNumber?.trim()) {
        blocked("A Registered RERA status requires the Registration Number.");
      }

      // docss/11 §3 — never their own inviter, never a loop.
      if (args.invitedByMemberId && person.memberProfile) {
        await refuseInviteLoop(tx, person.memberProfile.id, args.invitedByMemberId);
      }
      // v2.1 §26 — the inviter must be a real activated Member.
      if (args.invitedByMemberId) {
        const inviter = await tx.memberProfile.findUnique({ where: { id: args.invitedByMemberId } });
        if (!inviter?.activationDate) {
          blocked("The inviting Member is not activated, so they cannot be recorded as the inviter.");
        }
      }
      const invitedByMemberId = args.invitedByMemberId ?? null;

      // Activation is now; it cannot be backdated (prd-complete §7.1).
      const activationDate = new Date();
      const memberId =
        person.memberProfile?.memberId ?? (await nextReference(tx, "MM", "Member"));

      const member = person.memberProfile
        ? await tx.memberProfile.update({
            where: { id: person.memberProfile.id },
            data: {
              activationDate,
              status: "ACTIVE",
              invitedByMemberId,
              inviterFrozenAt: activationDate,
              reraStatus: rera,
              reraNumber: args.reraNumber?.trim() || null,
              reraExpiryDate: args.reraExpiryDate ?? null,
              reraNotApplicableReason: args.reraNotApplicableReason?.trim() || null,
              photoReceived: args.photoReceived,
            },
          })
        : await tx.memberProfile.create({
            data: {
              memberId,
              personId: person.id,
              activationDate,
              status: "ACTIVE",
              invitedByMemberId,
              // SSOT §37 — activation is the Membership application in this CRM.
              inviterFrozenAt: activationDate,
              reraStatus: rera,
              reraNumber: args.reraNumber?.trim() || null,
              reraExpiryDate: args.reraExpiryDate ?? null,
              reraNotApplicableReason: args.reraNotApplicableReason?.trim() || null,
              photoReceived: args.photoReceived,
            },
          });

      // CP §64 T43 — the Membership the Customer-closing limit asked for.
      if (person.customerProfile) {
        await closeTasksFor(
          tx,
          "Customer",
          person.customerProfile.id,
          args.actorRef,
          `Activated as Member ${member.memberId}.`,
          CLOSING_LIMIT_PURPOSE
        );
      }

      return {
        result: {
          memberProfileId: member.id,
          memberId: member.memberId,
        },
        audit: {
          entity: "MemberProfile",
          entityId: member.id,
          action: "MEMBER_ACTIVATED",
          after: {
            memberId: member.memberId,
            invitedByMemberId,
          },
        },
      };
    }
  );
}

/**
 * PRD §13 — deactivation stops new Member activity and puts every unpaid
 * commission On Hold — Member Deactivated while
 * paid and Paid Early records remain historical. Reactivation rechecks unpaid eligibility rather than assuming it.
 */
export async function setMemberStatus(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  memberProfileId: string;
  active: boolean;
  reason: string;
}) {
  if (!args.reason.trim()) blocked("A compulsory reason is required to change a Member status.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "MEMBER_SET_STATUS",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { memberProfileId: args.memberProfileId, active: args.active },
    },
    async (tx) => {
      await requireTick(tx, args.actorRef, args.actorRole, args.active ? "MEMBER_ACTIVATE" : "MEMBER_DEACTIVATE");
      const member = await tx.memberProfile.findUniqueOrThrow({
        where: { id: args.memberProfileId },
        include: { person: true },
      });
      if (!member.activationDate) blocked("This Member has not been activated yet.");

      const next = args.active ? "ACTIVE" : "DEACTIVATED";
      if (member.status === next) {
        blocked(`This Member is already ${next.toLowerCase()}.`);
      }

      await tx.memberProfile.update({
        where: { id: member.id },
        data: { status: next },
      });

      if (!args.active) {
        // Pending Member Hold Requests require CRM review; they are not closed
        // automatically, because CRM may still choose to honour them (PRD §13).
        const pending = await tx.holdRequest.count({
          where: { memberId: member.id, status: "PENDING" },
        });
        if (pending > 0) {
          await ensureTask(tx, {
            recordKind: "MemberProfile",
            recordId: member.id,
            recordName: `${member.memberId} · ${member.person.fullName}`,
            purpose: "DEACTIVATED_MEMBER_REQUEST_REVIEW",
            title: "Plot Hold by Deactivated Member",
            assigneeRole: "CRM",
            dueAt: new Date(),
            urgent: true,
            latestResult: `Member deactivated. ${pending} Hold Request${pending === 1 ? "" : "s"} to decide.`,
          });
        }
      } else {
        await closeTasksFor(
          tx,
          "MemberProfile",
          member.id,
          args.actorRef,
          `Member reactivated — ${args.reason}`,
          "DEACTIVATED_MEMBER_REQUEST_REVIEW"
        );
      }

      // Unpaid records move to or out of the hold; paid history is untouched.
      const affected = await tx.commissionRecord.findMany({
        where: {
          beneficiaryPersonId: member.personId,
          isCurrent: true,
          payment: { in: ["NOT_PAID", "ACCOUNTS_ADJUSTMENT_REQUIRED"] },
        },
        select: { bookingId: true },
        distinct: ["bookingId"],
      });
      for (const { bookingId } of affected) {
        // Buying Commission hangs off an Acquisition rather than a Booking.
        if (bookingId) await reassessCommission(tx, bookingId, args.actorRef);
      }
      // SSOT §66, §82; CP §86 — the Member's Royalty awards and Trip fulfilment hold or resume too.
      await refreshAwardsOfMember(tx, member.personId, args.actorRef);
      await refreshTripOfMember(tx, member.personId, args.actorRef);

      return {
        result: { memberProfileId: member.id, status: next, reassessedBookings: affected.length },
        audit: {
          entity: "MemberProfile",
          entityId: member.id,
          action: args.active ? "MEMBER_REACTIVATED" : "MEMBER_DEACTIVATED",
          before: { status: member.status },
          after: { status: next },
          reason: args.reason,
        },
      };
    }
  );
}

/** What a Member has done as a Member, named for the refusal. Any one of these keeps the Member. */
export const MEMBER_LINKS = {
  invitedMembers: "invited Member",
  sourcedEnquiries: "Enquiry",
  holdRequests: "Hold Request",
  introducedCustomers: "introduced Customer",
  royaltyLinkedCustomers: "Royalty Customer",
  royaltyAwards: "Royalty Points entry",
  tokenLedger: "Royalty Points entry",
  tokenRedemptions: "Royalty Points entry",
  tripCredits: "Reward credit",
  referenceCreditsGiven: "Reward credit",
  tripBuckets: "Reward credit",
  tripRewards: "Reward credit",
} as const;

/** The same, held on the Person behind the Member. */
export const MEMBER_PERSON_LINKS = {
  soldBookings: "sold Booking",
  sourcedHolds: "Hold",
  commissions: "Commission",
  recoveries: "Recovery",
  acquisitionsArranged: "Buyback or Resale deal",
  landInquiriesSourced: "Land Inquiry",
  mergeRequestsAsSurvivor: "Person Merge",
  mergeRequestsAsMerged: "Person Merge",
  mergedPersons: "Person Merge",
  staffConflictReviews: "Staff Review",
  circumventionReviews: "Recovery Review",
} as const;

/**
 * What the Person has as a buyer, a seller or staff. It stays with their
 * Customer profile or staff account, so it stops the delete only when the
 * Person has neither and would go too.
 */
export const PERSON_OWN_LINKS = {
  primaryBookings: "Booking",
  bookingParties: "Booking",
  enquiries: "Enquiry",
  holds: "Hold",
  holdParties: "Hold",
  holdRequests: "Hold Request",
  acquisitionsAsSeller: "Buyback or Resale deal",
  declaredRelatives: "Staff relative",
  relativeOfStaff: "Staff relative",
} as const;

const countOf = (links: Record<string, string>) => ({
  select: Object.fromEntries(Object.keys(links).map((k) => [k, true])),
});

/**
 * Why this Member cannot be deleted, or null when they can. Only a Member with
 * no work behind them may go — one added by mistake, twice or as a test. Many
 * of these links would be blanked by the database rather than refused (a
 * Booking's Sold By, an Enquiry's source), so they are counted here first.
 */
export async function memberDeleteBlocker(client: Tx, memberProfileId: string): Promise<string | null> {
  const member = await client.memberProfile.findUnique({
    where: { id: memberProfileId },
    select: {
      personId: true,
      _count: countOf(MEMBER_LINKS),
      person: {
        select: {
          customerProfile: { select: { id: true } },
          staffAccount: { select: { id: true } },
          _count: countOf({ ...MEMBER_PERSON_LINKS, ...PERSON_OWN_LINKS }),
        },
      },
    },
  });
  if (!member) return null;
  const { person, personId } = member;
  const staysOnFile = !!(person.customerProfile || person.staffAccount);

  const used = new Map<string, number>();
  const add = (label: string, n: number) => n > 0 && used.set(label, (used.get(label) ?? 0) + n);
  const addAll = (links: Record<string, string>, counts: unknown) => {
    for (const [k, label] of Object.entries(links)) add(label, (counts as Record<string, number>)[k]);
  };
  addAll(MEMBER_LINKS, member._count);
  addAll(MEMBER_PERSON_LINKS, person._count);
  if (!staysOnFile) addAll(PERSON_OWN_LINKS, person._count);

  // These name the Person by a plain id, which no foreign key would protect.
  const [soldByCorrections, customerChanges, boughtAsMember] = await Promise.all([
    client.soldByCorrection.count({ where: { OR: [{ fromSoldByPersonId: personId }, { toSoldByPersonId: personId }] } }),
    staysOnFile
      ? 0
      : client.primaryCustomerChange.count({ where: { OR: [{ fromPersonId: personId }, { toPersonId: personId }] } }),
    // AC-01 — a purchase filed as a Member's own keeps saying so.
    staysOnFile
      ? client.booking.count({ where: { primaryPersonId: personId, originalClassification: "MEMBER" } })
      : 0,
  ]);
  add("Sold By correction", soldByCorrections);
  add("Customer change", customerChanges);
  add("own Booking", boughtAsMember);

  if (used.size === 0) return null;
  const list = [...used].map(([label, n]) => `${n} ${n === 1 ? label : plural(label)}`);
  return `Cannot delete: this Member has ${list.join(", ")} on record.`;
}

const plural = (label: string) => (label.endsWith("y") ? `${label.slice(0, -1)}ies` : `${label}s`);

/**
 * Owner, 30 Dec 2026 — MD deletes a Member for good. The Person goes too, with
 * their Aadhaar, PAN and bank details, unless they are also a Customer or
 * staff: then only the membership goes. The audit row keeps who it was and why,
 * and the Member ID is never given to anyone else (nextReference).
 */
export async function deleteMember(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  memberProfileId: string;
  reason: string;
}) {
  if (!args.reason.trim()) blocked("A compulsory reason is required to delete a Member.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "MEMBER_DELETE",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { memberProfileId: args.memberProfileId, reason: args.reason },
    },
    async (tx) => {
      await requireTick(tx, args.actorRef, args.actorRole, "MEMBER_DELETE");
      const member = await tx.memberProfile.findUnique({
        where: { id: args.memberProfileId },
        include: { person: { include: { customerProfile: true, staffAccount: { select: { id: true } } } } },
      });
      if (!member) blocked("This Member has already been deleted.");
      const { person } = member;

      // Locked before the count: a Booking or Enquiry naming this Member at the
      // same moment either lands first and is counted, or finds nobody to name.
      await tx.$queryRaw`SELECT id FROM "Person" WHERE id = ${person.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "MemberProfile" WHERE id = ${member.id} FOR UPDATE`;
      const blocker = await memberDeleteBlocker(tx, member.id);
      if (blocker) blocked(blocker);

      const personGoes = !person.customerProfile && !person.staffAccount;

      // Open work about them has nobody left to be about. A repeating task
      // would raise its next one as it closes, so it stops repeating first.
      const kinds = ["Member", "MemberProfile"].map((recordKind) => ({ recordKind, recordId: member.id }));
      if (personGoes) kinds.push({ recordKind: "Person", recordId: person.id });
      await tx.task.updateMany({ where: { OR: kinds, status: "PENDING" }, data: { recurrence: "NONE" } });
      for (const { recordKind, recordId } of kinds) {
        await closeTasksFor(tx, recordKind, recordId, args.actorRef, `Member ${member.memberId} deleted.`);
      }

      await tx.memberProfile.delete({ where: { id: member.id } }); // Terms acceptances cascade
      if (personGoes) {
        await tx.bankDetail.deleteMany({ where: { personId: person.id } });
        await tx.person.delete({ where: { id: person.id } });
      }

      return {
        result: { memberId: member.memberId },
        audit: {
          entity: "MemberProfile",
          entityId: member.id,
          action: "MEMBER_DELETED",
          reason: args.reason,
          before: {
            memberId: member.memberId,
            fullName: person.fullName,
            city: person.city,
            status: member.status,
            activationDate: member.activationDate?.toISOString() ?? null,
            customerIdKept: person.customerProfile?.customerId ?? null,
          },
        },
      };
    }
  );
}

/**
 * prd-complete §19.5 — Not Applicable always states why, Registered carries the
 * Registration Number, and Pending or Expired may hold commission. Changing the
 * status reassesses every unpaid record rather than waiting for the next event.
 */
export async function updateMemberRera(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  memberProfileId: string;
  status: "REGISTERED" | "PENDING" | "EXPIRED" | "NOT_APPLICABLE";
  reraNumber?: string | null;
  expiryDate?: Date | null;
  notApplicableReason?: string | null;
}) {
  if (args.status === "NOT_APPLICABLE" && !args.notApplicableReason?.trim()) {
    blocked("Not Applicable requires a compulsory reason.");
  }
  if (args.status === "REGISTERED" && !args.reraNumber?.trim()) {
    blocked("A Registered RERA status requires the Registration Number.");
  }

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "MEMBER_RERA_UPDATE",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { memberProfileId: args.memberProfileId, status: args.status },
    },
    async (tx) => {
      const member = await tx.memberProfile.findUniqueOrThrow({
        where: { id: args.memberProfileId },
      });

      await tx.memberProfile.update({
        where: { id: member.id },
        data: {
          reraStatus: args.status,
          reraNumber: args.reraNumber?.trim() || null,
          reraExpiryDate: args.expiryDate ?? null,
          reraNotApplicableReason: args.notApplicableReason?.trim() || null,
        },
      });
      // PRD §26 — the RERA reminder completes on an update. If the new expiry is
      // still within seven days, the next reminder run raises it again.
      await closeTasksFor(tx, "Member", member.id, args.actorRef, "RERA updated.", "RERA_EXPIRY");

      const affected = await tx.commissionRecord.findMany({
        where: {
          beneficiaryPersonId: member.personId,
          isCurrent: true,
          payment: { in: ["NOT_PAID", "ACCOUNTS_ADJUSTMENT_REQUIRED"] },
        },
        select: { bookingId: true },
        distinct: ["bookingId"],
      });
      for (const { bookingId } of affected) {
        // Buying Commission hangs off an Acquisition rather than a Booking.
        if (bookingId) await reassessCommission(tx, bookingId, args.actorRef);
      }

      return {
        result: { memberProfileId: member.id, reraStatus: args.status },
        audit: {
          entity: "MemberProfile",
          entityId: member.id,
          action: "MEMBER_RERA_UPDATED",
          before: { reraStatus: member.reraStatus },
          after: { reraStatus: args.status },
        },
      };
    }
  );
}
