// Dashboard task model — prd-corrections.md §20 (task rules), design.md §4.1, §6.
// Percentage-only: no rupee field exists here by design.

// One source of truth for roles — the permission matrix owns it.
import type { StaffRole } from "./security/permissions.ts";
export type { StaffRole };

export type RecordKind =
  | "Plot"
  | "Enquiry"
  | "Booking"
  | "Booking Request"
  | "Customer"
  | "Member"
  | "Acquisition"
  | "Project";

export type TaskView =
  | "TODAY"
  | "OVERDUE"
  | "UPCOMING"
  | "COMPLETED"
  | "ALL"
  | "RANGE"
  // Payment trial (revised brief §4.4): payments waiting for MD verification.
  | "VERIFY";

/**
 * The record a task hangs off, resolved into the columns the Dashboard prints.
 *
 * A task stores a free-text `recordName` — "BKG-000002 · Sunrise Greens S-02" —
 * because whoever raised it wrote one line. That reads as a sentence and sorts
 * as nothing, so the Dashboard resolves the record instead and keeps the parts
 * apart: which Project, which Plot, whose Member or Customer ID, whose name.
 * Every field is optional because plenty of tasks genuinely have none of it —
 * a RERA expiry is about a Member and no Plot at all.
 */
export type TaskSubject = {
  /** The Project's name, where the record sits in one. */
  project: string | null;
  /** The Plot Number, or an external property number on an Acquisition. */
  plot: string | null;
  /** The Plot behind that number, where there is one — a Plot Number on a
   *  screen opens the Plot. Null on an external property, which has no Plot. */
  plotId: string | null;
  /** That Plot's type (RESIDENTIAL…), shown beside the number; absent off a Plot. */
  plotType?: string | null;
  /** MEM-000218 or CUS-3390 — the Person the task is about. */
  partyRef: string | null;
  /** That Person's name. */
  partyName: string | null;
  /** The Person that reference belongs to, so the row can open them. */
  partyPersonId: string | null;
  /** BKG-000002, ENQ-000045, ACQ-000004 — the record's own permanent reference. */
  reference: string | null;
  /**
   * The Booking this record is reviewed on, where that is not the record
   * itself. A Commission is approved on its Booking's screen and the task
   * carries the commission's own id, so the link needs this to go anywhere.
   */
  bookingId?: string | null;
  /** A Buying Commission's Buyback / Resale deal — its review page when there is no Booking. */
  acquisitionId?: string | null;
};

export type Task = {
  id: string;
  /** Duplicate-prevention key is Record + Purpose (PRD §20). */
  purpose: string;
  title: string;
  record: { kind: RecordKind; id: string; name: string };
  /** Resolved on the server; absent where the record could not be found. */
  subject?: TaskSubject;
  assigneeRole: StaffRole;
  assigneeName: string;
  /** ISO instant. Displayed in Asia/Kolkata. */
  dueAt: string;
  urgent: boolean;
  status: "PENDING" | "COMPLETED";
  /** Latest result / waiting reason shown on the row (DESIGN §6.2). */
  latestResult?: string;
  /** Decision tasks are approved on the record's review snapshot, not inline (DESIGN §5.2). */
  decision?: boolean;
  recurrence?: Recurrence;
  revisions: number;
  /** Payment trial — the day (YYYY-MM-DD) the customer promised to pay. */
  promisedOn?: string;
};

/**
 * Owner, 11 Nov 2026 — Weekly is on a chosen day ("WEEKLY:1" = every Monday,
 * 0 = Sunday) and Monthly on a chosen date ("MONTHLY:15"). The bare WEEKLY and
 * MONTHLY of older tasks step from their own due date.
 */
export type Recurrence = "NONE" | "DAILY" | "WEEKLY" | "MONTHLY" | `WEEKLY:${number}` | `MONTHLY:${number}`;

const RECURRENCE = /^(NONE|DAILY|WEEKLY(:[0-6])?|MONTHLY(:([1-9]|[12][0-9]|3[01]))?)$/;
export const isRecurrence = (value: string): value is Recurrence => RECURRENCE.test(value);

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "Every Monday", "Every month on the 15th" — what a person reads. */
export function recurrenceLabel(recurrence: string | undefined): string {
  const [rule, arg] = (recurrence ?? "NONE").split(":");
  if (rule === "DAILY") return "Every day";
  if (rule === "WEEKLY") return arg ? `Every ${WEEKDAYS[Number(arg)]}` : "Every week";
  if (rule === "MONTHLY") return arg ? `Every month on the ${ordinal(Number(arg))}` : "Every month";
  return "Does not repeat";
}

