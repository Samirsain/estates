// Ownership shares as a form has to handle them, while they are still strings
// in inputs and not yet the exact decimals `validateShares` and
// `validateFinalBuyers` judge them by.
//
// Those two remain the authority: nothing here decides whether a Booking is
// valid. This only stops a form from building a total the server would refuse
// after every other field had already been filled in — and keeps the running
// total off the float noise that prints 100 as 99.99999999999999.
//
// Plain numbers rather than Decimal on purpose: this is what a percentage
// input can hold, and it must not drag Prisma into the client bundle.

export type ShareRow = { sharePercent: string };

/** For display and two-place schedule inputs. */
export const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Percentages are stored to four places (Decimal(7,4)) and the share inputs
 * take four, so totals and the room left are kept to four — two places showed
 * 33.333 × 3 as 100% and capped a 33.334 down to 33.33.
 */
export const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/*
 * A column of percentage inputs that has to add up to 100 — ownership shares,
 * a payment schedule — behaves the same way whatever the rows are called, so
 * the rule lives once here on the plain strings and the named helpers below
 * are the shapes that read them.
 */

/** The running total, rounded the way a percentage field is read. */
export const percentSum = (values: readonly string[]): number =>
  round4(values.reduce((sum, v) => sum + (Number(v) || 0), 0));

/** What one field may still take — the others subtracted from 100. */
export const percentRoom = (values: readonly string[], index: number): number =>
  Math.max(round4(100 - percentSum(values.filter((_, i) => i !== index))), 0);

/**
 * A typed percentage, capped at what the other fields have left: typing 80
 * where 60 is already spoken for lands on 40, not on a 140% form. Blank stays
 * blank — a sole buyer leaves the share empty and is treated as 100%.
 */
export function capPercent(values: readonly string[], index: number, typed: string): string {
  if (typed.trim() === "") return "";
  const value = Number(typed);
  if (!Number.isFinite(value)) return "";
  return String(Math.max(0, Math.min(value, percentRoom(values, index))));
}

const shares = (rows: readonly ShareRow[]) => rows.map((r) => r.sharePercent);

export const shareSum = (rows: readonly ShareRow[]): number => percentSum(shares(rows));

export const shareRoom = (rows: readonly ShareRow[], index: number): number =>
  percentRoom(shares(rows), index);

export const capShare = (rows: readonly ShareRow[], index: number, typed: string): string =>
  capPercent(shares(rows), index, typed);

/**
 * Typing one buyer's share fills the last buyer with what is left, as the
 * payment schedule does: of two buyers only one figure is ever typed. The last
 * row itself is typed as it is, capped at what the others leave.
 */
export function fillShares<T extends ShareRow>(rows: readonly T[], index: number, typed: string): T[] {
  const last = rows.length - 1;
  const out = rows.map((r, i) => (i === last && index !== last ? { ...r, sharePercent: "" } : { ...r }));
  out[index].sharePercent = capShare(out, index, typed);
  if (index !== last) out[last].sharePercent = String(shareRoom(out, last));
  return out;
}

/** Equal shares to four places; the last buyer carries the rounding, so three make exactly 100. */
export function splitEqually<T extends ShareRow>(rows: readonly T[]): T[] {
  const each = Math.floor(1_000_000 / rows.length) / 10_000;
  return rows.map((r, i) => ({
    ...r,
    sharePercent: String(i === rows.length - 1 ? round4(100 - each * (rows.length - 1)) : each),
  }));
}
