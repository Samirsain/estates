"use client";

// Bookings — design.md §10, §11.
// Actions are hidden by permission for clarity; the server re-checks every one
// and the domain services re-check state on top of that (DESIGN §1).

import React from "react";
import { ACTION_FAILED, safely } from "@/lib/safely";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Layers,
  Percent,
  Plus,
  Receipt,
  Search,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { PersonLink } from "@/components/person-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Section, Stat } from "@/components/record-section";
import { PaymentInstalmentsPanel } from "./payment-instalments-panel";
import HistoryButton from "@/app/members/[id]/history-button";
import ShowMore from "@/app/members/[id]/show-more";
import { Input } from "@/components/ui/input";
import { CityInput } from "@/components/city-input";
import { AADHAAR_INPUT, MOBILE_INPUT, PAN_INPUT } from "@/components/ui/field-formats";
import { Field, Modal, ModalError, inputClass } from "@/components/ui/modal";
import { PersonPicker, personLabel } from "@/components/person-picker";
import { capShare, fillShares, round2, round4, shareRoom, shareSum, splitEqually } from "@/lib/domain/shares";
import {
  addDays,
  fillDatesForward,
  fillForward,
  removeRow,
  scheduleTotal,
} from "@/lib/domain/schedule-edit";
import { earlyPayable, eligibilityLabel, rateLabel } from "@/lib/domain/commission";
import {
  formatIst,
  formatIstDate,
  formatIstDateTime,
  formatDimension,
  formatPlotSize,
  formatQuantity,
  istDay,
  remainingPercent,
  type StaffRole,
} from "@/lib/tasks";
import {
  addBookingCustomerAction,
  cancelBookingAction,
  changeOwnershipSharesAction,
  correctPaymentReceivedAction,
  decideBookingRequestAction,
  decidePrimaryCustomerChangeAction,
  decideScheduleRevisionAction,
  decideSoldByCorrectionAction,
  decidePaymentApprovalAction,
  loadBookingDetail,
  approveBeforeOldRecoveryAction,
  approveCommissionPaidEarlyAction,
  clearRecoveryAction,
  closeAdjustmentAction,
  openRecoveryAction,
  rejectCommissionPaidEarlyAction,
  setOffRecoveryAction,
  requestCommissionPaidEarlyAction,
  markCommissionPaidAction,
  requestPrimaryCustomerChangeAction,
  recordCompletionAction,
  recordFinalBuyersAction,
  reopenDeliveredAction,
  requestSoldByCorrectionAction,
  loadChangePlotOptions,
  decideCancellationAction,
  submitChangePlotAction,
  decideChangePlotAction,
  type CompletionRouteInput,
  reviseBookingRequestAction,
  reviseScheduleAction,
  submitBookingRequestAction,
  type ActionResult,
  type BookingDetail,
  type PartyInput,
  type ScheduleRowInput,
} from "./actions";
import { RemarkSelect } from "@/components/ui/remark-select";
import { fromUnits, toUnits } from "@/lib/domain/payment-percent";

export type BookingRowView = {
  id: string;
  requestNo: string;
  bookingNumber: string | null;
  project: string;
  projectCode: string;
  /** The Booking page links back to its Plot's page. */
  plotId: string;
  plotNumber: string;
  /** CONSTANT_CASE from the schema — pass through `humanise` before showing it. */
  plotType: string;
  /** Feet as stored. Both null on an irregular Plot, which has area only. */
  plotWidthFt: string | null;
  plotLengthFt: string | null;
  plotAreaSqFt: string;
  primaryCustomer: string;
  /** CUS-3390 — absent only on a Person who has not reached one yet. */
  primaryCustomerId: string | null;
  /** Null until the Customer is added to a Booking made without one (CR-029). */
  primaryCustomerPersonId: string | null;
  /** CUSTOMER or MEMBER, frozen with the Booking Request (v2.1 §20). */
  originalClassification: string | null;
  /** v2.1 §15, §16 — the Project commission version frozen on the request. Null = Disabled. */
  commissionTerms: { version: number; direct: string | null; loyalty: string | null } | null;
  /** docss/11 — the Royalty token rate frozen on the request. */
  royaltyTokens: number | null;
  /** MEM-0012, where the buyer holds an Active Member profile today. */
  buyerMemberIdNow: string | null;
  soldByType: string;
  soldByName: string | null;
  /** MEM-0012 or CUS-3390 — the 3% Club sells under no code. */
  soldByCode: string | null;
  soldByPersonId: string | null;
  status: string;
  activeProcess: string;
  paymentReceivedPercent: string;
  /** For reading only: "24.99%" paid, "75.01%" left in the payment trial. */
  paymentShown: { paid: string; left: string };
  bookingDate: string;
  submittedAt: string;
  submittedByRef: string;
  pendingReviewVersion: number | null;
};

export type BookableView = {
  id: string;
  projectId: string;
  projectName: string;
  plotNumber: string;
  plotType: string;
  status: string;
  widthFt: string | null;
  lengthFt: string | null;
  areaSqFt: string;
  areaSqYd: string;
  /** One of the named positions a Plot can hold — see locationChargeLabel. */
  locationCharge: string[];
  /** v2.1 §9 — the Project's Active commission settings; null when none are approved. */
  commissionTerms: { version: number; direct: string | null; loyalty: string | null } | null;
  holdId: string | null;
  holdPersonId: string | null;
  holdPersonName: string | null;
  /** The Hold's buyers when it has more than one; empty means holdPersonId alone. */
  holdParties: PartyInput[];
};

/** Text, date and remark fields at the selects' size (inputClass), so a dialog has one field height. */
const FIELD = "h-9 text-xs max-md:h-10";

/** Filters sit inline and size to their content, unlike a form field. */
const filterClass =
  "h-9 w-auto rounded-lg border border-input bg-card px-3 text-sm max-md:h-10 max-md:min-w-0 max-md:flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

export type PersonView = {
  id: string;
  fullName: string;
  mobileMasked: string;
  /** CUS-3390 / MEM-0012, where the Person holds that profile at all. */
  customerId: string | null;
  memberId: string | null;
};
export type MemberView = { personId: string; memberId: string; fullName: string };

type Permissions = {
  /** Confidential payment trial (revised brief §4.1). */
  paymentTrial: boolean;
  submit: boolean;
  decide: boolean;
  cancel: boolean;
  correctPayment: boolean;
  reviseSchedule: boolean;
  decideSchedule: boolean;
  changeShares: boolean;
  decideCancellation: boolean;
  raiseChangePlot: boolean;
  decideChangePlot: boolean;
  raiseCustomerChange: boolean;
  approveCustomerChange: boolean;
  processCommission: boolean;
  approvePaidEarly: boolean;
  requestPaidEarly: boolean;
  handleRecovery: boolean;
  raiseSoldBy: boolean;
  approveSoldBy: boolean;
  recordFinalBuyers: boolean;
  recordCompletion: boolean;
  reopenDelivered: boolean;
};

const rowButton = "h-7 px-2 text-[11px] max-md:h-9 max-md:px-3 max-md:text-xs";

/** Every column centred under its heading, as on the Customer and Member pages. */
const CTH = "px-2 pb-2 text-center text-[11px] font-medium uppercase tracking-wide text-muted-foreground";
const CTD = "px-2 py-2.5 text-center align-middle";

/** One line of a detail card: a quiet label, and the answer carrying the weight. */
const FACT = "flex items-baseline justify-between gap-3";
const FACT_VALUE = "shrink-0 text-sm font-semibold tabular-nums";

/** "Show N more" only when there are more; a short list is just the list. */
function MaybeMore({ count, children }: { count: number; children: React.ReactNode }) {
  return count > 0 ? <ShowMore count={count}>{children}</ShowMore> : <>{children}</>;
}

/** DIRECT, INVITE_OVERRIDE — read as words, not as constants. */
const humanise = (v: string) => v.charAt(0) + v.slice(1).toLowerCase().replaceAll("_", " ");
/** Trial: a sale commission's rate is private (null) — MD sets it in rupees in the worksheet. */
const rateOf = (c: { percent: string | null }) => (c.percent === null ? "Set by MD" : `${c.percent}%`);
/** A frozen booking term: null = Disabled, "" = private in the trial (loader), else the rate. */
const termRate = (v: string | null) => (v === null ? "Disabled" : v === "" ? "Set by MD" : `${rateLabel(v)}%`);

/**
 * DESIGN §4.2 wording, with one change the owner asked for: everything that is
 * waiting on somebody's decision says Waiting Approval, in those words, on
 * every screen — a Plot, a Booking Request, an Acquisition. "Under Review" was
 * the same state under a different name.
 */
const STATUS_LABEL: Record<string, string> = {
  REQUEST_PENDING: "Waiting Approval",
  REQUEST_REJECTED: "Request Rejected",
  REQUEST_CANCELLED: "Request Cancelled",
  BOOKED: "Booked",
  PAYMENT_COMPLETED: "Payment Completed",
  REFUND_PENDING: "Refund Pending",
  CANCELLED: "Cancelled",
  DELIVERED: "Delivered",
  // The end of a Buyback, and a status like any other here: without a label it
  // printed as BUYBACK_COMPLETED and was missing from the status filter.
  BUYBACK_COMPLETED: "Buyback Completed",
};

/**
 * A process with no label here is not shown at all — Buyback is run and read
 * on Acquisitions, and repeating it against the Booking only crowds the
 * status the Booking is actually in.
 */
const PROCESS_LABEL: Record<string, string> = {
  NONE: "",
  BUYBACK_PENDING: "",
  REFUND_PENDING: "Refund Pending",
  CHANGE_PLOT_PENDING: "Change Plot Under Process",
  PRIMARY_CUSTOMER_CHANGE_UNDER_REVIEW: "Primary Customer Change — Waiting Approval",
  SOLD_BY_CORRECTION_UNDER_REVIEW: "Sold By Correction — Waiting Approval",
  MANAGEMENT_ACTION_REQUIRED: "Selling Buyback/Resale Plot",
};

const PAYMENT_LABEL: Record<string, string> = {
  NOT_PAID: "Not Paid",
  PAID: "Paid",
  PAID_EARLY: "Paid Early",
  ACCOUNTS_ADJUSTMENT_REQUIRED: "Recovery Pending",
  CANCELLED: "Cancelled",
};

const HOLD_LABEL: Record<string, string> = {
  AADHAAR_PENDING: "Aadhaar Pending",
  BANK_VERIFICATION_PENDING: "Bank Verification Pending",
  RERA_PENDING: "RERA Pending",
  RERA_EXPIRED: "RERA Expired",
  MEMBER_COMMISSION_HOLD: "Member Commission Hold",
  MEMBER_DEACTIVATED: "Member Deactivated",
  REFUND_PENDING: "Refund Pending",
  CHANGE_PLOT_PENDING: "Change Plot Pending",
  BUYBACK_PENDING: "Buyback Pending",
  PAYMENT_PENDING: "Payment Pending",
  CLOSER_KYC_PENDING: "Closer KYC Pending",
  CUSTOMER_TERMS_PENDING: "Customer Terms Pending",
  RECOVERY_OUTSTANDING: "Recovery Pending",
  OLD_RECOVERY_PENDING: "Waiting for the old beneficiary's Recovery",
  RECOVERY_CIRCUMVENTION_REVIEW: "Recovery Review",
};

/** v2.1 §9 — one line, the same everywhere a Booking states its terms. */
export function termsLine(t: { version: number; direct: string | null; loyalty: string | null }) {
  const rate = (r: string | null) => (r ? `${rateLabel(r)}%` : "Disabled");
  return `Commission settings v${t.version} · Commission ${rate(t.direct)} · Loyalty Points ${rate(t.loyalty)}`;
}

const SOLD_BY_LABEL: Record<string, string> = {
  THREE_PERCENT_CLUB: "3% Club",
  MEMBER: "Member",
  CUSTOMER: "Customer",
};

const REJECT_REASONS = [
  ["PAYMENT_SCHEDULE_INCORRECT", "Payment Schedule Incorrect"],
  ["INCOMPLETE_DETAILS", "Incomplete Details"],
  ["OTHER", "Other"],
] as const;

const CANCEL_REASONS = ["Payment Not Received", "Loan Denied", "Other"] as const;

/** Everything the row knows about its Status, for the list table's hover. */
function statusTooltip(row: BookingRowView): string {
  const lines = [STATUS_LABEL[row.status] ?? row.status];
  if (PROCESS_LABEL[row.activeProcess]) lines.push(PROCESS_LABEL[row.activeProcess]);
  // The REQ number is off the screens (ID Guide §5); before approval the
  // Booking has no number to show.
  if (row.bookingNumber) lines.push(row.bookingNumber);
  lines.push(`Booking Date: ${formatIstDate(row.bookingDate)}`);
  lines.push(`Submitted by ${row.submittedByRef} on ${formatIst(row.submittedAt)}`);
  lines.push(`Payment Received: ${row.paymentShown.paid}`);
  if (row.pendingReviewVersion !== null) lines.push("Waiting on the Accounts decision");
  return lines.join("\n");
}

function statusVariant(status: string) {
  if (status === "PAYMENT_COMPLETED") return "purple" as const;
  if (status === "BOOKED") return "success" as const;
  if (status === "REQUEST_PENDING") return "warning" as const;
  if (status.startsWith("REQUEST_") || status === "CANCELLED") return "outline" as const;
  return "info" as const;
}

/**
 * A payment percentage with its ceiling enforced in the box.
 *
 * `max` on a number input only blocks the submit — it does nothing to the
 * digits going in, so a field capped at 70 still let 100 be typed and only
 * argued about it afterwards. Clamping on input means the number in the box is
 * always one the record can actually take. The server still decides: this is
 * the courtesy, not the rule (progressAfter refuses anything above 100%).
 *
 * Payment Received and Payment Given are separate datasets and must never be
 * totalled together (prd-complete §1) — but the ceiling on one entry is the same
 * arithmetic on both, so the field is shared and the caller passes its own max.
 */
export function PaymentPercentInput({
  max,
  defaultValue,
}: {
  max: string;
  defaultValue?: string;
}) {
  return (
    <Input
      name="percent"
      type="number"
      step="0.0001"
      min="0.0001"
      max={max}
      defaultValue={defaultValue}
      required
      onInput={(event) => {
        const field = event.currentTarget;
        if (Number(field.value) > Number(max)) field.value = max;
      }}
    />
  );
}

type Dialog =
  | { kind: "NEW"; plotId?: string; personId?: string }
  | { kind: "REVISE"; row: BookingRowView }
  | { kind: "DECIDE"; row: BookingRowView; approve: boolean }
  | { kind: "CANCEL"; row: BookingRowView }
  | { kind: "CORRECT"; row: BookingRowView; entryId: string; percent: string; reference: string }
  | { kind: "SCHEDULE"; row: BookingRowView }
  | { kind: "SCHEDULE_DECIDE"; row: BookingRowView; approve: boolean }
  | { kind: "SHARES"; row: BookingRowView }
  | { kind: "ADD_CUSTOMER"; row: BookingRowView }
  | { kind: "CUSTOMER_CHANGE"; row: BookingRowView }
  | { kind: "CUSTOMER_CHANGE_DECIDE"; row: BookingRowView; approve: boolean }
  | { kind: "COMMISSION_PAY"; row: BookingRowView; recordId: string; label: string; early: boolean }
  | { kind: "COMMISSION_EARLY_APPROVE"; row: BookingRowView; recordId: string; label: string }
  | { kind: "COMMISSION_EARLY_REQUEST"; row: BookingRowView; recordId: string; label: string }
  | { kind: "COMMISSION_EARLY_REJECT"; row: BookingRowView; recordId: string; label: string }
  | { kind: "RECOVERY_OPEN"; row: BookingRowView; recordId: string; label: string }
  | { kind: "BEFORE_RECOVERY_APPROVE"; row: BookingRowView; recordId: string; label: string }
  | { kind: "ADJUSTMENT_CLOSE"; row: BookingRowView; recordId: string; label: string }
  | { kind: "RECOVERY_CLEAR"; row: BookingRowView; recoveryId: string; label: string }
  | { kind: "RECOVERY_SET_OFF"; row: BookingRowView; recoveryId: string; recordId: string; label: string }
  | { kind: "SOLD_BY"; row: BookingRowView }
  | { kind: "SOLD_BY_DECIDE"; row: BookingRowView; approve: boolean }
  | { kind: "PAYMENT_APPROVAL_DECIDE"; row: BookingRowView; approvalId: string; label: string; approve: boolean }
  | { kind: "FINAL_BUYERS"; row: BookingRowView }
  | { kind: "COMPLETION"; row: BookingRowView }
  | { kind: "DELIVER"; row: BookingRowView }
  | { kind: "REOPEN"; row: BookingRowView }
  | { kind: "CANCEL_DECIDE"; row: BookingRowView; approve: boolean }
  | { kind: "CHANGE_PLOT"; row: BookingRowView }
  | { kind: "CHANGE_PLOT_DECIDE"; row: BookingRowView; approve: boolean }
  | null;

