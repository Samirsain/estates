"use client";

// Enquiry list, create and follow-up — design.md §8.

import React from "react";
import { safely } from "@/lib/safely";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ChevronDown, Plus } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PersonLink } from "@/components/person-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { CityInput } from "@/components/city-input";
import { MOBILE_INPUT } from "@/components/ui/field-formats";
import { Field, Modal, inputClass, ModalError } from "@/components/ui/modal";
import { PersonPicker, personLabel } from "@/components/person-picker";
import { FOLLOW_UP_OUTCOME_LABEL } from "@/lib/domain/enquiry";
import {
  addIstDays,
  formatPlotSize,
  formatIst,
  formatIstDate,
  formatQuantity,
  istDay,
  istInstant,
  type StaffRole,
} from "@/lib/tasks";
import {
  closeEnquiryAction,
  createEnquiryAction,
  followUpAction,
  loadFollowUps,
  type ActionResult,
} from "./actions";
import { RemarkSelect } from "@/components/ui/remark-select";

export type EnquiryRowView = {
  id: string;
  enquiryNo: string;
  name: string;
  personId: string;
  mobileMasked: string;
  city: string;
  project: string;
  plot: string;
  /** CONSTANT_CASE from the schema — `humanise` before showing it. */
  plotType: string | null;
  plotRequirement: string | null;
  source: string;
  sourceRefId: string | null;
  sourceRefName: string | null;
  sourceRefPersonId: string | null;
  sourceRefKind: "member" | "customer" | null;
  status: string;
  closeReason: string | null;
  assignedTo: string;
  assignedStaffCode: string | null;
  lastOutcome: string | null;
  nextFollowUpAt: string | null;
  createdAt: string;
};

/** A Plot the Enquiry can name, with the facts the form shows once it is picked. */
export type PlotOption = {
  id: string;
  projectId: string;
  label: string;
  /** The Plot dropdown groups by this, so the type heads its Plots. */
  plotType: string;
  status: string;
  widthFt: string;
  lengthFt: string;
  areaSqFt: string;
  areaSqM: string;
};

const OUTCOMES = [
  "CONTACTED",
  "NOT_ANSWERED",
  "CALL_LATER",
  "SITE_VISIT_PLANNED",
  "BOOKING_DISCUSSION",
] as const;

/** prd-complete §9.2 — the six sources, in the words the spec uses. */
/** What the New Enquiry form offers, in the order it offers them. */
const SOURCE_OPTIONS = ["DIRECT", "BY_MEMBER", "BY_CUSTOMER", "EXISTING_CUSTOMER"] as const;

const SOURCE_LABEL: Record<string, string> = {
  ONLINE: "Online / Advertisement / Website",
  SITE_VISIT: "Site Visit",
  BY_MEMBER: "By Member",
  BY_CUSTOMER: "By Customer",
  EXISTING_CUSTOMER: "Existing Customer",
  DIRECT: "3% Club",
};

/**
 * A follow-up is due on a day, not at a minute — prd-complete §9.5 makes the time
 * optional and nobody was setting it, so the form stopped asking. The task the
 * Enquiry raises still needs an instant, and this is it, in IST.
 */
const FOLLOW_UP_HOUR = "11:00";

const humanise = (v: string) =>
  v.charAt(0) + v.slice(1).toLowerCase().replaceAll("_", " ");

/** Filters sit inline and size to their content, unlike a form field. */
const filterClass =
  "h-9 w-auto rounded-lg border border-input bg-card px-3 text-sm max-md:h-10 max-md:min-w-0 max-md:flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

/** The fact, and under it what qualifies it. Every cell reads the same way. */
function Cell({ value, under }: { value: React.ReactNode; under?: React.ReactNode }) {
  return (
    <>
      <span className="block text-foreground">{value}</span>
      {under && <span className="block text-[11px] text-muted-foreground">{under}</span>}
    </>
  );
}

