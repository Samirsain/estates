// Live reports and masked exports — PRD §21.
//
// Reports read current state; nothing is snapshotted. Payment Received and
// Payment Given stay separate datasets, commission totals count only current
// records, and a merged-away Person is never counted twice.

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db, inWaves } from "@/lib/db";
import { BUYING_CAP_PERCENT } from "@/lib/domain/acquisition";
import { maskExportRow } from "@/lib/domain/completion";
import { saleCommissionPrivate } from "@/lib/domain/payment-percent";
import { blocked } from "./command";
import { maskMobile } from "@/lib/security/identity";
import { REPORT_TAKES_DATES } from "@/lib/report-filters";

export type ReportName =
  | "BOOKINGS"
  | "PAYMENTS_RECEIVED"
  | "PAYMENTS_GIVEN"
  | "COMMISSION"
  | "INVENTORY"
  | "COMPLETIONS"
  | "LOYALTY"
  | "ROYALTY"
  | "TRIP"
  | "REFERENCE";

/** CP §73.5 — the two Loyalty routes, named the same on every report. */
const ROUTE: Record<string, string> = {
  SELLING_MEMBER: "Direct",
  CLOSING_CUSTOMER: "Customer-closing Loyalty Points",
  REPEAT_PURCHASE_CUSTOMER: "Repeat-purchase Loyalty Points",
  ACQUISITION_ARRANGER: "Buying Commission",
};

export type ReportFilters = {
  projectId?: string;
  from?: Date;
  to?: Date;
};

const between = (filters: ReportFilters) =>
  filters.from || filters.to
    ? { gte: filters.from ?? undefined, lte: filters.to ?? undefined }
    : undefined;

/** PRD §21 — merged duplicates are never double-counted. */
const NOT_MERGED_AWAY = { mergeStatus: { not: "MERGED_AWAY" as const } };