export default function BookingsClient({
  role,
  actorName,
  staffAccountId,
  staffRef,
  rows,
  bookable,
  focusId,
  startFor,
  initialOpen,
  people,
  members,
  permissions,
}: {
  role: StaffRole;
  actorName: string;
  staffAccountId: string;
  staffRef: string;
  rows: BookingRowView[];
  bookable: BookableView[];
  /** A Plot id from ?plot=, so Plot Inventory's Book button lands on the form. */
  /** Set on /bookings/[id]: one Booking, full page, instead of the list. */
  focusId: string | null;
  /** A Person id from ?for= on a Customer profile: Start Booking opens for them. */
  startFor?: string | null;
  /** From a Plot's own page: ?open=CANCEL | CHANGE_PLOT starts that on the focused Booking. */
  initialOpen?: string | null;
  people: PersonView[];
  members: MemberView[];
  permissions: Permissions;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [search, setSearch] = React.useState("");
  const projects = React.useMemo(
    // With the code: two Projects may share a name (owner, 18 Nov 2026).
    () => Array.from(new Set(rows.map((r) => `${r.projectCode} · ${r.project}`))).sort(),
    [rows]
  );
  // The Cancel Booking remark is compulsory only when the reason is Other.
  const [cancelReason, setCancelReason] = React.useState("");
  const [dialog, setDialog] = React.useState<Dialog>(() => {
    if (startFor && permissions.submit) return { kind: "NEW", personId: startFor };
    // Opened from the Plot's page on one Booking. Only what that Booking's own
    // buttons would offer is opened, under the same rules.
    const row = focusId ? rows.find((r) => r.id === focusId) : undefined;
    if (!row) return null;
    if (
      initialOpen === "CANCEL" &&
      ["REQUEST_PENDING", "BOOKED", "PAYMENT_COMPLETED"].includes(row.status) &&
      row.activeProcess === "NONE" &&
      permissions.cancel
    ) {
      return { kind: "CANCEL", row };
    }
    if (
      initialOpen === "CHANGE_PLOT" &&
      ["BOOKED", "PAYMENT_COMPLETED"].includes(row.status) &&
      row.activeProcess === "NONE" &&
      permissions.raiseChangePlot
    ) {
      return { kind: "CHANGE_PLOT", row };
    }
    // Add Customer, opened from a Plot or a Member's profile (CR-029).
    if (initialOpen === "ADD_CUSTOMER" && canAddCustomer(row)) return { kind: "ADD_CUSTOMER", row };
    return null;
  });
  const [openId, setOpenId] = React.useState<string | null>(focusId);
  const [detail, setDetail] = React.useState<BookingDetail | null>(null);

  // The full page is one Booking, so its detail is fetched on arrival rather
  // than waiting for a click that no longer exists.
  const focusRow = focusId ? (rows.find((r) => r.id === focusId) ?? null) : null;
  React.useEffect(() => {
    if (focusId) loadBookingDetail(focusId).then(setDetail);
  }, [focusId]);

  const visible = rows.filter(
    (r) =>
      (statusFilter === "ALL" || r.status === statusFilter) &&
      (projectFilter === "ALL" || `${r.projectCode} · ${r.project}` === projectFilter) &&
      (search.trim() === "" ||
        `${r.bookingNumber ?? ""} ${r.requestNo} ${r.project} ${r.plotType} ${r.plotNumber} ${r.primaryCustomer}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()))
  );

  /**
   * Dialogs read `detail` — the submitted snapshot, the live schedule, the
   * parties — and only the row expander used to load it. Opened straight from
   * a row's button, they sat on data nobody had asked for: "Loading…" that
   * never finished. Opening a dialog asks for it too.
   */
  const wanted = React.useRef<string | null>(null);
  async function openDialog(next: Dialog) {
    setDialog(next);
    setNotice(null);
    setCancelReason("");
    if (!next || !("row" in next)) return;
    if (detail?.id === next.row.id) return;
    // The row being acted on becomes the open row, so the panel underneath and
    // the dialog above it are never two different Bookings.
    setOpenId(next.row.id);
    setDetail(null);
    // Only the latest request lands: opening B while A's detail was on its way
    // left B's dialog holding A's Booking. A failed load says so.
    wanted.current = next.row.id;
    try {
      const loaded = await loadBookingDetail(next.row.id);
      if (wanted.current === next.row.id) setDetail(loaded);
    } catch (error) {
      console.error(error);
      setNotice({ kind: "error", text: ACTION_FAILED });
    }
  }

  async function run(action: () => Promise<ActionResult>) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const result = await safely(action);
    setBusy(false);
    setNotice(
      result.ok ? { kind: "ok", text: result.message ?? "Done." } : { kind: "error", text: result.error }
    );
    if (result.ok) {
      setDialog(null);
      if (openId) setDetail(await loadBookingDetail(openId));
      router.refresh();
    }
  }

  const newKey = () => globalThis.crypto.randomUUID();

  /** CR-029 — a live Booking made before its Customer was known takes them here. */
  function canAddCustomer(row: BookingRowView) {
    return (
      !row.primaryCustomerPersonId &&
      permissions.submit &&
      ["REQUEST_PENDING", "BOOKED", "PAYMENT_COMPLETED"].includes(row.status) &&
      row.activeProcess === "NONE"
    );
  }

  /**
   * The one next step on this Booking, beside History — as on the Customer and
   * Member pages. Everything else it allows waits under More.
   */
  function primaryAction(row: BookingRowView) {
    if (row.status === "REQUEST_PENDING" && permissions.decide) {
      return (
        <Button size="sm" onClick={() => openDialog({ kind: "DECIDE", row, approve: true })}>
          Review
        </Button>
      );
    }
    // Paid in full: the one step left is the legal end of the sale (owner,
    // 28 Oct 2026). The form asks for both halves — the final buyers and the
    // route — as Plot Inventory's Deliver did.
    if (row.status === "PAYMENT_COMPLETED" && permissions.recordFinalBuyers && permissions.recordCompletion) {
      return (
        <Button size="sm" onClick={() => openDialog({ kind: "DELIVER", row })}>
          Delivered
        </Button>
      );
    }
    return null;
  }

  /** Every other change this Booking allows now, under the same rules as before. */
  function moreMenu(row: BookingRowView) {
    const loaded = detail?.id === row.id ? detail : null;
    // One process at a time (assertProcessFree): while Change Plot, a refund or
    // a Buyback is open, these changes were offered, filled in, then refused.
    const live = ["BOOKED", "PAYMENT_COMPLETED"].includes(row.status) && row.activeProcess === "NONE";
    // Owner 3 Nov — at 100% paid (Payment Completed, Delivered) there is no
    // schedule left to revise and no Sold By to correct.
    const paymentDue = Number(remainingPercent(row.paymentReceivedPercent)) > 0;
    const items: Array<{ label: string; open: Dialog; danger?: boolean }> = [];
    if (row.status === "REQUEST_PENDING" && permissions.submit) items.push({ label: "Revise request", open: { kind: "REVISE", row } });
    if (loaded) {
      if (live && permissions.changeShares) items.push({ label: "Change ownership shares", open: { kind: "SHARES", row } });
      if (live && permissions.raiseCustomerChange && !loaded.customerChanges.some((c) => c.status === "PENDING")) {
        items.push({ label: "Change Primary Customer", open: { kind: "CUSTOMER_CHANGE", row } });
      }
      if (
        live &&
        paymentDue &&
        permissions.raiseSoldBy &&
        !loaded.soldByCorrections.some((c) => c.status === "PENDING")
      ) {
        items.push({ label: "Sold By Correction", open: { kind: "SOLD_BY", row } });
      }
      if (
        live &&
        paymentDue &&
        permissions.reviseSchedule &&
        loaded.scheduleVersions.some((v) => v.status === "ACTIVE") &&
        !loaded.scheduleVersions.some((v) => v.status === "PENDING")
      ) {
        items.push({ label: "Revise Payment Schedule", open: { kind: "SCHEDULE", row } });
      }
      // Owner 3 Nov — one Correct Payment Received here, not on the payment's
      // row and with no Reference No in its name. It opens on the latest
      // confirmed payment; the form picks another when there are several.
      const confirmed = loaded.paymentEntries.filter((e) => e.status === "CONFIRMED");
      if (permissions.correctPayment && confirmed.length > 0) {
        const e = confirmed[0];
        items.push({
          label: "Correct Payment Received",
          open: { kind: "CORRECT", row, entryId: e.id, percent: e.percent, reference: e.reference },
        });
      }
    }
    // PRD §5.1 — Change Plot applies before Delivered, one process at a time.
    if (live && permissions.raiseChangePlot) {
      items.push({ label: "Change Plot", open: { kind: "CHANGE_PLOT", row } });
    }
    if ((row.status === "REQUEST_PENDING" || live) && permissions.cancel) {
      items.push({ label: row.status === "REQUEST_PENDING" ? "Cancel Request" : "Cancel Booking", open: { kind: "CANCEL", row }, danger: true });
    }
    if (items.length === 0) return null;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline">
            More <ChevronDown className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {items.map((item) => (
            <DropdownMenuItem
              key={item.label}
              onSelect={() => openDialog(item.open)}
              className={item.danger ? "text-red-700 focus:text-red-700" : undefined}
            >
              {item.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  /** The Booking's events and every request version, newest first, for the History button. */
  function historyRows(d: BookingDetail) {
    return [
      ...d.events.map((e) => ({
        at: e.at,
        title: humanise(e.action),
        detail:
          [
            e.fromStatus && e.toStatus && e.fromStatus !== e.toStatus
              ? `${STATUS_LABEL[e.fromStatus] ?? e.fromStatus} → ${STATUS_LABEL[e.toStatus] ?? e.toStatus}`
              : null,
            e.reason,
          ]
            .filter(Boolean)
            .join(" — ") || undefined,
        by: e.actorRef,
      })),
      ...d.reviewVersions.map((v) => ({
        at: v.decidedAt ?? v.submittedAt,
        title: `Request version ${v.version} — ${humanise(v.status)}`,
        detail:
          [v.decisionNote, v.rejectReason ? humanise(v.rejectReason) : null].filter(Boolean).join(" · ") || undefined,
        by: v.decidedByRef ?? v.submittedByRef,
      })),
    ]
      .sort((a, b) => (a.at < b.at ? 1 : -1))
      .map((h) => ({ ...h, at: formatIstDateTime(h.at) }));
  }

  const noticeCard = notice && (
    <Card
      className={`p-4 ${
        notice.kind === "ok" ? "border-emerald-500/40 bg-emerald-500/5" : "border-red-500/40 bg-red-500/5"
      }`}
    >
      <p
        role="status"
        className={`flex items-start gap-2 text-sm ${
          notice.kind === "ok" ? "text-emerald-700" : "text-red-700"
        }`}
      >
        {notice.kind === "ok" ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        {notice.text}
      </p>
    </Card>
  );

  return (
    <ModalError.Provider value={dialog && notice?.kind === "error" ? notice.text : null}>
    <AppShell role={role} actorName={actorName} staffAccountId={staffAccountId}>
      {/* One Booking gets the page to itself. The row used to unfold this
          underneath the list, which put a form-length panel inside a table and
          left the actions stranded in a seventh column. */}
      {focusRow ? (
        <div className="space-y-4">
          {/* Back and what is under way on the left; History, the one next step
              and More on the right — as on the Customer, Member and Plot pages. */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/bookings"
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Bookings
              </Link>
              {PROCESS_LABEL[focusRow.activeProcess] && (
                <Badge variant="warning" className="gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  {PROCESS_LABEL[focusRow.activeProcess]}
                </Badge>
              )}
              {/* A pending request's own schedule is decided by its Review, not as a revision. */}
              {focusRow.status !== "REQUEST_PENDING" &&
                detail?.id === focusRow.id &&
                detail.scheduleVersions.some((v) => v.status === "PENDING") && (
                <Badge variant="warning" className="gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  Schedule revision waiting
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {detail?.id === focusRow.id && <HistoryButton rows={historyRows(detail)} />}
              {canAddCustomer(focusRow) && (
                <Button size="sm" variant="outline" onClick={() => openDialog({ kind: "ADD_CUSTOMER", row: focusRow })}>
                  Add Customer
                </Button>
              )}
              {primaryAction(focusRow)}
              {moreMenu(focusRow)}
            </div>
          </div>
          {noticeCard}

          {/* 1 Header · 2 Summary. The Booking Number is generated, not chosen,
              and nobody reads a page to find out what it is: the title is who
              bought, the numbers sit on the line under it. */}
          <Card className="p-4 md:p-5">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Receipt className="h-6 w-6" />
              </div>
              <div className="min-w-fit flex-1 max-md:min-w-0 max-md:basis-[calc(100%-4rem)]">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold tracking-tight">{focusRow.primaryCustomer}</h1>
                  <Badge variant={statusVariant(focusRow.status)}>
                    {STATUS_LABEL[focusRow.status] ?? focusRow.status}
                  </Badge>
                </div>
                <p className="mt-1 text-sm">
                  <Link href={`/plots/${focusRow.plotId}`} className="font-medium text-primary hover:underline">
                    {focusRow.plotNumber} · {focusRow.project}
                  </Link>
                  <span className="text-muted-foreground"> · {humanise(focusRow.plotType)}</span>
                </p>
              </div>

              {/* No "Received" here (owner, 2 Dec 2026): Payment & Instalments below shows it with its bar. */}
              <dl className="flex flex-wrap gap-x-10 gap-y-3 md:border-l md:border-border md:pl-6">
                <Stat
                  label="Sold By"
                  value={
                    focusRow.soldByPersonId ? (
                      <>
                        <PersonLink
                          personId={focusRow.soldByPersonId}
                          name={focusRow.soldByCode ?? focusRow.soldByName ?? "—"}
                          as={focusRow.soldByType === "MEMBER" ? "member" : undefined}
                        />
                        {focusRow.soldByCode && focusRow.soldByName && (
                          <span className="block text-foreground">{focusRow.soldByName}</span>
                        )}
                      </>
                    ) : (
                      "3% Club"
                    )
                  }
                  // The 3% Club is its own kind of seller: naming it twice says nothing.
                  hint={focusRow.soldByPersonId ? (SOLD_BY_LABEL[focusRow.soldByType] ?? focusRow.soldByType) : undefined}
                />
              </dl>
            </div>
          </Card>

          <BookingDetailPanel
            row={focusRow}
            detail={detail}
            people={people}
            permissions={permissions}
            onAction={setDialog}
          />
        </div>
      ) : (
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Bookings</h1>
          {permissions.submit && (
            <Button size="sm" variant="gradient" onClick={() => openDialog({ kind: "NEW" })}>
              <Plus className="mr-1 h-4 w-4" /> Start Booking
            </Button>
          )}
        </header>

        <div className="flex flex-wrap items-center gap-2">
          <select
            className={filterClass}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="ALL">All statuses</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select
            className={filterClass}
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter by project"
          >
            <option value="ALL">All projects</option>
            {projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          {/* Takes what the filters leave, so the row ends where the table does. */}
          <div className="relative min-w-64 flex-1 max-md:basis-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
            <Input
              className="h-9 pl-9 max-md:h-10"
              aria-label="Search Bookings"
              placeholder="Search Booking Number, Request ID, Plot or Customer"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {noticeCard}

        {/* Plot Inventory's table: a rule between rows, no block of colour
            behind each one. The Booking ID opens the Booking and the Plot
            number opens the Plot (owner, 3 Nov 2026). */}
        {visible.length === 0 ? (
          <Card className="p-10 text-center">
            <p className="text-sm font-semibold">No Bookings match these filters.</p>
            <p className="mt-1 text-xs font-medium text-foreground">
              Start one from an Available Plot or a live Hold.
            </p>
          </Card>
        ) : (
        <div className="overflow-x-auto">
          <table className="phone-list w-full border-collapse text-sm lg:min-w-[56rem]">
            <thead className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 lg:[&>th]:px-3">
                <th>Booking ID</th>
                <th>Plot · Type / Project</th>
                <th className="text-center md:max-lg:hidden">Size (W × L)</th>
                <th>Customer</th>
                <th>Sold By</th>
                <th className="text-center">Status</th>
                <th className="text-center">Payment</th>
                <th className="text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr
                  key={row.id}
                  className="h-14 border-b border-border/60 align-middle transition-colors hover:bg-secondary/50 [&>td]:px-2 [&>td]:py-2 lg:[&>td]:px-3"
                >
                  {/* A Request not yet booked has no Booking Number; its Request number stands in. */}
                  <td className="whitespace-nowrap">
                    <Link href={`/bookings/${row.id}`} className="font-semibold tabular-nums text-primary hover:underline">
                      {row.bookingNumber ?? row.requestNo}
                    </Link>
                  </td>
                  {/* Owner 2 Nov — Plot No. · Type, the Project under it (its code first, 18 Nov). */}
                  <td>
                    <span className="block">
                      <Link href={`/plots/${row.plotId}`} className="font-semibold text-primary hover:underline">
                        {row.plotNumber}
                      </Link>
                      <span className="text-muted-foreground">
                        {" · "}
                        {humanise(row.plotType)}
                      </span>
                    </span>
                    {/* On a tablet the Size column is folded in here, so Status and Payment stay on screen. */}
                    <span className="hidden text-xs tabular-nums md:max-lg:block">
                      {formatPlotSize(row.plotWidthFt, row.plotLengthFt) ?? `${formatQuantity(row.plotAreaSqFt)} sq ft`}
                    </span>
                    <span className="block text-xs">
                      {row.projectCode} · {row.project}
                    </span>
                  </td>
                  {/* An irregular Plot has no width and length to print, only
                      the area somebody measured — so it prints that instead of
                      an empty cell. */}
                  <td className="at-end whitespace-nowrap text-center tabular-nums md:max-lg:hidden">
                    {/* Same three columns as the Plot Inventory list: a side
                        with inches is wider than one without, so the cross is
                        pinned to the middle rather than left to wander down
                        the column. */}
                    {formatPlotSize(row.plotWidthFt, row.plotLengthFt) ? (
                      <span className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-1.5 max-md:inline-grid">
                        <span className="text-right">{formatDimension(row.plotWidthFt!)}</span>
                        <span className="text-muted-foreground">×</span>
                        <span className="text-left">{formatDimension(row.plotLengthFt!)}</span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">
                        {formatQuantity(row.plotAreaSqFt)} sq ft
                      </span>
                    )}
                  </td>
                  {/* The id leads and opens the profile; the name underneath
                      confirms it without competing for the eye. */}
                  <td className="at-line">
                    {row.primaryCustomerPersonId ? (
                      <PersonLink
                        personId={row.primaryCustomerPersonId}
                        name={row.primaryCustomerId ?? row.primaryCustomer}
                        className={row.primaryCustomerId ? "font-semibold" : undefined}
                      />
                    ) : (
                      <Badge variant="warning">Customer Pending</Badge>
                    )}
                    {row.primaryCustomerId && (
                      <span className="block text-xs">
                        {row.primaryCustomer}
                      </span>
                    )}
                  </td>
                  <td data-label="Sold By">
                    {/* MEM- is a Member and CUS- is a Customer, so the ID says
                        which kind of seller this is without a word above it
                        repeating the same thing. Only the 3% Club, which sells
                        under no ID, is named. */}
                    {row.soldByCode ? (
                      <PersonLink
                        personId={row.soldByPersonId}
                        name={row.soldByCode}
                        as={row.soldByType === "MEMBER" ? "member" : undefined}
                        className="font-medium tabular-nums"
                      />
                    ) : (
                      (SOLD_BY_LABEL[row.soldByType] ?? row.soldByType)
                    )}
                    {row.soldByName && (
                      <span className="block text-xs">
                        {row.soldByName}
                      </span>
                    )}
                  </td>
                  <td className="at-end at-top text-center" title={statusTooltip(row)}>
                    <Badge variant={statusVariant(row.status)} className="whitespace-nowrap">
                      {STATUS_LABEL[row.status] ?? row.status}
                    </Badge>
                    {PROCESS_LABEL[row.activeProcess] && (
                      <span className="block text-[11px] text-amber-800">
                        {PROCESS_LABEL[row.activeProcess]}
                      </span>
                    )}
                  </td>
                  {/* The figure, and how far that is: a column of bars is read without reading. */}
                  <td className="at-end text-center tabular-nums" data-label="Payment">
                    <span className="font-semibold">{row.paymentShown.paid}</span>
                    <span aria-hidden className="mx-auto mt-1 flex h-1 w-14 overflow-hidden rounded-full bg-border max-md:hidden">
                      <span className="rounded-full bg-emerald-500" style={{ width: `${Number(row.paymentReceivedPercent)}%` }} />
                    </span>
                  </td>
                  <td className="at-end text-center">
                    {row.status === "PAYMENT_COMPLETED" &&
                      permissions.recordFinalBuyers &&
                      permissions.recordCompletion ? (
                      <Button className={rowButton} onClick={() => openDialog({ kind: "DELIVER", row })}>
                        <CheckCircle2 className="mr-1 h-3 w-3" /> Delivered
                      </Button>
                    ) : (
                      <span className="at-dash text-[hsl(var(--placeholder))]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </div>
      )}

      {dialog?.kind === "NEW" && (
        <BookingFormDialog
          title="Start Booking"
          role={role}
          initialPlotId={dialog.plotId}
          initialPersonId={dialog.personId}
          bookable={bookable}
          people={people}
          members={members}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(form) => run(() => submitBookingRequestAction(form, newKey()))}
        />
      )}

      {dialog?.kind === "REVISE" && detail?.id === dialog.row.id && (
        <BookingFormDialog
          title={`Send a corrected request — ${dialog.row.project} ${dialog.row.plotNumber}`}
          role={role}
          initial={{
            bookingDate: dialog.row.bookingDate.slice(0, 10),
            soldByType: dialog.row.soldByType as FormOut["soldByType"],
            soldByPersonId: dialog.row.soldByPersonId,
            parties: detail.parties
              .filter((p) => p.effectiveTo === null && p.kind === "COMMERCIAL")
              .map((p) => ({ personId: p.personId, role: p.role as PartyInput["role"], sharePercent: p.sharePercent ?? "" })),
            schedule: (
              detail.scheduleVersions.find((s) => s.status === "PENDING") ?? detail.scheduleVersions.find((s) => s.status === "ACTIVE")
            )?.instalments.map((i) => ({ seq: i.seq, percent: i.scheduled, dueDate: istDay(i.dueDate) })) ?? [],
          }}
          bookable={bookable}
          people={people}
          members={members}
          busy={busy}
          fixedPlot={{ project: dialog.row.project, plot: dialog.row.plotNumber }}
          requireReason
          onClose={() => setDialog(null)}
          onSubmit={(form) =>
            run(() =>
              reviseBookingRequestAction(
                {
                  bookingId: dialog.row.id,
                  parties: form.parties,
                  soldByType: form.soldByType,
                  soldByPersonId: form.soldByPersonId,
                  bookingDate: form.bookingDate,
                  bookingDateReason: form.bookingDateReason,
                  remark: form.remark,
                  schedule: form.schedule,
                  reason: form.reason ?? "",
                },
                newKey()
              )
            )
          }
        />
      )}

      {dialog?.kind === "DECIDE" && (
        <ReviewDialog
          row={dialog.row}
          detail={detail}
          selfRef={staffRef}
          selfIsMd={role === "MD"}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(input) => run(() => decideBookingRequestAction({ ...input, bookingId: dialog.row.id }, newKey()))}
        />
      )}

      {dialog?.kind === "CANCEL" && (
        <ActionDialog
          title="Cancel Booking"
          row={dialog.row}
          consequence={
            dialog.row.status === "REQUEST_PENDING"
              ? "Before Accounts approval this closes the Booking Request only. It does not enter Refund Pending, no permanent cancellation is created, and the linked Enquiry stays Active."
              : undefined
          }
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              cancelBookingAction(
                dialog.row.id,
                String(f.get("reason")),
                String(f.get("remark") ?? ""),
                newKey()
              )
            )
          }
        >
          <Field label="Cancellation Reason">
            <select
              name="reason"
              required
              className={inputClass}
              defaultValue=""
              onChange={(e) => setCancelReason(e.target.value)}
            >
              <option value="" disabled>
                Select a reason
              </option>
              {CANCEL_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Remark — compulsory for Other">
            <RemarkSelect className={FIELD} presets="cancelBooking" name="remark" required={cancelReason === "Other"} />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "CORRECT" && (
        <ActionDialog
          title="Correct Payment Received"
          row={dialog.row}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              correctPaymentReceivedAction(
                {
                  entryId: dialog.entryId,
                  percent: String(f.get("percent")),
                  paidOn: String(f.get("paidOn")),
                  reference: String(f.get("reference")),
                  reason: String(f.get("reason")),
                },
                newKey()
              )
            )
          }
        >
          {(() => {
            const confirmed = (detail?.paymentEntries ?? []).filter((e) => e.status === "CONFIRMED");
            return (
              confirmed.length > 1 && (
                <Field label="Payment to correct">
                  <select
                    className={inputClass}
                    value={dialog.entryId}
                    onChange={(ev) => {
                      const e = confirmed.find((x) => x.id === ev.target.value);
                      if (e) setDialog({ ...dialog, entryId: e.id, percent: e.percent, reference: e.reference });
                    }}
                  >
                    {confirmed.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.reference} · {e.percent}%
                      </option>
                    ))}
                  </select>
                </Field>
              )
            );
          })()}
          <Field label="Corrected percentage (%)">
            {/* Keyed on the payment, so picking another one refills its percentage. */}
            <Input className={FIELD} key={dialog.entryId} name="percent" type="number" step="0.00000001" min="0.00000001" max="100" defaultValue={dialog.percent} required />
          </Field>
          <Field label="Payment Date">
            <Input
              className={FIELD}
              key={`paid-${dialog.entryId}`}
              name="paidOn"
              type="date"
              // The entry's own date: today quietly re-dated a payment whose
              // reference was the only thing being corrected.
              defaultValue={istDay((detail?.paymentEntries ?? []).find((e) => e.id === dialog.entryId)?.paidOn ?? new Date())}
              max={istDay(new Date())}
              required
            />
          </Field>
          <Field label="Replacement Payment Reference No.">
            <Input className={FIELD} name="reference" required />
          </Field>
          <Field label="Correction reason — compulsory">
            <RemarkSelect className={FIELD} presets="correctPayment" name="reason" required />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "SCHEDULE" && (
        <ScheduleDialog
          row={dialog.row}
          detail={detail}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(schedule, reason) =>
            run(() => reviseScheduleAction({ bookingId: dialog.row.id, schedule, reason }, newKey()))
          }
        />
      )}

      {dialog?.kind === "SCHEDULE_DECIDE" && (
        <ActionDialog
          title={dialog.approve ? "Approve schedule revision" : "Reject schedule revision"}
          row={dialog.row}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              decideScheduleRevisionAction(dialog.row.id, dialog.approve, String(f.get("note")), newKey())
            )
          }
        >
          <Field label="Remark — compulsory">
            <RemarkSelect className={FIELD} presets="decideSchedule" name="note" required kind={dialog.approve ? "Approved" : "Rejected"} />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "ADD_CUSTOMER" && (
        <AddCustomerDialog
          row={dialog.row}
          people={people}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(parties) => run(() => addBookingCustomerAction({ bookingId: dialog.row.id, parties }, newKey()))}
        />
      )}

      {dialog?.kind === "SHARES" && (
        <SharesDialog
          row={dialog.row}
          detail={detail}
          people={people}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(parties, reason) =>
            run(() => changeOwnershipSharesAction({ bookingId: dialog.row.id, parties, reason }, newKey()))
          }
        />
      )}

      {dialog?.kind === "CUSTOMER_CHANGE" && (
        <ActionDialog
          title="Change Primary Customer"
          row={dialog.row}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              requestPrimaryCustomerChangeAction(
                {
                  bookingId: dialog.row.id,
                  toPersonId: String(f.get("toPersonId")),
                  reason: String(f.get("reason")),
                },
                newKey()
              )
            )
          }
        >
          <Field label="Proposed new Primary Customer">
            <PersonPicker
              name="toPersonId"
              required
              options={people.map((p) => ({ id: p.id, label: personLabel(p) }))}
            />
          </Field>
          <Field label="Reason — compulsory">
            <RemarkSelect className={FIELD} presets="changePrimary" name="reason" required />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "SOLD_BY" && (
        <Modal
          title={`Sold By Correction — ${dialog.row.bookingNumber ?? "Booking Request"}`}
          onClose={() => setDialog(null)}
        >
          <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
            <p className="font-semibold text-foreground">
              Current: {SOLD_BY_LABEL[dialog.row.soldByType] ?? dialog.row.soldByType}
              {dialog.row.soldByName ? ` · ${dialog.row.soldByName}` : ""}
            </p>
          </div>
          <SoldByForm
            people={people}
            members={members}
            busy={busy}
            onClose={() => setDialog(null)}
            onSubmit={(form) =>
              run(() =>
                requestSoldByCorrectionAction({ ...form, bookingId: dialog.row.id }, newKey())
              )
            }
          />
        </Modal>
      )}

      {dialog?.kind === "SOLD_BY_DECIDE" && (
        <ActionDialog
          title={dialog.approve ? "Approve Sold By Correction" : "Reject Sold By Correction"}
          row={dialog.row}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              decideSoldByCorrectionAction(dialog.row.id, dialog.approve, String(f.get("note")), newKey())
            )
          }
        >
          <Field label="Remark — compulsory">
            <RemarkSelect className={FIELD} presets="decideSoldBy" name="note" required kind={dialog.approve ? "Approved" : "Rejected"} />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "PAYMENT_APPROVAL_DECIDE" && (
        <ActionDialog
          title={dialog.approve ? "Approve payment" : "Reject payment"}
          row={dialog.row}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              decidePaymentApprovalAction(
                { approvalId: dialog.approvalId, approve: dialog.approve, note: String(f.get("note") ?? "") },
                newKey()
              )
            )
          }
        >
          <p className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs">{dialog.label}</p>
          <Field label={dialog.approve ? "Remark (optional)" : "Reason — compulsory"}>
            <Input className={FIELD} name="note" required={!dialog.approve} />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "COMMISSION_PAY" && (
        <ActionDialog
          title={dialog.early ? "Mark Commission Paid Early" : "Mark Commission Paid"}
          row={dialog.row}
          consequence={
            dialog.early
              ? `${dialog.label}. Eligibility is not Ready, so this is Paid Early.`
              : undefined
          }
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              markCommissionPaidAction(
                {
                  recordId: dialog.recordId,
                  early: dialog.early,
                  paidOn: String(f.get("paidOn")),
                  reference: String(f.get("reference")),
                  remarks: String(f.get("remarks") ?? ""),
                },
                newKey()
              )
            )
          }
        >
          <Field label="Paid Date">
            <Input className={FIELD} name="paidOn" type="date" defaultValue={istDay(new Date())} max={istDay(new Date())} required />
          </Field>
          <Field label="Payment Reference No.">
            <Input className={FIELD} name="reference" required />
          </Field>
          <Field label={dialog.early ? "Remarks — compulsory" : "Remarks"}>
            <RemarkSelect className={FIELD} presets="commissionPaid" name="remarks" required={dialog.early} />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "COMMISSION_EARLY_APPROVE" && (
        <ActionDialog
          title="Approve Paid Early"
          row={dialog.row}
          consequence={dialog.label}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              approveCommissionPaidEarlyAction(
                { recordId: dialog.recordId, note: String(f.get("note")) },
                newKey()
              )
            )
          }
        >
          <Field label="Approval note — compulsory">
            <RemarkSelect className={FIELD} presets="approvePaidEarly" name="note" required />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "BEFORE_RECOVERY_APPROVE" && (
        <ActionDialog
          title="Pay before the old Recovery"
          row={dialog.row}
          consequence={dialog.label}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() => approveBeforeOldRecoveryAction({ recordId: dialog.recordId, note: String(f.get("note")) }, newKey()))
          }
        >
          <Field label="Note — compulsory">
            <RemarkSelect className={FIELD} presets="payBeforeRecovery" name="note" required />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "RECOVERY_OPEN" && (
        <ActionDialog
          title="Open Recovery"
          row={dialog.row}
          consequence={`${dialog.label}. A Recovery is opened as Recovery Pending, due 15 calendar days after the notice date. New cash payouts to this Person are held until it is repaid or set off. No amount is recorded in the CRM.`}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              openRecoveryAction(
                {
                  recordId: dialog.recordId,
                  noticeOn: String(f.get("noticeOn")),
                  reference: String(f.get("reference")),
                  reason: String(f.get("reason")),
                },
                newKey()
              )
            )
          }
        >
          <Field label="Notice date">
            <Input className={FIELD} name="noticeOn" type="date" defaultValue={istDay(new Date())} max={istDay(new Date())} required />
          </Field>
          <Field label="Accounts Recovery Reference">
            <Input className={FIELD} name="reference" required />
          </Field>
          <Field label="Reason — compulsory">
            <RemarkSelect className={FIELD} presets="openRecovery" name="reason" required />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "ADJUSTMENT_CLOSE" && (
        <ActionDialog
          title="Close adjustment without Recovery"
          row={dialog.row}
          consequence={`${dialog.label}. Nothing is to be recovered — for example the required payment was received again, or the new Plot did not lower the amount. The reason is kept.`}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() => closeAdjustmentAction({ recordId: dialog.recordId, reason: String(f.get("reason")) }, newKey()))
          }
        >
          <Field label="Reason — compulsory">
            <RemarkSelect className={FIELD} presets="closeAdjustment" name="reason" required />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "RECOVERY_CLEAR" && (
        <ActionDialog
          title="Recovery repaid"
          row={dialog.row}
          consequence={`${dialog.label}. The Recovery is cleared as repaid, and payouts it was holding are released if nothing else holds them.`}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() => clearRecoveryAction({ recoveryId: dialog.recoveryId, note: String(f.get("note")) }, newKey()))
          }
        >
          <Field label="Note — compulsory">
            <RemarkSelect className={FIELD} presets="recoveryRepaid" name="note" required />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "RECOVERY_SET_OFF" && (
        <ActionDialog
          title="Set off against Recovery"
          row={dialog.row}
          consequence={`${dialog.label}. This benefit is recorded as Paid by set-off instead of a cash payout. Say whether it settles the Recovery in full; the amounts are checked outside the CRM.`}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              setOffRecoveryAction(
                {
                  recoveryId: dialog.recoveryId,
                  recordId: dialog.recordId,
                  reference: String(f.get("reference")),
                  setOffOn: String(f.get("setOffOn")),
                  note: String(f.get("note")),
                  clearsRecovery: f.get("clears") === "on",
                },
                newKey()
              )
            )
          }
        >
          <Field label="Set-off date">
            <Input className={FIELD} name="setOffOn" type="date" defaultValue={istDay(new Date())} max={istDay(new Date())} required />
          </Field>
          <Field label="Set-off reference">
            <Input className={FIELD} name="reference" required />
          </Field>
          <Field label="Note — compulsory">
            <RemarkSelect className={FIELD} presets="recoverySetOff" name="note" required />
          </Field>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" name="clears" defaultChecked />
            This settles the Recovery in full
          </label>
        </ActionDialog>
      )}

      {dialog?.kind === "COMMISSION_EARLY_REQUEST" && (
        <ActionDialog
          title="Request Paid Early"
          row={dialog.row}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              requestCommissionPaidEarlyAction(
                { recordId: dialog.recordId, reason: String(f.get("reason")) },
                newKey()
              )
            )
          }
        >
          <Field label="Reason — compulsory">
            <RemarkSelect className={FIELD} presets="requestPaidEarly" name="reason" required />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "COMMISSION_EARLY_REJECT" && (
        <ActionDialog
          title="Reject Paid Early"
          row={dialog.row}
          consequence={dialog.label}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              rejectCommissionPaidEarlyAction({ recordId: dialog.recordId, note: String(f.get("note")) }, newKey())
            )
          }
        >
          <Field label="Note — compulsory">
            <RemarkSelect className={FIELD} presets="rejectPaidEarly" name="note" required />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "CUSTOMER_CHANGE_DECIDE" && (
        <ActionDialog
          title={dialog.approve ? "Approve Primary Customer change" : "Reject Primary Customer change"}
          row={dialog.row}
          width="w-[min(24rem,94vw)]"
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() =>
              decidePrimaryCustomerChangeAction(dialog.row.id, dialog.approve, String(f.get("note")), newKey())
            )
          }
        >
          <Field label="Remark — compulsory">
            <RemarkSelect className={FIELD} presets="decidePrimary" name="note" required kind={dialog.approve ? "Approved" : "Rejected"} />
          </Field>
        </ActionDialog>
      )}

      {dialog?.kind === "FINAL_BUYERS" && (
        <FinalBuyersDialog
          row={dialog.row}
          detail={detail}
          people={people}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(rows) => run(() => recordFinalBuyersAction(dialog.row.id, rows, newKey()))}
        />
      )}

      {dialog?.kind === "DELIVER" && (
        <DeliverDialog
          row={dialog.row}
          detail={detail}
          people={people}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={({ buyers, completion }) =>
            run(async () => {
              // Two commands, in order: the route refuses to run without the
              // buyers. The buyers are a step of their own (Record final buyer
              // details), so a refused completion keeps them, and says so,
              // rather than reading as if nothing were saved.
              const saved = await recordFinalBuyersAction(dialog.row.id, buyers, newKey());
              if (!saved.ok) return saved;
              const done = await recordCompletionAction(dialog.row.id, completion, newKey());
              return done.ok
                ? done
                : { ok: false as const, error: `Final buyer details are saved, but the Booking is not Delivered yet: ${done.error}` };
            })
          }
        />
      )}

      {dialog?.kind === "COMPLETION" && (
        <CompletionDialog
          row={dialog.row}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(input) => run(() => recordCompletionAction(dialog.row.id, input, newKey()))}
        />
      )}

      {dialog?.kind === "CANCEL_DECIDE" && (
        <CancellationDecisionDialog
          row={dialog.row}
          approve={dialog.approve}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            run(() => decideCancellationAction({ ...input, bookingId: dialog.row.id }, newKey()))
          }
        />
      )}

      {dialog?.kind === "CHANGE_PLOT" && (
        <ChangePlotDialog
          row={dialog.row}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(toPlotId, remark) =>
            run(() => submitChangePlotAction(dialog.row.id, toPlotId, remark, newKey()))
          }
        />
      )}

      {dialog?.kind === "CHANGE_PLOT_DECIDE" && (
        <ChangePlotDecisionDialog
          row={dialog.row}
          approve={dialog.approve}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            run(() => decideChangePlotAction({ ...input, bookingId: dialog.row.id }, newKey()))
          }
        />
      )}

      {dialog?.kind === "REOPEN" && (
        <ActionDialog
          title="Reopen a Delivered Booking"
          row={dialog.row}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() => reopenDeliveredAction(dialog.row.id, String(f.get("reason")), newKey()))
          }
        >
          <Field label="Compulsory reason">
            <RemarkSelect className={FIELD} presets="reopenDelivered" name="reason" required />
          </Field>
        </ActionDialog>
      )}
    </AppShell>
    </ModalError.Provider>
  );
}

/* ------------------------------------------------------------ detail panel */

function BookingDetailPanel({
  row,
  detail,
  people,
  permissions,
  onAction,
}: {
  row: BookingRowView;
  detail: BookingDetail | null;
  people: PersonView[];
  permissions: Permissions;
  onAction: (d: Dialog) => void;
}) {
  if (!detail || detail.id !== row.id) {
    return (
      // The first cards' own space, so the page does not jump when they arrive.
      <div className="space-y-4">
        <Card className="flex h-36 items-center justify-center text-xs">Loading Booking details…</Card>
        <Card className="h-64" />
      </div>
    );
  }

  // Who is buying (commercial) and who the papers go to (final registration)
  // are two lists that are usually the same people; the second is shown only
  // where it differs.
  const currentParties = detail.parties.filter((p) => p.kind === "COMMERCIAL" && p.effectiveTo === null);
  const finalBuyers = detail.parties.filter((p) => p.kind === "FINAL_REGISTRATION" && p.effectiveTo === null);
  const shareKey = (list: typeof currentParties) =>
    list
      .map((p) => `${p.personId}:${p.sharePercent ?? "100"}`)
      .sort()
      .join("|");
  const finalSame = finalBuyers.length > 0 && shareKey(finalBuyers) === shareKey(currentParties);
  const liveSchedule = detail.scheduleVersions.find((s) => s.status === "ACTIVE");
  // A pending request's own schedule is decided by its Review, not as a revision.
  const pendingSchedule =
    row.status === "REQUEST_PENDING" ? undefined : detail.scheduleVersions.find((s) => s.status === "PENDING");
  const pendingCustomerChange = detail.customerChanges.find((c) => c.status === "PENDING");
  const pendingSoldBy = detail.soldByCorrections.find((c) => c.status === "PENDING");
  const supersededEntries = detail.paymentEntries.filter((e) => e.status === "SUPERSEDED");
  // Current lines first; superseded ones stay visible under Show more rather
  // than being removed.
  const commissions = [...detail.commissions].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));
  const supersededCommissions = commissions.filter((c) => !c.isCurrent).length;

  /** A decision waiting on this Booking, with its Approve and Reject. */
  const waiting = (title: string, lines: React.ReactNode, canDecide: boolean, decide: (approve: boolean) => Dialog, allowApprove = true) => (
    // What is waiting on the left, its two answers on the right; stacked on a phone.
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-amber-800 md:px-4">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-semibold">{title}</p>
        {lines && <div className="mt-0.5">{lines}</div>}
      </div>
      {canDecide && (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => onAction(decide(false))}>
            Reject
          </Button>
          {allowApprove && <Button size="sm" onClick={() => onAction(decide(true))}>
            Approve
          </Button>}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">

      {/* Decisions waiting on this Booking, each with its Approve and Reject. */}
      {row.status === "REFUND_PENDING" &&
        waiting(
          "Cancellation — Waiting for the Accounts decision",
          null,
          permissions.decideCancellation,
          (approve) => ({ kind: "CANCEL_DECIDE", row, approve })
        )}
      {row.activeProcess === "CHANGE_PLOT_PENDING" &&
        waiting(
          "Change Plot — Waiting for the Accounts decision",
          "The new Plot is held for this Booking until the decision.",
          permissions.decideChangePlot,
          (approve) => ({ kind: "CHANGE_PLOT_DECIDE", row, approve })
        )}
      {pendingCustomerChange &&
        waiting(
          "Primary Customer Change — Waiting Approval",
          <p>
            {pendingCustomerChange.reason} · raised by {pendingCustomerChange.requestedByRef} on{" "}
            {formatIst(pendingCustomerChange.requestedAt)}
          </p>,
          permissions.approveCustomerChange,
          (approve) => ({ kind: "CUSTOMER_CHANGE_DECIDE", row, approve })
        )}
      {pendingSoldBy &&
        waiting(
          "Sold By Correction — Waiting Approval",
          <>
            <p>
              {SOLD_BY_LABEL[pendingSoldBy.fromSoldByType]} → {SOLD_BY_LABEL[pendingSoldBy.toSoldByType]} ·{" "}
              {pendingSoldBy.reason}
            </p>
            <p className="mt-1 text-[11px]">
              {pendingSoldBy.supportingNote} · raised by {pendingSoldBy.requestedByRef} on{" "}
              {formatIst(pendingSoldBy.requestedAt)}
            </p>
          </>,
          permissions.approveSoldBy,
          (approve) => ({ kind: "SOLD_BY_DECIDE", row, approve })
        )}
      {/* Owner, 10 Nov 2026 — a payment step Accounts entered changes nothing
          until MD approves it. approvePaidEarly is MD's flag. */}
      {detail.paymentApprovals.map((a) => (
        <React.Fragment key={a.id}>
          {waiting(
            "Payment — Waiting for MD approval",
            <p>
              {a.label} · entered by {a.requestedByRef} on {formatIst(a.requestedAt)}
            </p>,
            permissions.approvePaidEarly,
            (approve) => ({ kind: "PAYMENT_APPROVAL_DECIDE", row, approvalId: a.id, label: a.label, approve }),
            !a.worksheetOnly
          )}
        </React.Fragment>
      ))}
      {pendingSchedule &&
        waiting(
          "Schedule revision — Waiting for the Accounts decision",
          <>
            <p>{pendingSchedule.reason}</p>
            <ul className="mt-2 space-y-0.5">
              {pendingSchedule.instalments.map((i) => (
                <li key={i.seq} className="tabular-nums">
                  {i.seq}. {i.scheduled}% due {formatIst(i.dueDate)}
                </li>
              ))}
            </ul>
          </>,
          permissions.decideSchedule,
          (approve) => ({ kind: "SCHEDULE_DECIDE", row, approve })
        )}

      {/* 3 Customers · 4 PLC · 5 Commission and Rewards. A Booking with no PLC
          (CR-028: PLC is optional) shows no PLC card, and the row closes up. */}
      <div className={`grid gap-4 ${detail.plc ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
        <Section title="Customers" icon={<Users className="h-3.5 w-3.5" />} fill>
          {currentParties.length === 0 && (
            // CR-029 — booked under the Member before the Customer is known.
            <div className="text-xs text-muted-foreground">
              <Badge variant="warning">Customer Pending</Badge>
              <span className="mt-1.5 block">Add Customer, above, puts the buyer on this same Booking.</span>
            </div>
          )}
          <ul className="space-y-2">
            {currentParties.map((p) => (
              <li key={`${p.personId}-${p.effectiveFrom}`} className={FACT}>
                <span className="min-w-0 text-sm font-semibold">
                  <PersonLink personId={p.personId} name={p.name} />
                  <span className="block text-[11px] font-normal text-muted-foreground">
                    {/* One buyer is the Customer. "Primary" only says something
                        when there is a second one to be primary over. */}
                    {currentParties.length === 1
                      ? "Customer"
                      : p.role === "PRIMARY"
                        ? "Primary Customer"
                        : "Additional Customer"}
                  </span>
                </span>
                <span className={FACT_VALUE}>{p.sharePercent ? `${Number(p.sharePercent)}%` : "100%"}</span>
              </li>
            ))}
          </ul>
          {finalBuyers.length > 0 && !finalSame && (
            <p className="mt-3 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
              Final buyers differ — see Allotment / Registry below.
            </p>
          )}
        </Section>

        {/* PLC spec §15.3 — the frozen Booking PLC. Percentage only: no rupee
            value is derived from it here or anywhere else. */}
        {detail.plc && (
        <Section
          title={`PLC · ${Number(detail.plc.totalPercent).toFixed(2)}%`}
          icon={<Percent className="h-3.5 w-3.5" />}
          fill
        >
          {!detail.plc ? null : (
            <div className="space-y-2 text-xs">
              {detail.plc.components.length === 0 ? (
                <p className="text-muted-foreground">No location charge on this Plot.</p>
              ) : (
                <ul className="space-y-1.5">
                  {detail.plc.components.map((c) => (
                    <li key={c.category} className={FACT}>
                      <span>
                        {c.label}
                        <span className="block text-[11px] text-muted-foreground">{c.evidence}</span>
                      </span>
                      <span className={FACT_VALUE}>{Number(c.percent).toFixed(2)}%</span>
                    </li>
                  ))}
                </ul>
              )}
              {detail.plc.correctionReason && (
                <p className="text-[11px] text-amber-800">
                  Corrected by {detail.plc.correctedBy} — {detail.plc.correctionReason}
                </p>
              )}
              {detail.plc.history.length > 1 && (
                <ul className="space-y-0.5 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
                  {detail.plc.history.map((h, index) => (
                    <li key={index} className="flex justify-between gap-3">
                      <span>
                        {formatIst(h.frozenAt)}
                        {h.correctionReason ? ` — ${h.correctionReason}` : " — original freeze"}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {Number(h.totalPercent).toFixed(2)}%{h.isCurrent ? "" : " (superseded)"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Section>
        )}

        {/* v2.1 §15, §16 — the terms frozen with the request. */}
        <Section title="Commission and Rewards" icon={<Layers className="h-3.5 w-3.5" />} fill>
          {row.commissionTerms ? (
            <ul className="space-y-1.5 text-xs">
              <li className={FACT}>
                <span className="text-muted-foreground">Commission</span>
                <span className={FACT_VALUE}>
                  {termRate(row.commissionTerms.direct)}
                </span>
              </li>
              <li className={FACT}>
                <span className="text-muted-foreground">Loyalty Points</span>
                <span className={FACT_VALUE}>
                  {termRate(row.commissionTerms.loyalty)}
                </span>
              </li>
              {row.royaltyTokens !== null && (
                <li className={FACT}>
                  <span className="text-muted-foreground">Royalty</span>
                  <span className={FACT_VALUE}>{row.royaltyTokens} points</span>
                </li>
              )}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No Commission and Rewards on this Booking.</p>
          )}
        </Section>
      </div>

      {/* 6 Payments — the schedule beside every confirmed entry, two boxes
          (owner, 3 Nov 2026). Part payment is allowed and there is no separate
          Partially Received status. */}
      {permissions.paymentTrial ? (
        <PaymentInstalmentsPanel
          bookingId={row.id}
          status={row.status}
          received={row.paymentReceivedPercent}
          detail={detail}
        />
      ) : (
      <div className="grid gap-4 lg:grid-cols-2">
        <Section
          title="Payment Schedule"
          icon={<Wallet className="h-3.5 w-3.5" />}
          fill
        >
          {liveSchedule ? (
            <div className="overflow-x-auto">
              {/* Owner 3 Nov — the due date with its percentage under it, then
                  Received; no Remaining or Status column. */}
              <table className="w-full text-sm">
                <thead className="border-b border-border/60">
                  <tr>
                    <th className={CTH}>#</th>
                    <th className={CTH}>Due date</th>
                    <th className={CTH}>Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {liveSchedule.instalments.map((i) => (
                    <tr key={i.seq}>
                      <td className={CTD}>{i.seq}</td>
                      <td className={`${CTD} tabular-nums`}>
                        {formatIst(i.dueDate)}
                        <span className="block text-[11px] text-muted-foreground">{i.scheduled}%</span>
                      </td>
                      {/* Owner 3 Nov — Received reads like Due date: the date, the percentage under it. */}
                      <td className={`${CTD} tabular-nums`}>
                        {i.receivedOn ? formatIst(i.receivedOn) : "—"}
                        <span className="block text-[11px] text-muted-foreground">{i.received}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              The schedule becomes live when Accounts approves the Booking Request.
            </p>
          )}
        </Section>

        <Section title="Received Payment Details" fill>
          {detail.paymentEntries.length === 0 ? (
            <p className="text-xs text-muted-foreground">No payment confirmed yet.</p>
          ) : (
            // Owner 3 Nov — Sr No, Reference No, Date, %, Status. Corrected
            // entries sit last, behind Show more.
            <MaybeMore count={supersededEntries.length}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-border/60">
                    <tr>
                      <th className={CTH}>Sr No</th>
                      <th className={CTH}>Reference No</th>
                      <th className={CTH}>Date</th>
                      <th className={CTH}>%</th>
                      <th className={CTH}>Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {[...detail.paymentEntries]
                      .sort((a, b) => Number(a.status === "SUPERSEDED") - Number(b.status === "SUPERSEDED"))
                      .map((e, index) => (
                        <tr
                          key={e.id}
                          className={
                            e.status === "SUPERSEDED"
                              ? "hidden text-muted-foreground line-through group-data-[open]/more:table-row"
                              : undefined
                          }
                        >
                          <td className={`${CTD} tabular-nums`}>{index + 1}</td>
                          <td className={CTD}>
                            {e.reference}
                            {/* Only when someone other than the Customer paid. */}
                            {e.payerName && (
                              <span className="block text-[11px] text-amber-800">
                                paid by {e.payerName}
                                {e.payerReference ? ` (${e.payerReference})` : ""}
                              </span>
                            )}
                          </td>
                          <td className={`${CTD} tabular-nums`}>{formatIst(e.paidOn)}</td>
                          <td className={`${CTD} tabular-nums`}>{e.percent}%</td>
                          <td className={CTD}>
                            <Badge variant={e.status === "SUPERSEDED" ? "outline" : "success"}>
                              {e.status === "SUPERSEDED" ? "Corrected" : "Confirmed"}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </MaybeMore>
          )}
        </Section>
      </div>
      )}

      {/* 7 Commission — percentages only; the CRM stores no payout amount.
          Eligibility and payment are separate statuses. */}
      <Section title="Commission" icon={<Percent className="h-3.5 w-3.5" />}>
        {commissions.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Commission is generated when Accounts approves the Booking Request.
          </p>
        ) : (
          <MaybeMore count={supersededCommissions}>
            <div className="overflow-x-auto">
              <table className="phone-list w-full min-w-[36rem] text-sm">
                <thead className="border-b border-border/60">
                  <tr>
                    {/* Owner, 2 Dec 2026: Type · Beneficiary · Eligibility · Status · Date. Sale commission is
                        paid from the payment worksheet, so the Date fills itself when the MD pays there. */}
                    <th className={CTH}>Type</th>
                    <th className={CTH}>Beneficiary</th>
                    <th className={CTH}>Eligibility</th>
                    <th className={CTH}>Status</th>
                    <th className={CTH}>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {commissions.map((c) => (
                    <tr
                      key={c.id}
                      className={`border-b border-border/40 align-middle leading-tight last:border-0 [&>td]:px-2 [&>td]:py-2.5 [&>td]:text-center [&>td>button]:mx-0.5 [&>td>button]:mt-1.5 ${
                        c.isCurrent ? "" : "hidden text-muted-foreground group-data-[open]/more:table-row"
                      }`}
                    >
                      <td>
                        {/* DIRECT and INVITE_OVERRIDE are how the database
                            spells them, not how a person reads them. */}
                        {humanise(c.type)}
                        {!c.isCurrent && (
                          <span className="ml-2 rounded border border-border/60 px-1 text-[10px]">
                            Superseded
                          </span>
                        )}
                      </td>
                      <td>
                        <PersonLink
                          personId={c.beneficiaryPersonId}
                          name={c.beneficiary}
                          // Three of the five beneficiary roles are Members;
                          // the other two are the Customer buying again.
                          as={c.beneficiaryRole.endsWith("MEMBER") ? "member" : undefined}
                        />
                      </td>
                      <td className="at-end">
                        <Badge
                          variant={
                            c.eligibility === "READY"
                              ? "success"
                              : c.eligibility === "ON_HOLD"
                                ? "destructive"
                                : "outline"
                          }
                        >
                          {/* DESIGN §4.2 — eligibility and payment are two
                              separate badges. */}
                          {eligibilityLabel(c.eligibility)}
                        </Badge>
                        {c.holdReason && (
                          <span className="block text-[11px] text-amber-800">
                            {HOLD_LABEL[c.holdReason] ?? c.holdReason}
                          </span>
                        )}
                      </td>
                      <td className="at-end">
                        <Badge
                          variant={
                            c.payment === "PAID" || c.payment === "PAID_EARLY"
                              ? "success"
                              : c.payment === "ACCOUNTS_ADJUSTMENT_REQUIRED"
                                ? "destructive"
                                : "outline"
                          }
                        >
                          {PAYMENT_LABEL[c.payment] ?? c.payment}
                        </Badge>
                        {c.payment === "PAID_EARLY" && c.paymentRemarks && (
                          <span className="block text-[11px] text-muted-foreground">
                            Paid Early — {c.paymentRemarks}
                          </span>
                        )}
                        {c.earlyRequestedAt && !c.earlyApprovedAt && (
                          <span className="block text-[11px] text-muted-foreground">
                            Paid Early by {c.earlyRequestedByRef} — {c.earlyRequestReason}
                          </span>
                        )}
                        {c.earlyApprovedAt && (
                          <span className="block text-[11px] text-muted-foreground">
                            Early approved by {c.earlyApprovedByRef} · {formatIst(c.earlyApprovedAt)}
                          </span>
                        )}
                        {!c.isCurrent && c.closedReason && (
                          <span className="block text-[11px]">{c.closedReason}</span>
                        )}
                        {c.recoveries.map((rec) => (
                          <span key={rec.id} className="block text-[11px] text-amber-800">
                            {rec.recoveryNo} · {rec.reference} ·{" "}
                            {rec.status === "OUTSTANDING"
                              ? `Pending, due ${formatIst(rec.dueOn)}`
                              : `Cleared — ${rec.clearedHow === "SET_OFF" ? "set off" : "repaid"}`}
                          </span>
                        ))}
                        {/* No Action column (owner, 2 Dec 2026): what actions remain sit under the status. */}
                        {permissions.approvePaidEarly && c.isCurrent && c.holdReason === "OLD_RECOVERY_PENDING" && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              onAction({
                                kind: "BEFORE_RECOVERY_APPROVE",
                                row,
                                recordId: c.id,
                                label: `${c.type} ${rateOf(c)} to ${c.beneficiary}`,
                              })
                            }
                          >
                            Approve Before Recovery
                          </Button>
                        )}
                        {/* CP §54, §64 — Accounts answers an adjustment, clears
                            or sets off a Recovery. */}
                        {permissions.handleRecovery && c.adjustmentWaiting && (
                          <span className="mt-1.5 inline-flex flex-wrap justify-center gap-1 max-md:justify-end">
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() =>
                                onAction({
                                  kind: "ADJUSTMENT_CLOSE",
                                  row,
                                  recordId: c.id,
                                  label: `${c.type} ${rateOf(c)} to ${c.beneficiary}`,
                                })
                              }
                            >
                              No Recovery
                            </Button>
                            <Button
                              size="xs"
                              onClick={() =>
                                onAction({
                                  kind: "RECOVERY_OPEN",
                                  row,
                                  recordId: c.id,
                                  label: `${c.type} ${rateOf(c)} to ${c.beneficiary}`,
                                })
                              }
                            >
                              Open Recovery
                            </Button>
                          </span>
                        )}
                        {permissions.handleRecovery &&
                          c.recoveries
                            .filter((rec) => rec.status === "OUTSTANDING")
                            .map((rec) => (
                              <Button
                                key={rec.id}
                                size="xs"
                                variant="outline"
                                onClick={() =>
                                  onAction({
                                    kind: "RECOVERY_CLEAR",
                                    row,
                                    recoveryId: rec.id,
                                    label: `${rec.recoveryNo} from ${c.beneficiary}`,
                                  })
                                }
                              >
                                Mark Repaid
                              </Button>
                            ))}
                        {permissions.handleRecovery &&
                          c.isCurrent &&
                          c.payment === "NOT_PAID" &&
                          c.beneficiaryRecovery &&
                          (c.eligibility === "READY" || c.holdReason === "RECOVERY_OUTSTANDING") && (
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => {
                                const owed = c.beneficiaryRecovery;
                                if (!owed) return;
                                onAction({
                                  kind: "RECOVERY_SET_OFF",
                                  row,
                                  recoveryId: owed.id,
                                  recordId: c.id,
                                  label: `${c.type} ${rateOf(c)} to ${c.beneficiary} against ${owed.recoveryNo}`,
                                });
                              }}
                            >
                              Set Off
                            </Button>
                          )}
                        {/* CP §53 — Accounts requests Paid Early for an unready
                            record; MD approves or rejects it; only then does
                            Accounts see a Paid Early button. */}
                        {c.isCurrent &&
                          c.percent !== null &&
                          c.payment === "NOT_PAID" &&
                          c.eligibility !== "READY" &&
                          // Only a milestone (or Recovery Review) wait can be paid early.
                          earlyPayable(c) &&
                          !c.earlyRequestedAt &&
                          permissions.requestPaidEarly && (
                            <Button
                              size="xs"
                              className="w-24"
                              variant="outline"
                              onClick={() =>
                                onAction({
                                  kind: "COMMISSION_EARLY_REQUEST",
                                  row,
                                  recordId: c.id,
                                  label: `${c.type} ${rateOf(c)} to ${c.beneficiary}`,
                                })
                              }
                            >
                              Request Early
                            </Button>
                          )}
                        {c.isCurrent &&
                          c.percent !== null &&
                          c.payment === "NOT_PAID" &&
                          c.earlyRequestedAt &&
                          !c.earlyApprovedAt &&
                          permissions.approvePaidEarly && (
                            <span className="mt-1.5 inline-flex flex-wrap justify-center gap-1 max-md:justify-end">
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() =>
                                  onAction({
                                    kind: "COMMISSION_EARLY_REJECT",
                                    row,
                                    recordId: c.id,
                                    label: `${c.type} ${rateOf(c)} to ${c.beneficiary}`,
                                  })
                                }
                              >
                                Reject
                              </Button>
                              <Button
                                size="xs"
                                onClick={() =>
                                  onAction({
                                    kind: "COMMISSION_EARLY_APPROVE",
                                    row,
                                    recordId: c.id,
                                    label: `${c.type} ${rateOf(c)} to ${c.beneficiary}`,
                                  })
                                }
                              >
                                Approve Early
                              </Button>
                            </span>
                          )}
                        {c.isCurrent &&
                          // Trial: a private sale commission (no %) is paid only in the MD worksheet.
                          c.percent !== null &&
                          permissions.processCommission &&
                          c.payment === "NOT_PAID" &&
                          // The server's rule: Ready pays; an early-payable wait pays
                          // early once MD approved it, or straight away by MD (owner,
                          // 27 Oct 2026). Any other hold pays nothing early.
                          (c.eligibility === "READY" ||
                            (earlyPayable(c) && (c.earlyApprovedAt || permissions.approvePaidEarly))) && (
                            <Button
                              size="xs"
                              className="w-24"
                              variant={c.eligibility === "READY" ? "default" : "outline"}
                              onClick={() =>
                                onAction({
                                  kind: "COMMISSION_PAY",
                                  row,
                                  recordId: c.id,
                                  label: `${c.type} ${rateOf(c)} to ${c.beneficiary}`,
                                  early: c.eligibility !== "READY",
                                })
                              }
                            >
                              {c.eligibility === "READY" ? "Mark Paid" : "Paid Early"}
                            </Button>
                          )}
                        {c.isCurrent &&
                          c.payment === "NOT_PAID" &&
                          c.earlyRequestedAt &&
                          !c.earlyApprovedAt &&
                          !permissions.approvePaidEarly && (
                            <span className="text-[11px] text-muted-foreground">
                              Paid Early awaiting MD
                            </span>
                          )}
                      </td>
                      {/* The paid date, set when the MD records the payment in the worksheet. */}
                      <td className={`whitespace-nowrap tabular-nums ${c.paidOn ? "" : "at-none"}`}>{c.paidOn ? formatIst(c.paidOn) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </MaybeMore>
        )}
      </Section>

      <CompletionSection row={row} detail={detail} permissions={permissions} onAction={onAction} />

      {/* People are needed for the shares dialog rendered by the parent. */}
      <span className="hidden">{people.length}</span>
    </div>
  );
}

/* ---------------------------------------------------------------- dialogs */

/** DESIGN §5.1 — record identifier, exact action, consequences, compulsory reason. */
function ActionDialog({
  title,
  row,
  consequence,
  busy,
  children,
  onClose,
  onSubmit,
  width,
}: {
  title: string;
  row: BookingRowView;
  /** Left out, the box shows the Booking alone (owner, 3 Nov — no line on a plain Mark Paid). */
  consequence?: string;
  busy: boolean;
  children: React.ReactNode;
  onClose: () => void;
  onSubmit: (form: FormData) => void;
  /** Modal width class; a short remark-only decision reads as a narrow portrait box. */
  width?: string;
}) {
  return (
    <Modal title={title} width={width} onClose={onClose}>
      <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
        <p className="font-semibold text-foreground">
          {row.bookingNumber ?? "Booking Request"} · {row.project} {row.plotNumber} · {row.primaryCustomer}
        </p>
        {consequence && <p className="mt-1 text-muted-foreground">{consequence}</p>}
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(new FormData(e.currentTarget));
        }}
      >
        {children}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Processing…" : "Confirm"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** DESIGN §10.3 — the immutable submitted snapshot with Approve and Reject. */
/**
 * The submitted snapshot, read out rather than dumped.
 *
 * This was `JSON.stringify(snapshot, null, 2)` in a <pre>: the exact bytes that
 * were frozen, and unreadable — a reviewer approving a Booking had to pick
 * percentages out of raw JSON and match personIds by eye. The values below are
 * still the snapshot's own, never the live record; only the names beside the
 * ids come from the loaded Booking, which for a pending request is the same
 * Person either way.
 */
type SubmittedSnapshot = {
  parties?: Array<{ role: string; personId: string; sharePercent: string | null }>;
  schedule?: Array<{ seq: number; dueDate: string; scheduledPercent: string }>;
  plcSnapshot?: {
    totalPercent: string | null;
    components?: Array<{ label: string; percent: string; category: string; evidence: string }>;
  } | null;
  remark?: string | null;
  /** v2.1 §16 — the commission version this request version froze. */
  commissionTerms?: {
    versionId: string;
    version: number;
    directPercent: string | null;
    loyaltyPercent: string | null;
  } | null;
};

function SubmittedSnapshotView({
  snapshot,
  detail,
}: {
  snapshot: SubmittedSnapshot;
  detail: BookingDetail;
}) {
  const nameFor = (personId: string) =>
    detail.parties.find((p) => p.personId === personId)?.name ?? "Person no longer on file";
  const parties = snapshot.parties ?? [];
  const schedule = snapshot.schedule ?? [];
  const plc = snapshot.plcSnapshot;
  const components = plc?.components ?? [];
  const terms = snapshot.commissionTerms;
  const rate = (r: string | null) => (r ? `${rateLabel(r)}%` : "Disabled");

  // Every figure is the submitted snapshot's, not the live row's. Minimal on
  // purpose (owner, 11 Nov 2026: portrait, minimalist): no cards or icons, a
  // hairline between parts, each fact shown once.
  return (
    <>
      <Part title="Customers">
        {parties.map((p) => (
          <Line
            key={p.personId}
            label={
              <>
                {nameFor(p.personId)}{" "}
                <span className="text-muted-foreground">
                  ·{" "}
                  {parties.length === 1
                    ? "Customer"
                    : p.role === "PRIMARY"
                      ? "Primary Customer"
                      : "Additional Customer"}
                </span>
              </>
            }
            value={p.sharePercent ? `${p.sharePercent}%` : "100%"}
          />
        ))}
      </Part>

      {plc && (
        <Part
          title="PLC"
          aside={<span className="font-semibold tabular-nums">{Number(plc.totalPercent ?? 0).toFixed(2)}%</span>}
        >
          {components.length === 0 ? (
            <p className="text-muted-foreground">No location charge on this Plot.</p>
          ) : (
            components.map((c) => (
              <Line
                key={c.category}
                label={
                  <>
                    {c.label} <span className="text-muted-foreground">· {c.evidence}</span>
                  </>
                }
                value={`${Number(c.percent).toFixed(2)}%`}
              />
            ))
          )}
        </Part>
      )}

      {terms && (
        <Part
          title="Commission and Rewards"
          aside={<span className="text-[11px] text-muted-foreground">Settings v{terms.version}</span>}
        >
          <Line label="Commission" value={rate(terms.directPercent)} />
          <Line label="Loyalty Points" value={rate(terms.loyaltyPercent)} />
        </Part>
      )}

      <Part title="Payment Schedule">
        {schedule.map((i) => (
          <Line
            key={i.seq}
            label={
              <>
                <span className="text-muted-foreground">{i.seq}.</span> {formatIstDate(i.dueDate)}
              </>
            }
            value={`${Number(i.scheduledPercent).toFixed(2)}%`}
          />
        ))}
      </Part>

      {snapshot.remark && (
        <Part title="Remark">
          <p>{snapshot.remark}</p>
        </Part>
      )}
    </>
  );
}

/** One part of the Verify dialog: its name, an optional figure at the right, its lines. */
function Part({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        {/* Section's title style (record-section.tsx), without its card. */}
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Line({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <p className="flex justify-between gap-3">
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </p>
  );
}

export function ReviewDialog({
  row,
  detail,
  selfRef,
  selfIsMd,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  detail: BookingDetail | null;
  selfRef: string;
  /** MD decides its own request (CR-030), so the maker warning is not for MD. */
  selfIsMd?: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: {
    approve: boolean;
    rejectReason: "PAYMENT_SCHEDULE_INCORRECT" | "INCOMPLETE_DETAILS" | "OTHER" | "";
    note: string;
  }) => void;
}) {
  const [approve, setApprove] = React.useState(true);
  // Detail is shared with the expanded row, so it may belong to another
  // Booking — the snapshot shown must be this one's or none.
  const ready = detail?.id === row.id;
  const pending = ready ? detail.reviewVersions.find((v) => v.status === "PENDING") : undefined;
  const isMaker = row.submittedByRef === selfRef && !selfIsMd;

  return (
    <Modal
      title={`Verify — Booking Payment · ${row.project} ${row.plotNumber}`}
      onClose={onClose}
      centerTitle
    >
      {isMaker && (
        <p className="rounded-xl border border-red-500/40 bg-red-500/5 p-3 text-xs text-red-700">
          You submitted this request. A Booking Request must be decided by a different staff
          account, so this decision will be refused.
        </p>
      )}

      <div className="divide-y divide-border/60 text-xs [&>*:first-child]:pt-0 [&>*:last-child]:pb-0 [&>*]:py-3">
        {/* Who, when, and who sold it. Project and Plot are in the title and
            Customers names every buyer, so neither repeats here (owner,
            11 Nov 2026: nothing shown twice). The Booking Date is usually the
            day it was submitted, so it earns its place only when it is not. */}
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          <Stat label="Submitted by" value={row.submittedByRef} />
          <Stat label="Submitted on" value={formatIstDate(row.submittedAt)} />
          {formatIstDate(row.bookingDate) !== formatIstDate(row.submittedAt) && (
            <Stat label="Booking Date" value={formatIstDate(row.bookingDate)} />
          )}
          <Stat label="Sold By" value={SOLD_BY_LABEL[row.soldByType] ?? row.soldByType} />
        </dl>

        {pending && ready ? (
          <SubmittedSnapshotView snapshot={pending.snapshot as SubmittedSnapshot} detail={detail} />
        ) : (
          <p className="text-muted-foreground">
            {ready ? "This request has nothing waiting for a decision." : "Loading the submitted snapshot…"}
          </p>
        )}
      </div>

      <form
        className="space-y-4 border-t border-border/60 pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit({
            approve,
            rejectReason: approve ? "" : (String(f.get("rejectReason")) as "OTHER"),
            note: String(f.get("note")),
          });
        }}
      >
        {/* A choice, not an action: the solid button is the Confirm below. */}
        <div role="group" aria-label="Decision" className="grid grid-cols-2 rounded-xl border border-border bg-secondary p-1 text-xs">
          {[true, false].map((choice) => (
            <button
              key={String(choice)}
              type="button"
              aria-pressed={approve === choice}
              onClick={() => setApprove(choice)}
              className={`h-8 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-10 ${
                approve === choice
                  ? `bg-card font-semibold shadow-sm ${choice ? "text-emerald-700" : "text-red-700"}`
                  : "font-medium hover:bg-card/60"
              }`}
            >
              {choice ? "Approve" : "Reject"}
            </button>
          ))}
        </div>

        {!approve && (
          <>
            <Field label="Rejection reason">
              <select name="rejectReason" required className={inputClass} defaultValue="">
                <option value="" disabled>
                  Select a reason
                </option>
                {REJECT_REASONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}

        <Field label="Remark — compulsory">
          <RemarkSelect className={FIELD} presets="verifyBooking" name="note" required key={String(approve)} kind={approve ? "Approved" : "Rejected"} />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" variant={approve ? "default" : "destructive"} disabled={busy}>
            {busy ? "Processing…" : approve ? "Confirm approval" : "Confirm rejection"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------- booking form */

export type FormOut = {
  plotId: string;
  holdId: string;
  enquiryId: string;
  parties: PartyInput[];
  soldByType: "THREE_PERCENT_CLUB" | "MEMBER" | "CUSTOMER";
  soldByPersonId: string;
  bookingDate: string;
  bookingDateReason: string;
  remark: string;
  schedule: ScheduleRowInput[];
  reason?: string;
};

/**
 * One step of a form, as a card: its name, then its control, then its fields, so
 * cards side by side line up row for row. Without a title it is the same column
 * with no frame, for a dialog whose own title already says it.
 */
export function FormSection({
  title,
  action,
  tight,
  children,
}: {
  title?: string;
  /** Small, at the end of the title's line. */
  action?: React.ReactNode;
  /** Closer rows, for a card holding several people. */
  tight?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`flex min-w-0 flex-col ${tight ? "gap-2" : "gap-3"} ${title ? "rounded-xl border border-border/60 bg-card p-3.5" : ""}`}
    >
      {(title || action) && (
        <div className="flex h-5 items-center justify-between gap-2">
          {title ? <h3 className="text-sm font-semibold text-foreground">{title}</h3> : <span />}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** A card's last row: what adds to its list on the left, the total on the right. */
const CARD_FOOT = "mt-auto flex items-center justify-between gap-2 border-t border-border/60 pt-2.5";

/** A small text button on a label's or a title's line. */
const LINE_LINK =
  "rounded py-1.5 text-[11px] font-medium leading-4 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

/** One question answered by a tap — the Review dialog's Approve / Reject control, for any short list. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  small,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  /** Sits on a line beside a label, as wide as its words. */
  small?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`grid auto-cols-fr grid-flow-col border border-border bg-secondary ${
        small ? "rounded-lg p-px text-[11px]" : "rounded-lg p-0.5 text-xs"
      }`}
    >
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => value !== key && onChange(key)}
          className={`rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            small ? "h-6 px-2.5 max-md:h-9" : "h-[30px] max-md:h-10"
          } ${
            value === key ? "bg-card font-semibold shadow-sm" : "font-medium hover:bg-card/60"
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function BookingFormDialog({
  title,
  role,
  initialPlotId,
  initialPersonId,
  initial: start,
  bookable,
  people,
  members,
  busy,
  fixedPlot,
  requireReason,
  onClose,
  onSubmit,
}: {
  title: string;
  /** The MD's own booking needs no approval, so the button says what happens next. */
  role: StaffRole;
  bookable: BookableView[];
  people: PersonView[];
  members: MemberView[];
  busy: boolean;
  /** Set when the Plot is decided before the form opens, and cannot change. */
  fixedPlot?: { project: string; plot: string };
  requireReason?: boolean;
  onClose: () => void;
  onSubmit: (form: FormOut) => void;
  initialPlotId?: string;
  /** The Primary Customer, when the form is opened for someone already chosen. */
  initialPersonId?: string;
  /**
   * Revise: the request as submitted. It opened blank, so fixing one
   * instalment meant retyping everything, and a hurried resubmit changed
   * Sold By and the Booking Date without anyone choosing that.
   */
  initial?: {
    bookingDate: string;
    soldByType: FormOut["soldByType"];
    soldByPersonId: string | null;
    parties: PartyInput[];
    schedule: ScheduleRowInput[];
  };
}) {
  const today = istDay(new Date());
  const initial = bookable.find((p) => p.id === initialPlotId);
  const [projectId, setProjectId] = React.useState(initial?.projectId ?? "");
  const [plotId, setPlotId] = React.useState(initialPlotId ?? "");
  const [bookingDate, setBookingDate] = React.useState(start?.bookingDate ?? today);
  // Opens on Member, who sells nearly every Plot, and asks which one. It opened
  // on 3% Club, which asks nothing: left alone, no Member was credited.
  const [soldByType, setSoldByType] = React.useState<FormOut["soldByType"]>(start?.soldByType ?? "MEMBER");
  // The first row is the Primary Customer, always. There is no role to choose:
  // an Additional Customer is what the button underneath adds.
  // A held Plot takes the Hold's own buyers — the server refuses any other
  // Primary — so a Hold taken for three is not retyped at the Booking.
  const buyersFor = (p?: BookableView): PartyInput[] =>
    p?.holdParties.length
      ? p.holdParties
      : [{ personId: (p?.holdId ? p.holdPersonId : initialPersonId) ?? "", role: "PRIMARY", sharePercent: "" }];
  const [parties, setParties] = React.useState<PartyInput[]>(start?.parties.length ? start.parties : buyersFor(initial));
  // Two blank instalments: the first is typed and the last fills itself
  // (fillForward). Full payment is one tap and one date, and keeps what was
  // typed here for a tap back.
  const [schedule, setSchedule] = React.useState<ScheduleRowInput[]>(
    start?.schedule.length
      ? start.schedule
      : [
          { seq: 1, percent: "", dueDate: today },
          { seq: 2, percent: "", dueDate: addDays(today, 30) },
        ]
  );
  const [payFull, setPayFull] = React.useState(start?.schedule.length === 1);
  const [fullDue, setFullDue] = React.useState(start?.schedule[0]?.dueDate ?? today);
  // CR-029 — booked under a Member before the Customer is known. A revised
  // request sent without buyers opens the same way.
  const [noCustomer, setNoCustomer] = React.useState(Boolean(start && start.parties.length === 0));

  const projects = Array.from(
    new Map(bookable.map((p) => [p.projectId, p.projectName])).entries()
  ).sort((a, b) => a[1].localeCompare(b[1]));
  // 2 before 10: as text, Plot 100 came before Plot 11.
  const projectPlots = bookable
    .filter((p) => p.projectId === projectId)
    .sort((a, b) => a.plotNumber.localeCompare(b.plotNumber, undefined, { numeric: true }));
  const plot = bookable.find((p) => p.id === plotId);

  function choosePlot(id: string) {
    const next = bookable.find((p) => p.id === id);
    // Onto a held Plot, or off one, the buyers change with it. Between two
    // Available Plots, what was typed stays.
    if (next?.holdId || plot?.holdId) {
      setParties(buyersFor(next));
      setNoCustomer(false);
    }
    setPlotId(id);
  }

  return (
    // Owner, 2 Jan 2027 — laid out like a dashboard, so nothing scrolls on an
    // office laptop (Windows at 150% leaves the page about 1280 × 590): the Plot
    // and its facts across the top, then who buys, who sold and how it is paid,
    // side by side.
    <Modal title={title} onClose={onClose} width="w-[min(72rem,96vw)] max-h-[calc(100dvh-1rem)]">
      <form
        className="-mx-5 !-mb-5"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit({
            plotId,
            holdId: plot?.holdId ?? "",
            enquiryId: "",
            // "NEW" is a marker for this form only. The action reads a blank
            // personId with a name and mobile beside it as a first-time buyer.
            // One buyer owns the whole Plot and the share field is hidden, so a
            // share left over from a removed second buyer is not sent.
            parties: noCustomer ? [] : parties.map((p) => {
              const sharePercent = parties.length > 1 ? p.sharePercent : "";
              return p.personId === "NEW"
                ? { ...p, personId: "", sharePercent }
                : { personId: p.personId, role: p.role, sharePercent };
            }),
            soldByType,
            soldByPersonId: String(f.get("soldByPersonId") ?? ""),
            bookingDate,
            bookingDateReason: String(f.get("bookingDateReason") ?? ""),
            remark: "",
            schedule: payFull ? [{ seq: 1, percent: "100", dueDate: fullDue }] : schedule,
            reason: String(f.get("reason") ?? ""),
          });
        }}
      >
        <div className="space-y-3 border-t border-border/60 bg-secondary/70 px-5 py-3">
        <div className="grid items-start gap-3 rounded-xl border border-border/60 bg-card px-3.5 py-3 md:grid-cols-2 lg:grid-cols-[minmax(0,15rem)_minmax(0,13rem)_minmax(0,1fr)]">
          <Field label="Project">
            {fixedPlot ? (
              <select className={inputClass} disabled>
                <option>{fixedPlot.project}</option>
              </select>
            ) : (
              <select
                className={inputClass}
                required
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  choosePlot("");
                }}
              >
                <option value="" disabled>
                  Select a Project
                </option>
                {projects.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Plot">
            {fixedPlot ? (
              <select className={inputClass} disabled>
                <option>{fixedPlot.plot}</option>
              </select>
            ) : (
              <select
                className={inputClass}
                required
                disabled={!projectId}
                value={plotId}
                onChange={(e) => choosePlot(e.target.value)}
              >
                <option value="" disabled>
                  {projectId ? "Select a Plot" : "Select a Project first"}
                </option>
                {projectPlots.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.plotNumber} · {humanise(p.plotType)}
                    {p.holdId ? " · On Hold" : ""}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {requireReason ? (
            <Field label="Why this request is being replaced — compulsory">
              <RemarkSelect presets="resendBooking" name="reason" className={FIELD} required />
            </Field>
          ) : (
            // Always there, so choosing a Plot fills the line in and moves nothing.
            <dl className="grid grid-cols-2 gap-3 text-xs md:col-span-2 md:grid-cols-3 lg:col-span-1 lg:border-l lg:border-border/60 lg:pl-5">
              <PlotFact label="Size (W × L)">
                {plot &&
                  (formatPlotSize(plot.widthFt, plot.lengthFt)
                    ? `${formatPlotSize(plot.widthFt, plot.lengthFt)} (${formatQuantity(plot.areaSqFt)} sq ft)`
                    : `${formatQuantity(plot.areaSqFt)} sq ft · ${formatQuantity(plot.areaSqYd)} sq yd`)}
              </PlotFact>
              <PlotFact label="Location">{plot?.locationCharge.join(" · ")}</PlotFact>
              <PlotFact label="Commission">
                {plot?.commissionTerms && termsLine(plot.commissionTerms).replace(/^.*? · Commission /, "")}
              </PlotFact>
            </dl>
          )}
        </div>

        {/* A third instalment or a backdated reason fits without the dialog growing. */}
        <div className="grid gap-3 md:grid-cols-2 lg:min-h-[19rem] lg:grid-cols-3">
        <CustomerParties
          parties={parties}
          setParties={setParties}
          people={people}
          held={Boolean(plot?.holdId)}
          unknown={noCustomer}
          setUnknown={(unknown) => {
            setNoCustomer(unknown);
            // Only a Member books without a Customer (CR-029).
            if (unknown) setSoldByType("MEMBER");
          }}
        />

        <FormSection title="Sold By">
          <Choice
            label="Sold By"
            value={soldByType}
            onChange={setSoldByType}
            // Only a Member books without a Customer (CR-029).
            options={[
              ["MEMBER", "Member"],
              ...(noCustomer ? [] : ([["CUSTOMER", "Customer"], ["THREE_PERCENT_CLUB", "3% Club"]] as const)),
            ]}
          />
          {soldByType !== "THREE_PERCENT_CLUB" && (
            <SoldByPicker
              key={soldByType}
              name="soldByPersonId"
              type={soldByType}
              people={people}
              members={members}
              initialPersonId={soldByType === start?.soldByType ? (start?.soldByPersonId ?? "") : ""}
              buyerId={noCustomer ? undefined : parties[0]?.personId}
            />
          )}
          <Field label="Booking Date">
            <Input
              className={FIELD}
              type="date"
              max={today}
              required
              value={bookingDate}
              onChange={(e) => setBookingDate(e.target.value)}
            />
          </Field>
          {bookingDate < today && (
            <Field label="Reason for the earlier date — compulsory">
              <RemarkSelect presets="backdatedBooking" name="bookingDateReason" className={FIELD} required />
            </Field>
          )}
        </FormSection>

        <FormSection title="Payment">
          <Choice
            label="Payment Schedule"
            value={payFull ? "FULL" : "PARTS"}
            onChange={(v) => setPayFull(v === "FULL")}
            options={[
              ["PARTS", "In instalments"],
              ["FULL", "Full payment"],
            ]}
          />
          {/* Due dates start at the Booking Date: a backdated Booking could not
              take its first instalment on the day it was booked. */}
          {payFull ? (
            <Field label="100% due on">
              <Input
                className={FIELD}
                type="date"
                min={bookingDate || today}
                required
                value={fullDue}
                onChange={(e) => setFullDue(e.target.value)}
              />
            </Field>
          ) : (
            <ScheduleEditor heading={false} schedule={schedule} setSchedule={setSchedule} minDate={bookingDate || today} />
          )}
        </FormSection>

        </div>
        </div>

        {/* Pinned to the dialog's foot, edge to edge: if four buyers ever do make
            the form scroll, Submit is still in sight. */}
        <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-border/60 bg-card px-5 py-2.5">
          {plot && !plot.commissionTerms && (
            <p className="mr-auto text-xs font-medium text-red-700">
              This Project has no approved commission settings. Ask the MD to approve them first.
            </p>
          )}
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy || (plot !== undefined && !plot.commissionTerms)}>
            {busy ? "Processing…" : role === "MD" ? "Book Plot" : "Send for approval"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** One fact about the chosen Plot, on the same two lines as the fields beside it. */
function PlotFact({ label, children }: { label: string; children?: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex min-h-9 items-center font-semibold tabular-nums">
        {children || <span className="font-normal text-[hsl(var(--placeholder))]">—</span>}
      </dd>
    </div>
  );
}

/**
 * CR-029 — the Customer of a Plot booked before they were known: an existing
 * Customer or a new one, with joint buyers and shares, on the same Booking.
 */
function AddCustomerDialog({
  row,
  people,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  people: PersonView[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (parties: PartyInput[]) => void;
}) {
  const [parties, setParties] = React.useState<PartyInput[]>([{ personId: "", role: "PRIMARY", sharePercent: "" }]);
  return (
    <Modal title={`Add Customer · ${row.bookingNumber ?? "Booking Request"} · ${row.project} ${row.plotNumber}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(
            parties.map((p) => {
              const sharePercent = parties.length > 1 ? p.sharePercent : "";
              return p.personId === "NEW" ? { ...p, personId: "", sharePercent } : { personId: p.personId, role: p.role, sharePercent };
            })
          );
        }}
      >
        <CustomerParties alone parties={parties} setParties={setParties} people={people} />
        <div className="flex justify-end gap-2 border-t border-border/60 pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Processing…" : "Add Customer"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** What was typed in the search before "+ New Customer" was picked: a mobile, else a name. */
function typedBuyer(typed: string): Partial<PartyInput> {
  const text = typed.trim();
  const digits = text.replace(/\D/g, "");
  if (/^[6-9]\d{9}$/.test(digits)) return { mobile: digits };
  return text && !digits ? { fullName: text } : {};
}

/**
 * The Customer rows of a Booking — and, since 11 Nov 2026, of a Hold, which
 * takes its buyers the same way (owner). One Primary, Additional Customers, a
 * share each once there are two. Each row first asks whether the Customer is
 * on file: "+ New Customer" used to hide inside the search list.
 */
export function CustomerParties({
  parties,
  setParties,
  people,
  held,
  unknown,
  setUnknown,
  alone,
}: {
  parties: PartyInput[];
  setParties: (rows: PartyInput[]) => void;
  people: PersonView[];
  /** The Plot is on Hold, so its Primary Customer is settled. */
  held?: boolean;
  /** CR-029 — the Customer is not known yet. Only the Booking form offers it. */
  unknown?: boolean;
  setUnknown?: (unknown: boolean) => void;
  /** The dialog asks nothing else, and its title already says Customer. */
  alone?: boolean;
}) {
  const many = parties.length > 1;
  const shareTotal = shareSum(parties);
  const shareProblem = many && shareTotal !== 100 ? `The shares must total 100%. They total ${shareTotal}% now.` : "";
  const untouched = parties.every((p) => p.sharePercent === "");
  const patch = (index: number, next: Partial<PartyInput>) =>
    setParties(parties.map((p, i) => (i === index ? { ...p, ...next } : p)));

  const share = (index: number) =>
    many && (
      <div className="relative">
        <Input
          aria-label={`Share % of ${index === 0 ? "the Primary Customer" : `Additional Customer ${index}`}`}
          placeholder="Share"
          className={`${FIELD} pr-6`}
          type="number"
          step="0.0001"
          min="0.0001"
          required
          value={parties[index].sharePercent}
          ref={(el) => el?.setCustomValidity(index === parties.length - 1 ? shareProblem : "")}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setParties(fillShares(parties, index, e.target.value))}
        />
        <span aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs">
          %
        </span>
      </div>
    );

  return (
    <FormSection
      title={alone ? undefined : "Customer"}
      tight={many && !alone}
      action={
        many && (
          <button type="button" className={LINE_LINK} onClick={() => setParties(splitEqually(parties))}>
            Split equally
          </button>
        )
      }
    >
      {parties.map((party, index) => {
        const isNew = party.personId === "NEW";
        const kind = unknown ? "UNKNOWN" : isNew ? "NEW" : "EXISTING";
        const settled = held && index === 0;
        const kindChoice = !settled && (
          <Choice
            small={many}
            label={index === 0 ? "Customer" : "Additional Customer"}
            value={kind}
            options={[
              ["EXISTING", "Existing"],
              ["NEW", "New"],
              ...(setUnknown && !many && !held ? ([["UNKNOWN", "Not known yet"]] as const) : []),
            ]}
            onChange={(next) => {
              setUnknown?.(next === "UNKNOWN");
              if (next === "NEW") patch(index, { personId: "NEW" });
              if (next === "EXISTING" && isNew) patch(index, { personId: "" });
            }}
          />
        );
        const picker = (
          <PersonPicker
            required
            disabled={settled}
            value={party.personId}
            onChange={(id, typed) =>
              patch(index, id === "NEW" ? { personId: id, ...typedBuyer(typed) } : { personId: id })
            }
            newOptionLabel="+ New Customer"
            placeholder="Name, mobile or Customer ID"
            options={people.map((p) => ({ id: p.id, label: personLabel(p) }))}
          />
        );
        const fullName = (
          <Input
            autoFocus
            className={FIELD}
            required
            aria-label={many ? "Full name" : undefined}
            placeholder={many ? "Full name" : undefined}
            value={party.fullName ?? ""}
            onChange={(e) => patch(index, { fullName: e.target.value })}
          />
        );
        const mobile = (
          <Input
            className={FIELD}
            required
            {...MOBILE_INPUT}
            aria-label={many ? "Mobile" : undefined}
            placeholder={many ? "Mobile, 10 digits" : "10 digits"}
            value={party.mobile ?? ""}
            onChange={(e) => patch(index, { mobile: e.target.value })}
          />
        );
        const city = (
          <CityInput
            addable={!many}
            addOnLabel
            inputClassName={FIELD}
            placeholder={many ? "City (optional)" : "Select city"}
            value={party.city ?? ""}
            onChange={(next) => patch(index, { city: next })}
          />
        );

        // Joint buyers: each person is one tight block — who, what share — so
        // two of them take the height one does.
        if (many) {
          return (
            <div key={index} className="space-y-1.5">
              <div className="flex min-h-7 items-center justify-between gap-2 text-xs font-medium">
                <span>{index === 0 ? "Primary Customer" : "Additional Customer"}</span>
                <span className="flex items-center gap-1">
                  {kindChoice}
                  {index > 0 && (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="-mr-1.5"
                      aria-label="Remove this Customer"
                      title="Remove"
                      onClick={() => {
                        const rest = parties.filter((_, i) => i !== index);
                        setParties(rest.length > 1 && !untouched ? fillShares(rest, 0, rest[0].sharePercent) : rest);
                      }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </span>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
                {kind === "NEW" ? fullName : picker}
                {share(index)}
              </div>
              {kind === "NEW" && (
                <div className="grid grid-cols-2 gap-2 [&_ul]:max-h-36">
                  {mobile}
                  {city}
                </div>
              )}
            </div>
          );
        }

        return (
          <React.Fragment key={index}>
            {kindChoice}
            {kind === "EXISTING" && <Field label={settled ? "On Hold for" : "Search Customer"}>{picker}</Field>}
            {kind === "NEW" && (
              <>
                <Field label="Full name">{fullName}</Field>
                {/* The city list is kept short enough to open inside the dialog. */}
                <div className="grid grid-cols-2 gap-3 [&_ul]:max-h-36">
                  <Field label="Mobile">{mobile}</Field>
                  <Field label="City (optional)">{city}</Field>
                </div>
              </>
            )}
            {kind === "UNKNOWN" && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Booked under the selling Member. Add the Customer later from the Booking or the Member&apos;s profile.
              </p>
            )}
          </React.Fragment>
        );
      })}

      {!unknown && (
        <div className={CARD_FOOT}>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setParties([...parties, { personId: "", role: "ADDITIONAL", sharePercent: "" }])}
          >
            + Add Additional Customer
          </Button>
          {many && (
            <span
              className={`text-xs tabular-nums ${shareProblem && !untouched ? "font-medium text-red-700" : "text-muted-foreground"}`}
            >
              Shares total {shareTotal}%
            </span>
          )}
        </div>
      )}
    </FormSection>
  );
}

function ScheduleEditor({
  schedule,
  setSchedule,
  minDate,
  received,
  heading = true,
}: {
  schedule: ScheduleRowInput[];
  setSchedule: (rows: ScheduleRowInput[]) => void;
  minDate: string;
  /** Off where the form has already headed the section itself. */
  heading?: boolean;
  /**
   * Revise only: what each instalment has received. A received portion cannot
   * be removed (the server refuses it), and a fully received instalment is
   * history, shown as text rather than as fields.
   */
  received?: ReadonlyMap<number, { percent: string; on: string | null; full: boolean }>;
}) {
  // Four places, as schedules are stored: two read 99.9999 as complete.
  const remaining = round4(100 - scheduleTotal(schedule));
  const toReceive = round4(100 - [...(received?.values() ?? [])].reduce((sum, r) => sum + Number(r.percent), 0));
  // A schedule off 100% is refused by the server only after Confirm (owner hit
  // it on Approve Change Plot, 4 Nov 2026). The browser stops the form at the
  // last % field instead, saying what to do — for every form built on this.
  const lastEditable = schedule.findLastIndex((line) => !received?.get(line.seq)?.full);
  const totalProblem =
    remaining === 0
      ? ""
      : remaining > 0
        ? `Add ${remaining}% more — the schedule must total 100%.`
        : `Remove ${round4(-remaining)}% — the schedule must total 100%.`;
  // Remove is an icon at the row's end, so the date keeps its width on a
  // phone; Revise adds a Received column.
  const grid = received
    ? "grid grid-cols-[1rem_4.5rem_minmax(0,1fr)_3.75rem_1.5rem] items-center gap-1 sm:gap-2 sm:grid-cols-[1.5rem_5rem_minmax(0,1fr)_5rem_1.75rem]"
    : "grid grid-cols-[1rem_4.5rem_minmax(0,1fr)_2.25rem] items-center gap-2 sm:grid-cols-[1rem_5rem_minmax(0,1fr)_1.75rem]";
  return (
    <section className={`flex flex-1 flex-col ${heading ? "gap-2" : "gap-1.5"}`}>
      {!received && heading && <h3 className="text-sm font-semibold text-foreground">Payment Schedule</h3>}
      {/* Revise (owner, 4 Nov 2026): one list, no separate current-schedule
          box; Received sits beside Due date, the date with its % under it. */}
      <div className={`${grid} !mb-[-0.125rem] text-xs font-medium text-muted-foreground`}>
        <span aria-hidden />
        <span>%</span>
        <span>Due date</span>
        {received && <span>Received</span>}
        <span aria-hidden />
      </div>
      {/* One grid for every instalment — number, %, due date, Remove — so a
          row never breaks over two lines on a phone, and the Remove column
          lines up with the Customer rows above it. */}
      {schedule.map((line, index) => {
        const got = received?.get(line.seq);
        return (
          <div key={index} className={grid}>
            <span className="text-center text-xs font-medium tabular-nums text-muted-foreground">
              {line.seq}
            </span>
            {got?.full ? (
              <>
                <span className="flex h-9 items-center px-3 text-xs tabular-nums">{line.percent}%</span>
                <span className="flex h-9 items-center px-3 text-xs tabular-nums">{formatIst(line.dueDate)}</span>
              </>
            ) : (
              <>
                <Input
                  className={`${FIELD} min-w-0`}
                  aria-label={`Instalment ${line.seq} percent`}
                  type="number"
                  // Four places, as stored: Revise now arrives with 33.3333 and
                  // the last row balances to 33.3334, which step 0.01 refused.
                  // A part-received instalment cannot schedule less than it has received.
                  step="0.0001"
                  min={got ? got.percent : "0"}
                  max="100"
                  required
                  value={line.percent}
                  ref={(el) => el?.setCustomValidity(index === lastEditable ? totalProblem : "")}
                  // A row that already holds a number is retyped, not edited: select
                  // it on focus so the first keystroke replaces it.
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    setSchedule(
                      fillForward(
                        schedule.map((r, i) => (i === index ? { ...r, percent: e.target.value } : r)),
                        index
                      )
                    )
                  }
                />
                <Input
                  className={`${FIELD} min-w-0`}
                  aria-label={`Instalment ${line.seq} due date`}
                  type="date"
                  // A part-received first instalment may already be past due;
                  // the server keeps it on or after the Booking Date.
                  min={index === 0 ? (got ? undefined : minDate) : addDays(schedule[index - 1].dueDate, 1)}
                  required
                  value={line.dueDate}
                  onChange={(e) =>
                    setSchedule(
                      fillDatesForward(
                        schedule.map((r, i) => (i === index ? { ...r, dueDate: e.target.value } : r)),
                        index
                      )
                    )
                  }
                />
              </>
            )}
            {received && (
              <span className="text-xs leading-tight tabular-nums">
                {got?.on ? formatIst(got.on) : "—"}
                {got && <span className="block text-[11px] text-muted-foreground">{got.percent}%</span>}
              </span>
            )}
            {schedule.length > 1 && !got ? (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove instalment ${line.seq}`}
                title="Remove"
                // A fully received instalment is history: its % cannot grow.
                onClick={() => setSchedule(removeRow(schedule, index, (r) => !received?.get(r.seq)?.full))}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <span aria-hidden />
            )}
          </div>
        );
      })}
      <div className={heading ? "flex items-center justify-between pt-1" : CARD_FOOT}>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() =>
            setSchedule([
              ...schedule,
              {
                seq: schedule.length + 1,
                // Blank beside blank rows: the first % typed fills the last one.
                percent: schedule.every((r) => r.percent === "") ? "" : String(Math.max(0, remaining)),
                dueDate: addDays(schedule[schedule.length - 1]?.dueDate ?? minDate, 30),
              },
            ])
          }
        >
          + Add instalment
        </Button>
        {/* On Revise, "Remaining" is what the Customer still owes (owner, 4 Nov
            2026: one total, not one per instalment), so an unbalanced
            schedule reads "Short by" instead. */}
        <p
          className={
            // Nothing typed yet is not a mistake yet.
            remaining === 0 || schedule.every((r) => r.percent === "")
              ? "text-xs text-muted-foreground"
              : "text-xs text-red-700 font-medium"
          }
        >
          {remaining === 0
            ? received
              ? `Remaining ${toReceive}%`
              : "Total 100% — complete."
            : remaining > 0
              ? `${received ? "Short by" : "Remaining"} ${remaining}%`
              : `Over by ${round4(-remaining)}%`}
        </p>
      </div>
    </section>
  );
}

/** Exact to eight places: a worksheet receipt like 33.33333333% does not survive floats. */
const percentUnits = (percent: string) => {
  try { return toUnits(percent); } catch { return toUnits(Number(percent).toFixed(8)); }
};
const FOUR_PLACES = 10_000n; // eight-place units per 0.0001%

/**
 * Revise opens with the received money as one fixed instalment 1 (owner, 1 Dec
 * 2026), due on the day it was last received (never before the Booking Date),
 * then each live instalment's unpaid part on its own due date.
 */
function paidFirst(
  instalments: readonly { seq: number; scheduled: string; received: string; dueDate: string; receivedOn: string | null }[],
  bookingDay: string
) {
  const lines = [...instalments].sort((a, b) => a.seq - b.seq);
  const receivedUnits = lines.reduce((sum, i) => sum + percentUnits(i.received), 0n);
  const paid = (receivedUnits / FOUR_PLACES) * FOUR_PLACES;
  const unchanged = {
    rows: lines.map((i) => ({ seq: i.seq, percent: i.scheduled, dueDate: istDay(i.dueDate) })),
    received: new Map(lines.filter((i) => Number(i.received) > 0).map((i) =>
      [i.seq, { percent: i.received, on: i.receivedOn, full: Number(i.received) >= Number(i.scheduled) }] as const)),
  };
  if (paid <= 0n) return unchanged;

  const lastOn = lines.map((i) => i.receivedOn).filter((on): on is string => !!on).sort().at(-1);
  const paidDay = lastOn ? istDay(new Date(lastOn)) : (lines[0] ? istDay(lines[0].dueDate) : bookingDay);
  const rows: ScheduleRowInput[] = [{ seq: 1, percent: fromUnits(paid), dueDate: paidDay < bookingDay ? bookingDay : paidDay }];
  // Each instalment's share of the schedule above the paid part, in order.
  let before = 0n;
  for (const i of lines) {
    const after = before + percentUnits(i.scheduled);
    const unpaid = after - (before > paid ? before : paid);
    if (unpaid > 0n) rows.push({ seq: rows.length + 1, percent: fromUnits(unpaid), dueDate: istDay(i.dueDate) });
    before = after;
  }
  return { rows, received: new Map([[1, { percent: fromUnits(paid), on: lastOn ?? null, full: true }]]) };
}

function ScheduleDialog({
  row,
  detail,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  detail: BookingDetail | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (schedule: ScheduleRowInput[], reason: string) => void;
}) {
  const live = detail?.scheduleVersions.find((s) => s.status === "ACTIVE");
  // Owner 1 Dec 2026: what has been received opens as instalment 1, fixed (to the
  // four places a schedule stores, as the server requires); the unpaid rest
  // follows with its own due dates, to split, combine or move.
  const [opening] = React.useState(() => paidFirst(live?.instalments ?? [], row.bookingDate.slice(0, 10)));
  const [schedule, setSchedule] = React.useState<ScheduleRowInput[]>(opening.rows);
  const today = istDay(new Date());
  const received = opening.received;

  return (
    <Modal
      title={`Revise Remaining Payment Schedule — ${row.bookingNumber ?? "Booking Request"}`}
      onClose={onClose}
      // Portrait (owner, 4 Nov 2026), like PLC: one narrow column, top to bottom,
      // its heading centred as on New Buyback and Follow-up.
      width="w-[min(32rem,94vw)]"
      centerTitle
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(schedule, String(new FormData(e.currentTarget).get("reason")));
        }}
      >
        <ScheduleEditor
          schedule={schedule}
          setSchedule={setSchedule}
          minDate={today}
          received={received}
        />
        <Field label="Reason — compulsory">
          <RemarkSelect className={FIELD} presets="reviseSchedule" name="reason" required />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Processing…" : "Submit for Accounts approval"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function SharesDialog({
  row,
  detail,
  people,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  detail: BookingDetail | null;
  people: PersonView[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (parties: PartyInput[], reason: string) => void;
}) {
  // The commercial buyers only: final registration rows came in too, so every
  // buyer showed twice at 200% and Confirm stayed off.
  const current = (detail?.parties ?? []).filter((p) => p.effectiveTo === null && p.kind === "COMMERCIAL");
  const [parties, setParties] = React.useState<PartyInput[]>(
    current.map((p) => ({
      personId: p.personId,
      role: p.role as PartyInput["role"],
      sharePercent: p.sharePercent ?? "",
    }))
  );
  const total = shareSum(parties);

  return (
    <Modal
      title={`Change ownership shares — ${row.bookingNumber ?? "Booking Request"}`}
      onClose={onClose}
      // Portrait (owner, 4 Nov 2026), like Revise Payment Schedule: one narrow
      // column, each buyer on two lines — who, then role, share and remove.
      width="w-[min(32rem,94vw)]"
      centerTitle
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(
            // A sole buyer holds 100%; a share left from a removed buyer is not sent.
            parties.length > 1 ? parties : parties.map((p) => ({ ...p, sharePercent: "" })),
            String(new FormData(e.currentTarget).get("reason"))
          );
        }}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">Buyers</h3>
          {/* Owner 4 Nov — no "Sole buyer — blank means 100%" line. */}
          {parties.length > 1 && (
            <span className={`text-[11px] tabular-nums ${total !== 100 ? "text-red-700" : "text-muted-foreground"}`}>
              Total {total}%
            </span>
          )}
        </div>
        {parties.map((party, index) => (
          <div key={index} className="grid grid-cols-[minmax(0,1fr)_6rem_1.75rem] items-center gap-2">
            <PersonPicker
              className="col-span-3"
              required
              value={party.personId}
              onChange={(id) =>
                setParties(parties.map((p, i) => (i === index ? { ...p, personId: id } : p)))
              }
              options={people.map((p) => ({ id: p.id, label: personLabel(p) }))}
            />
            <select
              className={inputClass}
              aria-label={`Buyer ${index + 1} role`}
              value={party.role}
              onChange={(e) =>
                setParties(
                  parties.map((p, i) =>
                    i === index ? { ...p, role: e.target.value as PartyInput["role"] } : p
                  )
                )
              }
            >
              <option value="PRIMARY">Primary Customer</option>
              <option value="ADDITIONAL">Additional Customer</option>
            </select>
            <Input
              className={`${FIELD} min-w-0`}
              aria-label={`Buyer ${index + 1} share percent`}
              type="number"
              step="0.0001"
              min="0"
              max={shareRoom(parties, index)}
              placeholder="Share %"
              value={party.sharePercent}
              onChange={(e) =>
                setParties(
                  parties.map((p, i) =>
                    i === index
                      ? { ...p, sharePercent: capShare(parties, index, e.target.value) }
                      : p
                  )
                )
              }
            />
            {parties.length > 1 ? (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove buyer ${index + 1}`}
                title="Remove"
                onClick={() => setParties(parties.filter((_, i) => i !== index))}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <span aria-hidden />
            )}
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setParties([...parties, { personId: "", role: "ADDITIONAL", sharePercent: "" }])}
        >
          Add Additional Customer
        </Button>
        <Field label="Reason — compulsory">
          <RemarkSelect className={FIELD} presets="changeShares" name="reason" required />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={busy || (parties.length > 1 && total !== 100)}
          >
            {busy ? "Processing…" : "Confirm change"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Sold By is picked by identity: the Member ID or the Customer ID with the
 * name, shown once, in the field itself (owner 2 Nov — no second copy under it).
 */
function SoldByPicker({
  name,
  type,
  people,
  members,
  initialPersonId = "",
  buyerId,
}: {
  name: string;
  type: "MEMBER" | "CUSTOMER";
  people: PersonView[];
  members: MemberView[];
  initialPersonId?: string;
  /** The Booking's Customer: a Member who buys for themselves is one tap, not a second search. */
  buyerId?: string;
}) {
  const [picked, setPicked] = React.useState(initialPersonId);
  const options =
    type === "MEMBER"
      ? members.map((m) => ({ id: m.personId, code: m.memberId, name: m.fullName }))
      : people
          // An Active Member sells as a Member; the server refuses them here.
          .filter((p) => p.customerId !== null && !members.some((m) => m.personId === p.id))
          .map((p) => ({
            id: p.id,
            code: p.customerId!,
            name: `${p.fullName} · ${p.mobileMasked}`,
          }));

  return (
    <div className="relative">
      <Field label={type === "MEMBER" ? "Selling Member" : "Selling Customer"}>
        <PersonPicker
          name={name}
          required
          value={picked}
          onChange={setPicked}
          placeholder={type === "MEMBER" ? "Search by name or Member ID" : "Search by name, mobile or Customer ID"}
          options={options.map((o) => ({ id: o.id, label: `${o.code} · ${o.name}` }))}
        />
      </Field>
      {type === "MEMBER" && buyerId && buyerId !== picked && options.some((o) => o.id === buyerId) && (
        // On the label's line: under the field it pushed the row beside it out of step.
        <button
          type="button"
          onClick={() => setPicked(buyerId)}
          className={`absolute -top-1.5 right-0 ${LINE_LINK}`}
        >
          Same as the Customer
        </button>
      )}
    </div>
  );
}

/** The Sold By picker, shared by the correction dialog. */
function SoldByForm({
  people,
  members,
  busy,
  onClose,
  onSubmit,
}: {
  people: PersonView[];
  members: MemberView[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (form: {
    toSoldByType: "THREE_PERCENT_CLUB" | "MEMBER" | "CUSTOMER";
    toSoldByPersonId: string;
    reason: string;
    supportingNote: string;
  }) => void;
}) {
  const [type, setType] = React.useState<"THREE_PERCENT_CLUB" | "MEMBER" | "CUSTOMER">("MEMBER");

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        onSubmit({
          toSoldByType: type,
          toSoldByPersonId: String(f.get("toSoldByPersonId") ?? ""),
          reason: String(f.get("reason")),
          supportingNote: String(f.get("supportingNote")),
        });
      }}
    >
      <Field label="Corrected Sold By">
        <select
          className={inputClass}
          value={type}
          onChange={(e) => setType(e.target.value as "MEMBER")}
        >
          <option value="THREE_PERCENT_CLUB">3% Club</option>
          <option value="MEMBER">Member</option>
          <option value="CUSTOMER">Customer</option>
        </select>
      </Field>
      {type !== "THREE_PERCENT_CLUB" && (
        <SoldByPicker
          key={type}
          name="toSoldByPersonId"
          type={type}
          people={people}
          members={members}
        />
      )}
      <Field label="Reason — compulsory">
        <RemarkSelect className={FIELD} presets="soldByCorrection" name="reason" required />
      </Field>
      <Field label="Supporting remark — compulsory">
        <Input className={FIELD} name="supportingNote" required minLength={3} />
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Back
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Processing…" : "Raise correction"}
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------- Allotment / Registry (PRD §4) */

/**
 * One section, one route, and Delivered follows from it. There is no Confirm
 * Delivery button here because none exists in the model (PRD §4.4).
 */
function CompletionSection({
  row,
  detail,
  permissions,
  onAction,
}: {
  row: BookingRowView;
  detail: BookingDetail | null;
  permissions: Permissions;
  onAction: (d: Dialog) => void;
}) {
  const live = detail?.completions.find((c) => !c.reopenedAt) ?? null;
  const reopened = detail?.completions.filter((c) => c.reopenedAt) ?? [];
  const finalBuyers = (detail?.parties ?? []).filter(
    (p) => p.kind === "FINAL_REGISTRATION" && !p.effectiveTo
  );

  const atCompletion = row.status === "PAYMENT_COMPLETED";
  const delivered = row.status === "DELIVERED";

  // Nothing here until the money is in. The section used to draw itself just to
  // say so, on every Booking that had not got there yet — which is most of them.
  if (!atCompletion && !delivered) return null;

  return (
    <Section title="Allotment / Registry" icon={<CheckCircle2 className="h-3.5 w-3.5" />}>
      {(atCompletion || delivered) && (
        <div className="space-y-3 text-xs">
          <div>
            <p className="text-sm font-semibold text-foreground">Final buyer details</p>
            {finalBuyers.length === 0 ? (
              <p className="text-muted-foreground">
                Not recorded. Aadhaar, Date of Birth and Address are required for every final buyer
                before a route can be recorded.
              </p>
            ) : (
              <ul className="mt-1 space-y-1">
                {finalBuyers.map((buyer) => (
                  <li
                    key={`${buyer.personId}-${buyer.effectiveFrom}`}
                    className="flex justify-between gap-3"
                  >
                    <span>
                      {buyer.name}
                      <span className="ml-2 text-[11px] text-muted-foreground">
                        {buyer.role === "PRIMARY" ? "Primary" : "Additional"}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {buyer.sharePercent ? `${buyer.sharePercent}%` : "100%"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {live && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3">
              <p className="text-sm font-semibold text-emerald-700">
                Delivered · {live.route === "ALLOTMENT" ? "Allotment" : "Registry"} route
              </p>
              {live.route === "ALLOTMENT" ? (
                <p className="mt-1 text-muted-foreground">
                  Allotment {live.allotmentNumber} to {live.allotmentGivenTo} on{" "}
                  {live.allotmentDate ? formatIst(live.allotmentDate) : "—"} · Patta{" "}
                  {live.pattaStatus === "YES"
                    ? `issued ${live.pattaDate ? formatIst(live.pattaDate) : ""}`
                    : "not known"}
                </p>
              ) : (
                <p className="mt-1 text-muted-foreground">
                  Advocate {live.advocateName} · Registry{" "}
                  {live.registryDate ? formatIst(live.registryDate) : "—"}
                </p>
              )}
              <p className="mt-1 text-muted-foreground">
                Papers Legally Transferred: {live.papersLegallyTransferred ? "Yes" : "No"} · recorded
                by {live.completedByRef} · {formatIst(live.deliveredAt)}
              </p>
            </div>
          )}

          {reopened.map((completion) => (
            <p key={completion.id} className="text-muted-foreground">
              Reopened {completion.reopenedAt ? formatIst(completion.reopenedAt) : ""} by{" "}
              {completion.reopenedByRef} — {completion.reopenReason}
            </p>
          ))}

          <div className="flex flex-wrap gap-2">
            {atCompletion && permissions.recordFinalBuyers && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAction({ kind: "FINAL_BUYERS", row })}
              >
                Record final buyer details
              </Button>
            )}
            {atCompletion && permissions.recordCompletion && (
              // With both permissions the page's one solid button is Delivered, at the top.
              <Button
                size="sm"
                variant={permissions.recordFinalBuyers ? "outline" : "default"}
                onClick={() => onAction({ kind: "COMPLETION", row })}
              >
                Record Allotment / Registry
              </Button>
            )}
            {delivered && permissions.reopenDelivered && (
              <Button size="sm" variant="outline" onClick={() => onAction({ kind: "REOPEN", row })}>
                Exceptional reopen
              </Button>
            )}
          </div>
        </div>
      )}
    </Section>
  );
}

export type FinalBuyerRow = {
  personId: string;
  sharePercent: string;
  dateOfBirth: string;
  address: string;
  /** Asked only where the Person has none on file; blank otherwise. */
  aadhaar: string;
  /** Same, and blank is a decision here — "PAN Not Available" (§18.2). */
  pan: string;
};

/** One buyer owns the whole Plot — the form shows 100%, so a share left over from an earlier split is not sent. */
const finalBuyersToSave = (rows: FinalBuyerRow[]) =>
  rows.length > 1 ? rows : rows.map((r) => ({ ...r, sharePercent: "" }));

const sharesUnbalanced = (rows: FinalBuyerRow[]) => rows.length > 1 && shareSum(rows) !== 100;

/** With two or more buyers, what is still unallocated; Save waits for it to reach zero. */
function SharesLeft({ rows }: { rows: FinalBuyerRow[] }) {
  if (rows.length < 2) return null;
  const total = shareSum(rows);
  return (
    <span
      className={`ml-auto self-center text-xs tabular-nums ${
        total === 100 ? "text-muted-foreground" : "font-medium text-red-700"
      }`}
    >
      Total {total}%{total !== 100 && ` · ${round4(100 - total)}% left`}
    </span>
  );
}

export function FinalBuyersDialog({
  row,
  detail,
  people,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  detail: BookingDetail | null;
  people: PersonView[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (rows: FinalBuyerRow[]) => void;
}) {
  // Final buyers already recorded come back as recorded; otherwise the
  // commercial buyers are the sensible starting point. Seeded from the
  // commercial ones always, a reopen showed them and a save overwrote the
  // final buyers on file.
  const recorded = (detail?.parties ?? []).filter((p) => p.kind === "FINAL_REGISTRATION" && !p.effectiveTo);
  const commercial =
    recorded.length > 0 ? recorded : (detail?.parties ?? []).filter((p) => p.kind === "COMMERCIAL" && !p.effectiveTo);
  const onFile = (personId: string) => (detail?.parties ?? []).some((p) => p.personId === personId && p.aadhaarRecorded);
  const knownMissing = (personId: string) =>
    (detail?.parties ?? []).some((p) => p.personId === personId && !p.aadhaarRecorded);
  const panOnFile = (personId: string) => (detail?.parties ?? []).some((p) => p.personId === personId && p.panRecorded);

  // Most sales register to the Customer who bought, with the details the CRM
  // already holds — so the form opens answered and is confirmed, not retyped.
  // It stays editable because the registry buyer may be somebody else, and
  // because a Person record can be missing the date or the address.
  const seed = (): FinalBuyerRow[] =>
    commercial.length > 0
      ? commercial.map((p) => ({
          personId: p.personId,
          sharePercent: p.sharePercent ?? "",
          dateOfBirth: p.dateOfBirth ?? "",
          address: p.address ?? "",
          aadhaar: "",
          pan: "",
        }))
      : [{ personId: "", sharePercent: "", dateOfBirth: "", address: "", aadhaar: "", pan: "" }];

  const [rows, setRows] = React.useState<FinalBuyerRow[]>(seed);
  // The Booking detail is fetched after the dialog opens, so the first render
  // has no parties to seed from. Re-seed once it lands, unless it has been
  // edited already.
  const seeded = React.useRef(commercial.length > 0);
  React.useEffect(() => {
    if (!seeded.current && commercial.length > 0) {
      seeded.current = true;
      setRows(seed());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const update = (index: number, patch: Partial<FinalBuyerRow>) =>
    setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  return (
    // Portrait (owner, 4 Nov 2026), like Change ownership shares: one narrow
    // column; each buyer is Customer, then share and Date of Birth, then Address.
    <Modal title="Final buyer details" width="w-[min(32rem,94vw)]" centerTitle onClose={onClose}>
      <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
        <p className="font-semibold text-foreground">
          {row.bookingNumber ?? "Booking Request"} · {row.project} {row.plotNumber}
        </p>
      </div>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(finalBuyersToSave(rows));
        }}
      >
        <div className="space-y-3">
          {rows.map((buyer, index) => (
            <div
              key={index}
              className="grid grid-cols-2 items-end gap-2 rounded-xl border border-border/50 p-3"
            >
              <div className="col-span-2">
                <Field
                  label={
                    rows.length === 1
                      ? "Customer"
                      : index === 0
                        ? "Primary Customer"
                        : "Additional Customer"
                  }
                >
                  <PersonPicker
                    required
                    value={buyer.personId}
                    onChange={(id) => update(index, { personId: id })}
                    options={people.map((p) => ({ id: p.id, label: personLabel(p) }))}
                  />
                </Field>
              </div>
              {/* One buyer owns the whole Plot, so there is no share to type —
                  the field said "blank = sole buyer" and asked the reader to
                  work out that an empty box meant everything. It states 100%
                  instead, and only becomes a field when a second buyer makes
                  the split a real question (PRD §12.1). Field height, so its
                  label lines up with Date of Birth beside it. */}
              {rows.length === 1 ? (
                <Field label="Ownership share">
                  <p className="flex h-10 items-center px-1 text-sm font-medium">100%</p>
                </Field>
              ) : (
                <Field label="Ownership share">
                  <Input
                    className={FIELD}
                    max={shareRoom(rows, index)}
                    value={buyer.sharePercent}
                    onChange={(e) =>
                      update(index, { sharePercent: capShare(rows, index, e.target.value) })
                    }
                    inputMode="decimal"
                    required
                  />
                </Field>
              )}
              <Field label="Date of Birth">
                <Input
                  className={FIELD}
                  type="date"
                  value={buyer.dateOfBirth}
                  onChange={(e) => update(index, { dateOfBirth: e.target.value })}
                  required
                />
              </Field>
              <div className="col-span-2">
                <Field label="Address">
                  <Input
                    className={FIELD}
                    value={buyer.address}
                    onChange={(e) => update(index, { address: e.target.value })}
                    required
                  />
                </Field>
              </div>
              {/* As on Delivered: asked only where none is on file. Without it a
                  buyer with no Aadhaar could never be completed from here. */}
              {buyer.personId && !onFile(buyer.personId) && (
                <div className="col-span-2">
                  <Field label="Aadhaar Number">
                    <Input
                      className={FIELD}
                      value={buyer.aadhaar}
                      onChange={(e) => update(index, { aadhaar: e.target.value })}
                      {...AADHAAR_INPUT}
                      placeholder={knownMissing(buyer.personId) ? "12 digits" : "12 digits, if not on file"}
                      required={knownMissing(buyer.personId)}
                    />
                  </Field>
                </div>
              )}
              {buyer.personId && !panOnFile(buyer.personId) && (
                <div className="col-span-2">
                  <Field label="PAN — blank means not available">
                    <Input
                      className={FIELD}
                      value={buyer.pan}
                      onChange={(e) => update(index, { pan: e.target.value.toUpperCase() })}
                      {...PAN_INPUT}
                    />
                  </Field>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Portrait: adding a buyer sits under the buyers, and Back / Save get
            their own row so neither pair wraps into the other. */}
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              setRows((list) => [
                ...list,
                { personId: "", sharePercent: "", dateOfBirth: "", address: "", aadhaar: "", pan: "" },
              ])
            }
          >
            Add Additional Customer
          </Button>
          {rows.length > 1 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setRows((list) => list.slice(0, -1))}
            >
              Remove last
            </Button>
          )}
          <SharesLeft rows={rows} />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy || sharesUnbalanced(rows)}>
            {busy ? "Saving…" : "Save final buyer details"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Delivery in one dialog: who the papers go to, then the route that transfers
 * them. prd-complete §18 splits these into two tasks and the Bookings screen still
 * shows them that way — but on an inventory row there is one thing left to do
 * to a paid-off Plot, and asking for it in two visits is two visits.
 *
 * It runs the two commands in order and stops if the first fails, so the
 * server-side rules are untouched: readyForCompletion() still refuses a route
 * whose final buyers are incomplete.
 */
export function DeliverDialog({
  row,
  detail,
  people,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  detail: BookingDetail | null;
  people: PersonView[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: { buyers: FinalBuyerRow[]; completion: CompletionRouteInput }) => void;
}) {
  // The Booking is fetched after the dialog opens, and `detail` is shared with
  // whatever was opened before — so it is only this Booking's when the ids
  // agree. Same guard the review dialog uses.
  const ready = detail?.id === row.id;
  const commercial = (ready ? detail.parties : []).filter(
    (p) => p.kind === "COMMERCIAL" && !p.effectiveTo
  );
  const seed = (): FinalBuyerRow[] =>
    commercial.length > 0
      ? commercial.map((p) => ({
          personId: p.personId,
          sharePercent: p.sharePercent ?? "",
          dateOfBirth: p.dateOfBirth ?? "",
          address: p.address ?? "",
          aadhaar: "",
          pan: "",
        }))
      : [{ personId: "", sharePercent: "", dateOfBirth: "", address: "", aadhaar: "", pan: "" }];

  const [rows, setRows] = React.useState<FinalBuyerRow[]>(seed);
  // The Booking detail is fetched after the dialog opens, so the first render
  // has nothing to seed from. Re-seed once it lands, and only once.
  const seeded = React.useRef(commercial.length > 0);
  React.useEffect(() => {
    if (!seeded.current && commercial.length > 0) {
      seeded.current = true;
      setRows(seed());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const [route, setRoute] = React.useState<"ALLOTMENT" | "REGISTRY">("ALLOTMENT");
  const [pattaIssued, setPattaIssued] = React.useState<"YES" | "DONT_KNOW">("YES");

  const update = (index: number, patch: Partial<FinalBuyerRow>) =>
    setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const parties = ready ? detail.parties : [];

  /** Whether this buyer's Aadhaar is already on file, so the form stops asking. */
  const onFile = (personId: string) =>
    parties.some((p) => p.personId === personId && p.aadhaarRecorded);

  /** The Booking's parties say this Person has no Aadhaar — so it must be typed. */
  const knownMissing = (personId: string) =>
    parties.some((p) => p.personId === personId && !p.aadhaarRecorded);

  /** Whether this buyer's PAN is on file. Blank stays a valid decision. */
  const panOnFile = (personId: string) =>
    parties.some((p) => p.personId === personId && p.panRecorded);

  /** The Booking's own name for a party, so the row can state it, not offer it. */
  const buyerName = (personId: string) =>
    parties.find((p) => p.personId === personId)?.name ?? null;

  /**
   * "Primary" only means something once there is a second buyer to be primary
   * over. One buyer is the Customer, and calling them the Primary Customer asks
   * the reader to look for the other one.
   */
  const customerLabel = (index: number) =>
    rows.length === 1 ? "Customer" : index === 0 ? "Primary Customer" : "Additional Customer";

  // The Customer, the date and the address all come from the Booking, which is
  // fetched after the dialog opens. Drawn before it lands, the form appears
  // with an empty Customer and then rewrites itself under whoever is reading
  // it. Wait for it, then draw once.
  if (!ready) {
    return (
      <Modal title="Deliver" width="w-[min(32rem,94vw)]" centerTitle onClose={onClose}>
        <p className="py-8 text-center text-sm text-muted-foreground">Loading the Booking…</p>
      </Modal>
    );
  }

  return (
    // Portrait (owner, 4 Nov 2026), like Final buyer details, and no
    // explanation lines: no description, no rules paragraph, no route note.
    <Modal title="Deliver" width="w-[min(32rem,94vw)]" centerTitle onClose={onClose}>
      <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
        <p className="font-semibold text-foreground">
          {row.bookingNumber ?? "Booking Request"} · {row.project} {row.plotNumber}
        </p>
      </div>

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit({
            buyers: finalBuyersToSave(rows),
            completion:
              route === "ALLOTMENT"
                ? {
                    route: "ALLOTMENT",
                    allotmentDate: String(f.get("allotmentDate")),
                    allotmentNumber: String(f.get("allotmentNumber")),
                    allotmentGivenTo: String(f.get("allotmentGivenTo")),
                    pattaIssued,
                    pattaDate: String(f.get("pattaDate") ?? ""),
                  }
                : {
                    route: "REGISTRY",
                    advocateName: String(f.get("advocateName")),
                    registryDate: String(f.get("registryDate")),
                  },
          });
        }}
      >
        <div className="space-y-3">
          <p className="text-sm font-semibold text-foreground">
            Final buyer details
          </p>
          {rows.map((buyer, index) => (
            <div
              key={index}
              className="grid grid-cols-2 items-end gap-2 rounded-xl border border-border/50 p-3"
            >
              {/* The Booking already names who bought the Plot, so the first
                  row states it rather than offering it back as a choice — a
                  picker here reads as "pick the buyer" on a sale that has one.
                  Changing the Customer is its own reviewed action. Additional
                  Customers are the ones actually being added, so they pick. */}
              <div className="col-span-2">
                {index === 0 && buyerName(buyer.personId) ? (
                  <Field label={customerLabel(index)}>
                    <p className="px-1 py-2 text-sm font-medium">{buyerName(buyer.personId)}</p>
                  </Field>
                ) : (
                  <Field label={customerLabel(index)}>
                    <PersonPicker
                      required
                      value={buyer.personId}
                      onChange={(id) => update(index, { personId: id })}
                      options={people.map((p) => ({ id: p.id, label: personLabel(p) }))}
                    />
                  </Field>
                )}
              </div>
              {/* One buyer owns the whole Plot, so there is no share to type —
                  the field said "blank = sole buyer" and asked the reader to
                  work out that an empty box meant everything. It states 100%
                  instead, and only becomes a field when a second buyer makes
                  the split a real question (PRD §12.1). Field height, so its
                  label lines up with Date of Birth beside it. */}
              {rows.length === 1 ? (
                <Field label="Ownership share">
                  <p className="flex h-10 items-center px-1 text-sm font-medium">100%</p>
                </Field>
              ) : (
                <Field label="Ownership share">
                  <Input
                    className={FIELD}
                    max={shareRoom(rows, index)}
                    value={buyer.sharePercent}
                    onChange={(e) =>
                      update(index, { sharePercent: capShare(rows, index, e.target.value) })
                    }
                    inputMode="decimal"
                    required
                  />
                </Field>
              )}
              <Field label="Date of Birth">
                <Input
                  className={FIELD}
                  type="date"
                  value={buyer.dateOfBirth}
                  onChange={(e) => update(index, { dateOfBirth: e.target.value })}
                  required
                />
              </Field>
              <div className="col-span-2">
                <Field label="Address">
                  <Input
                    className={FIELD}
                    value={buyer.address}
                    onChange={(e) => update(index, { address: e.target.value })}
                    required
                  />
                </Field>
              </div>
              {/* Asked only where there is none on file. An Aadhaar or PAN
                  already recorded is never re-asked and never overwritten from
                  here. The Aadhaar is required because a registry cannot be
                  recorded without one; the PAN is a decision, and leaving it
                  blank is "PAN Not Available" (§18.2). */}
              {buyer.personId && !onFile(buyer.personId) && (
                <Field label="Aadhaar Number">
                  <Input
                    className={FIELD}
                    value={buyer.aadhaar}
                    onChange={(e) => update(index, { aadhaar: e.target.value })}
                    {...AADHAAR_INPUT}
                    placeholder={knownMissing(buyer.personId) ? "12 digits" : "12 digits, if not on file"}
                    // Required only where the Booking's own parties say this
                    // Person has none. An Additional Customer picked here may
                    // already have one on file, and demanding a number nobody
                    // has to hand would be a dead end — the server refuses a
                    // completion without one anyway, and says so.
                    required={knownMissing(buyer.personId)}
                  />
                </Field>
              )}
              {buyer.personId && !panOnFile(buyer.personId) && (
                <Field label="PAN — blank means not available">
                  <Input
                    className={FIELD}
                    value={buyer.pan}
                    onChange={(e) => update(index, { pan: e.target.value.toUpperCase() })}
                    placeholder="ABCDE1234F"
                    maxLength={10}
                  />
                </Field>
              )}
            </div>
          ))}
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setRows((list) => [
                  ...list,
                  { personId: "", sharePercent: "", dateOfBirth: "", address: "", aadhaar: "", pan: "" },
                ])
              }
            >
              Add Additional Customer
            </Button>
            {rows.length > 1 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setRows((list) => list.slice(0, -1))}
              >
                Remove last
              </Button>
            )}
            <SharesLeft rows={rows} />
          </div>
        </div>

        <div className="space-y-3 border-t border-border/60 pt-4">
          <p className="text-sm font-semibold text-foreground">
            Completion route
          </p>
          <Field label="Route">
            <select
              className={inputClass}
              value={route}
              onChange={(e) => setRoute(e.target.value as "ALLOTMENT" | "REGISTRY")}
            >
              <option value="ALLOTMENT">Allotment</option>
              <option value="REGISTRY">Registry</option>
            </select>
          </Field>

          {route === "ALLOTMENT" ? (
            <div className="grid gap-2 md:grid-cols-2">
              <Field label="Allotment Date">
                <Input className={FIELD} type="date" name="allotmentDate" required />
              </Field>
              <Field label="Allotment Number">
                <Input className={FIELD} name="allotmentNumber" required />
              </Field>
              <Field label="Allotment Given To">
                <Input className={FIELD} name="allotmentGivenTo" required />
              </Field>
              <Field label="Patta Issued">
                <select
                  className={inputClass}
                  value={pattaIssued}
                  onChange={(e) => setPattaIssued(e.target.value as "YES" | "DONT_KNOW")}
                >
                  <option value="YES">Yes</option>
                  <option value="DONT_KNOW">Do not know</option>
                </select>
              </Field>
              {pattaIssued === "YES" && (
                <Field label="Patta Date">
                  <Input className={FIELD} type="date" name="pattaDate" required />
                </Field>
              )}
            </div>
          ) : (
            <div className="grid gap-2 md:grid-cols-2">
              <Field label="Advocate Name">
                <Input className={FIELD} name="advocateName" required />
              </Field>
              <Field label="Registry Date">
                <Input className={FIELD} type="date" name="registryDate" required />
              </Field>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy || sharesUnbalanced(rows)}>
            {busy ? "Recording…" : "Record and mark Delivered"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function CompletionDialog({
  row,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: CompletionRouteInput) => void;
}) {
  const [route, setRoute] = React.useState<"ALLOTMENT" | "REGISTRY">("ALLOTMENT");
  const [pattaIssued, setPattaIssued] = React.useState<"YES" | "DONT_KNOW">("YES");

  return (
    <Modal
      title="Record Allotment / Registry"
      onClose={onClose}
    >
      <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
        <p className="font-semibold text-foreground">
          {row.bookingNumber ?? "Booking Request"} · {row.project} {row.plotNumber}
        </p>
      </div>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit(
            route === "ALLOTMENT"
              ? {
                  route: "ALLOTMENT",
                  allotmentDate: String(f.get("allotmentDate")),
                  allotmentNumber: String(f.get("allotmentNumber")),
                  allotmentGivenTo: String(f.get("allotmentGivenTo")),
                  pattaIssued,
                  pattaDate: String(f.get("pattaDate") ?? ""),
                }
              : {
                  route: "REGISTRY",
                  advocateName: String(f.get("advocateName")),
                  registryDate: String(f.get("registryDate")),
                }
          );
        }}
      >
        <Field label="Route">
          <select
            className={inputClass}
            value={route}
            onChange={(e) => setRoute(e.target.value as "ALLOTMENT" | "REGISTRY")}
          >
            <option value="ALLOTMENT">Allotment</option>
            <option value="REGISTRY">Registry</option>
          </select>
        </Field>

        {route === "ALLOTMENT" ? (
          <>
            <Field label="Allotment Date">
              <Input className={FIELD} type="date" name="allotmentDate" required />
            </Field>
            <Field label="Allotment Number">
              <Input className={FIELD} name="allotmentNumber" required />
            </Field>
            <Field label="Allotment Given To">
              <Input className={FIELD} name="allotmentGivenTo" required />
            </Field>
            <Field label="Patta Issued">
              <select
                className={inputClass}
                value={pattaIssued}
                onChange={(e) => setPattaIssued(e.target.value as "YES" | "DONT_KNOW")}
              >
                <option value="YES">Yes</option>
                <option value="DONT_KNOW">Do not know</option>
              </select>
            </Field>
            {pattaIssued === "YES" && (
              <Field label="Patta Date">
                <Input className={FIELD} type="date" name="pattaDate" required />
              </Field>
            )}
          </>
        ) : (
          <>
            <Field label="Advocate Name">
              <Input className={FIELD} name="advocateName" required />
            </Field>
            <Field label="Registry Date">
              <Input className={FIELD} type="date" name="registryDate" required />
            </Field>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Recording…" : "Record and mark Delivered"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------- Cancellation decision and Change Plot */

/**
 * PRD §15.4 — the Accounts decision on a formal cancellation. At 0% Accounts may
 * approve with No Payment Received; where payment exists the decision carries a
 * refund reference and an action date, never a rupee amount.
 */
function CancellationDecisionDialog({
  row,
  approve,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  approve: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: {
    approve: boolean;
    note: string;
    noPaymentReceived?: boolean;
    reference?: string;
    actionDate?: string;
  }) => void;
}) {
  const hasPayment = Number(row.paymentReceivedPercent) > 0;
  const [noPayment, setNoPayment] = React.useState(!hasPayment);

  return (
    <Modal
      title={approve ? "Approve cancellation" : "Reject cancellation"}
      onClose={onClose}
    >
      <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
        <p className="font-semibold text-foreground">
          {row.bookingNumber ?? "Booking Request"} · {row.project} {row.plotNumber} · {row.primaryCustomer}
        </p>
      </div>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit({
            approve,
            note: String(f.get("note")),
            noPaymentReceived: approve ? noPayment : undefined,
            reference: approve && !noPayment ? String(f.get("reference")) : undefined,
            actionDate: approve && !noPayment ? String(f.get("actionDate")) : undefined,
          });
        }}
      >
        {approve && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={noPayment}
              disabled={hasPayment}
              onChange={(e) => setNoPayment(e.target.checked)}
            />
            No Payment Received
            {hasPayment && " — unavailable, this Booking has verified payment"}
          </label>
        )}

        {approve && !noPayment && (
          <>
            <Field label="Refund Payment Reference No.">
              <Input className={FIELD} name="reference" required />
            </Field>
            <Field label="Refund action date">
              <Input className={FIELD} type="date" name="actionDate" required defaultValue={istDay(new Date())} />
            </Field>
          </>
        )}

        <Field label="Remark — compulsory">
          <RemarkSelect className={FIELD} presets="decideCancellation" name="note" required kind={approve ? "Approved" : "Rejected"} />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Processing…" : "Confirm"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** PRD §5.3 — same Project only, and the same Booking Number continues. */
function ChangePlotDialog({
  row,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  busy: boolean;
  onClose: () => void;
  onSubmit: (toPlotId: string, remark: string) => void;
}) {
  const [options, setOptions] = React.useState<
    Array<{ id: string; label: string; status: string; heldBySameCustomer: boolean }>
  >([]);
  const [toPlotId, setToPlotId] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    loadChangePlotOptions(row.id).then((found) => {
      if (!cancelled) setOptions(found);
    });
    return () => {
      cancelled = true;
    };
  }, [row.id]);

  return (
    <Modal
      title="Change Plot"
      onClose={onClose}
    >
      {/* Owner 4 Nov 2026 — no explanation lines: no same-Project note, no PLC paragraph. */}
      <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
        <p className="font-semibold text-foreground">
          {row.bookingNumber ?? "Booking Request"} · {row.project} {row.plotNumber}
        </p>
      </div>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit(toPlotId, String(f.get("remark")));
        }}
      >
        <Field label="Replacement Plot">
          <select
            className={inputClass}
            value={toPlotId}
            onChange={(e) => setToPlotId(e.target.value)}
            required
          >
            <option value="">
              {options.length === 0 ? "No eligible Plot in this Project" : "Select a Plot"}
            </option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
                {option.heldBySameCustomer ? " · held by this Customer" : ""}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Remark — compulsory">
          <RemarkSelect className={FIELD} presets="changePlot" name="remark" required />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy || !toPlotId}>
            {busy ? "Processing…" : "Raise Change Plot"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Accounts records the applicable percentage and a revised schedule (PRD §5.3). */
function ChangePlotDecisionDialog({
  row,
  approve,
  busy,
  onClose,
  onSubmit,
}: {
  row: BookingRowView;
  approve: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: {
    approve: boolean;
    note: string;
    appliedPercent?: string;
    schedule?: ScheduleRowInput[];
  }) => void;
}) {
  const [schedule, setSchedule] = React.useState<ScheduleRowInput[]>([
    { seq: 1, percent: "", dueDate: istDay(new Date()) },
  ]);

  return (
    <Modal
      title={approve ? "Approve Change Plot" : "Reject Change Plot"}
      // Portrait (owner, 4 Nov 2026), like Revise Payment Schedule.
      width="w-[min(32rem,94vw)]"
      centerTitle
      onClose={onClose}
    >
      <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
        <p className="font-semibold text-foreground">
          {row.bookingNumber ?? "Booking Request"} · {row.project} {row.plotNumber}
        </p>
      </div>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit({
            approve,
            note: String(f.get("note")),
            appliedPercent: approve ? String(f.get("appliedPercent")) : undefined,
            schedule: approve ? schedule : undefined,
          });
        }}
      >
        {approve && (
          <>
            <Field label="Payment Received % applicable to the replacement Plot">
              {/* Owner 4 Nov 2026 — blank, never the old Plot's %: what was paid is
                  a different % of a Plot at another price, and a prefilled old
                  figure confirmed unchanged would carry the wrong one across. */}
              <Input className={FIELD} name="appliedPercent" required inputMode="decimal" />
            </Field>
            {/* The editor carries its own Payment Schedule heading; a second
                "Revised payment schedule" label over it said the same twice. */}
            <ScheduleEditor schedule={schedule} setSchedule={setSchedule} minDate={istDay(new Date())} />

          </>
        )}

        <Field label="Remark — compulsory">
          <RemarkSelect className={FIELD} presets="decideChangePlot" name="note" required kind={approve ? "Approved" : "Rejected"} />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Processing…" : "Confirm"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
