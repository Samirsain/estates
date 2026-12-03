"use client";

// MD worksheet. Private amounts are used only for the in-browser calculation.

import React from "react";
import { ChevronDown } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { emptyReceipt, PAYMENT_EXCEEDS, pointsForAmount, prepareReceipts, type ReceiptDraft } from "./receipt-queue";
import type { StaffRole } from "@/lib/security/permissions";
import { formatIst, istDay } from "@/lib/tasks";
import {
  cmFromPercent,
  cmRowStep,
  formatPercentTyping,
  formatRupeeTyping,
  shownCm,
  totalFromRate,
  fromUnits,
  instalmentRows,
  openingBalance,
  paymentSummary,
  PAYMENT_DECISION_REASONS,
  pct,
  tokensForPercent,
  toUnits,
  type InstalmentRow,
} from "@/lib/domain/payment-percent";
import {
  approveVerifiedPaymentAction,
  loadCalculatorBookingsAction,
  loadProjectCommissionAction,
  loadStartableCommissionAction,
  payCommissionAction,
  removeCommissionAction,
  reversePaymentAction,
  saveCommissionPayoutAction,
  startCommissionAction,
  savePlotTokensAction,
  type CalculatorBookingView,
} from "./actions";
import type { WorksheetCommission } from "@/lib/services/worksheet-commission-service";
import { earlyPayable } from "@/lib/domain/commission";

type BookingOption = {
  id: string;
  bookingNumber: string;
  projectId: string;
  project: string;
  plot: string;
  plotType: string;
  status: string;
  /** The booking's Customer, or its Member when booked without a Customer. */
  person: string;
  personId: string | null;
  personType: "Customer" | "Member";
  /** The plot's sq ft and the booking's frozen PLC %, for the rate-per-sq-ft fill (owner, 2 Dec 2026). */
  areaSqFt: string;
  plcPercent: string;
};

const SELECT = "h-10 w-full rounded-lg border border-input bg-card px-3 text-sm focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50";

const paymentValue = (basis: string | null, units: bigint) =>
  basis ? `${tokensForPercent(basis, units)} Pts` : pct(units);
const day = (d: string) => formatIst(`${d}T00:00:00+05:30`);

type Prepared = ReturnType<typeof prepareReceipts>[number];
// Owner 1 Dec 2026: headings in caps (CSS), Payments → Received, Amount → Amt, Reference No. → Ref.No., no rupee sign.
// 2 Dec 2026: Customer / Member beside the plot, like Member in CM, so the right booking is plain while recording.
// 2 Dec 2026: no Pts column on screen (points are still worked out and saved).
const COLUMNS = ["Plot", "Customer / Member", "Amt", "Date", "Ref.No.", "Record"];
// Owner 30 Nov 2026: plot points use the S.F. above (1 Dec: not shown as a column); CM is the plot's commission in rupees, saved with the price.
// 1 Dec 2026: caption "Total amt & CM" (was New plot price). 2 Dec: Pts and CM-PTS no longer shown (Amt still saves as points through the S.F. above).
const NEW_PLOT_COLUMNS = ["Plot", "Amt", "CM", "Date", "Record"];
// cm null = not typed yet: the box shows the saved CM or the Project's default rate (shownCm).
const emptySetup = () => ({ total: "", cm: null as string | null, date: istDay(new Date()), message: "" });
// 1 Dec 2026: table and amount heading "CM", "Paid to" → "Member", "Paid on" → "Date"; every button reads RECORD (caps).
const COMMISSION_COLUMNS = ["Plot", "Member", "CM", "Date", "Ref.No.", "Record"];
const typeLabel = (t: string) => t.toLowerCase().split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
type Payout = { amount: string; paidOn: string; reference: string; message: string };
const emptyPayout = (): Payout => ({ amount: "", paidOn: istDay(new Date()), reference: "", message: "" });
const CELL = "border-r px-3 py-1 align-middle last:border-r-0 focus-within:bg-secondary/40";
// Owner 1 Dec 2026: the same margins, padding and widths in every table.
const FIELD = "h-9 w-full";
const RECORD = "min-w-20 uppercase";

