// Confidential payment trial — fictional demo data, LOCAL DATABASE ONLY (revised brief §10).
//
// Project A / Plot 108: four instalments of 25%, verified 10% + 15% + 12% =
// 37%. Plot 109: a custom
// 10/30/30/30 plan with 20% verified, for switching Bookings in the
// calculator. Plots 110–113 are the audit samples; 114 → 115 is a Change Plot
// that leaves a carried opening balance. Everything goes through the CRM's own services, as the screens
// do; no rupee figure exists anywhere in it. People are invented (mobiles 91…).
//
// Run (against the local trial database only): npm run trial:seed

import { PrismaClient } from "@prisma/client";
import { assertCheckDatabase } from "./check-guard.ts";
import { ensureActiveCommissionVersion } from "./seed-commission.ts";
import { decideBookingRequest, submitBookingRequest } from "@/lib/services/booking-service";
import { decideChangePlot, submitChangePlot } from "@/lib/services/change-plot-service";
import { confirmPaymentReceived } from "@/lib/services/payment-service";
import { runPaymentReceivedReminder } from "@/lib/jobs";
import { enterBankDetails } from "@/lib/services/bank-service";
import { activateMember, updateMemberRera } from "@/lib/services/network-service";
import { verifyAadhaar } from "@/lib/services/customer-closer-service";
import { recordAadhaar } from "@/lib/services/completion-service";

assertCheckDatabase();
if (process.env.PERCENTAGE_PAYMENT_TRIAL_ENABLED !== "true") throw new Error("Set PERCENTAGE_PAYMENT_TRIAL_ENABLED=true: this seed is for the local trial only.");
const target = new URL(process.env.DATABASE_URL ?? "");
if (!["127.0.0.1", "localhost"].includes(target.hostname) || target.port !== "5433" || target.pathname !== "/threepct_payment_trial") {
  throw new Error("The fictional fixtures belong to the local threepct_payment_trial database only.");
}

const db = new PrismaClient();
const MD = "MD";
const CRM = "CRM-RAHUL";
const ist = (day: string) => new Date(`${day}T00:00:00+05:30`);
let n = 0;
const key = () => `PAYMENT-TRIAL-${Date.now()}-${n++}`;

const plotOf = (projectId: string, plotNumber: string) =>
  db.plot.create({
    data: {
      projectId,
      plotType: "RESIDENTIAL",
      plotNumber,
      widthFt: "30",
      lengthFt: "45",
      areaSqFt: "1350",
      areaSqYd: "150",
      areaSqM: "125.419",
      status: "AVAILABLE",
      restriction: "NONE",
    },
  });

async function book(args: {
  projectId: string;
  plot: string;
  buyer: { fullName: string; mobile: string };
  /** The seller: a Member, or a Customer closing for another buyer (`soldByType: "CUSTOMER"`). */
  memberPersonId: string;
  soldByType?: "MEMBER" | "CUSTOMER";
  schedule: { percent: string; due: string }[];
  payments: { percent: string; on: string; ref: string }[];
}) {
  const plot = await plotOf(args.projectId, args.plot);
  const submitted = await submitBookingRequest({
    idempotencyKey: key(),
    actorRef: CRM,
    actorRole: "CRM",
    plotId: plot.id,
    parties: [{ personId: "", role: "PRIMARY", fullName: args.buyer.fullName, mobile: args.buyer.mobile }],
    soldByType: args.soldByType ?? "MEMBER",
    soldByPersonId: args.memberPersonId,
    bookingDate: ist("2026-08-15"),
    bookingDateReason: "Trial fixture: booked in August",
    schedule: args.schedule.map((s, i) => ({ seq: i + 1, percent: s.percent, dueDate: ist(s.due) })),
  });
  const decided = await decideBookingRequest({
    idempotencyKey: key(),
    actorRef: MD,
    actorRole: "MD",
    bookingId: submitted.bookingId,
    approve: true,
    note: "Trial fixture approved",
  });
  for (const p of args.payments) {
    await confirmPaymentReceived({
      idempotencyKey: key(),
      actorRef: MD,
      actorRole: "MD",
      bookingId: submitted.bookingId,
      percent: p.percent,
      paidOn: ist(p.on),
      reference: p.ref,
    });
  }
  return { bookingId: submitted.bookingId, bookingNumber: decided.bookingNumber };
}

const quarterly = (dues: string[]) => dues.map((due) => ({ percent: "25", due }));