export async function runReport(
  report: ReportName,
  filters: ReportFilters = {},
  /** MOBILE_FULL — otherwise the Bookings report masks the mobile, like every list. */
  options: { fullMobile?: boolean } = {}
): Promise<Record<string, unknown>[]> {
  const at = between(filters);

  switch (report) {
    case "BOOKINGS": {
      const rows = await db.booking.findMany({
        where: {
          ...(filters.projectId ? { projectId: filters.projectId } : {}),
          ...(at ? { bookingDate: at } : {}),
          // A Booking with no Customer yet (CR-029) is still a Booking.
          OR: [{ primaryPersonId: null }, { primaryPerson: NOT_MERGED_AWAY }],
        },
        include: { project: true, plot: true, primaryPerson: true },
        orderBy: { bookingDate: "desc" },
      });
      return rows.map((b) => ({
        bookingNumber: b.bookingNumber ?? "Booking Request",
        status: b.status,
        project: b.project.name,
        plotNumber: b.plot.plotNumber,
        customer: b.primaryPerson?.fullName ?? "Customer Pending",
        primaryMobile: !b.primaryPerson
          ? ""
          : options.fullMobile
            ? b.primaryPerson.primaryMobile
            : maskMobile(b.primaryPerson.primaryMobile),
        bookingDate: b.bookingDate,
        paymentReceivedPercent: b.paymentReceivedPercent.toFixed(2),
      }));
    }

    case "PAYMENTS_RECEIVED": {
      const rows = await db.paymentReceivedEntry.findMany({
        where: {
          status: "CONFIRMED",
          ...(at ? { paidOn: at } : {}),
          ...(filters.projectId ? { booking: { projectId: filters.projectId } } : {}),
        },
        include: { booking: { include: { plot: true, project: true } }, externalReference: true },
        orderBy: { paidOn: "desc" },
      });
      return rows.map((e) => ({
        dataset: "PAYMENT_RECEIVED",
        bookingNumber: e.booking.bookingNumber ?? "Booking Request",
        project: e.booking.project.name,
        plotNumber: e.booking.plot.plotNumber,
        receivedPercent: e.percent.toFixed(2),
        paidOn: e.paidOn,
        reference: e.externalReference?.rawValue ?? null,
      }));
    }

    case "PAYMENTS_GIVEN": {
      const rows = await db.paymentGivenEntry.findMany({
        where: {
          status: "CONFIRMED",
          ...(at ? { paidOn: at } : {}),
          // The deal's Plot, or the resale group it will enter: Project was ignored.
          ...(filters.projectId
            ? { acquisition: { OR: [{ plot: { projectId: filters.projectId } }, { resaleGroupId: filters.projectId }] } }
            : {}),
        },
        include: { acquisition: { include: { plot: true } }, externalReference: true },
        orderBy: { paidOn: "desc" },
      });
      return rows.map((e) => ({
        dataset: "PAYMENT_GIVEN",
        // The ACQ number is off the screens (ID Guide §5): the type, the Plot and
        // the date say which deal.
        acquisitionType: e.acquisition.type,
        plotNumber: e.acquisition.plot?.plotNumber ?? e.acquisition.propertyNumber,
        givenPercent: e.percent.toFixed(2),
        paidOn: e.paidOn,
        reference: e.externalReference?.rawValue ?? null,
      }));
    }

    case "COMMISSION": {
      // PRD §21 — superseded records are excluded from every total. CP §73.1 —
      // Direct, Customer Loyalty and Buying Commission only, each with the
      // frozen rate and the Project settings version it came from.
      const rows = await db.commissionRecord.findMany({
        where: {
          isCurrent: true,
          beneficiaryPerson: NOT_MERGED_AWAY,
          // Project and dates were offered and ignored. Dated by when the
          // commission arose.
          ...(at ? { createdAt: at } : {}),
          ...(filters.projectId
            ? { OR: [{ booking: { projectId: filters.projectId } }, { acquisition: { plot: { projectId: filters.projectId } } }] }
            : {}),
        },
        include: {
          beneficiaryPerson: { include: { recoveries: { where: { status: "OUTSTANDING" }, select: { recoveryNo: true } } } },
          booking: { include: { project: true, plot: true, commissionVersion: { select: { version: true } } } },
        },
        orderBy: { createdAt: "desc" },
      });
      return rows.map((c) => ({
        beneficiary: c.beneficiaryPerson.fullName,
        beneficiaryRole: c.beneficiaryRole,
        route: ROUTE[c.beneficiaryRole] ?? c.beneficiaryRole,
        type: c.type,
        projectSettingsVersion: c.booking?.commissionVersion ? `V${c.booking.commissionVersion.version}` : null,
        // The engine writes the rate into the rule ("…/3%@25"), so it is private too.
        frozenRule: saleCommissionPrivate(c.type) ? null : c.ruleVersion,
        percent: saleCommissionPrivate(c.type) || c.percent === null ? null : c.percent.toFixed(2),
        milestonePercent: c.milestonePercent.toFixed(2),
        eligibility: c.eligibility,
        holdReason: c.holdReason,
        paymentState: c.payment,
        // CP §73.1 — the beneficiary's open Recovery, if any.
        recoveryOutstanding: c.beneficiaryPerson.recoveries.map((r) => r.recoveryNo).join(", ") || null,
        project: c.booking?.project.name ?? null,
        plotNumber: c.booking?.plot.plotNumber ?? null,
      }));
    }

    case "LOYALTY": {
      // CP §73.5; Removal Audit OL-54 — Customer-closing and repeat-purchase
      // Loyalty are reported apart, each counted on its own; neither is capped
      // (the closing cap was removed on 27 Oct 2026).
      const rows = await db.commissionRecord.findMany({
        where: { isCurrent: true, type: "LOYALTY", beneficiaryPerson: NOT_MERGED_AWAY, ...(at ? { createdAt: at } : {}) },
        include: {
          beneficiaryPerson: { include: { customerProfile: { select: { customerId: true } } } },
          booking: { include: { project: true, plot: true, commissionVersion: { select: { version: true } } } },
        },
        orderBy: { createdAt: "desc" },
      });
      const consumed = new Map<string, number>();
      const repeats = new Map<string, number>();
      for (const r of rows) {
        if (!r.qualifiedAt || r.payment === "CANCELLED" || r.booking?.status === "CANCELLED") continue;
        const counts = r.beneficiaryRole === "CLOSING_CUSTOMER" ? consumed : repeats;
        counts.set(r.beneficiaryPersonId, (counts.get(r.beneficiaryPersonId) ?? 0) + 1);
      }
      return rows
        .filter((r) => !filters.projectId || r.booking?.projectId === filters.projectId)
        .map((r) => ({
          customerId: r.beneficiaryPerson.customerProfile?.customerId ?? null,
          customer: r.beneficiaryPerson.fullName,
          route: ROUTE[r.beneficiaryRole] ?? r.beneficiaryRole,
          bookingNumber: r.booking?.bookingNumber ?? null,
          project: r.booking?.project.name ?? null,
          plotNumber: r.booking?.plot.plotNumber ?? null,
          projectSettingsVersion: r.booking?.commissionVersion ? `V${r.booking.commissionVersion.version}` : null,
          percent: saleCommissionPrivate(r.type) || r.percent === null ? null : r.percent.toFixed(2),
          qualified: r.qualifiedAt !== null,
          eligibility: r.eligibility,
          holdReason: r.holdReason,
          paymentState: r.payment,
          customerClosingEvents:
            r.beneficiaryRole === "CLOSING_CUSTOMER" ? (consumed.get(r.beneficiaryPersonId) ?? 0) : null,
          repeatPurchaseEvents:
            r.beneficiaryRole === "REPEAT_PURCHASE_CUSTOMER" ? (repeats.get(r.beneficiaryPersonId) ?? 0) : null,
        }));
    }

    case "ROYALTY": {
      // CP §73.4; UAT VIS-10; docss/11 — the relationship, its one opportunity
      // and the Royalty award it led to, in tokens. Non-cash: no rate, rupee or
      // amount column exists to show.
      const rows = await db.customerProfile.findMany({
        where: { royaltyLinkFirstBookingId: { not: null }, person: NOT_MERGED_AWAY },
        include: {
          person: { select: { fullName: true } },
          royaltyLinkedMember: { select: { memberId: true, person: { select: { fullName: true } } } },
          royaltyLinkFirstBooking: { select: { bookingNumber: true, projectId: true, project: { select: { name: true } } } },
          royaltyAwards: {
            include: { triggerBooking: { select: { bookingNumber: true } }, project: { select: { name: true } } },
            orderBy: { updatedAt: "desc" },
            take: 1,
          },
        },
        orderBy: { customerId: "asc" },
      });
      return rows
        .filter((c) => !filters.projectId || c.royaltyLinkFirstBooking?.projectId === filters.projectId)
        .map((c) => {
          const award = c.royaltyAwards[0];
          return {
            customerId: c.customerId,
            customer: c.person.fullName,
            royaltyLinkedMember: c.royaltyLinkedMember
              ? `${c.royaltyLinkedMember.memberId} · ${c.royaltyLinkedMember.person.fullName}`
              : null,
            sourceFirstBooking: c.royaltyLinkFirstBooking?.bookingNumber ?? null,
            project: c.royaltyLinkFirstBooking?.project.name ?? null,
            relationship: !c.royaltyLinkedMemberId ? "No Member" : c.royaltyLinkFinalAt ? "Final" : "Provisional",
            finalisedBy: c.royaltyLinkFinalRoute,
            opportunity: c.royaltyOpportunityConsumedAt ? "Consumed" : "Unused",
            triggerBooking: award?.triggerBooking.bookingNumber ?? null,
            awardProject: award?.project.name ?? null,
            awardTokens: award?.tokens ?? null,
            awardState: award?.state ?? null,
            holdReason: award?.holdReason ?? null,
            tokensUsed: award ? award.consumedAt !== null : null,
          };
        });
    }

    case "TRIP": {
      // CP §73.2; UAT VIS-08 — one row per bucket: frozen version, target and
      // composition, credit counts, expiry and reward. No rupee value.
      const buckets = await db.tripBucket.findMany({
        where: filters.projectId ? { projectId: filters.projectId } : {},
        include: {
          memberProfile: { select: { memberId: true, person: { select: { fullName: true } } } },
          settingsVersion: { select: { version: true, project: { select: { name: true } } } },
          reward: true,
        },
        orderBy: { openedAt: "desc" },
      });
      const credits = await db.tripCredit.findMany({
        where: { memberProfileId: { in: buckets.map((b) => b.memberProfileId) } },
        select: { memberProfileId: true, projectId: true, programmeCode: true, creditType: true, state: true, bucketId: true },
      });
      return buckets.map((b) => {
        const inBucket = credits.filter((c) => c.bucketId === b.id);
        const banked = credits.filter(
          (c) => c.memberProfileId === b.memberProfileId && c.projectId === b.projectId && c.programmeCode === b.programmeCode && !c.bucketId
        );
        return {
          memberId: b.memberProfile.memberId,
          member: b.memberProfile.person.fullName,
          project: b.settingsVersion.project.name,
          programme: `${b.programmeCode} · ${b.programmeVersionRef}`,
          projectSettingsVersion: `V${b.settingsVersion.version}`,
          bucketState: b.state,
          target: b.totalTarget,
          minOwn: b.minOwnCredits,
          maxReference: b.maxReferenceCredits,
          allocatedOwn: inBucket.filter((c) => c.creditType === "OWN_SALE").length,
          allocatedReference: inBucket.filter((c) => c.creditType === "REFERENCE").length,
          pendingOwn: b.state === "OPEN" ? banked.filter((c) => c.creditType === "OWN_SALE" && c.state === "PENDING").length : null,
          qualifiedOwn: b.state === "OPEN" ? banked.filter((c) => c.creditType === "OWN_SALE" && c.state === "QUALIFIED").length : null,
          qualifiedReference: b.state === "OPEN" ? banked.filter((c) => c.creditType === "REFERENCE" && c.state === "QUALIFIED").length : null,
          reward: b.reward?.state ?? null,
          holdReason: b.reward?.holdReason ?? null,
          earnedAt: b.reward?.earnedAt ?? null,
          travelledAt: b.reward?.travelledAt ?? null,
        };
      });
    }

    case "REFERENCE": {
      // CP §73.3; UAT VIS-09 — each directly introduced Member's one opportunity.
      const introduced = await db.memberProfile.findMany({
        where: { invitedByMemberId: { not: null }, person: NOT_MERGED_AWAY },
        include: {
          person: { select: { fullName: true } },
          invitedByMember: { select: { memberId: true, person: { select: { fullName: true } } } },
          referenceCreditsGiven: {
            where: { state: { not: "REVERSED" } },
            include: { sourceBooking: { select: { bookingNumber: true, projectId: true, project: { select: { name: true } } } } },
            take: 1,
          },
        },
        orderBy: { memberId: "asc" },
      });
      return introduced
        .filter((m) => !filters.projectId || m.referenceCreditsGiven[0]?.sourceBooking.projectId === filters.projectId)
        .map((m) => {
          const credit = m.referenceCreditsGiven[0];
          return {
            introducedMember: `${m.memberId} · ${m.person.fullName}`,
            inviter: `${m.invitedByMember!.memberId} · ${m.invitedByMember!.person.fullName}`,
            opportunity: m.referenceOpportunityConsumedAt ? "Consumed" : "Unused",
            winningBooking: credit?.sourceBooking.bookingNumber ?? null,
            project: credit?.sourceBooking.project.name ?? null,
            creditState: credit?.state ?? null,
            qualifiedAt: credit?.qualifiedAt ?? null,
          };
        });
    }

    case "INVENTORY": {
      const rows = await db.plot.findMany({
        where: filters.projectId ? { projectId: filters.projectId } : {},
        include: { project: true },
        orderBy: [{ projectId: "asc" }, { plotNumber: "asc" }],
      });
      return rows.map((p) => ({
        project: p.project.name,
        plotNumber: p.plotNumber,
        plotType: p.plotType,
        status: p.status,
        restriction: p.restriction,
        isResale: p.isResale,
        areaSqFt: p.areaSqFt.toFixed(3),
      }));
    }

    case "COMPLETIONS": {
      const rows = await db.bookingCompletion.findMany({
        where: {
          reopenedAt: null,
          ...(at ? { deliveredAt: at } : {}),
          ...(filters.projectId ? { booking: { projectId: filters.projectId } } : {}),
        },
        include: { booking: { include: { project: true, plot: true } } },
        orderBy: { deliveredAt: "desc" },
      });
      return rows.map((c) => ({
        bookingNumber: c.booking.bookingNumber ?? "Booking Request",
        project: c.booking.project.name,
        plotNumber: c.booking.plot.plotNumber,
        route: c.route,
        allotmentNumber: c.allotmentNumber,
        pattaStatus: c.pattaStatus,
        advocateName: c.advocateName,
        registryDate: c.registryDate,
        deliveredAt: c.deliveredAt,
        papersLegallyTransferred: c.papersLegallyTransferred,
      }));
    }
  }
}

