"use client";

// Dashboard — design.md §6 (views, task row, actions, Add Task),
// §4.1 (overdue red / urgent yellow, red wins), §19 (empty, loading, blocked).

import React from "react";
import { safely } from "@/lib/safely";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PersonLink } from "@/components/person-link";
import { AlertTriangle, ChevronDown, Plus, CheckCircle2 } from "lucide-react";
import {
  addTaskAction,
  assignableStaffAction,
  completeTaskAction,
  reviseTaskAction,
  taskHistoryAction,
  taskLinkOptionsAction,
  taskPlotOptionsAction,
  type ActionResult,
  type TaskLinkKind,
} from "./actions";
import { PersonPicker, type PickerOption } from "@/components/person-picker";
import { AppShell } from "@/components/app-shell";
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
import { Field, Modal } from "@/components/ui/modal";
import {
  addIstDays,
  emphasis,
  filterTasks,
  firstDue,
  formatIst,
  formatIstDate,
  istDay,
  istInstant,
  recurrenceLabel,
  WEEKDAYS,
  sortTasks,
  type DateRange,
  type Emphasis,
  type RecordKind,
  type Recurrence,
  type StaffRole,
  type Task,
  type TaskView,
  FOLLOW_UP_PURPOSES,
  recordHref,
  recordReference,
  REVISE_RESULTS,
  reviseGroup,
  reviseRemarkRequired,
  TASK_FILTERS,
  taskFilter,
  type ReviseGroup,
} from "@/lib/tasks";
import { RemarkSelect } from "@/components/ui/remark-select";
import type { RemarkPresetKey } from "@/lib/remark-presets";

/** Each Revise group's Remark presets (owner, 2 Nov 2026). */
const REVISE_REMARKS: Record<ReviseGroup, RemarkPresetKey> = {
  DECISION: "reviseDecision",
  ENQUIRY: "reviseEnquiry",
  PAYMENT: "revisePayment",
  PAYMENT_GIVEN: "revisePaymentGiven",
  RECOVERY: "reviseRecovery",
  CUSTOMER_DETAILS: "reviseCustomerDetails",
  PAPERS: "revisePapers",
  INTERNAL: "reviseInternal",
  DEACTIVATED_HOLD: "reviseDeactivatedHold",
  RERA: "reviseRera",
  MANUAL: "reviseManual",
};

const VIEWS: { id: TaskView; label: string }[] = [
  { id: "TODAY", label: "Today" },
  { id: "OVERDUE", label: "Overdue" },
  { id: "UPCOMING", label: "Upcoming" },
  // Payment trial only (revised brief §4.4).
  { id: "VERIFY", label: "Waiting for MD" },
  { id: "COMPLETED", label: "Completed" },
  { id: "ALL", label: "All" },
  { id: "RANGE", label: "Date Range" },
];

// Owner, 11 Nov 2026 — Link to picks a real record from a searchable list, so
// the task's row shows its Project / Plot / ID / Name and opens it on click.
const LINK_KINDS: { kind: TaskLinkKind; placeholder: string }[] = [
  { kind: "Project", placeholder: "Search by Project name" },
  { kind: "Enquiry", placeholder: "Search by Enquiry ID, name or Project" },
  { kind: "Member", placeholder: "Search by Member ID, name or mobile" },
  { kind: "Customer", placeholder: "Search by Customer ID, name or mobile" },
];

/** Stored kinds that read differently: the Reward records keep their old internal name. */
const KIND_READS: Record<string, string> = { "Trip Reward": "Reward", "Trip Bucket": "Reward Progress" };

/** Both row buttons are one size, as they are on every other list. */
const taskButton = "w-20";

const EMPHASIS_STYLE: Record<Emphasis, { row: string; label: string | null }> = {
  overdue: { row: "border-l-4 border-l-red-500", label: "Overdue" },
  urgent: { row: "border-l-4 border-l-amber-400", label: "Urgent" },
  none: { row: "border-l-4 border-l-transparent", label: null },
};

const inputClass =
  "h-10 w-full rounded-xl border border-input bg-secondary px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