const ordinal = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

// Due times are Asia/Kolkata wall-clock times, and IST has no daylight
// saving, so shifting by +5:30 and reading the UTC fields reads IST: a task at
// 02:00 IST sits on the previous UTC day and would otherwise land a day early.
const IST_MS = 330 * 60_000;
const toWall = (d: Date) => new Date(d.getTime() + IST_MS);
const fromWall = (d: Date) => new Date(d.getTime() - IST_MS);
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** Moves a wall-clock date to `date` of the following month, or that month's last day. */
function nextMonthOn(wall: Date, date: number): Date {
  const next = new Date(wall);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  next.setUTCDate(Math.min(date, daysIn(next.getUTCFullYear(), next.getUTCMonth())));
  return next;
}

/** The next due time after `now`, stepping from the last due by the recurrence. */
export function nextDue(from: Date, recurrence: string, now: Date): Date {
  const [rule, arg] = recurrence.split(":");
  const wallNow = toWall(now);
  // A bare MONTHLY keeps the date it started on: stepping by setUTCMonth sent
  // the 31st to the 3rd of the month after a short one, and it stayed there.
  const date = arg ? Number(arg) : toWall(from).getUTCDate();
  let next = toWall(from);
  do {
    if (rule === "DAILY") next.setUTCDate(next.getUTCDate() + 1);
    else if (rule === "WEEKLY") next.setUTCDate(next.getUTCDate() + 7);
    else if (rule === "MONTHLY") next = nextMonthOn(next, date);
    else throw new Error(`Unknown recurrence ${recurrence}`);
  } while (next <= wallNow);
  return fromWall(next);
}

/**
 * The first due time of a new task — the chosen day or date at `time`
 * ("HH:MM", IST), this week or month if still ahead, else the next one.
 */
export function firstDue(recurrence: string, time: string, now: Date): Date {
  const [rule, arg] = recurrence.split(":");
  const [hours, minutes] = time.split(":").map(Number);
  const wallNow = toWall(now);
  const at = new Date(
    Date.UTC(wallNow.getUTCFullYear(), wallNow.getUTCMonth(), wallNow.getUTCDate(), hours, minutes)
  );
  if (rule === "WEEKLY") at.setUTCDate(at.getUTCDate() + ((Number(arg) - at.getUTCDay() + 7) % 7));
  else if (rule === "MONTHLY") at.setUTCDate(Math.min(Number(arg), daysIn(at.getUTCFullYear(), at.getUTCMonth())));
  else throw new Error(`firstDue takes a day or a date rule, not ${recurrence}`);
  return at > wallNow ? fromWall(at) : nextDue(fromWall(at), recurrence, now);
}

/* ---------------------------------------------------------------- Asia/Kolkata */

const IST = "Asia/Kolkata";

const dayFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dateFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: IST,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
// en-US for the clock alone: it is the locale that prints AM / PM in capitals.
// Everything reading these times is in one timezone, so the zone is not worth
// a suffix on every line.
const timeFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: IST,
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

/** Calendar day in Asia/Kolkata as YYYY-MM-DD — sortable and comparable as a string. */
export function istDay(at: Date | string): string {
  return dayFmt.format(new Date(at));
}

/** DD/MM/YYYY — the date alone, where the clock time says nothing extra. */
export function formatIstDate(at: Date | string): string {
  return dateFmt.format(new Date(at));
}

/*
 * Month names spelled out rather than formatted. Intl's short month is not
 * stable across ICU versions — the same en-GB build that printed "Sep"
 * prints "Sept" a Node release later — and a date that changes shape when the
 * runtime is upgraded is not a date anyone can write a check against.
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * When a task is due, as a list has room for it.
 *
 * Due today, the date says nothing the list has not already said — every row
 * of a Today view carries it — so only the clock time is printed. Any other
 * day prints the day and month, and the year only when it is not this one.
 * The full instant stays on the record itself.
 */
export function formatDue(at: Date | string, now: Date): string {
  const d = new Date(at);
  const day = istDay(d);
  if (day === istDay(now)) return timeFmt.format(d).replace(/ /g, " ");
  const [year, month, date] = day.split("-");
  const dayMonth = `${Number(date)} ${MONTHS[Number(month) - 1]}`;
  return year === istDay(now).slice(0, 4) ? dayMonth : `${dayMonth} ${year}`;
}

/** DD/MM/YYYY — DESIGN §18. The clock time is not printed: a date is what the
 *  office works from, and the instant an event happened is in History. */