/** Project A and its first six sample bookings (BKG0001–0006 on a fresh trial database). */
async function seedProjectA(memberPersonId: string) {

  const project = await db.project.create({
    data: { projectCode: "PROJA", name: "Project A", developer: "Trial Developer (fictional)", location: "Jaipur", type: "RESIDENTIAL", status: "ACTIVE" },
  });
  await ensureActiveCommissionVersion(db, project.id, MD);

  const a = await book({
    projectId: project.id,
    plot: "108",
    buyer: { fullName: "Aarav Trial Customer", mobile: "9100000108" },
    memberPersonId,
    schedule: [
      { percent: "25", due: "2026-09-01" },
      { percent: "25", due: "2026-10-01" },
      { percent: "25", due: "2026-12-01" },
      { percent: "25", due: "2027-01-01" },
    ],
    payments: [
      { percent: "10", on: "2026-08-20", ref: "TRIAL-UTR-108-01" },
      { percent: "15", on: "2026-09-10", ref: "TRIAL-UTR-108-02" },
      { percent: "12", on: "2026-10-05", ref: "TRIAL-UTR-108-03" },
    ],
  });
  const b = await book({
    projectId: project.id,
    plot: "109",
    buyer: { fullName: "Diya Trial Customer", mobile: "9100000109" },
    memberPersonId,
    schedule: [
      { percent: "10", due: "2026-08-15" },
      { percent: "30", due: "2026-11-15" },
      { percent: "30", due: "2027-02-15" },
      { percent: "30", due: "2027-05-15" },
    ],
    payments: [
      { percent: "10", on: "2026-08-15", ref: "TRIAL-UTR-109-01" },
      { percent: "10", on: "2026-11-10", ref: "TRIAL-UTR-109-02" },
    ],
  });

  // Audit sample bookings (checklist): an advance payment, a fully paid one, a
  // single 30% entry MD can correct, and an unpaid one.
  const c = await book({
    projectId: project.id,
    plot: "110",
    buyer: { fullName: "Kabir Trial Customer", mobile: "9100000110" },
    memberPersonId,
    schedule: quarterly(["2026-12-10", "2027-01-10", "2027-02-10", "2027-03-10"]),
    payments: [{ percent: "60", on: "2026-11-20", ref: "TRIAL-UTR-110-01" }],
  });
  const d = await book({
    projectId: project.id,
    plot: "111",
    buyer: { fullName: "Meera Trial Customer", mobile: "9100000111" },
    memberPersonId,
    schedule: quarterly(["2026-08-20", "2026-09-20", "2026-10-20", "2026-11-20"]),
    payments: [
      { percent: "50", on: "2026-08-20", ref: "TRIAL-UTR-111-01" },
      { percent: "50", on: "2026-11-20", ref: "TRIAL-UTR-111-02" },
    ],
  });
  const e = await book({
    projectId: project.id,
    plot: "112",
    buyer: { fullName: "Rohan Trial Customer", mobile: "9100000112" },
    memberPersonId,
    schedule: quarterly(["2026-09-01", "2026-12-01", "2027-03-01", "2027-06-01"]),
    payments: [{ percent: "30", on: "2026-09-01", ref: "TRIAL-UTR-112-01" }],
  });
  const f = await book({
    projectId: project.id,
    plot: "113",
    buyer: { fullName: "Sara Trial Customer", mobile: "9100000113" },
    memberPersonId,
    schedule: quarterly(["2026-11-25", "2027-02-25", "2027-05-25", "2027-08-25"]),
    payments: [],
  });
  console.log(
    `Project A seeded: 108 → ${a.bookingNumber} (37%); 109 → ${b.bookingNumber} (20%); ` +
      `110 → ${c.bookingNumber} (60% advance); 111 → ${d.bookingNumber} (100%); 112 → ${e.bookingNumber} (30%, one entry); ` +
      `113 → ${f.bookingNumber} (0%).`
  );
  return project;
}

