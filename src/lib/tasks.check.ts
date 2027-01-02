// Self-check for the dashboard task logic. Run: node src/lib/tasks.check.ts
import assert from "node:assert/strict";
import {
  nextDue,
  firstDue,
  isRecurrence,
  recurrenceLabel,
  addIstDays,
  emphasis,
  filterTasks,
  findPendingDuplicate,
  formatDimension,
  parseDimension,
  typeDimension,
  dimensionText,
  remainingPercent,
  formatDue,
  formatPlotSize,
  istDay,
  istInstant,
  summarise,
  type Task,
  type TaskView,
  recordHref,
  recordReference,
  REVISE_RESULTS,
  FOLLOW_UP_PURPOSES,
  MARKED_DONE,
  staffFollowUpStands,
  reviseGroup,
  taskFilter,
  reviseProblem,
  shownRecordName,
  openWorkText,
  plainWords,
} from "./tasks.ts";

const task = (over: Partial<Task>): Task => ({
  id: "T1",
  purpose: "P",
  title: "t",
  record: { kind: "Booking", id: "B1", name: "n" },
  assigneeRole: "CRM",
  assigneeName: "a",
  dueAt: "2026-08-19T05:30:00.000Z",
  urgent: false,
  status: "PENDING",
  revisions: 0,
  ...over,
});

// Asia/Kolkata is +05:30 — 19:00Z already belongs to the next IST day.
assert.equal(istDay("2026-08-19T18:29:00Z"), "2026-08-19");
assert.equal(istDay("2026-08-19T18:31:00Z"), "2026-08-20");
assert.equal(addIstDays("2026-02-28", 1), "2026-03-01");

const now = new Date("2026-08-19T06:00:00Z"); // 11:30 IST
const past = task({ dueAt: "2026-08-19T05:00:00Z", urgent: true });
const future = task({ dueAt: "2026-08-19T09:00:00Z", urgent: true });

assert.equal(emphasis(past, now), "overdue", "overdue wins over urgent");
assert.equal(emphasis(future, now), "urgent");
assert.equal(emphasis(task({ ...past, status: "COMPLETED" }), now), "none");

// Today / Overdue / Upcoming cover every pending task. Today and Overdue
// deliberately overlap: a task due earlier today is both (DESIGN §6.1).
const today0 = istDay(now);
const on = (offset: number, hhmm: string) => istInstant(addIstDays(today0, offset), hhmm);
const tasks: Task[] = [
  task({ id: "A", dueAt: on(-2, "11:00"), urgent: true }),
  task({ id: "B", dueAt: on(0, "09:00") }), // earlier today, already passed
  task({ id: "C", dueAt: on(0, "23:00") }),
  task({ id: "D", dueAt: on(1, "11:00") }),
  task({ id: "E", dueAt: on(4, "11:00"), urgent: true }),
  task({ id: "F", dueAt: on(-3, "11:00"), status: "COMPLETED" }),
  task({ id: "G", dueAt: on(0, "10:00"), purpose: "OTHER" }),
];
const pending = tasks.filter((t) => t.status === "PENDING");
const ids = (v: TaskView) => filterTasks(tasks, v, now).map((t) => t.id);
const bucketed = [...ids("TODAY"), ...ids("OVERDUE"), ...ids("UPCOMING")];
assert.deepEqual(
  new Set(bucketed),
  new Set(pending.map((t) => t.id)),
  "every pending task appears in at least one view"
);
// Upcoming is strictly future days, so it never overlaps Today or Overdue.
for (const id of ids("UPCOMING")) {
  assert.ok(!ids("TODAY").includes(id) && !ids("OVERDUE").includes(id), `Upcoming ${id}`);
}
// A task due earlier today is intentionally in both Today and Overdue.
assert.ok(ids("TODAY").includes("B") && ids("OVERDUE").includes("B"));
// A task due later today is Today only.
assert.ok(ids("TODAY").includes("C") && !ids("OVERDUE").includes("C"));
assert.equal(filterTasks(tasks, "ALL", now).length, tasks.length);
assert.equal(
  filterTasks(tasks, "COMPLETED", now).length,
  tasks.length - pending.length
);