export default function EnquiriesClient({
  role,
  actorName,
  staffAccountId,
  rows,
  projects,
  plots,
  people,
  members,
  customers,
  canManage,
  startFor,
  focus,
}: {
  role: StaffRole;
  actorName: string;
  staffAccountId: string;
  rows: EnquiryRowView[];
  projects: Array<{ id: string; name: string }>;
  plots: PlotOption[];
  people: Array<{
    id: string;
    fullName: string;
    mobileMasked: string;
    /** CUS-3390 / MEM-0012, where the Person holds that profile at all. */
    customerId: string | null;
    memberId: string | null;
  }>;
  members: Array<{ id: string; label: string }>;
  customers: Array<{ id: string; label: string }>;
  canManage: boolean;
  /** A Person id from ?for=: New Enquiry opens straight away for them. */
  startFor: string | null;
  /** An Enquiry id from ?enquiry=: its row is highlighted and its follow-up opens. */
  focus: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const focused = focus ? rows.find((r) => r.id === focus) ?? null : null;
  // Owner 2 Nov — the list opens on every status; the filter narrows it.
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [assigneeFilter, setAssigneeFilter] = React.useState("ALL");
  const [search, setSearch] = React.useState("");
  // null when closed; otherwise the Person the form opens with ("" for nobody).
  const [creating, setCreating] = React.useState<string | null>(
    canManage && startFor ? startFor : null
  );
  const [followUp, setFollowUp] = React.useState<EnquiryRowView | null>(
    canManage && focused?.status === "ACTIVE" ? focused : null
  );
  React.useEffect(() => {
    if (focus) document.getElementById(`enq-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus]);
  const [closing, setClosing] = React.useState<EnquiryRowView | null>(null);

  /** Who currently carries work here, for the filter beside the status one. */
  const assignees = Array.from(
    new Map(rows.map((r) => [r.assignedStaffCode ?? "", r.assignedTo])).entries()
  )
    .filter(([code]) => code !== "")
    .sort((a, b) => a[1].localeCompare(b[1]));

  const visible = rows.filter(
    (r) =>
      (statusFilter === "ALL" || r.status === statusFilter) &&
      (assigneeFilter === "ALL" || (r.assignedStaffCode ?? "") === assigneeFilter) &&
      (search.trim() === "" ||
        `${r.enquiryNo} ${r.name} ${r.city} ${r.mobileMasked} ${r.project} ${r.plot} ${r.plotRequirement ?? ""} ${r.assignedTo} ${r.assignedStaffCode ?? ""}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()))
  );

  async function run(action: () => Promise<ActionResult>) {
    if (busy) return false;
    setBusy(true);
    setNotice(null);
    const result = await safely(action);
    setBusy(false);
    setNotice(result.ok ? { kind: "ok", text: result.message ?? "Done." } : { kind: "error", text: result.error });
    if (result.ok) router.refresh();
    return result.ok;
  }

  const newKey = () => globalThis.crypto.randomUUID();

  return (
    // The refusal shows inside the open dialog; behind it, nobody saw it.
    <ModalError.Provider value={notice?.kind === "error" ? notice.text : null}>
    <AppShell role={role} actorName={actorName} staffAccountId={staffAccountId}>
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Enquiries</h1>
          </div>
          {canManage && (
            <Button size="sm" variant="gradient" onClick={() => setCreating("")}>
              <Plus className="mr-1 h-4 w-4" /> New Enquiry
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
            {["ALL", "ACTIVE", "BOOKED", "CLOSED"].map((s) => (
              <option key={s} value={s}>
                {s === "ALL" ? "All statuses" : humanise(s)}
              </option>
            ))}
          </select>
          <select
            className={filterClass}
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            aria-label="Filter by assignee"
          >
            <option value="ALL">All assignees</option>
            {assignees.map(([code, name]) => (
              <option key={code} value={code}>
                {name} · {code}
              </option>
            ))}
          </select>
          <Input
            className="h-9 w-56 max-md:h-10 max-md:w-full"
            placeholder="Search name, city, Project, Plot or Enquiry ID"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {notice && (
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
              <span>{notice.text}</span>
            </p>
          </Card>
        )}

        {visible.length === 0 ? (
          <Card className="p-10 text-center">
            <p className="text-sm font-semibold">No Enquiries in this view.</p>
            <p className="mt-1 text-xs font-medium text-foreground">
              {canManage ? "Use New Enquiry to capture one." : "Nothing to show for this filter."}
            </p>
          </Card>
        ) : (
          // A rule between rows, not a filled card behind each one: ten
          // Enquiries fit on a laptop screen without the page becoming stripes.
          // Same table as Customers, so the two lists are read the same way.
          <div className="overflow-x-auto">
            {/* A sheet: every fact under its own heading — when it came in, who
                it is, where they are, what they asked about — rather than two
                facts stacked in one cell. Only the Plot keeps a second line,
                for its Project and type, as on Plot Inventory. */}
            <table className="phone-list w-full min-w-[64rem] border-collapse text-sm">
              <thead className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="w-[6rem] px-3 py-1">Date</th>
                  <th className="px-3 py-1">Name</th>
                  <th className="w-[7.5rem] px-3 py-1">Mobile</th>
                  <th className="w-[7rem] px-3 py-1">City</th>
                  <th className="px-3 py-1">Plot · Type / Project</th>
                  <th className="w-[9.5rem] px-3 py-1">Source</th>
                  <th className="w-[8rem] px-3 py-1">Follow-up</th>
                  <th className="w-[6rem] px-3 py-1 text-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((e) => (
                  <tr
                    key={e.id}
                    id={`enq-${e.id}`}
                    className={`${e.id === focus ? "bg-primary/10 " : ""}h-14 border-b border-border/60 align-middle transition-colors hover:bg-secondary/50 [&>td]:px-3 [&>td]:py-2`}
                  >
                    <td className="at-end whitespace-nowrap tabular-nums text-muted-foreground">
                      {formatIstDate(e.createdAt)}
                    </td>
                    <td className="max-md:font-semibold">
                      <PersonLink personId={e.personId} name={e.name} />
                    </td>
                    <td className="whitespace-nowrap">{e.mobileMasked}</td>
                    <td className={!e.city || e.city === "—" ? "at-none" : "at-end"}>{e.city || "—"}</td>
                    <td>
                      {/* Owner 2 Nov — as on Buyback: Plot No. · Type, the
                          Project (code first, 18 Nov) under it. No Plot → what was asked for, or
                          General. */}
                      {e.plot !== "General" ? (
                        <span className="block">
                          <span className="font-semibold">{e.plot}</span>
                          {e.plotType && (
                            <span className="text-muted-foreground">
                              {" · "}
                              {humanise(e.plotType)}
                            </span>
                          )}
                        </span>
                      ) : e.plotRequirement ? (
                        <span className="block italic" title={e.plotRequirement}>
                          {e.plotRequirement}
                        </span>
                      ) : (
                        <span className="block text-muted-foreground">General</span>
                      )}
                      {e.project && (
                        <span className="block text-[11px] font-medium text-foreground">{e.project}</span>
                      )}
                    </td>
                    <td className="at-end" data-label="Source">
                      <Cell
                        value={
                          e.sourceRefId ? (
                            <PersonLink
                              personId={e.sourceRefPersonId}
                              name={e.sourceRefId}
                              as={e.sourceRefKind ?? undefined}
                              className=""
                            />
                          ) : (
                            (SOURCE_LABEL[e.source] ?? humanise(e.source))
                          )
                        }
                        under={e.sourceRefName}
                      />
                    </td>
                    <td className="at-line">
                      <Cell
                        value={
                          e.lastOutcome
                            ? (FOLLOW_UP_OUTCOME_LABEL[e.lastOutcome] ?? humanise(e.lastOutcome))
                            : "No follow-up yet"
                        }
                        under={e.nextFollowUpAt ? `next ${formatIstDate(e.nextFollowUpAt)}` : null}
                      />
                    </td>
                    {/* Owner 2 Nov — every row says where it stands: Update
                        (yellow) while Active, Booked (green), Closed (red, the
                        reason on hover). */}
                    <td className="at-end at-top whitespace-nowrap text-center">
                        {e.status === "BOOKED" ? (
                          <Badge variant="success" className="h-6 w-20 justify-center">
                            Booked
                          </Badge>
                        ) : e.status === "CLOSED" ? (
                          <Badge
                            variant="destructive"
                            className="h-6 w-20 justify-center"
                            title={e.closeReason ?? undefined}
                          >
                            Closed
                          </Badge>
                        ) : !canManage ? (
                          <Badge variant="warning" className="h-6 w-20 justify-center">
                            Active
                          </Badge>
                        ) : (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="xs"
                                className="h-6 w-20 bg-amber-400 px-2 text-[11px] text-amber-950 hover:bg-amber-500 max-md:w-24"
                                disabled={busy}
                              >
                                Update
                                <ChevronDown className="ml-0.5 h-3 w-3" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="center">
                              <DropdownMenuItem onSelect={() => setFollowUp(e)}>
                                Record Follow-Up
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => setClosing(e)}
                                className="text-red-700 focus:text-red-700"
                              >
                                Close Enquiry
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {creating !== null && (
        <CreateEnquiryDialog
          initialPersonId={creating}
          projects={projects}
          plots={plots}
          people={people}
          members={members}
          customers={customers}
          busy={busy}
          onClose={() => setCreating(null)}
          onSubmit={async (input) => {
            const done = await run(() => createEnquiryAction(input, newKey()));
            if (done) setCreating(null);
          }}
        />
      )}

      {followUp && (
        <FollowUpDialog
          enquiry={followUp}
          busy={busy}
          onClose={() => setFollowUp(null)}
          onSubmit={async (outcome, remark, nextIso) => {
            const done = await run(() => followUpAction(followUp.id, outcome, remark, nextIso, newKey()));
            if (done) setFollowUp(null);
          }}
        />
      )}

      {closing && (
        <Modal title={`Close enquiry · ${closing.name}`} onClose={() => setClosing(null)}>
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              const reason = String(new FormData(ev.currentTarget).get("reason"));
              const done = await run(() => closeEnquiryAction(closing.id, reason, newKey()));
              if (done) setClosing(null);
            }}
          >
            <Field label="Close reason — compulsory">
              <RemarkSelect presets="closeEnquiry" name="reason" required />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setClosing(null)}>
                Back
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                Confirm close
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </AppShell>
    </ModalError.Provider>
  );
}

/* ---------------------------------------------------------------- dialogs */



/** Read the way Plot Inventory reads them, so one Plot has one status. */
const PLOT_STATUS_LABEL: Record<string, string> = {
  NOT_AVAILABLE: "Not Available",
  AVAILABLE: "Available",
  HOLD: "Hold",
  WAITING_FOR_BOOKING_APPROVAL: "Waiting Approval",
  BOOKED: "Booked",
  PAYMENT_COMPLETED: "Payment Completed",
  REFUND_PENDING: "Refund Pending",
  DELIVERED: "Delivered",
};

/**
 * Who the Enquiry came through — the Booking form's Sold By picker in every
 * respect: choose from the list, and what was chosen is echoed underneath as
 * the reference over the name, so a wrong pick is visible before submitting.
 *
 * It carries no label of its own: it sits inside a Field that already names
 * it — "Which Member" or "Which Customer", on the row under the Source.
 */
function SourcePersonPicker({
  name,
  placeholder,
  options,
  className,
}: {
  name: string;
  placeholder: string;
  options: Array<{ id: string; label: string }>;
  className?: string;
}) {
  const [picked, setPicked] = React.useState("");
  const chosen = options.find((o) => o.id === picked);
  const [code, ...rest] = (chosen?.label ?? "").split(" · ");

  return (
    <div className={className}>
      <PersonPicker
        name={name}
        required
        value={picked}
        onChange={setPicked}
        placeholder={placeholder}
        options={options}
      />
      {chosen && (
        <p className="mt-1 leading-tight">
          <span className="text-xs font-semibold tabular-nums">{code}</span>
          <br />
          <span className="text-[11px] text-muted-foreground">{rest.join(" · ")}</span>
        </p>
      )}
    </div>
  );
}

/**
 * New Enquiry — DESIGN §8.2 fields in the Booking form's own order: the Plot
 * first with its facts under it, then the Customer block, then the flat grid of
 * everything else. The Person block is the Booking form's Customer block, so a
 * first-time caller is captured here instead of having to exist already.
 */
function CreateEnquiryDialog({
  initialPersonId,
  projects,
  plots,
  people,
  members,
  customers,
  busy,
  onClose,
  onSubmit,
}: {
  initialPersonId: string;
  projects: Array<{ id: string; name: string }>;
  plots: PlotOption[];
  people: Array<{
    id: string;
    fullName: string;
    mobileMasked: string;
    /** CUS-3390 / MEM-0012, where the Person holds that profile at all. */
    customerId: string | null;
    memberId: string | null;
  }>;
  members: Array<{ id: string; label: string }>;
  customers: Array<{ id: string; label: string }>;
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: Parameters<typeof createEnquiryAction>[0]) => void;
}) {
  // "NEW" is a marker for this form only, exactly as the Booking form uses it:
  // a blank personId with a name and mobile beside it is a first-time caller.
  const [personId, setPersonId] = React.useState(initialPersonId);
  const [projectId, setProjectId] = React.useState("");
  // One choice: a Plot's id, or "TYPE:<plot type>" for an Enquiry about the
  // type with no particular Plot yet.
  const [plotChoice, setPlotChoice] = React.useState("");
  const [source, setSource] = React.useState("DIRECT");
  const projectPlots = plots.filter((p) => p.projectId === projectId);
  const projectTypes = [...new Set(projectPlots.map((p) => p.plotType))];
  const chosenType = plotChoice.startsWith("TYPE:") ? plotChoice.slice(5) : null;
  const plotId = chosenType ? "" : plotChoice;
  const plot = plots.find((p) => p.id === plotId);

  return (
    <Modal title="New Enquiry" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit({
            personId: personId === "NEW" ? "" : personId,
            fullName: String(f.get("fullName") ?? ""),
            mobile: String(f.get("mobile") ?? ""),
            altMobile: String(f.get("altMobile") ?? ""),
            city: String(f.get("city") ?? ""),
            projectId,
            plotId,
            // A type-only Enquiry keeps the type as what was asked for.
            plotRequirement: chosenType ? humanise(chosenType) : "",
            source: source as "DIRECT",
            sourceMemberId: source === "BY_MEMBER" ? String(f.get("sourceMemberId") ?? "") : "",
            sourceCustomerId: source === "BY_CUSTOMER" ? String(f.get("sourceCustomerId") ?? "") : "",
            nextFollowUpIso: istInstant(String(f.get("date")), FOLLOW_UP_HOUR),
            remark: String(f.get("remark") ?? ""),
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Project">
            <select
              className={inputClass}
              required
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setPlotChoice("");
              }}
            >
              <option value="" disabled>
                Select a Project
              </option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>

          {/* Owner, 15 Oct 2026 — one list: each Plot type of the Project, and
              under it that type's Plots. Pick the type, or a Plot under it.
              No General, no Custom. 28 Dec 2026 — optional: a Project and
              Enquiry For are enough, and the list then shows General. */}
          <Field label="Plot Type / Plot (optional)">
            <select
              className={inputClass}
              disabled={!projectId}
              value={plotChoice}
              onChange={(e) => setPlotChoice(e.target.value)}
            >
              <option value="">
                {projectId ? "Select a Plot Type or a Plot" : "Select a Project first"}
              </option>
              {/* Every type first, each one pickable on its own… */}
              {projectTypes.map((type) => (
                <option key={type} value={`TYPE:${type}`} className="font-semibold">
                  {humanise(type)}
                </option>
              ))}
              {/* …then the Plots, under a heading per type. */}
              {projectTypes.map((type) => (
                <optgroup key={type} label={`${humanise(type)} Plots`}>
                  {projectPlots
                    .filter((p) => p.plotType === type)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </Field>
        </div>

        {plot && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-border/60 bg-secondary/60 px-3 py-2 text-xs">
            <dt className="text-muted-foreground">Status</dt>
            <dd className="text-right font-medium">
              {PLOT_STATUS_LABEL[plot.status] ?? plot.status.replaceAll("_", " ")}
            </dd>
            <dt className="text-muted-foreground">Size (W × L)</dt>
            <dd className="text-right font-medium tabular-nums">
              {formatPlotSize(plot.widthFt, plot.lengthFt) ?? "Irregular"}
            </dd>
            <dt className="text-muted-foreground">Area</dt>
            <dd className="text-right font-medium tabular-nums">
              {formatQuantity(plot.areaSqFt)} sq ft · {formatQuantity(plot.areaSqM)} sq m
            </dd>
          </dl>
        )}

        {/* One person, so no bordered card and no section heading: an empty box
            around a single select is the space the Booking form spends on
            several Customers and their shares. */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            {/* Anyone on file, Member or Customer. The list always held both —
                only the label said Customer, so nobody looked for a Member
                here and those Enquiries got filed against the wrong person. */}
            <Field label="Enquiry For">
              <PersonPicker
                required
                value={personId}
                onChange={setPersonId}
                newOptionLabel="+ New Person — enter details"
                placeholder="Search by name, mobile, Member ID or Customer ID"
                options={people.map((p) => ({
                  id: p.id,
                  label: personLabel(p, p.customerId ? "CUSTOMER" : "MEMBER"),
                }))}
              />
            </Field>
          </div>

          {/* Two questions, two rows, the way the Hold form asks them: who the
              Enquiry is for, and who it came through. They are usually two
              different people, and the second used to sit on the tail of the
              first's dropdown where it read as part of the same answer. */}
          <div className="sm:col-span-2">
            <Field label="Enquiry Source">
              <select
                className={`${inputClass} w-full`}
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                {SOURCE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {SOURCE_LABEL[value]}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {source === "BY_MEMBER" && (
            <div className="sm:col-span-2">
              <Field label="Which Member">
                <SourcePersonPicker
                  key="member"
                  name="sourceMemberId"
                  placeholder="Search by Member ID or name"
                  options={members}
                />
              </Field>
            </div>
          )}
          {source === "BY_CUSTOMER" && (
            <div className="sm:col-span-2">
              <Field label="Which Customer">
                <SourcePersonPicker
                  key="customer"
                  name="sourceCustomerId"
                  placeholder="Search by Customer ID or name"
                  options={customers}
                />
              </Field>
            </div>
          )}

          {personId === "NEW" && (
            <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
              <Input className="h-9 text-xs" name="fullName" placeholder="Full name" required />
              <Input
                className="h-9 text-xs"
                name="mobile"
                required
                {...MOBILE_INPUT}
                placeholder="Mobile"
              />
              <Input
                className="h-9 text-xs"
                name="altMobile"
                {...MOBILE_INPUT}
                placeholder="Alternate Mobile (optional)"
                aria-label="Alternate Mobile"
              />
              <CityInput addable inputClassName="h-9 text-xs" name="city" placeholder="City" />
            </div>
          )}

          <Field label="Next follow-up date">
            <input
              name="date"
              type="date"
              required
              min={istDay(new Date())}
              defaultValue={addIstDays(istDay(new Date()), 1)}
              className={inputClass}
            />
          </Field>

          {/* A remark is a sentence, not a field width — it takes the row. */}
          <div className="sm:col-span-2">
            <Field label="Remark">
              <RemarkSelect presets="newEnquiry" name="remark" className="h-9 text-xs" />
            </Field>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Saving…" : "Create Enquiry"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function FollowUpDialog({
  enquiry,
  busy,
  onClose,
  onSubmit,
}: {
  enquiry: EnquiryRowView;
  busy: boolean;
  onClose: () => void;
  onSubmit: (outcome: (typeof OUTCOMES)[number], remark: string, nextIso: string) => void;
}) {
  const [history, setHistory] = React.useState<Awaited<ReturnType<typeof loadFollowUps>> | null>(null);

  React.useEffect(() => {
    loadFollowUps(enquiry.id).then(setHistory);
  }, [enquiry.id]);

  return (
    // Owner 2 Nov — the heading is "Follow-up", centred; the name is in the box under it.
    <Modal title="Follow-up" centerTitle onClose={onClose}>
      <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
        <p className="font-semibold text-foreground">
          {enquiry.name} · {enquiry.project} · {enquiry.plot}
        </p>
      </div>

      <div className="max-h-32 overflow-auto rounded-xl border border-border/50 p-3 text-[11px] text-muted-foreground">
        {history === null ? (
          "Loading history…"
        ) : history.length === 0 ? (
          "No previous follow-up."
        ) : (
          <ul className="space-y-1">
            {history.map((h, i) => (
              <li key={i}>
                {formatIst(h.at)} — {FOLLOW_UP_OUTCOME_LABEL[h.outcome] ?? humanise(h.outcome)}
                {h.remark ? ` · ${h.remark}` : ""}
                {h.nextAt ? ` · next ${formatIstDate(h.nextAt)}` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit(
            f.get("outcome") as (typeof OUTCOMES)[number],
            String(f.get("remark") ?? ""),
            istInstant(String(f.get("date")), FOLLOW_UP_HOUR)
          );
        }}
      >
        <Field label="Outcome">
          <select name="outcome" defaultValue="CONTACTED" className={inputClass}>
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {FOLLOW_UP_OUTCOME_LABEL[o] ?? humanise(o)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Next follow-up date">
          <input
            name="date"
            type="date"
            required
            min={istDay(new Date())}
            defaultValue={addIstDays(istDay(new Date()), 2)}
            className={inputClass}
          />
        </Field>
        <Field label="Remark">
          <RemarkSelect presets="followUp" name="remark" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Saving…" : "Record Follow-Up"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