export function formatIst(at: Date | string): string {
  return dateFmt.format(new Date(at));
}

/**
 * The date with the clock time, for the few facts where the hour is the fact:
 * a Hold expires at a cut-off inside a day, so "expires 19/08/2026" would be
 * read as end of day when it is not.
 */
export function formatIstDateTime(at: Date | string): string {
  const d = new Date(at);
  // Some ICU builds put a narrow no-break space before AM/PM and some a plain
  // one. One space, so what is stored, compared and read is the same string
  // everywhere this runs.
  return `${dateFmt.format(d)} ${timeFmt.format(d).replace(/ /g, " ")}`;
}

/**
 * PRD §23.1 — percentages and areas are exact to four decimals, and "display
 * normally to two decimals unless more detail is needed". So two decimals is
 * the floor, not the ceiling: a value carrying more keeps it rather than being
 * rounded away on screen.
 */
export function formatPercent(value: string | number): string {
  // String arithmetic, not Number: the stored value is already exact to four
  // decimals, and routing it through a binary float to print it would be the
  // one place the exact-decimal rule leaks (ARCHITECTURE §3.4).
  const [whole, fraction = ""] = `${value}`.split(".");
  const trimmed = fraction.replace(/0+$/, "").slice(0, 4);
  return `${whole}.${trimmed.padEnd(2, "0")}%`;
}

/**
 * Indian digit grouping for a quantity that is already at the precision it
 * should display: 1507959 reads 15,07,959. An area with no separators is a
 * number nobody can check at a glance.
 *
 * Grouping only — rounding belongs to the Decimal that produced the value, so
 * no quantity takes a trip through a binary float on its way to the screen.
 */