// Date Range bounds are inclusive.
const today = istDay(now);
const range = { from: today, to: today };
assert.deepEqual(
  new Set(filterTasks(tasks, "RANGE", now, range).map((t) => istDay(t.dueAt))),
  new Set([today])
);
assert.equal(filterTasks(tasks, "RANGE", now).length, 0, "no range -> no rows");

// Record + Purpose is the duplicate key; the same record may hold other purposes.
const dupe = pending[0];
assert.ok(findPendingDuplicate(tasks, dupe.record.id, dupe.purpose));
assert.ok(findPendingDuplicate(tasks, dupe.record.id, "OTHER"), "same record, other purpose is allowed");
assert.equal(findPendingDuplicate(tasks, dupe.record.id, "SOME_OTHER_PURPOSE"), undefined);
assert.equal(
  findPendingDuplicate(
    tasks.map((t) => ({ ...t, status: "COMPLETED" as const })),
    dupe.record.id,
    dupe.purpose
  ),
  undefined,
  "completed tasks do not block a new one"
);

const s = summarise(tasks, now);
assert.equal(s.pending + s.completed, tasks.length);
assert.equal(s.overdue + s.urgent <= s.pending, true);

/* ------------------------------------------- which id is worth showing */

// A reference someone typed is a reference.
assert.equal(recordReference({ id: "CUS-3390", name: "Vikram Shah" }), "CUS-3390");
assert.equal(recordReference({ id: "MEM-0217", name: "Kavita Joshi" }), "MEM-0217");

// A row id is not: the RERA reminder puts one here, and the card used to print
// it beside a link icon as though it were something to look up.
assert.equal(
  recordReference({
    id: "bdedd579-75a3-4085-8e8b-d811cf666424",
    name: "MEM-000218 · SAMIR",
  }),
  null
);

// Neither is the placeholder an unlinked manual task carries.
assert.equal(recordReference({ id: "UNLINKED:STF-0001", name: "Not linked" }), null);
assert.equal(recordReference({ id: "", name: "Not linked" }), null);

/* ------------------------------------------ where Open Review actually goes */

const uuid = "bdedd579-75a3-4085-8e8b-d811cf666424";

// A Booking decision opens the row the Bookings list already knows how to focus.
assert.equal(recordHref({ kind: "Booking", id: uuid }), `/bookings?booking=${uuid}`);
assert.equal(recordHref({ kind: "Booking Request", id: uuid }), `/bookings?booking=${uuid}`);
assert.equal(recordHref({ kind: "Plot", id: uuid }), `/plots/${uuid}`);

// The four that once opened nothing or only a list (owner, 14 Oct 2026).
assert.equal(recordHref({ kind: "Acquisition", id: uuid }), `/acquisitions/${uuid}`);
assert.equal(recordHref({ kind: "Person", id: uuid }), `/people/${uuid}`, "the joint bank account task");
assert.equal(recordHref({ kind: "Enquiry", id: uuid }), `/enquiries?enquiry=${uuid}`, "an Enquiry Follow-Up opens its own row");
assert.equal(recordHref({ kind: "MemberProfile", id: uuid }), `/members/${uuid}`, "the deactivated-Member task");
const deal = { project: null, plot: null, plotId: null, partyRef: null, partyName: null, partyPersonId: null, reference: null };
assert.equal(recordHref({ kind: "Commission", id: uuid }, { ...deal, acquisitionId: uuid }), `/acquisitions/${uuid}`, "a Buying Commission");

// A Commission is approved on its Booking's screen and the task holds the
// commission's own id, so the Booking comes from the resolved subject.
const bookingId = "9c1f0a2e-1111-4222-8333-444455556666";
assert.equal(
  recordHref({ kind: "Commission", id: uuid }, {
    project: null,
    plot: null,
    plotId: null,
    partyRef: null,
    partyName: null,
    partyPersonId: null,
    reference: null,
    bookingId,
  }),
  `/bookings?booking=${bookingId}`
);
// Unresolved, there is nowhere honest to send anyone.
assert.equal(recordHref({ kind: "Commission", id: uuid }), null);

// A reference someone typed is not a route id, whatever the kind says.
assert.equal(recordHref({ kind: "Customer", id: "CUS-3390" }), null);
assert.equal(recordHref({ kind: "Booking", id: "UNLINKED:STF-0001" }), null);

