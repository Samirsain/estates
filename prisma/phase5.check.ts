// Phase 5 service checks — delivery-phases.md Phase 5 "Tests", end to end against the
// real database and the real commands.
// Run: npm run phase5:check   (requires a seeded database)
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { assertCheckDatabase } from "./check-guard.ts";

assertCheckDatabase();
import { purgeCheckData } from "./check-cleanup.ts";
import {
  cancelBooking,
  decideBookingRequest,
  submitBookingRequest,
} from "@/lib/services/booking-service";
import { decideCancellation } from "@/lib/services/cancellation-service";
import { decideChangePlot, submitChangePlot } from "@/lib/services/change-plot-service";
import { confirmPaymentReceived } from "@/lib/services/payment-service";
import { createEnquiry } from "@/lib/services/enquiry-service";
import { encryptSensitive } from "@/lib/security/identity";

const db = new PrismaClient();
const TAG = "ZZ-P5";
const CRM = `${TAG}-CRM`;
const ACC = `${TAG}-ACC`;

let seq = 0;
const key = () => `${TAG}-${Date.now()}-${seq++}`;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000);
const today = new Date();

async function expectBlocked(pattern: RegExp, fn: () => Promise<unknown>) {
  await assert.rejects(fn, pattern);
}

/** Idempotent, so a crashed run never blocks the next one. */
async function cleanup() {
  await purgeCheckData(db, TAG);
}

async function makePlot(projectId: string, suffix: string, restriction?: "NOT_FOR_SALE") {
  return db.plot.create({
    data: {
      projectId,
      plotType: "INFORMAL_SECTOR",
      plotNumber: `${TAG}-${suffix}`,
      areaSqFt: "1350",
      areaSqYd: "150",
      areaSqM: "125.419",
      status: "AVAILABLE",
      restriction: restriction ?? "NONE",
      restrictionReason: restriction ? "Owner instruction" : null,
    },
  });
}

const SCHEDULE = [
  { seq: 1, percent: "40", dueDate: today },
  { seq: 2, percent: "60", dueDate: day(30) },
];

async function bookAndApprove(plotId: string, buyerPersonId: string, enquiryId?: string) {
  const submitted = await submitBookingRequest({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    plotId,
    enquiryId: enquiryId ?? null,
    parties: [{ personId: buyerPersonId, role: "PRIMARY" }],
    soldByType: "THREE_PERCENT_CLUB",
    bookingDate: today,
    schedule: SCHEDULE,
  });
  await decideBookingRequest({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: submitted.bookingId,
    approve: true,
    note: "Verified.",
  });
  return submitted.bookingId;
}