export function formatQuantity(value: string | number): string {
  const [whole = "0", fraction = ""] = `${value}`.split(".");
  const sign = whole.startsWith("-") ? "-" : "";
  const digits = whole.replace("-", "");
  const head = digits.slice(0, -3);
  const tail = digits.slice(-3);
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${tail}` : tail;
  return fraction ? `${sign}${grouped}.${fraction}` : `${sign}${grouped}`;
}

/**
 * Feet and inches, the way a Plot is spoken about: dimensions are stored as
 * decimal feet — the inverse of what the Plot form parses — and nobody on a
 * site says "25.42 feet". 25.4167 reads 25' 5"; 24 reads 24'.
 *
 * A whole foot prints as 24', not 24' 0". Zero inches is not a measurement,
 * it is the absence of one, and a column of plots that are mostly whole feet
 * should not carry a column of noughts.
 *
 * Inches read to a tenth, as they are typed (2234' 2.5", owner 18 Nov 2026).
 * Rounding happens on the total rather than on the fraction alone, so a side
 * that rounds up to twelve inches becomes the next foot instead of 24' 12".
 */
export function formatDimension(value: string | number): string {
  const tenths = Math.round(Number(value) * 120);
  const ft = Math.floor(tenths / 120);
  const inches = (tenths - ft * 120) / 10;
  return inches ? `${formatQuantity(ft)}' ${inches}"` : `${formatQuantity(ft)}'`;
}

/**
 * What a size box reads (owner, 18 Nov 2026): 40'6" is 40 ft 6 in, 40' is
 * 40 ft, and 12" alone is twelve inches. Plain 25 or 25.5 is feet, as before,
 * and so are 25.5', 25-6, 25 6 and 25ft 6in. Inches are two digits and one
 * decimal at most (2.5", 11.5") and, after feet, under twelve: 25'18" is
 * refused, not read as 26' 6". Returned as
 * decimal feet to four places; what it cannot read comes back as typed, so the
 * preview says "Check Width and Length" and the server refuses it by name.
 */
export function parseDimension(input: string): string {
  const clean = input.trim();
  if (!clean) return "";
  if (/^\d+(\.\d+)?$/.test(clean)) return clean;
  const feet = (ft: number, inches: number) => String(Number((ft + inches / 12).toFixed(4)));
  const decimal = clean.match(/^(\d+\.\d+)\s*(?:['’]|ft)$/i);
  if (decimal) return decimal[1];
  const inchesOnly = clean.match(/^(\d{1,2}(?:\.\d)?)\s*(?:["”]|in)$/i);
  if (inchesOnly) return feet(0, Number(inchesOnly[1]));
  const ftIn = clean.match(/^(\d+)\s*(?:['’]|ft|-|\s)\s*(?:(\d{1,2}(?:\.\d)?)\s*(?:["”]|in)?)?$/i);
  if (ftIn && Number(ftIn[2] ?? 0) < 12) return feet(Number(ftIn[1]), Number(ftIn[2] ?? 0));
  return clean;
}

/**
 * The size box's typing (owner, 18 Nov 2026). A number typed into an empty box
 * gets its foot mark at once — 40 shows 40', the caret kept before the mark so
 * 45 still types as 45'. Typing ' (or a space or -) at the mark steps over it to
 * the inches, which take two digits and one decimal (2.5") and, after feet,
 * stay under twelve. " typed
 * straight after the mark makes it inches only (12' → 12"); that one is never
 * done for you. Deleting, pasting and decimals are left exactly as typed.
 */
export function typeDimension(before: string, after: string, caret: number): { value: string; caret: number } {
  const keep = { value: after, caret };
  if (after.length !== before.length + 1) return keep;
  const pos = caret - 1;
  const ch = after[pos] ?? "";
  const mark = before.search(/['’]/);
  const inchesOnly = /["”]/.test(before) && mark < 0;
  if (/[\d.]/.test(ch) && (inchesOnly || (mark >= 0 && pos > mark))) {
    const inches = (inchesOnly ? after : after.slice(mark + 1)).replace(/["”]/g, "").trim();
    const fits = /^\d{0,2}(\.\d?)?$/.test(inches) && (inchesOnly || !(Number(inches) >= 12));
    return fits ? keep : { value: before, caret: pos };
  }
  if (/\d/.test(ch) && mark < 0 && !inchesOnly && /^\d+$/.test(after)) return { value: `${after}'`, caret };
  if (/['’\s-]/.test(ch) && /['’]/.test(before[pos] ?? "")) return { value: before, caret: pos + 1 };
  if (/["”]/.test(ch) && /^\d+['’]$/.test(before)) return { value: `${before.slice(0, mark)}"`, caret: mark + 1 };
  return keep;
}

/** A stored side back in its box as feet and inches (25'5"), when that reads back to the same figure; otherwise as stored. */
export function dimensionText(value: string): string {
  if (!value || !Number.isFinite(Number(value))) return value;
  const text = formatDimension(value).replace("' ", "'");
  return Number(parseDimension(text)) === Number(value) ? text : value;
}

/**
 * One Plot size, everywhere a Plot size is printed: 30' 3" × 20' 9",
 * and 30' × 45' when the sides land on whole feet.
 *
 * Width first, always. Which is which is said once in the column heading
 * rather than twice in every row — fifty rows carrying "W" and "L" is fifty
 * repetitions of something the header already settled.
 *
 * No trailing unit: the foot and inch marks already say what the numbers are,
 * and "30' 3" ft" says it twice.
 *
 * Null for an irregular Plot, which has an area and no sides. What to print
 * instead is the caller's call: a table cell has room for one word, a detail
 * panel for the area itself.
 */
export function formatPlotSize(
  widthFt: string | number | null | undefined,
  lengthFt: string | number | null | undefined
): string | null {
  if (widthFt === null || widthFt === undefined || widthFt === "") return null;
  if (lengthFt === null || lengthFt === undefined || lengthFt === "") return null;
  if (!Number.isFinite(Number(widthFt)) || !Number.isFinite(Number(lengthFt))) return null;
  return `${formatDimension(widthFt)} × ${formatDimension(lengthFt)}`;
}

/**
 * What one more payment may be at most, given what has been paid so far.
 *
 * Payment This Time is incremental, not cumulative, so the ceiling on the field
 * is what is left — never a flat 100. progressAfter() refuses anything that
 * would take the total past 100%, and a form that offers 100 against a record
 * already at 30% is offering a number the server will reject. The same rule
 * holds for Payment Received and Payment Given, which is why this takes the
 * percentage rather than either record.
 */
export function remainingPercent(paidSoFar: string | number): string {
  // To four places, as stored, and at least two: 0.004 left read "0.00" and
  // hid the payment still owed. 70 still reads "70.00".
  const left = Math.round((100 - Number(paidSoFar)) * 10_000) / 10_000;
  return left.toFixed(4).replace(/0{1,2}$/, "");
}

export function addIstDays(day: string, days: number): string {
  const t = Date.parse(`${day}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Instant for an IST wall-clock time on an IST calendar day. India has no DST. */
export function istInstant(day: string, hhmm: string): string {
  return new Date(`${day}T${hhmm}:00+05:30`).toISOString();
}

/* ---------------------------------------------------------------- emphasis + views */

export type Emphasis = "overdue" | "urgent" | "none";

/** DESIGN §4.1 — overdue is red, urgent is yellow, red wins when both. */
export function emphasis(task: Task, now: Date): Emphasis {
  if (task.status === "COMPLETED") return "none";
  if (Date.parse(task.dueAt) < now.getTime()) return "overdue";
  return task.urgent ? "urgent" : "none";
}

export type DateRange = { from: string; to: string };

export function filterTasks(
  tasks: Task[],
  view: TaskView,
  now: Date,
  range?: DateRange
): Task[] {
  const today = istDay(now);
  return tasks.filter((t) => {
    const day = istDay(t.dueAt);
    switch (view) {
      case "TODAY":
        return t.status === "PENDING" && day === today;
      case "OVERDUE":
        return t.status === "PENDING" && emphasis(t, now) === "overdue";
      case "UPCOMING":
        return t.status === "PENDING" && day > today;
      case "COMPLETED":
        return t.status === "COMPLETED";
      case "ALL":
        return true;
      case "RANGE":
        return !!range && day >= range.from && day <= range.to;
      case "VERIFY":
        return t.status === "PENDING" && t.purpose === "PAYMENT_VERIFICATION";
    }
  });
}

/** Overdue first, then earliest due, then urgent above normal. */
export function sortTasks(tasks: Task[], now: Date): Task[] {
  const rank = (t: Task) => (emphasis(t, now) === "overdue" ? 0 : t.urgent ? 1 : 2);
  return [...tasks].sort(
    (a, b) => rank(a) - rank(b) || Date.parse(a.dueAt) - Date.parse(b.dueAt)
  );
}

/**
 * The reference a person can act on, or nothing.
 *
 * `record.id` carries two different things. A task someone typed in holds what
 * they typed — CUS-3390, MEM-0217 — and that is worth showing. A task a job
 * raised holds the row's database id, which is not a reference to anything a
 * person can look up; for those the record's name is the reference, and it is
 * already on the same line. An unlinked manual task holds a placeholder.
 *
 * So: show the id only when it is one of ours to show.
 */
const INTERNAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function recordReference(record: { id: string; name: string }): string | null {
  if (!record.id || record.id.startsWith("UNLINKED:") || INTERNAL_ID.test(record.id)) return null;
  return record.id;
}

/**
 * A task's stored record name, as a screen prints it.
 *
 * Request, Buyback / Resale, Enquiry, Task and Investor Lead numbers are off
 * the screens (ID Guide §5), but the one line a task stored when it was raised
 * may still carry one — "REQ-000057 · Shri Ram Enclave SR-03". It reads as
 * the kind of record instead; the Plot beside it says which.
 */
const HIDDEN_ID: Record<string, string> = {
  REQ: "Booking Request",
  ACQ: "Buyback / Resale",
  ENQ: "Enquiry",
  TSK: "Task",
  PI: "Investor Lead",
};

export function shownRecordName(name: string): string {
  return name.replace(/\b(REQ|ACQ|ENQ|TSK|PI)-\d+\b/g, (_, prefix: string) => HIDDEN_ID[prefix]);
}

/** Activity History's codes in the words the screens use; a longer phrase sits before its first word. */
const PLAIN_WORDS: Record<string, string> = {
  "role auto assignee": "automatic tasks",
  "potential investor": "investor lead",
  "inventory prepared": "plots added",
  "trip reward": "reward",
  trip: "reward",
  acquisition: "buyback / resale",
  rera: "RERA",
  plc: "PLC",
};
const PLAIN_WORD = new RegExp(`\\b(${Object.keys(PLAIN_WORDS).join("|")})\\b`, "g");

/** BOOKING_APPROVED → "Booking approved"; StaffAccount → "Staff". */
export function plainWords(code: string): string {
  const text = code
    .replace(/(?<=[a-z])(Profile|Account|Record)$/, "")
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(PLAIN_WORD, (word) => PLAIN_WORDS[word]);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "2 tasks, 1 enquiry" — only what there is, or "None". */
export function openWorkText(tasks: number, enquiries: number, landInquiries = 0): string {
  const parts = [
    [tasks, "task", "tasks"],
    [enquiries, "enquiry", "enquiries"],
    [landInquiries, "land inquiry", "land inquiries"],
  ] as const;
  return parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(", ") || "None";
}

/**
 * Where a task's record is opened, or nothing.
 *
 * A decision — Approve or Reject — is never taken on the Dashboard row: it is
 * taken on the record's own review snapshot, which is the only place that has
 * the numbers being approved. So the row links there instead.
 *
 * Only a record the job raised can be linked, because only that one holds a
 * database id a route can take. A task someone typed against "CUS-3390" holds
 * the reference they typed, which no route resolves — those get no link.
 */
/**
 * These follow-ups are closed by the work itself — Record Follow-Up, Confirm
 * Payment Given — never by Done, so none is lost (owner, 14 Oct 2026). Payment
 * Follow-Up left the list on 2 Jan 2027: staff no longer record the payment (MD
 * does, in the private worksheet), so Done and Revise are all they have.
 */
export const FOLLOW_UP_PURPOSES: readonly string[] = ["ENQUIRY_FOLLOW_UP", "PAYMENT_GIVEN_FOLLOW_UP"];

/** What a task reads once someone pressed Done on it, rather than the system closing it. */
export const MARKED_DONE = "Marked Done";

/** A payment reminder is due this many days ahead of its instalment (PRD §18). */
export const REMINDER_DAYS = 7;

/**
 * Whether the daily job leaves a Booking's payment follow-up as staff left it.
 * Revised: the date and remark are theirs, and the task is still open. Done: it
 * returns only once an unpaid instalment has, since that day, come within seven
 * days or fallen late — not the next morning. Days are YYYY-MM-DD. A payment or
 * a new schedule re-raises the follow-up by itself, without the job.
 */
export function staffFollowUpStands(
  last: { status: string; latestResult: string | null; completedOn: string | null },
  today: string,
  unpaidDueDays: readonly string[]
): boolean {
  if (last.status === "PENDING") return REVISE_RESULTS.PAYMENT.includes((last.latestResult ?? "").split(" — ")[0]);
  const doneOn = last.completedOn;
  if (last.latestResult !== MARKED_DONE || !doneOn) return false;
  return !unpaidDueDays.some((due) =>
    [addIstDays(due, -REMINDER_DAYS), addIstDays(due, 1)].some((day) => day > doneOn && day <= today)
  );
}

/**
 * Owner, 2 Nov 2026 (doc "Task List — Task Types aur Revise ke Result /
 * Remark"): Revise offers the Result and Remark of the task's own group, not
 * the Enquiry call list on every task. A decision task (Approve / Reject) is
 * group A whatever its purpose; anything not listed — a manual task — is F.
 */
export type ReviseGroup =
  | "DECISION"
  | "ENQUIRY"
  | "PAYMENT"
  | "PAYMENT_GIVEN"
  | "RECOVERY"
  | "CUSTOMER_DETAILS"
  | "PAPERS"
  | "INTERNAL"
  | "DEACTIVATED_HOLD"
  | "RERA"
  | "MANUAL";

const REVISE_GROUP_OF: Record<string, ReviseGroup> = {
  ENQUIRY_FOLLOW_UP: "ENQUIRY",
  PAYMENT_FOLLOW_UP: "PAYMENT",
  PAYMENT_GIVEN_FOLLOW_UP: "PAYMENT_GIVEN",
  RECOVERY_FOLLOW_UP: "RECOVERY",
  FINAL_BUYER_DETAILS: "CUSTOMER_DETAILS",
  ALLOTMENT_REGISTRY: "PAPERS",
  BUYBACK_PAPERS: "PAPERS",
  COMMISSION_CONFLICT: "INTERNAL",
  BUYBACK_COMMISSION_REVIEW: "INTERNAL",
  BUYBACK_UNWIND_REVIEW: "INTERNAL",
  MANAGEMENT_ACTION_REQUIRED: "INTERNAL",
  DEACTIVATED_MEMBER_REQUEST_REVIEW: "DEACTIVATED_HOLD",
  RERA_EXPIRY: "RERA",
};

export function reviseGroup(task: { purpose: string; decision?: boolean | null }): ReviseGroup {
  if (task.decision) return "DECISION";
  return REVISE_GROUP_OF[task.purpose] ?? "MANUAL";
}

/**
 * Owner, 21 Dec 2026 — the automatic tasks each job actually gets, by purpose,
 * as the services raise them (ensureTask callers). Administration → Roles picks
 * a staff member per line; a purpose missing here follows "All other tasks".
 * Keep in step when a service starts raising a new CRM or ACCOUNTS task.
 */
export const AUTO_TASKS: Record<"CRM" | "ACCOUNTS", readonly { purpose: string; label: string }[]> = {
  CRM: [
    { purpose: "ENQUIRY_FOLLOW_UP", label: "Enquiry Follow-Up (new Enquiries too)" },
    { purpose: "PAYMENT_FOLLOW_UP", label: "Payment Follow-Up" },
    { purpose: "FINAL_BUYER_DETAILS", label: "Complete Customer Details" },
    { purpose: "ALLOTMENT_REGISTRY", label: "Prepare Allotment / Registry" },
    { purpose: "BUYBACK_PAPERS", label: "Buyback — Collect Allotment / Registry" },
    { purpose: "TRIP_REWARD_FULFILMENT", label: "Reward Earned" },
    { purpose: "RERA_EXPIRY", label: "RERA Registration Expiring" },
    { purpose: "DEACTIVATED_MEMBER_REQUEST_REVIEW", label: "Plot Hold by Deactivated Member" },
  ],
  ACCOUNTS: [
    { purpose: "BOOKING_REVIEW", label: "Verify — Booking Payment" },
    { purpose: "PAYMENT_SCHEDULE_REVIEW", label: "Verify — Payment Schedule" },
    { purpose: "REFUND_REVIEW", label: "Verify — Refund" },
    { purpose: "PRIMARY_CUSTOMER_CHANGE_REVIEW", label: "Verify — Primary Customer Change" },
    { purpose: "CHANGE_PLOT_REVIEW", label: "Verify — Change Plot" },
    { purpose: "ACQUISITION_REVIEW", label: "Verify — Buyback/Resale" },
    { purpose: "COMMISSION_PAYMENT", label: "Verify — Commission Paid" },
    { purpose: "PAYMENT_GIVEN_FOLLOW_UP", label: "Payment Given Follow-Up" },
    { purpose: "RECOVERY_FOLLOW_UP", label: "Recovery Follow-Up" },
    { purpose: "BANK_VERIFICATION", label: "Check Joint Bank Account" },
    { purpose: "RECOVERY_CIRCUMVENTION_REVIEW", label: "Check Recovery Link" },
    { purpose: "ACCOUNTS_ADJUSTMENT", label: "Paid Commission Conflict" },
    { purpose: "COMMISSION_CONFLICT", label: "Commission Conflict — Correct Sold By" },
    { purpose: "BUYBACK_UNWIND_REVIEW", label: "Reward Review — Buyback Unwind" },
    { purpose: "BUYBACK_COMMISSION_REVIEW", label: "Reward Review — Approved Buyback" },
  ],
};

/** The Task List's Task filter (owner, 3 Nov 2026): a few types, not one per
 *  title. Built on the Revise groups; Verify splits off the other decisions.
 *  Follow-Up reads Payment Follow-Up (owner, 3 Nov); Enquiry stands apart. */
export const TASK_FILTERS = ["Verify", "Approval", "Payment Follow-Up", "Enquiry Follow-Up", "Details & Papers", "Review", "Reward", "RERA", "Manual", "Other"] as const;
export type TaskFilter = (typeof TASK_FILTERS)[number];

const FILTER_OF: Record<ReviseGroup, TaskFilter> = {
  DECISION: "Approval",
  ENQUIRY: "Enquiry Follow-Up",
  PAYMENT: "Payment Follow-Up",
  PAYMENT_GIVEN: "Payment Follow-Up",
  RECOVERY: "Payment Follow-Up",
  CUSTOMER_DETAILS: "Details & Papers",
  PAPERS: "Details & Papers",
  INTERNAL: "Review",
  DEACTIVATED_HOLD: "Review",
  RERA: "RERA",
  MANUAL: "Manual",
};

export function taskFilter(task: { purpose: string; title: string; decision?: boolean | null }): TaskFilter {
  if (task.decision && task.title.startsWith("Verify")) return "Verify";
  if (task.purpose === "TRIP_REWARD_FULFILMENT") return "Reward";
  const group = reviseGroup(task);
  // Only a task typed in through Add Task is Manual.
  if (group === "MANUAL" && !task.purpose.startsWith("MANUAL:")) return "Other";
  return FILTER_OF[group];
}

/** Each group's Result choices, in the doc's order; every list ends with Other. */
export const REVISE_RESULTS: Record<ReviseGroup, readonly string[]> = {
  DECISION: ["Review in Progress", "Waiting for Documents", "Waiting for Clarification", "Sent to MD", "Other"],
  ENQUIRY: ["Contacted", "Not Answered", "Call Later", "Site Visit Planned", "Booking Discussion", "Other"],
  PAYMENT: ["Contacted", "Not Answered", "Promised to Pay", "Asked for More Time", "Other"],
  PAYMENT_GIVEN: ["Payment in Process", "Waiting for Funds", "Waiting for Seller Documents", "Seller Not Reachable", "Other"],
  RECOVERY: ["Contacted", "Not Answered", "Promised to Return", "Adjust from Next Payout", "Disputed", "Other"],
  CUSTOMER_DETAILS: ["Details Requested", "Partly Received", "Waiting for Documents", "Customer Not Reachable", "Other"],
  PAPERS: ["Papers Being Prepared", "Waiting for Customer Signature", "Registry Date Booked", "Waiting for Stamp Duty / Fees", "Other"],
  INTERNAL: ["Review in Progress", "Waiting for Accounts", "Waiting for MD", "Waiting for Correction", "Other"],
  DEACTIVATED_HOLD: ["Checking with Member", "Waiting for MD", "Other"],
  RERA: ["Renewal Applied", "Waiting for Documents", "Waiting for RERA Office", "Other"],
  MANUAL: ["In Progress", "Waiting on Someone Else", "Postponed", "Other"],
};

/** The doc: a remark is always written on a decision or an internal review (groups A and D), and on Other everywhere. */
export function reviseRemarkRequired(group: ReviseGroup, result: string): boolean {
  return group === "DECISION" || group === "INTERNAL" || group === "DEACTIVATED_HOLD" || result === "Other";
}

/** Why a revision is refused, or null — the server's check at the trust boundary. */
export function reviseProblem(group: ReviseGroup, result: string, remark: string): string | null {
  if (!REVISE_RESULTS[group].includes(result)) return "Pick a Result from the list for this task.";
  if (reviseRemarkRequired(group, result) && remark.trim().length === 0) return "Write a remark for this revision.";
  return null;
}

export function recordHref(
  record: { kind: RecordKind | string; id: string },
  subject?: TaskSubject | null
): string | null {
  // Approved on its Booking, not on itself — and the Booking is only known
  // once the record has been resolved.
  if (record.kind === "Commission") {
    if (subject?.bookingId) return `/bookings?booking=${subject.bookingId}`;
    return subject?.acquisitionId ? `/acquisitions/${subject.acquisitionId}` : null;
  }
  // SSOT §65, §81; docss/11 — Royalty tokens and Trips are handled on the owning Member's page.
  if (record.kind === "Royalty Award" || record.kind === "Token Redemption" || record.kind === "Trip Reward" || record.kind === "Trip Bucket") {
    return subject?.partyPersonId ? `/people/${subject.partyPersonId}?as=member` : null;
  }
  // CP §65 NT08 — circumvention reviews are decided on the Rewards page.
  // Decided on the reviewed person's own page (the /rewards page was removed,
  // 11 Nov 2026), which the Person resolver opens as Customer or Member.
  if (record.kind === "Circumvention Review") {
    return subject?.partyPersonId ? `/people/${subject.partyPersonId}#recovery-reviews` : null;
  }
  if (!INTERNAL_ID.test(record.id)) return null;
  switch (record.kind) {
    case "Booking":
    case "Booking Request":
      // /bookings already knows how to focus one row (bookings/page.tsx).
      return `/bookings?booking=${record.id}`;
    case "Plot":
      return `/plots/${record.id}`;
    case "Member":
    case "MemberProfile":
      return `/members/${record.id}`;
    // The joint bank account task: bank details are verified on the Person.
    case "Person":
      return `/people/${record.id}`;
    case "Customer":
      return `/customers/${record.id}`;
    // CP §65 NT01 — the settings are approved on the Project page.
    case "Project":
      return `/projects/${record.id}`;
    case "Acquisition":
      return `/acquisitions/${record.id}`;
    // The row is highlighted and its Record Follow-Up opens.
    case "Enquiry":
      return `/enquiries?enquiry=${record.id}`;
    default:
      return null;
  }
}

/**
 * PRD §20 — the duplicate-prevention key is Record + Purpose. One record may
 * hold different Pending tasks for different purposes.
 */
export function findPendingDuplicate(
  tasks: Task[],
  recordId: string,
  purpose: string
): Task | undefined {
  return tasks.find(
    (t) =>
      t.status === "PENDING" &&
      t.record.id === recordId &&
      t.purpose === purpose
  );
}

export function summarise(tasks: Task[], now: Date) {
  const pending = tasks.filter((t) => t.status === "PENDING");
  return {
    pending: pending.length,
    overdue: pending.filter((t) => emphasis(t, now) === "overdue").length,
    urgent: pending.filter((t) => emphasis(t, now) === "urgent").length,
    completed: tasks.length - pending.length,
  };
}