// Decimal feet read back as feet and inches — the inverse of what the Plot
// form parses, so 25' 5" typed in is 25' 5" shown.
assert.equal(formatDimension("25.4167"), `25' 5"`);
// The quarter, half and three-quarter foot every plan is drawn in.
assert.equal(formatDimension("30.25"), `30' 3"`);
assert.equal(formatDimension("30.50"), `30' 6"`);
assert.equal(formatDimension("30.75"), `30' 9"`);
// Zero inches is not a measurement — a whole foot prints as 24', not 24' 0".
assert.equal(formatDimension("24"), "24'");
assert.equal(formatDimension("24.000"), "24'");
assert.equal(formatDimension("31.00"), "31'");
// A rounding that lands on twelve inches is the next foot, not 24' 12" — and
// the foot it lands on carries no inch mark either.
assert.equal(formatDimension("24.999"), "25'");
// Thousands stay grouped the way every other quantity here is grouped.
assert.equal(formatDimension("1200.5"), `1,200' 6"`);
assert.equal(formatDimension("1200"), "1,200'");

// Owner 18 Nov 2026 — the size box: 40 → 40', then inches; 12" alone is inches.
assert.equal(parseDimension("40'"), "40");
assert.equal(parseDimension(`40'6"`), "40.5");
assert.equal(parseDimension(`40' 6"`), "40.5");
assert.equal(parseDimension("40'6"), "40.5");
assert.equal(parseDimension(`12"`), "1");
assert.equal(parseDimension(`6"`), "0.5");
assert.equal(parseDimension("25.5'"), "25.5");
assert.equal(parseDimension("25.5"), "25.5");
assert.equal(parseDimension("25-6"), "25.5");
assert.equal(parseDimension("25 6"), "25.5");
assert.equal(parseDimension("25ft 6in"), "25.5");
assert.equal(parseDimension(`25'5"`), "25.4167");
// Inches take one decimal (owner, 18 Nov 2026).
assert.equal(parseDimension(`2234'2.5"`), "2234.2083");
assert.equal(parseDimension(`40'11.5"`), "40.9583");
assert.equal(parseDimension(`6.5"`), "0.5417");
assert.equal(parseDimension(`40'2.55"`), `40'2.55"`);
assert.equal(formatDimension("2234.2083"), `2,234' 2.5"`);
assert.equal(formatDimension("40.9583"), `40' 11.5"`);
// After feet, twelve inches is a foot: refused as typed, never read as 26' 6".
assert.equal(parseDimension(`25'18"`), `25'18"`);
assert.equal(parseDimension(`67'23"`), `67'23"`);
assert.equal(parseDimension(`25'123"`), `25'123"`);
assert.equal(parseDimension(`123"`), `123"`);
{
  // Typing one key at a time, the caret where the browser leaves it.
  const type = (keys: string) => {
    let box = { value: "", caret: 0 };
    for (const key of keys) {
      const after = box.value.slice(0, box.caret) + key + box.value.slice(box.caret);
      box = typeDimension(box.value, after, box.caret + 1);
    }
    return box.value;
  };
  assert.equal(type("4"), "4'");
  assert.equal(type("40"), "40'");
  assert.equal(type("40'6"), "40'6");
  assert.equal(type(`40'6"`), `40'6"`);
  assert.equal(type("40 6"), "40'6");
  assert.equal(type("40'11"), "40'11");
  assert.equal(type("40'12"), "40'1", "inches after feet stay under twelve");
  assert.equal(type("67'23"), "67'2");
  assert.equal(type(`50'6"`), `50'6"`);
  assert.equal(type("40'105"), "40'10", "two inch digits at most");
  assert.equal(type(`12"`), `12"`, "inches only, when \" is typed");
  assert.equal(type(`12"3`), `12"`, "inches only, two digits");
  assert.equal(type("25.5"), "25.5'");
  assert.equal(type(`2234'2.5"`), `2234'2.5"`);
  assert.equal(type("40'11.5"), "40'11.5");
  assert.equal(type("40'2.55"), "40'2.5", "one decimal in inches");
  assert.equal(type("40'2..5"), "40'2.5");
  // Deleting the mark is allowed; it is not put back while deleting.
  assert.deepEqual(typeDimension("40'", "40", 2), { value: "40", caret: 2 });
}
assert.equal(dimensionText("25.4167"), `25'5"`);
assert.equal(dimensionText("40"), "40'");
assert.equal(dimensionText("25.6"), `25'7.2"`);
assert.equal(dimensionText("25.61"), "25.61", "a side that is not a tenth of an inch stays as stored");
assert.equal(dimensionText(""), "");