/**
 * PRD §21 — an export is the masked report plus a log line holding report,
 * filters, timestamp, user and row count. The rows themselves are not retained;
 * the optional hash is what proves a later copy is the one that was exported.
 */
export async function exportReport(args: {
  actorRef: string;
  actorRole: string;
  report: ReportName;
  filters?: ReportFilters;
}): Promise<{ rows: Record<string, unknown>[]; exportId: string; rowCount: number }> {
  const given = args.filters ?? {};
  // Logged as applied: dates on a report that takes none were recorded as if used.
  const filters = REPORT_TAKES_DATES[args.report] ? given : { projectId: given.projectId };
  const rows = (await runReport(args.report, filters)).map(maskExportRow);
  const contentHash = createHash("sha256").update(JSON.stringify(rows)).digest("hex");

  const log = await db.exportLog.create({
    data: {
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      report: args.report,
      filters: filters as never,
      rowCount: rows.length,
      contentHash,
    },
  });

  return { rows, exportId: log.id, rowCount: rows.length };
}

/** PRD §21, prd-complete §14.2 — Activity History for one record. */
export async function activityHistory(entity: string, entityId: string) {
  if (!entity.trim() || !entityId.trim()) blocked("An entity and record are required.");
  return db.auditEvent.findMany({
    where: { entity, entityId },
    orderBy: { at: "desc" },
    take: 500,
  });
}