export default function DashboardClient({
  role,
  actorName,
  staffAccountId,
  initialTasks,
  seesAllWork,
  canAddTask,
  paymentTrial = false,
}: {
  canAddTask: boolean;
  paymentTrial?: boolean;
  role: StaffRole;
  actorName: string;
  staffAccountId: string;
  initialTasks: Task[];
  /** PRD §3.2 — only MD and Admin are served other people's work at all. */
  seesAllWork: boolean;
}) {
  const tasks = initialTasks;
  const [now, setNow] = React.useState<Date | null>(null);
  const [view, setView] = React.useState<TaskView>("TODAY");
  // MD and Admin answer for every queue, Accounts' included, so they open on
  // all of it. Everyone else opens on their own work and has no toggle.
  const [showAllAssignees, setShowAllAssignees] = React.useState(seesAllWork);
  const [range, setRange] = React.useState<DateRange | undefined>();
  // One Task filter over every view: "" is all tasks. Only types that have a task are offered.
  const [taskType, setTaskType] = React.useState("");
  const taskTypes = React.useMemo(() => {
    const present = new Set(tasks.map(taskFilter));
    return TASK_FILTERS.filter((f) => present.has(f));
  }, [tasks]);
  const [revising, setRevising] = React.useState<Task | null>(null);
  const [detailing, setDetailing] = React.useState<Task | null>(null);
  const [confirmingDone, setConfirmingDone] = React.useState<Task | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [blocked, setBlocked] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();

  // Time-dependent output is client-only, so nothing can mismatch on hydration.
  React.useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const visible = React.useMemo(() => {
    if (!now) return [];
    const scoped = tasks.filter(
      // Non-MD rows are already scoped by the server, named tasks under an old role included.
      (t) => (showAllAssignees || !seesAllWork || t.assigneeRole === role) && (!taskType || taskFilter(t) === taskType)
    );
    return sortTasks(filterTasks(scoped, view, now, range), now);
  }, [tasks, view, now, range, role, showAllAssignees, seesAllWork, taskType]);


  /** Every write carries a fresh idempotency key, so a double click writes once. */
  async function run(action: () => Promise<ActionResult>) {
    if (busy) return false;
    setBusy(true);
    setBlocked(null);
    const outcome = await safely(action);
    setBusy(false);
    if (!outcome.ok) {
      setBlocked(outcome.error);
      return false;
    }
    router.refresh();
    return true;
  }

  const newKey = () => globalThis.crypto.randomUUID();

  return (
    <AppShell role={role} actorName={actorName} staffAccountId={staffAccountId}>
      <div className="mx-auto max-w-7xl space-y-4">
        {/* Plots & Sales moved from here to the top bar of every page. */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Task List</h1>
          <div className="flex items-center gap-3">
            {seesAllWork && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={showAllAssignees}
                  onChange={(e) => setShowAllAssignees(e.target.checked)}
                  className="h-4 w-4 rounded border-input bg-secondary"
                />
                Show all assignees
              </label>
            )}
            {canAddTask && (
              <Button size="sm" variant="gradient" onClick={() => setAdding(true)}>
                <Plus className="mr-1 h-4 w-4" /> Add Task
              </Button>
            )}
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Task"
            value={taskType}
            onChange={(e) => setTaskType(e.target.value)}
            className="h-8 max-w-full rounded-xl border border-border/60 bg-secondary/50 px-3 max-md:h-10 max-md:w-full text-xs font-semibold text-foreground outline-none focus:ring-2 focus:ring-primary/40"
          >
            <option value="">All Tasks</option>
            {taskTypes.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          {/* One row a finger swipes on a phone, instead of three. */}
          <div className="contents max-md:-mx-4 max-md:flex max-md:w-[calc(100%+2rem)] max-md:gap-2 max-md:overflow-x-auto max-md:px-4 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden">
          {VIEWS.filter((v) => paymentTrial || v.id !== "VERIFY").map((v) => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              aria-pressed={view === v.id}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors max-md:h-10 max-md:shrink-0 ${
                view === v.id
                  ? "border-primary/40 bg-primary/15 text-primary"
                  : "border-border/60 text-muted-foreground hover:bg-accent"
              }`}
            >
              {v.label}
            </button>
          ))}
          </div>
          {view === "RANGE" && (
            <div className="inline-flex max-w-full items-center gap-0 overflow-hidden rounded-xl border border-border/60 bg-secondary/50">
              <input
                type="date"
                aria-label="Range from"
                className="h-8 w-[7.5rem] border-0 bg-transparent px-3 text-xs font-medium text-foreground outline-none focus:ring-2 focus:ring-primary/40 focus:ring-inset"
                value={range?.from ?? ""}
                onChange={(e) =>
                  setRange((r) => ({ from: e.target.value, to: r?.to ?? e.target.value }))
                }
              />
              <span className="flex h-8 items-center border-x border-border/40 bg-muted/30 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                to
              </span>
              <input
                type="date"
                aria-label="Range to"
                className="h-8 w-[7.5rem] border-0 bg-transparent px-3 text-xs font-medium text-foreground outline-none focus:ring-2 focus:ring-primary/40 focus:ring-inset"
                value={range?.to ?? ""}
                onChange={(e) =>
                  setRange((r) => ({ from: r?.from ?? e.target.value, to: e.target.value }))
                }
              />
            </div>
          )}
        </div>

        {blocked && (
          <Card className="border-red-500/40 bg-red-500/5 p-4">
            <p className="flex items-start gap-2 text-sm text-red-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{blocked}</span>
            </p>
            <Button
              size="sm"
              variant="outline"
              className="mt-3"
              onClick={() => setBlocked(null)}
            >
              Dismiss
            </Button>
          </Card>
        )}

        {/* One table, and the columns the work is actually filed under: which
            Project, which Plot, whose Member or Customer ID, whose name, and
            what the task is. The task title used to be a heading over a group
            of rows that repeated everything else about the record; as a column
            it lines up and scans with the rest of the row. */}
        {!now ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">
            Loading tasks…
          </Card>
        ) : visible.length === 0 ? (
          <Card className="p-10 text-center">
            <p className="text-sm font-semibold">No tasks in this view.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {view === "RANGE" && !range
                ? "Choose a from and to date to list tasks by due date."
                : `Nothing ${VIEWS.find((v) => v.id === view)?.label.toLowerCase()} for ${
                    showAllAssignees ? "any assignee" : role
                  }. Use + Add Task to create a manual task.`}
            </p>
          </Card>
        ) : (
          // A wide table on a narrow screen scrolls inside its own card rather
          // than taking the page sideways with it.
          <Card className="overflow-x-auto">
            {/* Fixed layout: auto layout let one long project name or task
                line re-cut every column under it, so the same field sat at a
                different x in every row. Widths are set once, here. */}
            <table className="phone-list w-full min-w-[68rem] table-fixed text-xs max-md:[--row-x:0.75rem]">
              <colgroup>
                <col className="w-[18%]" />
                <col className="w-[11%]" />
                <col className="w-[10%]" />
                <col className="w-[12%]" />
                <col className="w-[20%]" />
                <col className="w-[10%]" />
                <col className="w-[10%]" />
                <col className="w-[9%]" />
              </colgroup>
              <thead className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr className="border-b border-border">
                  {/* The same clear left border the rows carry, so the
                      heading starts where the Project under it does. */}
                  <th className="border-l-4 border-l-transparent py-2 pl-3 pr-2 font-semibold">Plot · Type / Project</th>
                  <th className="px-2 py-2 font-semibold">Booking No.</th>
                  <th className="px-2 py-2 font-semibold">Member / Customer</th>
                  <th className="px-2 py-2 font-semibold">Name</th>
                  <th className="px-2 py-2 font-semibold">Task</th>
                  <th className="px-2 py-2 font-semibold">Due</th>
                  <th className="px-2 py-2 font-semibold">Assignee</th>
                  <th className="py-2 pl-2 pr-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((task) => {
                  const state = EMPHASIS_STYLE[emphasis(task, now)];
                  // The record's own reference — BKG-000002, MEM-000017, or what
                  // the record is where its number is off the screens (ID Guide
                  // §5) — is a column of its own, and the one cell that opens the task.
                  // A Buyback or Resale is named by what it is. Its internal
                  // ACQ number is off the screens by request, and the Plot
                  // column beside this one says which deal it is.
                  const reference =
                    task.record.kind === "Acquisition"
                      ? "Buyback / Resale"
                      : (task.subject?.reference ?? recordReference(task.record) ?? task.record.name);
                  const href = recordHref(task.record, task.subject);

                  return (
                    <tr
                      key={task.id}
                      className="border-b border-border/60 align-top last:border-b-0 hover:bg-secondary/50"
                    >
                      {/* Owner 2 Nov — Plot No. · Type, the Project (code first, 18 Nov) under it.
                          The number is the way into the Plot, as everywhere
                          else it is printed. */}
                      <td className={`py-2 pl-3 pr-2 ${state.row} ${task.subject?.plot ? "" : "at-none"}`}>
                        <span className="block truncate" title={task.subject?.plot ?? undefined}>
                          {task.subject?.plotId && task.subject.plot ? (
                            <Link href={`/plots/${task.subject.plotId}`} className="font-semibold text-primary hover:underline">
                              {task.subject.plot}
                            </Link>
                          ) : (
                            (task.subject?.plot ?? "—")
                          )}
                          {task.subject?.plotType && (
                            <span className="text-muted-foreground">
                              {" · "}
                              {task.subject.plotType.charAt(0) + task.subject.plotType.slice(1).toLowerCase().replaceAll("_", " ")}
                            </span>
                          )}
                        </span>
                        {task.subject?.project && (
                          <span className="block truncate text-[11px] font-medium text-foreground" title={task.subject.project}>
                            {task.subject.project}
                          </span>
                        )}
                      </td>
                      {/* The reference is the row's handle: it opens the whole
                          task, which no column has room to print. */}
                      <td className="at-end px-2 py-2">
                        <button
                          type="button"
                          className="block w-full truncate text-left max-md:text-right font-medium text-primary underline-offset-2 hover:underline"
                          title={`${reference} — open task details`}
                          onClick={() => setDetailing(task)}
                        >
                          {reference}
                        </button>
                      </td>
                      {/* The Member or Customer ID, and the name beside it,
                          both open the Person they belong to. */}
                      <td className={`at-end px-2 py-2 ${task.subject?.partyRef && task.subject.partyRef !== reference ? "" : "at-none"}`}>
                        <span className="block truncate" title={task.subject?.partyRef ?? undefined}>
                          {task.subject?.partyRef ? (
                            <PersonLink
                              personId={task.subject.partyPersonId}
                              name={task.subject.partyRef}
                            />
                          ) : (
                            "—"
                          )}
                        </span>
                      </td>
                      <td className={`px-2 py-2 ${task.subject?.partyName ? "" : "at-none"}`}>
                        <span className="block truncate" title={task.subject?.partyName ?? undefined}>
                          {task.subject?.partyName ? (
                            <PersonLink
                              personId={task.subject.partyPersonId}
                              name={task.subject.partyName}
                              className="text-foreground"
                            />
                          ) : (
                            "—"
                          )}
                        </span>
                      </td>
                      <td className="at-top px-2 py-2">
                        {/* The one column that wraps. Everything else on the
                            row is a reference or a name and reads at a glance
                            cut short; the task itself does not, so it takes
                            the lines it needs rather than an ellipsis. */}
                        <span className="block break-words font-medium">{task.title}</span>
                        {task.latestResult && (
                          <span className="block break-words text-[11px] text-muted-foreground">
                            {task.latestResult}
                          </span>
                        )}
                        {task.promisedOn && (
                          <span className="block text-[11px] text-amber-800">
                            Customer promised by {formatIstDate(`${task.promisedOn}T00:00:00+05:30`)}
                          </span>
                        )}
                      </td>
                      {/* The date alone — the clock time is not what anyone
                          scans this column for. An overdue or urgent date is
                          itself the red or yellow pill, so the row keeps its
                          height; the word stays on hover and for screen readers. */}
                      <td className="at-end at-top whitespace-nowrap px-2 py-2 text-muted-foreground">
                        {state.label ? (
                          // Pulled out by its own padding and border, so the
                          // date sits under the heading and on the row's line.
                          <Badge
                            variant={state.label === "Overdue" ? "destructive" : "warning"}
                            title={state.label}
                            className="-my-[3px] -ml-2 px-2"
                          >
                            {formatIstDate(task.dueAt)}
                            <span className="sr-only"> · {state.label}</span>
                          </Badge>
                        ) : (
                          <span className="block text-foreground">{formatIstDate(task.dueAt)}</span>
                        )}
                        {task.revisions > 0 && (
                          <span className="block text-[11px]">Revised ×{task.revisions}</span>
                        )}
                      </td>
                      {/* Name on the line, role under it: the two together
                          overflowed a column this narrow on one line. */}
                      <td className="at-line px-2 py-2 text-muted-foreground">
                        <span className="block truncate" title={task.assigneeName}>
                          {task.assigneeName}
                        </span>
                        <span className="block truncate text-[11px]">{task.assigneeRole}</span>
                      </td>
                      <td className="at-end py-2 pl-2 pr-3">
                        <span className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                          {task.status === "COMPLETED" ? (
                            <span className="flex items-center gap-1 whitespace-nowrap text-emerald-700">
                              <CheckCircle2 className="h-4 w-4" /> Completed
                            </span>
                          ) : task.decision ? (
                            // Approve / Reject is taken on the record's review
                            // snapshot, not here — so this opens that record.
                            // It sat disabled, which read as a broken button
                            // rather than as a pointer to where the work is.
                            <Button
                              size="xs"
                              variant="outline"
                              className={taskButton}
                              disabled={!href}
                              title={
                                href
                                  ? "Approve / Reject happens on the record's review snapshot."
                                  : "This record has no screen to open — find it from its own list."
                              }
                              onClick={href ? () => router.push(href) : undefined}
                            >
                              Open Review
                            </Button>
                          ) : (
                            // Two buttons per row was two buttons wide on every
                            // row, for one click on a handful of them. One
                            // named trigger, and the choice inside it.
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  size="xs"
                                  variant="outline"
                                  className={taskButton}
                                  disabled={busy}
                                >
                                  Action
                                  <ChevronDown className="ml-1 h-3 w-3" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {FOLLOW_UP_PURPOSES.includes(task.purpose) ? (
                                  // Closed by recording the follow-up, or the payment given, on the record.
                                  <DropdownMenuItem disabled={!href} onSelect={() => href && router.push(href)}>
                                    Open record
                                  </DropdownMenuItem>
                                ) : (
                                  // Owner, 11 Nov 2026 — Done asks first: one
                                  // stray click closed a task for good.
                                  <DropdownMenuItem onSelect={() => setConfirmingDone(task)}>
                                    Done
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem onSelect={() => setRevising(task)}>
                                  Revise
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}
      </div>

      {detailing && <TaskDetailsDialog task={detailing} history={paymentTrial} onClose={() => setDetailing(null)} />}

      {confirmingDone && (
        <Modal
          title="Are you sure?"
          description={`Mark "${confirmingDone.title.trim()}" as Done? A Done task cannot be reopened.`}
          onClose={() => setConfirmingDone(null)}
        >
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setConfirmingDone(null)}>
              No, go back
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={async () => {
                const task = confirmingDone;
                setConfirmingDone(null);
                await run(() => completeTaskAction(task.id, newKey()));
              }}
            >
              Yes, mark Done
            </Button>
          </div>
        </Modal>
      )}

      {revising && (
        <ReviseDialog
          task={revising}
          askPromise={paymentTrial}
          onClose={() => setRevising(null)}
          onSubmit={async (dueAt, result, remark, promisedOn) => {
            const task = revising;
            setRevising(null);
            await run(() => reviseTaskAction(task.id, dueAt, result, remark, newKey(), promisedOn));
          }}
        />
      )}

      {adding && now && (
        <AddTaskDialog
          now={now}
          onClose={() => setAdding(false)}
          onSubmit={async (input) => {
            const done = await run(() => addTaskAction(input, newKey()));
            if (done) setAdding(false);
          }}
        />
      )}
    </AppShell>
  );
}

/* ---------------------------------------------------------------- dialogs */

/** Native <dialog>: focus trap, Esc-to-close and backdrop for free. */

/**
 * Everything the row had to leave out.
 *
 * The table prints the eight fields worth scanning across a hundred rows. The
 * rest of a task — its purpose, what kind of record it hangs off, whether it
 * recurs, how often it has been pushed, the clock time it is actually due —
 * lives here, one click off the reference.
 */
function TaskDetailsDialog({ task, history, onClose }: { task: Task; history?: boolean; onClose: () => void }) {
  const s = task.subject;
  // Payment trial (revised brief §4.4) — the task's own history: every revision, result and promise.
  const [events, setEvents] = React.useState<Awaited<ReturnType<typeof taskHistoryAction>> | null>(null);
  React.useEffect(() => {
    if (history) taskHistoryAction(task.id).then(setEvents, () => setEvents([]));
  }, [history, task.id]);
  const rows: [string, string][] = [
    ["Task", task.title],
    ["Purpose", task.purpose],
    // A Buyback or Resale carries an ACQ number the screens no longer print,
    // so the record reads as the deal it is, placed by its Plot below.
    ...(task.record.kind === "Acquisition"
      ? ([
          ["Record", "Buyback / Resale"],
          ["Reference", s?.plot ?? "—"],
        ] as [string, string][])
      : ([
          ["Record", `${KIND_READS[task.record.kind] ?? task.record.kind} · ${recordReference(task.record) ?? task.record.name}`],
          ["Reference", s?.reference ?? "—"],
        ] as [string, string][])),
    ["Project", s?.project ?? "—"],
    ["Plot", s?.plot ?? "—"],
    ["Member / Customer", s?.partyRef ?? "—"],
    ["Name", s?.partyName ?? "—"],
    ["Due", formatIst(task.dueAt)],
    ["Status", task.status === "COMPLETED" ? "Completed" : task.urgent ? "Pending · Urgent" : "Pending"],
    ["Assignee", `${task.assigneeName} (${task.assigneeRole})`],
    ["Recurrence", recurrenceLabel(task.recurrence)],
    ["Revised", String(task.revisions)],
    ["What happened", task.latestResult ?? "—"],
    ...(task.promisedOn
      ? ([["Customer promised by", formatIstDate(`${task.promisedOn}T00:00:00+05:30`)]] as [string, string][])
      : []),
  ];

  return (
    <Modal title={task.title} description={task.record.name} onClose={onClose}>
      <dl className="divide-y divide-border/60 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[10rem_1fr] gap-3 py-2 max-md:grid-cols-[7rem_1fr]">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {history && (
        <div className="text-xs">
          <p className="mb-1 font-semibold">History</p>
          {events === null ? (
            <p className="text-muted-foreground">Loading…</p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {events.map((e, i) => (
                <li key={i} className="grid grid-cols-[8.5rem_1fr] gap-2 max-md:grid-cols-[6rem_1fr]">
                  <span className="tabular-nums text-muted-foreground">{formatIst(e.at)}</span>
                  <span>
                    {e.action.replaceAll("_", " ").toLowerCase()} · {e.actorRef}
                    {e.detail ? ` — ${e.detail}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  );
}

function ReviseDialog({
  task,
  askPromise,
  onClose,
  onSubmit,
}: {
  task: Task;
  /** Payment trial: "Promised to Pay" on a payment follow-up asks for the promised date. */
  askPromise?: boolean;
  onClose: () => void;
  onSubmit: (dueAt: string, result: string, remark: string, promisedOn?: string) => void;
}) {
  // Owner, 2 Nov 2026 — the task's own group decides the Result and Remark lists.
  const group = reviseGroup(task);
  const results = REVISE_RESULTS[group];
  const [result, setResult] = React.useState(results[0]);
  const remarkRequired = reviseRemarkRequired(group, result);
  const promise = !!askPromise && group === "PAYMENT" && result === "Promised to Pay";
  return (
    <Modal
      title="Revise task"
      description={`${task.title} — ${recordReference(task.record) ?? task.record.name}`}
      onClose={onClose}
    >
      <form
        method="dialog"
        className="space-y-4"
        onSubmit={(e) => {
          const f = new FormData(e.currentTarget);
          onSubmit(
            istInstant(String(f.get("date")), String(f.get("time"))),
            String(f.get("result")),
            String(f.get("remark") ?? ""),
            promise ? String(f.get("promisedOn")) : undefined
          );
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="New follow-up date">
            <input
              required
              name="date"
              type="date"
              defaultValue={istDay(task.dueAt)}
              className={inputClass}
            />
          </Field>
          <Field label="Time">
            <input required name="time" type="time" defaultValue="11:00" className={inputClass} />
          </Field>
        </div>
        <Field label="Result">
          <select
            name="result"
            required
            value={result}
            onChange={(e) => setResult(e.target.value)}
            className={inputClass}
          >
            {results.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </Field>
        {promise && (
          <Field label="Customer promised to pay on (the due date stays the same)">
            <input required name="promisedOn" type="date" min={istDay(new Date())} className={inputClass} />
          </Field>
        )}
        <Field label={remarkRequired ? "Remark — compulsory" : "Remark"}>
          {/* key: a change of preset list starts the box fresh. */}
          <RemarkSelect key={group} presets={REVISE_REMARKS[group]} name="remark" required={remarkRequired} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm">
            Confirm revision
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function AddTaskDialog({
  now,
  record,
  onClose,
  onSubmit,
}: {
  now: Date;
  /** Set when the task is added from a record's own page: it is linked to that record. */
  record?: { kind: string; id: string; name: string };
  onClose: () => void;
  onSubmit: (input: Parameters<typeof addTaskAction>[0]) => void;
}) {
  const [staff, setStaff] = React.useState<{ id: string; name: string; role: StaffRole }[]>([]);
  React.useEffect(() => {
    assignableStaffAction().then(setStaff, () => setStaff([]));
  }, []);

  // Owner, 11 Nov 2026 — the four repeats stay as they were (stepping from the
  // Due date), and two are added: Weekly on a chosen day, Monthly on a chosen
  // date. Those two start on that day or date, so they ask for no Due date.
  const tomorrow = addIstDays(istDay(now), 1);
  const [repeat, setRepeat] = React.useState<
    "NONE" | "DAILY" | "WEEKLY" | "MONTHLY" | "WEEKLY_DAY" | "MONTHLY_DATE"
  >("NONE");
  const [weekday, setWeekday] = React.useState(new Date(`${tomorrow}T00:00:00Z`).getUTCDay());
  const [monthDate, setMonthDate] = React.useState(Number(tomorrow.slice(8, 10)));
  // Owner, 11 Nov 2026 — no Time on Add Task: every task is due at 11:00 AM IST.
  const time = "11:00";
  const recurrence =
    repeat === "WEEKLY_DAY" ? `WEEKLY:${weekday}` : repeat === "MONTHLY_DATE" ? `MONTHLY:${monthDate}` : repeat;
  const byRule = repeat === "WEEKLY_DAY" || repeat === "MONTHLY_DATE";
  const ruleFirst = byRule && /^\d{2}:\d{2}$/.test(time) ? firstDue(recurrence, time, new Date()) : null;

  // Link to: the kind, then a record picked from that kind's list. Each list
  // is fetched once, the first time its kind is chosen.
  const [linkKind, setLinkKind] = React.useState<TaskLinkKind>("Customer");
  const [linkId, setLinkId] = React.useState("");
  const [lists, setLists] = React.useState<Partial<Record<TaskLinkKind, PickerOption[]>>>({});
  React.useEffect(() => {
    if (record || lists[linkKind]) return;
    taskLinkOptionsAction(linkKind).then(
      (options) => setLists((all) => ({ ...all, [linkKind]: options })),
      () => setLists((all) => ({ ...all, [linkKind]: [] }))
    );
  }, [record, linkKind, lists]);
  const options = lists[linkKind];
  const linked = options?.find((o) => o.id === linkId);

  // Owner, 11 Nov 2026 — an optional Plot, last, whatever the task is linked
  // to. With a Project chosen it lists only that Project's Plots.
  const [plotId, setPlotId] = React.useState("");
  const [plots, setPlots] = React.useState<(PickerOption & { projectId: string })[] | null>(null);
  React.useEffect(() => {
    taskPlotOptionsAction().then(setPlots, () => setPlots([]));
  }, []);
  const projectFilter = (record ? record.kind === "Project" && record.id : linkKind === "Project" && linkId) || null;
  const plotOptions = plots && projectFilter ? plots.filter((p) => p.projectId === projectFilter) : plots;

  return (
    <Modal
      title="Add Task"
      onClose={onClose}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const title = String(f.get("title"));
          onSubmit({
            title,
            recordKind: record?.kind ?? linkKind,
            recordId: record?.id ?? linked?.id ?? "",
            recordName: record?.name ?? linked?.label ?? "",
            // Only a Plot still in the list: a Project change can leave one behind.
            plotId: plotOptions?.some((p) => p.id === plotId) ? plotId : undefined,
            assignee: String(f.get("assignee")),
            dueAtIso: ruleFirst ? ruleFirst.toISOString() : istInstant(String(f.get("date")), time),
            urgent: f.get("urgent") === "on",
            recurrence,
            remark: String(f.get("remark") ?? ""),
          });
        }}
      >
        <Field label="Title">
          <Input name="title" required placeholder="e.g. Confirm site visit with Customer" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Assignee">
            {/* Owner, 11 Nov 2026 — a task goes to one named person; the
                "Anyone in CRM / ACCOUNTS / MD" choices were removed. */}
            <select name="assignee" required defaultValue="" className={inputClass}>
              <option value="" disabled>
                {staff.length ? "Select a person" : "Loading…"}
              </option>
              {staff.map((s) => (
                <option key={s.id} value={`STAFF:${s.id}`}>
                  {s.name} · {s.role}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Recurrence">
            <select
              value={repeat}
              onChange={(e) => setRepeat(e.target.value as typeof repeat)}
              className={inputClass}
            >
              <option value="NONE">None</option>
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
              <option value="WEEKLY_DAY">Weekly — by day</option>
              <option value="MONTHLY_DATE">Monthly — by date</option>
            </select>
          </Field>
          {repeat === "WEEKLY_DAY" ? (
            <Field label="Every">
              <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} className={inputClass}>
                {WEEKDAYS.map((day, i) => (
                  <option key={day} value={i}>
                    {day}
                  </option>
                ))}
              </select>
            </Field>
          ) : repeat === "MONTHLY_DATE" ? (
            <Field label="On date">
              <select value={monthDate} onChange={(e) => setMonthDate(Number(e.target.value))} className={inputClass}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Due date">
              <input name="date" type="date" required defaultValue={tomorrow} className={inputClass} />
            </Field>
          )}
          <Field label="Urgent">
            <span className="flex h-10 items-center gap-2 text-sm text-foreground">
              <input name="urgent" type="checkbox" className="h-4 w-4" /> Yes
            </span>
          </Field>
        </div>
        {ruleFirst && (
          <p className="-mt-1 text-xs text-muted-foreground">
            {recurrenceLabel(recurrence)}
            {repeat === "MONTHLY_DATE" && monthDate > 28 && " (the last day in a shorter month)"} · first on{" "}
            <span className="font-semibold text-foreground">{formatIst(ruleFirst.toISOString())}</span>
          </p>
        )}
        {/* Owner, 11 Nov 2026 — one row: Link to, the record, then the Plot. */}
        <div className="grid gap-3 sm:grid-cols-[7.5rem_minmax(0,1fr)_minmax(0,1fr)]">
        {record ? (
          <div className="sm:col-span-2">
            <Field label="Link to">
              <p className="flex h-10 items-center truncate text-sm font-semibold text-foreground">{record.name}</p>
            </Field>
          </div>
        ) : (
          <>
            <Field label="Link to">
              <select
                value={linkKind}
                onChange={(e) => {
                  setLinkKind(e.target.value as TaskLinkKind);
                  setLinkId("");
                }}
                className={inputClass}
              >
                {LINK_KINDS.map(({ kind }) => (
                  <option key={kind} value={kind}>
                    {kind}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={linkKind}>
              {/* key: a new kind starts the search box empty. */}
              <PersonPicker
                key={linkKind}
                value={linkId}
                onChange={(id) => {
                  setLinkId(id);
                  // Another Project's Plots: the chosen one no longer belongs.
                  if (linkKind === "Project") setPlotId("");
                }}
                disabled={!options}
                placeholder={
                  options ? LINK_KINDS.find((k) => k.kind === linkKind)!.placeholder : "Loading…"
                }
                options={options ?? []}
              />
            </Field>
          </>
        )}
          <div className="space-y-1">
            <Field label="Plot">
              {/* key: a new Project starts the search box empty. */}
              <PersonPicker
                key={projectFilter ?? "all"}
                value={plotId}
                onChange={setPlotId}
                disabled={!plotOptions}
                placeholder={plotOptions ? "Optional" : "Loading…"}
                options={plotOptions ?? []}
              />
            </Field>
            {plotId && (
              <button type="button" onClick={() => setPlotId("")} className="text-[11px] text-primary hover:underline">
                Clear Plot
              </button>
            )}
          </div>
        </div>
        <Field label="Remark">
          <RemarkSelect presets="addTask" name="remark" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm">
            Create task
          </Button>
        </div>
      </form>
    </Modal>
  );
}