// One size, one shape, wherever a Plot size is printed. Width first — which is
// which is said in the column heading, not in every row.
assert.equal(formatPlotSize("30.250", "20.750"), `30' 3" × 20' 9"`);
assert.equal(formatPlotSize("30.5", "23.25"), `30' 6" × 23' 3"`);
assert.equal(formatPlotSize("30", "45.5"), `30' × 45' 6"`);
// Three stored decimals must not claim a precision the tape never had.
assert.equal(formatPlotSize("40.000", "23.000"), "40' × 23'");
assert.equal(formatPlotSize("1200.500", "20"), `1,200' 6" × 20'`);
// The foot and inch marks are the unit; no trailing "ft" repeating it.
assert.ok(!formatPlotSize("30", "45")!.includes("ft"));
// An irregular Plot has an area and no sides — the caller prints that instead.
assert.equal(formatPlotSize(null, "23"), null);
assert.equal(formatPlotSize("40", null), null);
assert.equal(formatPlotSize("", ""), null);
assert.equal(formatPlotSize(undefined, undefined), null);
// Numbers and Decimal-ish objects arrive from the loaders as either.
assert.equal(formatPlotSize(40, 23), "40' × 23'");
// A side that is not a number is no size at all, not "NaN' NaN"".
assert.equal(formatPlotSize("irregular", "23"), null);

// The Payment Received field is capped at what is left of the Booking, not at
// a flat 100 — progressAfter() refuses anything that lands above 100%.
assert.equal(remainingPercent("0.00"), "100.00");
assert.equal(remainingPercent("30.00"), "70.00");
assert.equal(remainingPercent("99.75"), "0.25");
// A Booking that is fully paid offers nothing, rather than offering 100 again.
assert.equal(remainingPercent("100.00"), "0.00");
assert.equal(remainingPercent("99.996"), "0.004", "four places, not rounded away");

// A due date, as a list has room for it. Fixed instants, so the assertions do
// not drift with the clock.
const noon = new Date("2026-08-31T06:30:00.000Z"); // 12:00 PM IST, 31 Aug 2026
// Due today: the date is the one thing every row of a Today view already says.
assert.equal(formatDue(new Date("2026-08-31T13:33:00.000Z"), noon), "07:03 PM");
// Another day this year: the day and the month, no year and no clock.
assert.equal(formatDue(new Date("2026-09-02T13:33:00.000Z"), noon), "2 Sep");
assert.equal(formatDue(new Date("2026-08-21T04:00:00.000Z"), noon), "21 Aug");
// Another year earns the year.
assert.equal(formatDue(new Date("2025-12-31T09:00:00.000Z"), noon), "31 Dec 2025");
// The day is the IST day, not the UTC one: 18:35 UTC on the 31st is already
// past midnight in Kolkata, so it is tomorrow and prints as a date.
assert.equal(formatDue(new Date("2026-08-31T18:35:00.000Z"), noon), "1 Sep");
// And the last minute that is still today prints as a time.
assert.equal(formatDue(new Date("2026-08-31T18:29:00.000Z"), noon), "11:59 PM");

// A repeating task's next due: one step on, or more if it was closed late.
const due = new Date("2026-08-31T05:30:00.000Z"); // 11:00 AM IST
assert.equal(nextDue(due, "DAILY", noon).toISOString(), "2026-09-01T05:30:00.000Z");
assert.equal(nextDue(due, "WEEKLY", noon).toISOString(), "2026-09-07T05:30:00.000Z");
// The 31st steps to the 30th of September, not to 1 October (it used to drift).
assert.equal(nextDue(due, "MONTHLY", noon).toISOString(), "2026-09-30T05:30:00.000Z");
assert.equal(nextDue(due, "DAILY", new Date("2026-09-03T06:00:00.000Z")).toISOString(), "2026-09-04T05:30:00.000Z", "closed late: the next one is still ahead");