/* ------------------------------------------------------- business state */

/**
 * AC-07 — the Dashboard's business-state figures.
 *
 * Every number here is counted from the transaction-level records themselves,
 * in one pass, rather than from a separate rollup table. That is the point of
 * the requirement: a dashboard total that disagreed with the records behind it
 * would be a second source of truth, and the first thing anyone would find is
 * that the two do not match.
 *
 * Nothing is snapshotted and nothing is cached — the page recomputes on every
 * load, exactly as the other reports do (PRD §21).
 */
export type BusinessState = {
  /** AC-01 — split by the classification frozen at approval, never by who the buyer is today. */
  business: { customer: number; member: number; unclassified: number };
  transactions: { active: number; unwound: number; cancelled: number; completed: number };
  buying: { records: number; totalPercent: string; overCapExceptions: number };
  paidEarly: { approvedAwaitingPayment: number; notReadyUnapproved: number; processed: number };
  recoveries: { refundPending: number; cancellationsDecided: number };
  conversions: { customersActivatedAsMembers: number };
  audit: { reversals: number; supersededRecords: number };
  /** Test plan §18 — the volumes every other figure has to reconcile against. */
  volumes: {
    enquiries: number;
    holds: number;
    approvedBookings: number;
    paymentsReceived: number;
  };
};