async function main() {
  await cleanup();

  const project = await db.project.findFirstOrThrow({
    where: { plcRuleVersions: { some: { status: "PUBLISHED" } } },
  });
  const otherProject = await db.project.create({
    data: {
      projectCode: `${TAG}-P2`,
      name: `${TAG} Other Project`,
      type: "RESIDENTIAL",
      status: "ACTIVE",
    },
  });

  const buyer = await db.person.create({
    data: {
      fullName: `${TAG} Buyer`,
      primaryMobile: "9500000001",
      aadhaarCipher: encryptSensitive("250000000101"),
      aadhaarLastFour: "0101",
      aadhaarStatus: "AVAILABLE",
    },
  });

  /* ========================== cancellation: rejection restores exactly ==== */

  const plotA = await makePlot(project.id, "A");
  const enquiry = await createEnquiry({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    personId: buyer.id,
    projectId: project.id,
    plotId: plotA.id,
    source: "DIRECT",
    assignedStaffId: (await db.staffAccount.findFirstOrThrow({ where: { role: "CRM" } })).id,
    assigneeRole: "CRM",
    nextFollowUpAt: day(1),
  });
  // DESIGN §8.2 — New Enquiry may name someone who is not in the system yet,
  // so the form's name/mobile/city reach createEnquiry instead of a personId.
  const walkIn = await createEnquiry({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    newPerson: { fullName: `${TAG} Walk-in`, mobile: "9500000009", city: "Indore" },
    projectId: otherProject.id,
    // An Enquiry may be for something inventory does not hold yet.
    plotRequirement: "40 × 60 corner, west facing",
    source: "DIRECT",
    assignedStaffId: (await db.staffAccount.findFirstOrThrow({ where: { role: "CRM" } })).id,
    assigneeRole: "CRM",
    nextFollowUpAt: day(1),
  });
  const walkInRow = await db.enquiry.findUniqueOrThrow({
    where: { id: walkIn.enquiryId },
    include: { person: true },
  });
  assert.equal(walkInRow.person.fullName, `${TAG} Walk-in`);
  assert.equal(walkInRow.person.primaryMobile, "9500000009");
  assert.equal(walkInRow.person.city, "Indore");
  assert.equal(walkInRow.plotId, null);
  assert.equal(walkInRow.plotRequirement, "40 × 60 corner, west facing");

  const bookingA = await bookAndApprove(plotA.id, buyer.id, enquiry.enquiryId);
  await confirmPaymentReceived({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingA,
    percent: "40",
    paidOn: today,
    reference: `${TAG} UTR A1`,
  });

  assert.equal(
    (await db.enquiry.findUniqueOrThrow({ where: { id: enquiry.enquiryId } })).status,
    "BOOKED"
  );

  await cancelBooking({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    bookingId: bookingA,
    reason: "Loan Denied",
  });

  let state = await db.booking.findUniqueOrThrow({ where: { id: bookingA } });
  assert.equal(state.status, "REFUND_PENDING");
  assert.equal(state.activeProcess, "REFUND_PENDING");
  assert.equal((await db.plot.findUniqueOrThrow({ where: { id: plotA.id } })).status, "REFUND_PENDING");
  assert.equal(
    await db.task.count({ where: { recordId: bookingA, purpose: "PAYMENT_FOLLOW_UP", status: "PENDING" } }),
    0,
    "payment follow-up pauses while Refund Pending"
  );

  // PRD §3.3 — the account that raised it may not decide it.
  await expectBlocked(/different staff account/, () =>
    decideCancellation({
      idempotencyKey: key(),
      actorRef: CRM,
      actorRole: "CRM",
      bookingId: bookingA,
      approve: true,
      note: "self approve",
    })
  );

  // prd-complete §15.4 — No Payment Received cannot be used when payment exists.
  await expectBlocked(/No Payment Received cannot be used/, () =>
    decideCancellation({
      idempotencyKey: key(),
      actorRef: ACC,
      actorRole: "ACCOUNTS",
      bookingId: bookingA,
      approve: true,
      note: "wrong path",
      noPaymentReceived: true,
    })
  );

  // Rejection restores the exact previous state.
  await decideCancellation({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingA,
    approve: false,
    note: "Buyer reconsidered.",
  });

  state = await db.booking.findUniqueOrThrow({ where: { id: bookingA } });
  assert.equal(state.status, "BOOKED", "the Booking returns to its exact previous status");
  assert.equal(state.activeProcess, "NONE");
  assert.equal(state.closeReason, null);
  assert.equal(state.paymentReceivedPercent.toFixed(0), "40", "payment is untouched");
  assert.equal((await db.plot.findUniqueOrThrow({ where: { id: plotA.id } })).status, "BOOKED");
  assert.ok(
    await db.task.findFirst({
      where: { recordId: bookingA, purpose: "PAYMENT_FOLLOW_UP", status: "PENDING" },
    }),
    "the rolling follow-up resumes"
  );

  /* ========================== cancellation: approval returns the Plot ===== */

  await cancelBooking({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    bookingId: bookingA,
    reason: "Loan Denied",
  });
  await decideCancellation({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingA,
    approve: true,
    note: "Refund processed outside the CRM.",
    reference: `${TAG} REFUND 1`,
    actionDate: today,
  });

  state = await db.booking.findUniqueOrThrow({ where: { id: bookingA } });
  assert.equal(state.status, "CANCELLED");
  const cancelledPlot = await db.plot.findUniqueOrThrow({ where: { id: plotA.id } });
  assert.equal(cancelledPlot.status, "AVAILABLE");
  assert.equal(cancelledPlot.isResale, false, "Booking cancellation adds no RESALE tag (PRD §15)");
  assert.equal(
    (await db.enquiry.findUniqueOrThrow({ where: { id: enquiry.enquiryId } })).status,
    "ACTIVE",
    "the Enquiry never stays Booked once its only Booking is cancelled (PRD §7.2)"
  );
  const refundRef = await db.externalReference.findFirstOrThrow({
    where: { purpose: "REFUND", actorRef: ACC },
  });
  assert.equal(refundRef.status, "ACTIVE");

  // A restricted Plot still comes back Not Available (PRD §15).
  const plotR = await makePlot(project.id, "R");
  const bookingR = await bookAndApprove(plotR.id, buyer.id);
  await db.plot.update({
    where: { id: plotR.id },
    data: { restriction: "PLEDGE", restrictionReason: "Bank pledge" },
  });
  await cancelBooking({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    bookingId: bookingR,
    reason: "Other",
    remark: "Restriction applied after the Booking.",
  });
  await decideCancellation({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingR,
    approve: true,
    note: "No payment was ever received.",
    noPaymentReceived: true,
  });
  assert.equal(
    (await db.plot.findUniqueOrThrow({ where: { id: plotR.id } })).status,
    "NOT_AVAILABLE",
    "an active restriction keeps a returning Plot Not Available"
  );

  /* ================================================== Change Plot ======== */

  const plotB = await makePlot(project.id, "B");
  const plotC = await makePlot(project.id, "C");
  const plotOther = await makePlot(otherProject.id, "X");
  const bookingB = await bookAndApprove(plotB.id, buyer.id);
  await confirmPaymentReceived({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingB,
    percent: "40",
    paidOn: today,
    reference: `${TAG} UTR B1`,
  });

  // PRD §5.3 — same Project only.
  await expectBlocked(/same Project only/, () =>
    submitChangePlot({
      idempotencyKey: key(),
      actorRef: CRM,
      actorRole: "CRM",
      bookingId: bookingB,
      toPlotId: plotOther.id,
      remark: "Cross-project move.",
    })
  );
  await expectBlocked(/compulsory remark/, () =>
    submitChangePlot({
      idempotencyKey: key(),
      actorRef: CRM,
      actorRole: "CRM",
      bookingId: bookingB,
      toPlotId: plotC.id,
      remark: "   ",
    })
  );

  await submitChangePlot({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    bookingId: bookingB,
    toPlotId: plotC.id,
    remark: "Buyer prefers the corner plot.",
  });

  const pendingChange = await db.changePlotRequest.findFirstOrThrow({
    where: { bookingId: bookingB, status: "PENDING" },
  });
  assert.ok(pendingChange.replacementPlcSnapshotId, "the replacement PLC is frozen at submission");
  assert.equal(
    (await db.booking.findUniqueOrThrow({ where: { id: bookingB } })).activeProcess,
    "CHANGE_PLOT_PENDING"
  );
  assert.equal(
    (await db.plot.findUniqueOrThrow({ where: { id: plotC.id } })).status,
    "WAITING_FOR_BOOKING_APPROVAL",
    "the replacement is transactionally blocked while under review"
  );
  assert.equal(
    (await db.plot.findUniqueOrThrow({ where: { id: plotB.id } })).status,
    "BOOKED",
    "the old Plot stays allocated"
  );

  // Only one major process at a time (ARCHITECTURE §6.3).
  await expectBlocked(/already under Change Plot Pending/, () =>
    cancelBooking({
      idempotencyKey: key(),
      actorRef: CRM,
      actorRole: "CRM",
      bookingId: bookingB,
      reason: "Loan Denied",
    })
  );

  // Rejection restores both Plots and keeps the temporary PLC snapshot in History.
  const rejectedSnapshotId = pendingChange.replacementPlcSnapshotId!;
  await decideChangePlot({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingB,
    approve: false,
    note: "Replacement not verified.",
  });

  assert.equal((await db.plot.findUniqueOrThrow({ where: { id: plotC.id } })).status, "AVAILABLE");
  assert.equal((await db.plot.findUniqueOrThrow({ where: { id: plotB.id } })).status, "BOOKED");
  assert.equal(
    (await db.booking.findUniqueOrThrow({ where: { id: bookingB } })).activeProcess,
    "NONE"
  );
  const rejectedSnapshot = await db.plcSnapshot.findUniqueOrThrow({
    where: { id: rejectedSnapshotId },
  });
  assert.equal(
    rejectedSnapshot.isCurrent,
    false,
    "the rejected replacement PLC snapshot leaves current use (PLC §10.3)"
  );
  assert.equal(
    (await db.changePlotRequest.findUniqueOrThrow({ where: { id: pendingChange.id } }))
      .replacementPlcSnapshotId,
    rejectedSnapshotId,
    "the rejected request stays linked to its temporary snapshot (PLC §10.3)"
  );

  // Approval: same Booking Number, Accounts records the applicable percentage.
  const beforeMove = await db.booking.findUniqueOrThrow({ where: { id: bookingB } });
  const beforeNumber = beforeMove.bookingNumber;
  await submitChangePlot({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    bookingId: bookingB,
    toPlotId: plotC.id,
    remark: "Buyer prefers the corner plot.",
  });
  await expectBlocked(/must record the Payment Received percentage/, () =>
    decideChangePlot({
      idempotencyKey: key(),
      actorRef: ACC,
      actorRole: "ACCOUNTS",
      bookingId: bookingB,
      approve: true,
      note: "Missing the percentage.",
    })
  );

  await decideChangePlot({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingB,
    approve: true,
    note: "Verified against the agreement.",
    appliedPercent: "35",
    schedule: [
      { seq: 1, percent: "35", dueDate: today },
      { seq: 2, percent: "65", dueDate: day(45) },
    ],
  });

  const moved = await db.booking.findUniqueOrThrow({ where: { id: bookingB } });
  assert.equal(moved.plotId, plotC.id, "the Booking moved to the replacement Plot");
  assert.equal(moved.bookingNumber, beforeNumber, "the same Booking Number continues (PRD §5.3)");
  // v2.1 §74 — the same Booking keeps its frozen commission version.
  assert.ok(beforeMove.commissionVersionId, "the Booking froze a commission version");
  assert.equal(moved.commissionVersionId, beforeMove.commissionVersionId, "Change Plot keeps the frozen version");
  assert.equal(moved.primaryPersonId, buyer.id, "the same Primary Customer continues");
  assert.equal(moved.paymentReceivedPercent.toFixed(0), "35", "Accounts recorded the applicable %");
  assert.equal(moved.activeProcess, "NONE");
  assert.equal(moved.status, "BOOKED");

  const oldPlot = await db.plot.findUniqueOrThrow({ where: { id: plotB.id } });
  assert.equal(oldPlot.status, "AVAILABLE");
  assert.equal(oldPlot.isResale, false, "Change Plot adds no RESALE tag (PRD §5.3)");
  assert.equal((await db.plot.findUniqueOrThrow({ where: { id: plotC.id } })).status, "BOOKED");

  const live = await db.paymentScheduleVersion.findFirstOrThrow({
    where: { bookingId: bookingB, status: "ACTIVE" },
    include: { instalments: { orderBy: { seq: "asc" } } },
  });
  assert.equal(live.instalments[0].receivedPercent.toFixed(0), "35", "the verified % is allocated");
  assert.equal(live.instalments[1].receivedPercent.toFixed(0), "0");

  // PRD §5.3 — existing Payment Reference Numbers remain linked to the Booking.
  assert.equal(
    await db.paymentReceivedEntry.count({ where: { bookingId: bookingB, status: "CONFIRMED" } }),
    1,
    "the original payment entry and its reference stay with the same Booking"
  );

  /* ===== Test plan §16.5 / §19 — Change Plot must not double-count commission =
     phase5's own bookAndApprove closes through 3% Club, which earns nothing at
     all, so the existing Change Plot coverage above could never have caught a
     duplicated commission. This closes it with a Member-closed sale that really
     does carry one. */

  const closer = await db.person.create({
    data: {
      fullName: `${TAG} Closer`,
      primaryMobile: "9500000090",
      aadhaarCipher: encryptSensitive("250000000190"),
      aadhaarLastFour: "0190",
      aadhaarStatus: "AVAILABLE",
    },
  });
  await db.memberProfile.create({
    data: {
      memberId: `${TAG}-M1`,
      personId: closer.id,
      activationDate: day(-300),
      reraStatus: "NOT_APPLICABLE",
      reraNotApplicableReason: "Individual referrer",
    },
  });

  const buyerD = await db.person.create({
    data: {
      fullName: `${TAG} Buyer D`,
      primaryMobile: "9500000091",
      aadhaarCipher: encryptSensitive("250000000191"),
      aadhaarLastFour: "0191",
      aadhaarStatus: "AVAILABLE",
    },
  });

  const plotD = await makePlot(project.id, "D");
  const plotE = await makePlot(project.id, "E");

  const submittedD = await submitBookingRequest({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    plotId: plotD.id,
    parties: [{ personId: buyerD.id, role: "PRIMARY" }],
    soldByType: "MEMBER",
    soldByPersonId: closer.id,
    bookingDate: today,
    schedule: SCHEDULE,
  });
  const bookingD = submittedD.bookingId;
  await decideBookingRequest({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingD,
    approve: true,
    note: "Verified.",
  });
  await confirmPaymentReceived({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingD,
    percent: "40",
    paidOn: today,
    reference: `${TAG} UTR D1`,
  });

  const commissionBefore = await db.commissionRecord.findMany({
    where: { bookingId: bookingD, isCurrent: true },
  });
  assert.equal(commissionBefore.length, 1, "a Member close earns one Direct component");
  assert.equal(commissionBefore[0].type, "DIRECT");
  assert.equal(commissionBefore[0].percent!.toFixed(2), "3.00");

  await submitChangePlot({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    bookingId: bookingD,
    toPlotId: plotE.id,
    remark: "Buyer moved to the wider frontage.",
  });
  await decideChangePlot({
    idempotencyKey: key(),
    actorRef: ACC,
    actorRole: "ACCOUNTS",
    bookingId: bookingD,
    approve: true,
    note: "Verified against the agreement.",
    appliedPercent: "40",
    schedule: [
      { seq: 1, percent: "40", dueDate: today },
      { seq: 2, percent: "60", dueDate: day(45) },
    ],
  });

  const commissionAfter = await db.commissionRecord.findMany({
    where: { bookingId: bookingD, isCurrent: true },
  });
  assert.equal(commissionAfter.length, 1, "Change Plot creates no second commission record");
  assert.equal(
    commissionAfter[0].id,
    commissionBefore[0].id,
    "the same record continues — an unchanged combination is not regenerated"
  );
  assert.equal(commissionAfter[0].percent!.toFixed(2), "3.00", "and the percentage did not double");
  assert.equal(
    await db.commissionRecord.count({ where: { bookingId: bookingD } }),
    1,
    "nothing was superseded either, so History shows one record and not two"
  );

  // The Booking moved Plot; the commission still belongs to the same Booking
  // and the same beneficiary (PRD §5.3 — one Booking Number continues).
  assert.equal(
    (await db.booking.findUniqueOrThrow({ where: { id: bookingD } })).plotId,
    plotE.id
  );
  assert.equal(commissionAfter[0].beneficiaryPersonId, closer.id, "and to the same closer");

  // AC-01 — the classification frozen at approval survives the regeneration a
  // Change Plot triggers.
  assert.equal(
    (await db.booking.findUniqueOrThrow({ where: { id: bookingD } })).originalClassification,
    "CUSTOMER",
    "Change Plot does not reclassify an approved Booking"
  );

  await cleanup();
  console.log("phase5.check.ts OK");
}

main()
  .then(() => db.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await cleanup().catch((purgeError) => {
      // A swallowed purge failure is why a later check script fails on data
      // this one left behind. Say so here, where it happened.
      console.error("Cleanup failed — tagged rows may remain:", purgeError);
    });
    await db.$disconnect();
    process.exit(1);
  });