// Owner, 11 Nov 2026 — Monthly by date, Weekly by day.
const jan31 = new Date("2027-01-31T05:30:00.000Z");
const feb28 = nextDue(jan31, "MONTHLY:31", jan31);
assert.equal(feb28.toISOString(), "2027-02-28T05:30:00.000Z", "the 31st falls on a short month's last day");
assert.equal(nextDue(feb28, "MONTHLY:31", feb28).toISOString(), "2027-03-31T05:30:00.000Z", "and returns to the 31st");
// 02:00 IST on the 15th is still the 14th in UTC; the date is the IST one.
const early = new Date("2026-11-14T20:30:00.000Z");
assert.equal(nextDue(early, "MONTHLY:15", early).toISOString(), "2026-12-14T20:30:00.000Z");
assert.equal(nextDue(early, "WEEKLY:0", early).toISOString(), "2026-11-21T20:30:00.000Z");

const wedMorning = new Date("2026-11-11T06:00:00.000Z"); // Wed 11:30 AM IST
assert.equal(firstDue("WEEKLY:1", "11:00", wedMorning).toISOString(), "2026-11-16T05:30:00.000Z", "next Monday");
assert.equal(firstDue("WEEKLY:3", "11:00", wedMorning).toISOString(), "2026-11-18T05:30:00.000Z", "today's time has passed");
assert.equal(firstDue("WEEKLY:3", "12:00", wedMorning).toISOString(), "2026-11-11T06:30:00.000Z", "today, still ahead");
assert.equal(firstDue("MONTHLY:31", "11:00", wedMorning).toISOString(), "2026-11-30T05:30:00.000Z");
assert.equal(firstDue("MONTHLY:5", "11:00", wedMorning).toISOString(), "2026-12-05T05:30:00.000Z");

assert.ok(isRecurrence("WEEKLY:6") && isRecurrence("MONTHLY:31") && isRecurrence("WEEKLY") && isRecurrence("NONE"));
assert.ok(!isRecurrence("WEEKLY:7") && !isRecurrence("MONTHLY:0") && !isRecurrence("MONTHLY:32") && !isRecurrence("YEARLY"));
assert.equal(recurrenceLabel("WEEKLY:1"), "Every Monday");
assert.equal(recurrenceLabel("MONTHLY:1"), "Every month on the 1st");
assert.equal(recurrenceLabel("MONTHLY:22"), "Every month on the 22nd");
assert.equal(recurrenceLabel("MONTHLY:13"), "Every month on the 13th");

// ID Guide §5 — a stored record name never prints a hidden number; shown ones stay.
assert.equal(shownRecordName("REQ-000057 · Shri Ram Enclave SR-03"), "Booking Request · Shri Ram Enclave SR-03");
assert.equal(shownRecordName("ACQ-000002 · BUYING 1.00%"), "Buyback / Resale · BUYING 1.00%");
assert.equal(shownRecordName("BKG-000054 · Govind Vatika G-21"), "BKG-000054 · Govind Vatika G-21");
assert.equal(shownRecordName("MEM-000017"), "MEM-000017");

// Administration prints its codes and counts in plain words.
assert.equal(plainWords("BOOKING_APPROVED"), "Booking approved");
assert.equal(plainWords("INVENTORY_PREPARED"), "Plots added");
assert.equal(plainWords("MEMBER_RERA_UPDATED"), "Member RERA updated");
assert.equal(plainWords("StaffAccount"), "Staff");
assert.equal(plainWords("TripReward"), "Reward");
assert.equal(plainWords("Acquisition"), "Buyback / resale");
assert.equal(plainWords("Plot"), "Plot");
assert.equal(openWorkText(0, 0), "None");
assert.equal(openWorkText(1, 2), "1 task, 2 enquiries");
assert.equal(openWorkText(0, 0, 1), "1 land inquiry");