export default function PaymentCalculatorClient({ role, actorName, staffAccountId, bookings, initialBookingId, expiresAt }: {
  role: StaffRole; actorName: string; staffAccountId: string; bookings: BookingOption[]; initialBookingId: string | null; expiresAt: number;
}) {
  const initialBooking = bookings.find((booking) => booking.id === initialBookingId);
  const initialId = initialBooking?.id;
  const [projectId, setProjectId] = React.useState(initialBooking?.projectId ?? "");
  const [useFormula, setUseFormula] = React.useState(false);
  const [sf, setSf] = React.useState("");
  // New plot price, per booking: its own total and its own S.F., apart from the receipts' S.F.
  const [setups, setSetups] = React.useState<Record<string, ReturnType<typeof emptySetup>>>({});
  // Owner 2 Dec 2026: "%" on the CM heading — CM boxes take a % of the plot total; rupees are still what is saved.
  const [cmPercent, setCmPercent] = React.useState(false);
  // Owner 2 Dec 2026: one rate per sq ft (AMT ☑ SQFT) and one CM % fill every row still in the table.
  // They only fill: each row is saved by its own RECORD. The rate never leaves the browser.
  const [sqftOn, setSqftOn] = React.useState(false);
  const [rate, setRate] = React.useState("");
  const [cmBar, setCmBar] = React.useState("");
  // Worksheet commission (owner, 30 Nov 2026): one rupee total per line, paid once.
  const [commission, setCommission] = React.useState<WorksheetCommission[]>([]);
  // Owner 3 Dec 2026 (A): booked Plots with no sale line whose CM can be started here.
  const [startable, setStartable] = React.useState<string[]>([]);
  const [payouts, setPayouts] = React.useState<Record<string, Payout>>({});
  const payKeys = React.useRef(new Map<string, { payload: string; key: string }>());
  const [drafts, setDrafts] = React.useState(() => initialBooking ? [emptyReceipt(1, initialBooking.projectId, initialBooking.id)] : []);
  const [views, setViews] = React.useState<Record<string, CalculatorBookingView>>({});
  const [active, setActive] = React.useState(1);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const [reloadErrors, setReloadErrors] = React.useState<Record<string, string>>({});
  const counter = React.useRef(1);
  const writing = React.useRef(false);
  const pendingFocus = React.useRef<number | null>(null);
  const table = React.useRef<HTMLTableElement>(null);
  const keys = React.useRef(new Map<number, { payload: string; key: string }>());
  const loads = React.useRef(new Map<string, number>());
  const projects = React.useMemo(() =>
    Array.from(new Map(bookings.map((booking) => [booking.projectId, booking.project])))
      .sort((a, b) => a[1].localeCompare(b[1])), [bookings]);
  const projectBookings = bookings.filter((booking) => booking.projectId === projectId);
  const projectDrafts = drafts.filter((draft) => draft.projectId === projectId);
  const formula = useFormula ? sf.trim() : null;
  const prepared = prepareReceipts(projectDrafts, views, formula);
  // Owner 2 Dec 2026: lines not yet Ready that MD may pay early (Payment Pending, Recovery Review) show too.
  // Every unpaid line (owner, 2 Dec 2026): any plot's CM can be edited or removed later; only Ready / early-payable ones pay.
  const dueCommission = commission.filter((c) => c.payment === "NOT_PAID");
  const newPlots = projectBookings.filter((b) => {
    const v = views[b.id];
    return v && !v.tokens && v.status === "BOOKED" && v.activeProcess === "NONE";
  });
  const ready = prepared.filter((row) => row.ready);
  const selected = projectDrafts.find((row) => row.id === active);
  const view = selected && views[selected.bookingId];
  const chosen = selected && projectBookings.find((b) => b.id === selected.bookingId);

  const load = React.useCallback(async (...ids: string[]) => {
    const versions = ids.map((id) => {
      const version = (loads.current.get(id) ?? 0) + 1;
      loads.current.set(id, version);
      return version;
    });
    const results = await loadCalculatorBookingsAction(ids).catch(() => null);
    // A newer load of the same booking wins; this one only fills the rest.
    const found = ids.flatMap((id, i) => versions[i] === loads.current.get(id) ? [[id, results?.[i] ?? null] as const] : []);
    setViews((all) => {
      const next = { ...all };
      for (const [id, result] of found) if (result) next[id] = result; else delete next[id];
      return next;
    });
    setReloadErrors((all) => ({ ...all, ...Object.fromEntries(found.map(([id, result]) => [id, result ? "" : "Booking could not be loaded."])) }));
  }, []);

  React.useEffect(() => {
    if (initialId) void load(initialId);
  }, [initialId, load]);

  React.useEffect(() => {
    function clear() {
      setViews({}); setDrafts([]); setNotice(""); setSf(""); setSetups({}); setCommission([]); setStartable([]); setPayouts({});
      payKeys.current.clear();
      loads.current.clear(); keys.current.clear();
    }
    function expire() {
      if (Date.now() >= expiresAt) { clear(); window.location.replace("/dashboard"); }
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
      else expire();
    }
    const timer = window.setTimeout(expire, Math.max(0, expiresAt - Date.now()));
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", expire);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [expiresAt]);

  React.useEffect(() => {
    if (pendingFocus.current === null) return;
    const row = table.current?.querySelector<HTMLTableRowElement>(`[data-row="${pendingFocus.current}"]`);
    // A row with its plot set focuses Amount, which unlocks once the booking has loaded.
    const target = row?.querySelector<HTMLElement>("summary, input:not(:disabled)") ?? (row?.tabIndex === 0 ? row : null);
    if (!target) return;
    target.focus();
    pendingFocus.current = null;
  }, [drafts, views]);

  function change(id: number, patch: Partial<ReceiptDraft>) {
    setDrafts((all) => all.map((row) => row.id === id ? { ...row, message: "", ...patch } : row));
  }
  function appendRow(project: string, bookingId = "") {
    const id = ++counter.current;
    const row = emptyReceipt(id, project, bookingId);
    pendingFocus.current = id;
    setDrafts((all) => [...all, row]);
    setActive(id);
    setNotice("");
  }
  async function loadCommission(project: string) {
    const [lines, open] = await Promise.all([
      loadProjectCommissionAction(project).catch(() => []),
      loadStartableCommissionAction(project).catch(() => []),
    ]);
    setCommission(lines);
    setStartable(open);
  }
  function payoutOf(c: WorksheetCommission): Payout {
    return payouts[c.recordId] ?? { ...emptyPayout(), amount: c.amount ? formatRupeeTyping(c.amount) : "" };
  }
  function editPayout(c: WorksheetCommission, patch: Partial<Payout>) {
    setPayouts((all) => ({ ...all, [c.recordId]: { ...(all[c.recordId] ?? payoutOf(c)), message: "", ...patch } }));
  }
  /** The one CM button (cmRowStep): CM 0 removes, a Ref.No. pays, otherwise a changed CM is only saved. */
  const stepOf = (c: WorksheetCommission, payout: Payout) => cmRowStep({ amount: payout.amount, saved: c.amount, reference: payout.reference,
    paidOn: payout.paidOn, today: istDay(new Date()), payable: c.eligibility === "READY" || earlyPayable(c) });
  async function recordCommission(c: WorksheetCommission) {
    if (writing.current) return;
    const payout = payoutOf(c);
    const step = stepOf(c, payout);
    if (!step) return;
    // Owner 2 Dec 2026: no reason box; Paid Early still stores a remark, so the worksheet sends a fixed one.
    const early = c.eligibility !== "READY";
    const input = { recordId: c.recordId, amount: payout.amount, paidOn: payout.paidOn, reference: payout.reference.trim(), early, reason: early ? "Paid early by MD" : "" };
    const payload = JSON.stringify(input);
    let attempt = payKeys.current.get(c.recordId);
    if (!attempt || attempt.payload !== payload) {
      attempt = { payload, key: crypto.randomUUID() };
      payKeys.current.set(c.recordId, attempt);
    }
    writing.current = true;
    setBusy(true);
    try {
      // Owner 2 Dec 2026: one button per CM row — a new or changed amount is saved first, then paid when paying.
      let result = step === "REMOVE" ? await removeCommissionAction(c.recordId) : null;
      if (step !== "REMOVE" && payout.amount !== (c.amount ? formatRupeeTyping(c.amount) : "")) result = await saveCommissionPayoutAction(c.recordId, payout.amount);
      if (step === "PAY" && (!result || result.ok)) result = await payCommissionAction(input, attempt.key);
      if (!result) return;
      if (result.ok) {
        payKeys.current.delete(c.recordId);
        setPayouts((all) => { const next = { ...all }; delete next[c.recordId]; return next; });
        setNotice(result.message);
      } else editPayout(c, { message: result.error });
      await loadCommission(projectId);
    } catch { editPayout(c, { message: "Could not confirm the payment. Reload the worksheet to check." }); }
    finally { setBusy(false); writing.current = false; }
  }
  function selectProject(id: string) {
    setProjectId(id);
    void loadCommission(id);
    setNotice("");
    const first = drafts.find((row) => row.projectId === id);
    if (first) { setActive(first.id); return; }
    // First open: one row per booked plot with payment still pending, in plot order.
    const pending = bookings.filter((b) => b.projectId === id && b.status === "booked")
      .sort((a, b) => a.plot.localeCompare(b.plot, undefined, { numeric: true }));
    if (!pending.length) {
      appendRow(id);
      setNotice("No booked plots with payment pending in this project.");
      return;
    }
    const rows = pending.map((b) => emptyReceipt(++counter.current, id, b.id));
    setDrafts((all) => [...all, ...rows]);
    setActive(rows[0].id);
    pendingFocus.current = rows[0].id;
    void load(...pending.map((b) => b.id));
  }
  function selectPlot(id: number, bookingId: string) {
    change(id, emptyReceipt(id, projectId, bookingId));
    setActive(id);
    void load(bookingId);
  }
  async function record(list: Prepared[]) {
    if (writing.current || !list.length || list.some((r) => !r.ready)) return;
    writing.current = true;
    setBusy(true);
    setNotice("");
    const balances = new Map<string, string>();
    let saved = 0;
    try {
      for (const { draft, view: booking, units } of list) {
        const expectedReceived = balances.get(booking.id) ?? booking.received;
        const input = { bookingId: booking.id, plotId: booking.plotId, percent: fromUnits(units),
          expectedReceived, reference: draft.reference.trim(), payerName: draft.payerName.trim(),
          payerReference: draft.payerReference.trim(), paidOn: draft.date };
        const payload = JSON.stringify(input);
        let attempt = keys.current.get(draft.id);
        if (!attempt || attempt.payload !== payload) {
          attempt = { payload, key: crypto.randomUUID() };
          keys.current.set(draft.id, attempt);
        }
        const result = await approveVerifiedPaymentAction({ ...input, idempotencyKey: attempt.key }).catch(() => ({
          ok: false as const, error: "Save could not be confirmed. Check payment history before retrying.",
        }));
        if (!result.ok) {
          change(draft.id, { message: result.error });
          break;
        }
        saved++;
        balances.set(booking.id, fromUnits(toUnits(expectedReceived) + units));
        // Owner 1 Dec 2026: the row empties for the next receipt at once, as after a refresh;
        // the recorded payment shows in the booking's history and the notice below.
        change(draft.id, emptyReceipt(draft.id, draft.projectId, draft.bookingId));
        keys.current.delete(draft.id);
      }
      await load(...new Set(list.map((row) => row.draft.bookingId)));
      if (saved) setNotice(`${saved} payment${saved === 1 ? "" : "s"} recorded.${saved < list.length ? " Remaining rows are still open." : ""}`);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  /** The booking's open sale-commission line, which CM sets (a booking has at most one). */
  // An unpaid line, or one the MD removed (listed as CANCELLED): the worksheet decides a plot's
  // commission, so a removed one can be set again here (owner, 2 Dec 2026).
  const commissionLineOf = (bookingId: string) => commission.find((c) => c.bookingId === bookingId && (c.payment === "NOT_PAID" || c.payment === "CANCELLED"));
  const removedLine = (bookingId: string) => commissionLineOf(bookingId)?.payment === "CANCELLED";
  /** A CM box shows for a line, or for a booked Plot whose commission can start here. */
  const takesCm = (bookingId: string) => Boolean(commissionLineOf(bookingId)) || startable.includes(bookingId);
  function setupOf(bookingId: string) {
    const line = commissionLineOf(bookingId);
    return setups[bookingId] ?? emptySetup();
  }
  /** The rate fills each row's Amt: sq ft × rate + its PLC %. Rows stay editable; a new rate refills them. */
  function fillRate(next: string) {
    setRate(next);
    setSetups((all) => {
      const out = { ...all };
      for (const b of newPlots) {
        const total = totalFromRate(b.areaSqFt, next, b.plcPercent);
        if (total) out[b.id] = { ...withCm(all[b.id] ?? emptySetup(), b.id, total, cmBar), message: "", total };
      }
      return out;
    });
  }
  /** A row with the CM % applied: the CM box shows rupees, that % of the row's Amt (owner, 2 Dec 2026). */
  function withCm(row: ReturnType<typeof emptySetup>, bookingId: string, total: string, percent: string) {
    // A removed commission is never brought back by a fill: only a CM typed in its own row does that.
    if (!percent || !takesCm(bookingId) || removedLine(bookingId)) return row;
    return { ...row, cm: cmFromPercent(total, percent) ?? "" };
  }
  /** One % for every row's CM; each row shows the rupees. Empty goes back to each row's default. */
  function fillCm(next: string) {
    setCmBar(next);
    setSetups((all) => {
      const out = { ...all };
      for (const b of newPlots) {
        if (!takesCm(b.id) || removedLine(b.id)) continue;
        const row = all[b.id] ?? emptySetup();
        out[b.id] = next === "" ? { ...row, message: "", cm: null } : { ...withCm(row, b.id, row.total, next), message: "" };
      }
      return out;
    });
  }
  /** The "%" tick only opens the one-% box; the rows keep their rupees. */
  function switchCmPercent(on: boolean) {
    setCmPercent(on);
    if (!on) setCmBar("");
  }
  function editSetup(bookingId: string, patch: Partial<ReturnType<typeof emptySetup>>) {
    const base = setupOf(bookingId);
    setSetups((all) => ({ ...all, [bookingId]: { ...(all[bookingId] ?? base), message: "", ...patch } }));
  }
  async function saveSetup(booking: CalculatorBookingView, points: string, setOn: string, cm: string) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    try {
      const result = await savePlotTokensAction(booking.id, booking.plotId, points, setOn);
      if (result.ok) {
        // The price is saved, so the plot leaves this table: any CM outcome goes to the notice.
        const line = commissionLineOf(booking.id);
        // CM 0 removes an unpaid commission; any other CM sets it (and brings back a removed one).
        const zero = cm.trim() !== "" && Number(cm.replace(/,/g, "")) === 0;
        const saved = !cm.trim()
          ? null
          : !line
            ? !zero && startable.includes(booking.id) ? await startCommissionAction(booking.id, cm) : null
          : zero
            ? line.payment === "NOT_PAID" ? await removeCommissionAction(line.recordId) : null
            : await saveCommissionPayoutAction(line.recordId, cm);
        setSetups((all) => { const next = { ...all }; delete next[booking.id]; return next; });
        setNotice(saved && !saved.ok ? `${result.message} CM not saved: ${saved.error}` : saved ? `${result.message} ${zero ? "CM removed." : "CM saved."}` : result.message);
        await loadCommission(projectId);
      } else editSetup(booking.id, { message: result.error });
      await load(booking.id);
    } catch { editSetup(booking.id, { message: "Could not confirm the save. Reload the worksheet to check." }); }
    finally { setBusy(false); writing.current = false; }
  }

  async function decide(action: () => ReturnType<typeof reversePaymentAction>) {
    if (!view || writing.current) return false;
    writing.current = true;
    setBusy(true);
    try {
      const result = await action();
      setNotice(result.ok ? result.message : result.error);
      if (result.ok) await load(view.id);
      return result.ok;
    } catch { setNotice("Could not confirm the change. Check payment history."); return false; }
    finally { writing.current = false; setBusy(false); }
  }

  const schedule = view ? instalmentRows(view.instalments) : [];
  const summary = view && paymentSummary(schedule, view.received);
  const opening = view ? openingBalance(view.received, view.entries.filter((e) => e.status === "CONFIRMED" && !e.oldPlot).map((e) => e.percent)) : 0n;
  return (
    <AppShell role={role} actorName={actorName} staffAccountId={staffAccountId}>
      <div className="w-full min-w-0 space-y-4 print:hidden">
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold uppercase tracking-tight">Payment worksheet</h1>
          <Button className="uppercase" disabled={busy || !projectId} onClick={() => appendRow(projectId, selected?.bookingId)}>Add row</Button>
        </header>
        <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
          <label className="grid min-w-0 max-w-full gap-1 text-sm font-medium">Project
            <select className={SELECT} disabled={busy || !projects.length} value={projectId} onChange={(e) => selectProject(e.target.value)}>
              <option value="" disabled>{projects.length ? "Choose a project" : "No projects with bookings"}</option>
              {projects.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <div className="flex min-h-10 items-center gap-2">
            <label className="flex items-center gap-2 whitespace-nowrap text-sm">
              <input type="checkbox" className="accent-primary" checked={useFormula} disabled={busy || !projectId} onChange={(e) => setUseFormula(e.target.checked)} />
              S.F.
            </label>
            {useFormula && <div className="w-44"><Input aria-label="S.F. formula" autoComplete="off"
              maxLength={160} disabled={busy} value={sf} onChange={(e) => setSf(e.target.value)} /></div>}
          </div>
        </div>
        {projectId && <div className="max-w-full overflow-x-auto rounded-lg border bg-card">
          <table ref={table} aria-label="Payment entries" className={SHEET}>
            <caption className="border-b px-3 py-2 text-left text-sm font-medium uppercase">Received</caption>
            <SheetColumns />
            <thead className="bg-secondary/60 text-xs uppercase">
              <tr>{COLUMNS.map((title) => <th key={title} scope="col" className="whitespace-nowrap border-b border-r px-3 py-2 font-medium last:border-r-0 last:text-center">{title}</th>)}</tr>
            </thead>
            <tbody>{!projectDrafts.length && <tr><td colSpan={COLUMNS.length} className="px-3 py-4 text-sm text-muted-foreground">Use Add row to enter a receipt.</td></tr>}{prepared.map((row, index) => {
              const { draft, view: booking } = row;
              const locked = busy || draft.saved || booking?.status !== "BOOKED" || booking.activeProcess !== "NONE";
              const plot = projectBookings.find((option) => option.id === draft.bookingId);
              // Owner 1 Dec 2026: while typing, only an over-payment warns; other checks just keep Record off.
              // A failed Record or load still says why.
              const warning = draft.message || (row.error === PAYMENT_EXCEEDS ? row.error : "") || reloadErrors[draft.bookingId];
              return <React.Fragment key={draft.id}>
                <tr data-row={draft.id} aria-label={`Receipt row ${index + 1}`} tabIndex={draft.saved ? 0 : undefined} className="border-b" onClick={() => setActive(draft.id)} onFocus={() => setActive(draft.id)} onKeyDown={moveAcrossSheet}>
                  <td data-sheet-cell className={CELL}>
                    {draft.bookingId ? plot && <PlotLabel plot={plot} /> :
                      <PlotPicker bookings={projectBookings} busy={busy} choose={(id) => selectPlot(draft.id, id)} />}
                  </td>
                  <td className={CELL}>{plot && <>
                    <span className="block break-words"><strong>{plot.personId ?? "—"}</strong> {plot.person}</span>
                    <span className="block text-xs text-muted-foreground">{plot.bookingNumber} · {plot.personType}</span>
                  </>}</td>
                  <td data-sheet-cell className={CELL}>{!draft.saved &&
                    <Input aria-label="Amount" className={FIELD} inputMode="decimal" autoComplete="off" value={draft.amount}
                      disabled={locked} onChange={(e) => change(draft.id, { amount: formatRupeeTyping(e.target.value) })} />}</td>
                  <td data-sheet-cell className={CELL}><Input aria-label="Receipt date" className={FIELD} type="date" disabled={locked} value={draft.date} max={istDay(new Date())} onChange={(e) => change(draft.id, { date: e.target.value })} /></td>
                  <td data-sheet-cell className={CELL}><Input aria-label="Payment Reference No." className={FIELD} maxLength={60} autoComplete="off" disabled={locked}
                    value={draft.reference} onChange={(e) => change(draft.id, { reference: e.target.value })} /></td>
                  <td data-sheet-cell className={`${CELL} text-center`}>
                    {draft.saved ? <span className="font-medium">Recorded</span> : <Button className={RECORD} size="sm" disabled={!row.ready || busy} onClick={() => record([row])}>Record</Button>}
                  </td>
                </tr>
                {warning && !draft.saved && <tr><td colSpan={COLUMNS.length} className="border-b px-3 py-1.5 text-xs text-destructive" role="status">
                  Row {index + 1} · {warning}
                  {reloadErrors[draft.bookingId] && <button className="ml-2 underline" onClick={() => load(draft.bookingId)}>Retry</button>}
                </td></tr>}
              </React.Fragment>;
            })}</tbody>
          </table>
        </div>}
        {/* Plots with no saved price yet: entered once, each with its own S.F. Empty S.F. = the total itself. */}
        {!!newPlots.length && <div className="max-w-full overflow-x-auto rounded-lg border bg-card">
          <table className={SHEET}>
            <caption className="border-b px-3 py-2 text-left text-sm font-medium uppercase">Total amt &amp; CM</caption>
            <SheetColumns widths={FIVE} />
            <thead className="bg-secondary/60 text-xs uppercase">
              <tr>{NEW_PLOT_COLUMNS.map((title, i) => <th key={i} scope="col" className="whitespace-nowrap border-b border-r px-3 py-2 font-medium last:border-r-0 last:text-center">
                {title === "CM" ? <div className="flex items-center gap-2">
                  <label className="flex shrink-0 items-center gap-2">CM
                    <input type="checkbox" className="accent-primary" aria-label="One CM % for every plot" checked={cmPercent} disabled={busy} onChange={(e) => switchCmPercent(e.target.checked)} />%
                  </label>
                  {cmPercent && <div className="relative min-w-0 flex-1 normal-case">
                    <Input aria-label="CM % for every plot" className="h-7 pr-6 text-xs" inputMode="decimal" autoComplete="off" placeholder="% all"
                      disabled={busy} value={cmBar} onChange={(e) => fillCm(formatPercentTyping(e.target.value))} />
                    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted-foreground">%</span>
                  </div>}
                </div> : title === "Amt" ? <div className="flex items-center gap-2">
                  <label className="flex shrink-0 items-center gap-2">Amt
                    <input type="checkbox" className="accent-primary" aria-label="Fill Amt from a rate per sq ft" checked={sqftOn} disabled={busy} onChange={(e) => setSqftOn(e.target.checked)} />Sqft
                  </label>
                  {sqftOn && <Input aria-label="Rate per sq ft for every plot" className="h-7 min-w-0 flex-1 text-xs normal-case" inputMode="decimal" autoComplete="off"
                    placeholder="Rate" disabled={busy} value={rate} onChange={(e) => fillRate(formatRupeeTyping(e.target.value))} />}
                </div> : title}
              </th>)}</tr>
            </thead>
            <tbody>{newPlots.map((plot) => {
              const setup = setupOf(plot.id);
              const line = commissionLineOf(plot.id);
              const points = pointsForAmount(setup.total, formula);
              // Owner 2 Dec 2026: CM starts at the Project's default rate (e.g. 1%) of the total until the MD changes it.
              // A removed commission starts empty, so pressing RECORD for the price alone never brings it back.
              const removed = line?.payment === "CANCELLED";
              const cm = setup.cm ?? (line && !removed ? shownCm({ total: setup.total, saved: line.amount, percent: line.percent, inPercent: false }) : "");
              const cmRupees = cm;
              const problem = setup.message || (setup.total && !points ? (formula === "" ? "Enter the S.F. above." : "Check the plot total and S.F.") : "") ||
                (!setup.date || setup.date > istDay(new Date()) ? "Choose today or an earlier price date." : "") ||
                (line && cm && !cmRupees ? "Check the CM %." : "");
              return <React.Fragment key={plot.id}>
                <tr className="border-b">
                  <td className={CELL}><PlotLabel plot={plot} /></td>
                  <td className={CELL}>
                    <Input aria-label={`Plot total for plot ${plot.plot}`} className={FIELD} inputMode="decimal" autoComplete="off"
                      disabled={busy} value={setup.total} onChange={(e) => {
                        const total = formatRupeeTyping(e.target.value);
                        editSetup(plot.id, cmPercent && cmBar ? { total, cm: withCm(setup, plot.id, total, cmBar).cm } : { total });
                      }} />
                  </td>
                  <td className={CELL}>{line || takesCm(plot.id) ? <div className="relative">
                    <Input aria-label={`CM (commission) for plot ${plot.plot}`} className={FIELD} inputMode="decimal"
                      autoComplete="off" placeholder={removed ? "Removed" : "Not set"} disabled={busy} value={cm}
                      onChange={(e) => editSetup(plot.id, { cm: formatRupeeTyping(e.target.value) })} />
                  </div> : "—"}</td>
                  <td className={CELL}><Input aria-label={`Price date for plot ${plot.plot}`} className={FIELD} type="date" disabled={busy}
                    value={setup.date} max={istDay(new Date())} onChange={(e) => editSetup(plot.id, { date: e.target.value })} /></td>
                  <td className={`${CELL} text-center`}><Button className={RECORD} size="sm" aria-label={`Record plot ${plot.plot} price`} disabled={busy || !points || !!problem}
                    onClick={() => points && saveSetup(views[plot.id], points, setup.date, cmRupees ?? "")}>Record</Button></td>
                </tr>
                {/* Owner 1 Dec 2026: no typing warnings here; only a failed Save says why. */}
                {setup.message && <tr><td colSpan={NEW_PLOT_COLUMNS.length} className="border-b px-3 py-1.5 text-xs text-destructive" role="status">
                  Plot {plot.plot} · {setup.message}
                </td></tr>}
              </React.Fragment>;
            })}</tbody>
          </table>
        </div>}
        {/* Sale commission (owner, 30 Nov 2026): only lines that are Ready and unpaid. The MD sets
            one rupee total per line (no S.F.) and pays it once; a paid line leaves the table. */}
        {projectId && <div className="max-w-full overflow-x-auto rounded-lg border bg-card">
          <table className={SHEET}>
            <caption className="border-b px-3 py-2 text-left text-sm font-medium uppercase">CM</caption>
            <SheetColumns />
            <thead className="bg-secondary/60 text-xs uppercase">
              <tr>{COMMISSION_COLUMNS.map((title) => <th key={title} scope="col" className="whitespace-nowrap border-b border-r px-3 py-2 font-medium last:border-r-0 last:text-center">{title}</th>)}</tr>
            </thead>
            <tbody>{!dueCommission.length && <tr><td colSpan={COMMISSION_COLUMNS.length} className="px-3 py-4 text-sm text-muted-foreground">
              No unpaid commission in this project.
            </td></tr>}{dueCommission.map((c) => {
              const payout = payoutOf(c);
              const early = c.eligibility !== "READY";
              const step = stepOf(c, payout);
              const label = step === "REMOVE" ? "Remove" : step === "PAY" && early ? "Pay early" : "Record";
              return <React.Fragment key={c.recordId}>
                <tr className="border-b">
                  {/* Which plot and who: number and type over the project; ID and name over the commission kind. */}
                  <td className={CELL}><PlotLabel plot={{ plot: c.plot, plotType: typeLabel(c.plotType), project: c.project }} /></td>
                  <td className={CELL}>
                    <span className="block break-words"><strong>{c.beneficiaryRef ?? "—"}</strong> {c.beneficiary}</span>
                    <span className="block text-xs text-muted-foreground">{c.type === "DIRECT" ? "Direct" : "Loyalty"}{early &&
                      ` · ${c.eligibility === "MILESTONE_PENDING" ? `waits for ${c.milestonePercent}% paid` : earlyPayable(c) ? "Recovery review" : "On hold"}`}</span>
                  </td>
                  <td className={CELL}><Input aria-label={`Commission for plot ${c.plot}, ${c.beneficiary}`} className={FIELD} inputMode="decimal" autoComplete="off"
                    placeholder="Not set" disabled={busy} value={payout.amount} onChange={(e) => editPayout(c, { amount: formatRupeeTyping(e.target.value) })} /></td>
                  <td className={CELL}><Input aria-label={`Commission paid on, plot ${c.plot}`} className={FIELD} type="date"
                    disabled={busy} value={payout.paidOn} max={istDay(new Date())} onChange={(e) => editPayout(c, { paidOn: e.target.value })} /></td>
                  <td className={CELL}><Input aria-label={`Commission reference, plot ${c.plot}`} className={FIELD} maxLength={60} autoComplete="off"
                    disabled={busy} value={payout.reference} onChange={(e) => editPayout(c, { reference: e.target.value })} /></td>
                  <td className={`${CELL} text-center`}><Button className={label === "Pay early" ? `${RECORD} px-2` : RECORD} size="sm" disabled={busy || !step}
                    variant={step === "REMOVE" ? "destructive" : undefined}
                    aria-label={`${label} CM for plot ${c.plot}, ${c.beneficiary}`} onClick={() => recordCommission(c)}>{label}</Button></td>
                </tr>
                {payout.message && <tr><td colSpan={COMMISSION_COLUMNS.length} className="border-b px-3 py-1.5 text-xs text-destructive" role="status">
                  Plot {c.plot} · {payout.message}
                </td></tr>}
              </React.Fragment>;
            })}</tbody>
          </table>
        </div>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Old Confirm Payment Received: money that did not come from the buyer. */}
          {selected && !selected.saved && selected.bookingId && <details key={selected.id} className="min-w-0 text-xs">
            <summary className="cursor-pointer">Paid by someone other than the buyer? · Plot {projectBookings.find((b) => b.id === selected.bookingId)?.plot}</summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {view && <p className="sm:col-span-2">Buyer: {view.customer}</p>}
              <label className="block">Third-party payer name<Input maxLength={100} autoComplete="off" disabled={busy}
                value={selected.payerName} onChange={(e) => change(selected.id, { payerName: e.target.value })} /></label>
              <label className="block">Payer reference (account / UTR)<Input maxLength={60} autoComplete="off" disabled={busy}
                value={selected.payerReference} onChange={(e) => change(selected.id, { payerReference: e.target.value })} /></label>
            </div>
          </details>}
          {ready.length > 1 && <Button className="uppercase" size="sm" variant="outline" disabled={busy} onClick={() => record(ready)}>Record {ready.length} payments</Button>}
        </div>
        {notice && <p role="status" className="text-sm">{notice}</p>}
        {/* Owner 1 Dec 2026: the selected row's plot, laid out like the sheets, each part under its arrow.
            A recorded payment shows in Payment history at once; a wrong one is reversed there. */}
        {/* Owner 1 Dec 2026: every part names its plot, and Booking details says whose booking it is. */}
        {view && summary && chosen && <div key={view.id} className="space-y-4">
          <Panel title={`Booking details · Plot ${chosen.plot}`}
            columns={["Plot", "Booking No.", "Customer / Member", "Paid", "Balance", "Price date"]}>
            <tr className="border-b">
              <td className={TEXT_CELL}><PlotLabel plot={chosen} /></td>
              <td className={TEXT_CELL}>{chosen.bookingNumber || "—"}</td>
              <td className={TEXT_CELL}>
                <span className="block break-words"><strong>{chosen.personId ?? "—"}</strong> {chosen.person}</span>
                <span className="block text-xs text-muted-foreground">{chosen.personType}</span>
              </td>
              <td className={TEXT_CELL}><strong className="break-all">{paymentValue(view.tokens, summary.received)}</strong></td>
              <td className={TEXT_CELL}><strong className="break-all">{paymentValue(view.tokens, summary.outstanding)}</strong></td>
              <td className={TEXT_CELL}>{view.priceSetOn ? day(view.priceSetOn) : "—"}</td>
            </tr>
          </Panel>
          <Schedule title={`Instalments · Plot ${chosen.plot}`} basis={view.tokens} rows={schedule} revisionWaiting={view.scheduleRevisionWaiting} />
          <History title={`Payment history · Plot ${chosen.plot}`} basis={view.tokens} entries={view.entries} opening={opening} busy={busy} onReverse={["BOOKED","PAYMENT_COMPLETED"].includes(view.status) && view.activeProcess === "NONE" ?
            (id, reason) => decide(() => reversePaymentAction(id, reason, crypto.randomUUID())) : null} />
        </div>}
      </div>
    </AppShell>
  );
}

// The Project is already chosen above the sheet, so a plot shows only its own number and type.
// One plot format in all three tables: number and type over the project's CODE · Name.
function PlotLabel({ plot }: { plot: Pick<BookingOption, "plot" | "plotType" | "project"> }) {
  return <span className="block">
    <span className="block break-words"><strong>{plot.plot}</strong> {plot.plotType}</span>
    <span className="block break-words text-xs text-muted-foreground">{plot.project}</span>
  </span>;
}

// Received, Total amt & CM (new plot price) and CM (commission) share one grid, so their columns line up.
const SHEET = "w-full min-w-[60rem] table-fixed border-collapse text-left text-sm tabular-nums";
const SIX = ["w-[16%]", "w-[19%]", "w-[19%]", "w-[14%]", "w-[20%]", "w-[12%]"];
// Total amt & CM: Plot, Amt, CM line up with the first three columns; Date takes the Date + Ref.No. width.
const FIVE = ["w-[16%]", "w-[19%]", "w-[19%]", "w-[34%]", "w-[12%]"];
function SheetColumns({ widths = SIX }: { widths?: string[] }) {
  return <colgroup>{widths.map((w, i) => <col key={i} className={w} />)}</colgroup>;
}

function PlotPicker({ bookings, busy, choose }: { bookings: BookingOption[]; busy: boolean; choose: (id: string) => void }) {
  const [query, setQuery] = React.useState("");
  const picker = React.useRef<HTMLDetailsElement>(null);
  const matches = bookings.filter((b) => `${b.plot} ${b.plotType} ${b.project} ${b.person} ${b.personId ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const counts = new Map<string, number>();
  for (const plot of bookings) counts.set(plot.plot, (counts.get(plot.plot) ?? 0) + 1);
  return <details ref={picker} className="group">
    <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-2 text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
      Select plot
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
    </summary>
    <Input aria-label="Search plots" type="search" placeholder="Plot or customer" value={query} onChange={(e) => setQuery(e.target.value)} />
    <ul className="max-h-48 overflow-y-auto">{matches.map((b) => <li key={b.id}>
      <button type="button" disabled={busy} className="w-full rounded-md px-2 py-1 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary" onClick={() => {
        if (picker.current) { picker.current.open = false; picker.current.querySelector("summary")?.focus(); }
        setQuery(""); choose(b.id);
      }}><PlotLabel plot={b} />{(counts.get(b.plot) ?? 0) > 1 &&
        <span className="block text-xs text-muted-foreground">{b.person} · {b.status}</span>}</button>
    </li>)}{!matches.length && <li>No matching plots.</li>}</ul>
  </details>;
}

function moveAcrossSheet(event: React.KeyboardEvent<HTMLTableRowElement>) {
  const target = event.target;
  if (!(target instanceof HTMLElement) || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const cell = target.closest<HTMLElement>("[data-sheet-cell]");
  if (!cell || target.closest("details[open]")) return;
  const enter = event.key === "Enter" && target instanceof HTMLInputElement;
  const arrow = event.key === "ArrowRight" || event.key === "ArrowLeft";
  if (!enter && !arrow) return;

  const forward = event.key !== "ArrowLeft";
  if (arrow && !event.altKey) {
    // Keep native date/select editing and text selection inside a cell.
    if (target instanceof HTMLSelectElement) return;
    if (target instanceof HTMLInputElement && target.type !== "checkbox") {
      const edge = forward ? target.value.length : 0;
      if (target.selectionStart !== edge || target.selectionEnd !== edge) return;
    }
  }
  const cells = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-sheet-cell]"));
  const step = forward ? 1 : -1;
  for (let i = cells.indexOf(cell) + step; i >= 0 && i < cells.length; i += step) {
    const field = cells[i].querySelector<HTMLElement>("summary, input:not(:disabled):not([readonly]), select:not(:disabled), button:not(:disabled):not([aria-pressed])");
    if (field) {
      event.preventDefault();
      field.focus();
      return;
    }
  }
}

// Booking details, Instalments and Payment history: the sheets' caps headings, padding and borders.
const TEXT_CELL = `${CELL} h-11`; // as tall as a row with an input
// Owner 1 Dec 2026: each one is closed under its arrow until clicked — open, they show a lot.
function Panel({ title, columns, children }: { title: string; columns: string[]; children: React.ReactNode }) {
  return <details className="group max-w-full overflow-x-auto rounded-lg border bg-card">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium uppercase hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary group-open:border-b [&::-webkit-details-marker]:hidden">
      {title}
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
    </summary>
    <table aria-label={title} className="w-full min-w-[40rem] table-fixed border-collapse text-left text-sm tabular-nums">
      <thead className="bg-secondary/60 text-xs uppercase">
        <tr>{columns.map((title, i) => <th key={i} scope="col" className="whitespace-nowrap border-b border-r px-3 py-2 font-medium last:border-r-0">{title}</th>)}</tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </details>;
}
const emptyRow = (columns: number, text: string) =>
  <tr><td colSpan={columns} className="px-3 py-4 text-sm text-muted-foreground">{text}</td></tr>;

function PaymentDecision({ action, reason, busy, onChange, onCancel, onConfirm }: {
  action: string;
  reason: string;
  busy: boolean;
  onChange: (reason: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <select aria-label={`Reason to ${action.toLowerCase()}`} className={`${SELECT} max-w-56`} disabled={busy} value={reason} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose a reason</option>
        {PAYMENT_DECISION_REASONS.map((item) => <option key={item}>{item}</option>)}
      </select>
      <Button className="uppercase" size="sm" variant="destructive" disabled={busy || !reason} onClick={onConfirm}>{action}</Button>
      <Button className="uppercase" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>
    </div>
  );
}

function Schedule({ title, rows, basis, revisionWaiting }: { title: string; rows: InstalmentRow[]; basis: string | null; revisionWaiting: boolean }) {
  const columns = ["Due date", "Scheduled", "Left", "Status"];
  return (
    <Panel title={title} columns={columns}>
      {revisionWaiting && emptyRow(columns.length, "Schedule revision awaiting approval.")}
      {!rows.length && emptyRow(columns.length, "No instalment schedule.")}
      {rows.map((row) => (
        <tr key={row.seq} className="border-b">
          <td className={TEXT_CELL}>{day(row.dueDay)}</td>
          <td className={TEXT_CELL}><span className="break-all">{paymentValue(basis, row.target)}</span></td>
          <td className={TEXT_CELL}><span className="break-all">{paymentValue(basis, row.pending)}</span></td>
          <td className={TEXT_CELL}>
            {row.payment === "COMPLETE" ? "Paid" : row.due === "OVERDUE" ? <span className="text-destructive">Overdue</span> : row.due === "DUE_TODAY" ? "Due today" : "—"}
          </td>
        </tr>
      ))}
    </Panel>
  );
}

function History({ title, basis, entries, opening, busy, onReverse }: {
  title: string;
  basis: string | null;
  entries: CalculatorBookingView["entries"];
  opening: bigint;
  busy: boolean;
  onReverse: ((entryId: string, reason: string) => Promise<boolean>) | null;
}) {
  const [reversing, setReversing] = React.useState<{ id: string; reason: string } | null>(null);
  const columns = ["Date", "Pts", "Ref.No.", "Status", "Reverse"];

  return (
    <Panel title={title} columns={columns}>
      {!entries.length && !opening && emptyRow(columns.length, "No payments recorded.")}
      {entries.map((entry) => {
        const canReverse = entry.status === "CONFIRMED" && !entry.oldPlot && !!onReverse;
        const status = entry.status === "REVERSED" ? "Reversed" : entry.status === "SUPERSEDED" ? "Corrected" : entry.oldPlot ? "Previous plot" : "Recorded";
        const value = paymentValue(entry.oldPlot ? null : basis, toUnits(entry.percent));
        return (
          <React.Fragment key={entry.id}>
            <tr className="border-b">
              <td className={TEXT_CELL}>{formatIst(entry.paidOn)}</td>
              <td className={TEXT_CELL}><strong className="break-all">{value}</strong></td>
              <td className={TEXT_CELL}><span className="break-all">{entry.reference}</span></td>
              <td className={TEXT_CELL}>{status}</td>
              <td className={`${TEXT_CELL} text-center`}>
                {canReverse && reversing?.id !== entry.id && <Button className={RECORD} size="sm" variant="outline" disabled={busy}
                  aria-label={`Reverse payment of ${formatIst(entry.paidOn)}`} onClick={() => setReversing({ id: entry.id, reason: "" })}>Reverse</Button>}
              </td>
            </tr>
            {onReverse && canReverse && reversing?.id === entry.id && <tr className="border-b"><td colSpan={columns.length} className="px-3 py-1">
              <PaymentDecision action="Reverse payment" reason={reversing.reason} busy={busy}
                onChange={(reason) => setReversing({ id: entry.id, reason })}
                onCancel={() => setReversing(null)}
                onConfirm={async () => { if (await onReverse(entry.id, reversing.reason)) setReversing(null); }} />
            </td></tr>}
          </React.Fragment>
        );
      })}
      {opening !== 0n && <tr className="border-b">
        <td className={TEXT_CELL}>—</td>
        <td className={TEXT_CELL}><strong className="break-all">{paymentValue(basis, opening)}</strong></td>
        <td className={TEXT_CELL}>—</td>
        <td className={TEXT_CELL}>Carried forward</td>
        <td className={TEXT_CELL} />
      </tr>}
    </Panel>
  );
}
