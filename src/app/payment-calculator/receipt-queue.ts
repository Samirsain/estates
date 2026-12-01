import { MONETARY_TEXT_REFUSAL, monetaryText, parseRupees, TOTAL_UNITS, toUnits } from "../../lib/domain/payment-percent.ts";
import { worksheetPoints } from "../../lib/domain/worksheet-formula.ts";
import { istDay } from "../../lib/tasks.ts";
import type { CalculatorBookingView } from "./actions";

export type ReceiptDraft = {
  id: number;
  projectId: string;
  bookingId: string;
  amount: string;
  date: string;
  /** Owner 30 Nov 2026 — the old Confirm Payment Received details. */
  reference: string;
  payerName: string;
  payerReference: string;
  recordedPoints: string;
  message: string;
  saved: boolean;
};

export function emptyReceipt(id: number, projectId: string, bookingId = ""): ReceiptDraft {
  return { id, projectId, bookingId, amount: "", date: istDay(new Date()), reference: "",
    payerName: "", payerReference: "", recordedPoints: "", message: "", saved: false };
}

function pointUnits(points: string) {
  const [whole, fraction = ""] = points.split(".");
  return BigInt(whole + fraction.padEnd(4, "0"));
}

export function pointsForAmount(amount: string, formula: string | null) {
  if ("error" in parseRupees(amount) || formula === "") return null;
  const value = amount.replace(/,/g, "");
  return worksheetPoints(formula ?? "=AMOUNT", { AMOUNT: value, TOTAL: value, RECEIVED: value }, "AMOUNT");
}

/** Owner 1 Dec 2026: the one row warning the worksheet shows while typing. */
export const PAYMENT_EXCEEDS = "The payment exceeds the balance left.";

export function prepareReceipts(drafts: ReceiptDraft[], views: Record<string, CalculatorBookingView>, formula: string | null) {
  const projected = new Map<string, bigint>();
  const seen = new Set<string>();
  return drafts.map((draft) => {
    const view = views[draft.bookingId];
    const received = projected.get(draft.bookingId) ?? toUnits(view?.received ?? "0");
    const available = TOTAL_UNITS - received;
    const points = draft.saved ? draft.recordedPoints : pointsForAmount(draft.amount, formula) ?? "";
    let units = 0n;
    let error = "";
    if (view && !draft.saved) {
      if (view.status !== "BOOKED") error = view.status === "PAYMENT_COMPLETED" ? "This booking is fully paid." : "This booking cannot accept payments.";
      else if (view.activeProcess !== "NONE") error = "Complete the open booking change first.";
      else if (!view.instalments.length) error = "Set up an instalment schedule on the booking first.";
      else if (draft.amount) {
        if (!points) error = formula === "" ? "Enter the S.F. above." : "Check the amount and S.F.";
        if (points && view.tokens) {
          const basis = pointUnits(view.tokens);
          const numerator = pointUnits(points) * TOTAL_UNITS;
          units = numerator / basis;
          if (numerator > available * basis) error = PAYMENT_EXCEEDS;
          else if (!units) error = "The payment is too small to record.";
        } else if (points) error = "Save this plot's price in Total amt & CM first.";
        // A bank reference is unique across all payments, so one row per reference.
        const ref = draft.reference.replace(/\s+/g, "").toLowerCase();
        if (!error) {
          if (!ref) error = "Enter the Payment Reference No.";
          else if (seen.has(ref)) error = "This reference is already in another row.";
          else if (!draft.date || draft.date > istDay(new Date())) error = "Choose today or an earlier payment date.";
          else if (draft.payerReference.trim() && !draft.payerName.trim()) error = "Enter the name of the person who paid.";
          else if ([draft.reference, draft.payerName, draft.payerReference].some(monetaryText)) error = MONETARY_TEXT_REFUSAL;
        }
        if (!error && units > 0n) seen.add(ref);
      }
    }
    const ready = !!view && !error && units > 0n;
    if (ready) projected.set(draft.bookingId, received + units);
    return { draft, view, error, ready, units, points };
  });
}