// Owner, 2 Nov 2026 — Revise offers the task group's own Result and Remark.
assert.equal(reviseGroup({ purpose: "BOOKING_REVIEW", decision: true }), "DECISION", "any decision task is group A");
assert.equal(reviseGroup({ purpose: "ENQUIRY_FOLLOW_UP" }), "ENQUIRY");
assert.equal(reviseGroup({ purpose: "FINAL_BUYER_DETAILS" }), "CUSTOMER_DETAILS");
assert.equal(reviseGroup({ purpose: "MANUAL:WEEKLY SITE REVIEW" }), "MANUAL", "an unlisted purpose is a manual task");
assert.ok(Object.values(REVISE_RESULTS).every((list) => list.at(-1) === "Other"), "every Result list ends with Other");
assert.equal(reviseProblem("CUSTOMER_DETAILS", "Not Answered", ""), "Pick a Result from the list for this task.", "a call Result is refused on paperwork");
assert.equal(reviseProblem("CUSTOMER_DETAILS", "Partly Received", ""), null, "no remark needed off Other");
assert.equal(reviseProblem("CUSTOMER_DETAILS", "Other", " "), "Write a remark for this revision.", "Other needs a remark");
assert.equal(reviseProblem("INTERNAL", "Waiting for MD", ""), "Write a remark for this revision.", "a review always needs a remark");
assert.equal(reviseProblem("DECISION", "Sent to MD", "Sent to MD for a decision"), null);

// Owner, 2 Jan 2027 — payments are recorded in the private worksheet, so a payment
// follow-up is closed by Done, and the daily job respects what staff said.
assert.ok(!FOLLOW_UP_PURPOSES.includes("PAYMENT_FOLLOW_UP"), "Done closes a payment follow-up");
assert.ok(FOLLOW_UP_PURPOSES.includes("ENQUIRY_FOLLOW_UP") && FOLLOW_UP_PURPOSES.includes("PAYMENT_GIVEN_FOLLOW_UP"));
const done = (completedOn: string) => ({ status: "COMPLETED", latestResult: MARKED_DONE, completedOn });
const dues = ["2027-01-02", "2027-02-01"];
assert.equal(staffFollowUpStands(done("2027-01-05"), "2027-01-06", dues), true, "a Done late instalment is not back the next morning");
assert.equal(staffFollowUpStands(done("2027-01-05"), "2027-01-24", dues), true);
assert.equal(staffFollowUpStands(done("2027-01-05"), "2027-01-25", dues), false, "the next instalment is seven days away");
assert.equal(staffFollowUpStands(done("2027-01-28"), "2027-02-01", dues), true, "not late on its own due day");
assert.equal(staffFollowUpStands(done("2027-01-28"), "2027-02-02", dues), false, "Done before the due day, then it fell late");
assert.equal(staffFollowUpStands({ ...done("2027-01-05"), latestResult: "Payment Received reached 100%." }, "2027-01-06", dues), false, "the system's own close is not staff's Done");
const open = (latestResult: string) => ({ status: "PENDING", latestResult, completedOn: null });
assert.equal(staffFollowUpStands(open("Asked for More Time — busy today"), "2027-02-02", dues), true, "a revised date is staff's own");
assert.equal(staffFollowUpStands(open("Promised to Pay"), "2027-02-02", dues), true);
assert.equal(staffFollowUpStands(open("25% left to pay · Instalment 1 (of 25%) · 0% paid so far"), "2027-01-06", dues), false);

// Owner, 3 Nov 2026 — the Task filter is a few types, Verify on its own.
assert.equal(taskFilter({ purpose: "REFUND_REVIEW", title: "Verify — Refund", decision: true }), "Verify");
assert.equal(taskFilter({ purpose: "SOLD_BY_CORRECTION_REVIEW", title: "Sold By Correction — MD Approval", decision: true }), "Approval");
assert.equal(taskFilter({ purpose: "PAYMENT_FOLLOW_UP", title: "Payment Follow-Up" }), "Payment Follow-Up");
assert.equal(taskFilter({ purpose: "ENQUIRY_FOLLOW_UP", title: "Enquiry Follow-Up" }), "Enquiry Follow-Up");
assert.equal(taskFilter({ purpose: "ALLOTMENT_REGISTRY", title: "Prepare Allotment / Registry" }), "Details & Papers");
assert.equal(taskFilter({ purpose: "TRIP_REWARD_FULFILMENT", title: "Reward Earned" }), "Reward");
assert.equal(taskFilter({ purpose: "MANUAL:CALL BACK", title: "Call back" }), "Manual");
assert.equal(taskFilter({ purpose: "SOMETHING_NEW", title: "Something New" }), "Other", "an unknown system task is not Manual");

console.log("tasks.check.ts OK");