async function main() {
  const member = await db.memberProfile.findUniqueOrThrow({ where: { memberId: "MM0217" } });
  const memberPersonId = member.personId;
  const project = (await db.project.findUnique({ where: { projectCode: "PROJA" } })) ?? (await seedProjectA(memberPersonId));

  if (!(await db.plot.findFirst({ where: { projectId: project.id, plotNumber: "114" } }))) {
    // Owner review point 6 — an opening balance with no separate entries behind
    // it, made the way the CRM makes one: 30% paid on Plot 114, then Change Plot
    // to the bigger Plot 115, where Accounts applies 27.5% (same money, higher
    // price). No payment entry is invented for the 27.5%.
    const g = await book({
      projectId: project.id,
      plot: "114",
      buyer: { fullName: "Vivaan Trial Customer", mobile: "9100000114" },
      memberPersonId: member.personId,
      schedule: quarterly(["2026-08-25", "2026-10-25", "2027-01-25", "2027-04-25"]),
      payments: [
        { percent: "20", on: "2026-08-25", ref: "TRIAL-UTR-114-01" },
        { percent: "10", on: "2026-10-20", ref: "TRIAL-UTR-114-02" },
      ],
    });
    const corner = await plotOf(project.id, "115");
    await submitChangePlot({
      idempotencyKey: key(),
      actorRef: CRM,
      actorRole: "CRM",
      bookingId: g.bookingId,
      toPlotId: corner.id,
      remark: "Customer moved to the corner plot 115",
    });
    await decideChangePlot({
      idempotencyKey: key(),
      actorRef: "ACCOUNTS-NEHA",
      actorRole: "ACCOUNTS",
      bookingId: g.bookingId,
      approve: true,
      note: "Paid money checked in the accounts: 27.5% of the new plot's price",
      appliedPercent: "27.5",
      schedule: [
        { seq: 1, percent: "30", dueDate: ist("2026-10-25") },
        { seq: 2, percent: "35", dueDate: ist("2027-01-25") },
        { seq: 3, percent: "35", dueDate: ist("2027-04-25") },
      ],
    });
    console.log(`114 → 115 → ${g.bookingNumber} (27.5% carried at Change Plot, 2.5% late).`);
  }

  if (!(await db.plot.findFirst({ where: { projectId: project.id, plotNumber: "116" } }))) {
    // Plots whose total the MD has not entered yet: the worksheet asks for the
    // plot total once ("Plot total (one time)") before the first receipt.
    const h = await book({
      projectId: project.id,
      plot: "116",
      buyer: { fullName: "Ishaan Trial Customer", mobile: "9100000116" },
      memberPersonId,
      schedule: quarterly(["2026-12-15", "2027-03-15", "2027-06-15", "2027-09-15"]),
      payments: [],
    });
    const i = await book({
      projectId: project.id,
      plot: "117",
      buyer: { fullName: "Anaya Trial Customer", mobile: "9100000117" },
      memberPersonId,
      schedule: quarterly(["2026-09-05", "2026-12-05", "2027-03-05", "2027-06-05"]),
      payments: [{ percent: "25", on: "2026-09-05", ref: "TRIAL-UTR-117-01" }],
    });
    console.log(`116 → ${h.bookingNumber} (0%) and 117 → ${i.bookingNumber} (25%): plot total not entered yet.`);
  }

  // Commission to try in the worksheet (owner, 30 Nov 2026): the Member's bank and RERA are
  // entered as on the screens, so her commission past its milestone is Ready to pay.
  if (!(await db.bankDetail.findFirst({ where: { personId: memberPersonId, status: "VERIFIED" } }))) {
    // Saving bank details verifies them (the owner removed the separate Accounts step).
    const person = await db.person.findUniqueOrThrow({ where: { id: memberPersonId }, select: { fullName: true } });
    await enterBankDetails({
      idempotencyKey: key(),
      actorRef: CRM,
      actorRole: "CRM",
      personId: memberPersonId,
      accountHolder: person.fullName,
      bankName: "Trial Bank (fictional)",
      branchName: "Jaipur Main",
      accountNumber: "000111222333",
      ifsc: "HDFC0001234",
    });
    console.log(`${member.memberId} bank details saved (verified).`);
  }
  if (member.reraStatus !== "REGISTERED") {
    await updateMemberRera({
      idempotencyKey: key(),
      actorRef: MD,
      actorRole: "MD",
      memberProfileId: member.id,
      status: "REGISTERED",
      reraNumber: "RAJ/AG/TRIAL/0217",
      expiryDate: ist("2027-12-31"),
    });
    console.log(`${member.memberId} RERA registered: her commission past its milestone is Ready in the worksheet.`);
  }

  if (!(await db.plot.findFirst({ where: { projectId: project.id, plotNumber: "118" } }))) {
    // More sellers for the commission trial (owner, 30 Nov 2026): two Members made with Add Member
    // and their bank details saved, plus a Customer who closes a sale (Loyalty).
    const sellers: { name: string; memberId: string; personId: string }[] = [];
    for (const [fullName, mobile, aadhaar, rera] of [
      ["Rohit Sharma", "9100000201", "234567890201", "RAJ/AG/TRIAL/0301"],
      ["Neha Verma", "9100000202", "234567890202", "RAJ/AG/TRIAL/0302"],
    ] as const) {
      const made = await activateMember({
        idempotencyKey: key(),
        actorRef: MD,
        actorRole: "MD",
        newPerson: {
          fullName, nickname: null, instagram: null, facebook: null, youtube: null, mobile, city: "Jaipur", email: null, firmName: null, dealsIn: [], businessExperience: null,
          aadhaar, pan: null, altMobile: null, addressLine: null, dateOfBirth: null,
        },
        reraStatus: "REGISTERED",
        reraNumber: rera,
        reraExpiryDate: ist("2027-12-31"),
      });
      const profile = await db.memberProfile.findUniqueOrThrow({ where: { id: made.memberProfileId }, select: { personId: true } });
      await enterBankDetails({
        idempotencyKey: key(), actorRef: CRM, actorRole: "CRM", personId: profile.personId, accountHolder: fullName,
        bankName: "Trial Bank (fictional)", branchName: "Jaipur Main", accountNumber: `0001112${mobile.slice(-5)}`, ifsc: "HDFC0001234",
      });
      sellers.push({ name: fullName, memberId: made.memberId, personId: profile.personId });
    }
    const [rohit, neha] = sellers;
    const dues = quarterly(["2026-09-10", "2026-12-10", "2027-03-10", "2027-06-10"]);
    const r1 = await book({ projectId: project.id, plot: "118", buyer: { fullName: "Kiara Trial Customer", mobile: "9100000118" },
      memberPersonId: rohit.personId, schedule: dues, payments: [{ percent: "25", on: "2026-09-10", ref: "TRIAL-UTR-118-01" }] });
    const r2 = await book({ projectId: project.id, plot: "119", buyer: { fullName: "Vihaan Trial Customer", mobile: "9100000119" },
      memberPersonId: rohit.personId, schedule: dues, payments: [{ percent: "50", on: "2026-11-05", ref: "TRIAL-UTR-119-01" }] });
    const n1 = await book({ projectId: project.id, plot: "120", buyer: { fullName: "Myra Trial Customer", mobile: "9100000120" },
      memberPersonId: neha.personId, schedule: dues, payments: [{ percent: "10", on: "2026-09-12", ref: "TRIAL-UTR-120-01" }] });
    const n2 = await book({ projectId: project.id, plot: "121", buyer: { fullName: "Advik Trial Customer", mobile: "9100000121" },
      memberPersonId: neha.personId, schedule: dues, payments: [{ percent: "30", on: "2026-10-01", ref: "TRIAL-UTR-121-01" }] });

    // Loyalty: Aarav (the buyer of 108) closes a sale for a friend. His Aadhaar is recorded and
    // verified and his bank saved, as on the Customer page, so his Loyalty is Ready once 122 is fully paid.
    const aarav = await db.person.findFirstOrThrow({ where: { primaryMobile: "9100000108" }, select: { id: true, fullName: true } });
    await db.$transaction((tx) => recordAadhaar(tx, aarav.id, "234567890108"));
    await verifyAadhaar({ idempotencyKey: key(), actorRef: MD, actorRole: "MD", personId: aarav.id });
    await enterBankDetails({
      idempotencyKey: key(), actorRef: CRM, actorRole: "CRM", personId: aarav.id, accountHolder: aarav.fullName,
      bankName: "Trial Bank (fictional)", branchName: "Jaipur Main", accountNumber: "000111200108", ifsc: "HDFC0001234",
    });
    const l1 = await book({ projectId: project.id, plot: "122", buyer: { fullName: "Reyansh Trial Customer", mobile: "9100000122" },
      memberPersonId: aarav.id, soldByType: "CUSTOMER", schedule: dues, payments: [{ percent: "100", on: "2026-11-20", ref: "TRIAL-UTR-122-01" }] });
    console.log(
      `Sellers: ${rohit.memberId} ${rohit.name} (118 → ${r1.bookingNumber} 25%, 119 → ${r2.bookingNumber} 50%), ` +
        `${neha.memberId} ${neha.name} (120 → ${n1.bookingNumber} 10%, 121 → ${n2.bookingNumber} 30%), ` +
        `Aarav closes 122 → ${l1.bookingNumber} (100%, Loyalty).`
    );
  }

  // Stored follow-up lines follow today's rule (owner review: the oldest late
  // instalment first, with the whole late total) — re-derived by the CRM's own
  // daily reminder job, as production would.
  const sync = await runPaymentReceivedReminder();
  console.log(`Follow-ups re-derived: ${sync.processed} bookings checked, ${sync.changed} open.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