export async function businessState(): Promise<BusinessState> {
  const approved = { bookingNumber: { not: null } } as const;

  // Kept out of the count waves below: it returns rows rather than a number,
  // and the percentages are needed for both the total and the cap exceptions.
  const buyingRecords = await db.commissionRecord.findMany({
    where: { type: "BUYING", isCurrent: true },
    select: { percent: true },
  });

  const [
    customerBusiness,
    memberBusiness,
    unclassified,
    activeTx,
    unwoundTx,
    cancelledTx,
    completedTx,
    paidEarlyApproved,
    paidEarlyUnapproved,
    paidEarlyProcessed,
    refundPending,
    cancellationsDecided,
    conversions,
    supersededRecords,
    reversals,
    enquiries,
    holds,
    paymentsReceived,
  ] = await inWaves([
    () => db.booking.count({ where: { ...approved, originalClassification: "CUSTOMER" } }),
    () => db.booking.count({ where: { ...approved, originalClassification: "MEMBER" } }),
    () => db.booking.count({ where: { ...approved, originalClassification: null } }),
    () => db.booking.count({ where: { ...approved, status: { in: ["BOOKED", "PAYMENT_COMPLETED"] } } }),
    () => db.booking.count({ where: { status: "BUYBACK_COMPLETED" } }),
    () => db.booking.count({ where: { status: { in: ["CANCELLED", "REFUND_PENDING"] } } }),
    () => db.booking.count({ where: { status: "DELIVERED" } }),
    () => db.commissionRecord.count({
      where: { isCurrent: true, payment: "NOT_PAID", earlyApprovedAt: { not: null } },
    }),
    // Unpaid, not yet Ready and carrying no MD approval — the records for which
    // Paid Early is the only route, and which cannot move until MD approves.
    () => db.commissionRecord.count({
      where: {
        isCurrent: true,
        payment: "NOT_PAID",
        earlyApprovedAt: null,
        eligibility: { in: ["ON_HOLD", "MILESTONE_PENDING"] },
      },
    }),
    () => db.commissionRecord.count({ where: { payment: "PAID_EARLY" } }),
    () => db.booking.count({ where: { activeProcess: "REFUND_PENDING" } }),
    () => db.cancellationRequest.count({ where: { status: { not: "PENDING" } } }),
    // AC-01 — a Customer who later activated as a Member, evidenced by the
    // Customer Bookings that stayed Customer business through the activation.
    () => db.booking.count({
      where: {
        ...approved,
        originalClassification: "CUSTOMER",
        primaryPerson: { memberProfile: { activationDate: { not: null } } },
      },
    }),
    () => db.commissionRecord.count({ where: { isCurrent: false } }),
    () => db.commissionEvent.count({
      where: {
        action: {
          in: [
            "BOOKING_CANCELLED",
            "MILESTONE_LOST",
            "LIMIT_REACHED",
            "SUPERSEDED",
          ],
        },
      },
    }),
    () => db.enquiry.count(),
    () => db.hold.count(),
    () => db.paymentReceivedEntry.count({ where: { status: "CONFIRMED" } }),
  ]);

  const totalBuying = buyingRecords.reduce((sum, r) => (r.percent ? sum.add(r.percent) : sum), new Prisma.Decimal(0));
  // AC-04 — the cap is enforced on entry, so a row above it can only be legacy
  // data. It is surfaced rather than hidden: an exception that nobody can see
  // is an exception nobody corrects.
  const overCap = buyingRecords.filter((r) => r.percent?.gt(BUYING_CAP_PERCENT)).length;

  return {
    business: { customer: customerBusiness, member: memberBusiness, unclassified },
    transactions: {
      active: activeTx,
      unwound: unwoundTx,
      cancelled: cancelledTx,
      completed: completedTx,
    },
    buying: {
      records: buyingRecords.length,
      totalPercent: totalBuying.toFixed(2),
      overCapExceptions: overCap,
    },
    paidEarly: {
      approvedAwaitingPayment: paidEarlyApproved,
      notReadyUnapproved: paidEarlyUnapproved,
      processed: paidEarlyProcessed,
    },
    recoveries: { refundPending, cancellationsDecided },
    conversions: { customersActivatedAsMembers: conversions },
    audit: { reversals, supersededRecords },
    volumes: {
      enquiries,
      holds,
      approvedBookings: customerBusiness + memberBusiness + unclassified,
      paymentsReceived,
    },
  };
}
