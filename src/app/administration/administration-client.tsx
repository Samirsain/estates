"use client";

// Administration — design.md §17; prd-corrections.md §17.2, §21, §22.

import React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Eye, KeyRound, Merge, MoreHorizontal, ShieldCheck, ShieldOff, Trash2, UserCheck, UserPlus } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MOBILE_INPUT } from "@/components/ui/field-formats";
import { PasswordInput } from "@/components/ui/password-input";
import { Field, Modal, inputClass } from "@/components/ui/modal";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AUTO_TASKS, formatIst, openWorkText, plainWords } from "@/lib/tasks";
import {
  ACTION_GROUPS,
  ACTION_LABELS,
  MD_ONLY_ACTIONS,
  ROLE_LABELS,
  SENSITIVE_FIELDS,
  STAFF_ROLES,
  rolesHolding,
  startingPermissions,
  type StaffRole,
} from "@/lib/security/permissions";

type IdentityRow = Awaited<ReturnType<typeof identityDirectoryAction>>[number];
import {
  decidePersonMergeAction,
  deleteStaffAccountAction,
  disableStaffAction,
  reassignWorkAction,
  mergePreviewAction,
  requestPersonMergeAction,
  searchPersonsAction,
  type MergePreview,
  createStaffAccountAction,
  resetStaffPasswordAction,
  changeStaffRoleAction,
  setStaffPermissionsAction,
  setRolePermissionsAction,
  setAutoAssigneeAction,
  staffDetailAction,
  updateStaffDetailsAction,
  type StaffDetail,
  identityDirectoryAction,
  revealIdentityAction,
  type IdentityReveal,
  type ActionResult,
  type PersonOption,
} from "./actions";
import { RemarkSelect } from "@/components/ui/remark-select";
import { CityInput } from "@/components/city-input";
import { CitiesTab } from "./cities-tab";
import type { CityRow } from "@/lib/domain/city";

export type StaffRowView = {
  id: string;
  staffAccountId: string;
  name: string;
  /** Full for whoever administers staff, masked otherwise — the server decides. */
  mobileMasked: string;
  city: string | null;
  createdAt: string;
  role: StaffRole;
  extraPermissions: string[];
  status: string;
  emergencyDisabled: boolean;
  disabledAt: string | null;
  disabledReason: string | null;
  lastLoginAt: string | null;
  openTasks: number;
  openEnquiries: number;
};

export type QueuedTaskView = {
  id: string;
  title: string;
  recordName: string;
  dueAt: string;
};

/** Named by who, which Plot and when: the ENQ number is off the screens (ID Guide §5). */
export type QueuedEnquiryView = { id: string; person: string; project: string; plot: string | null; createdAt: string };

export type MergeView = {
  id: string;
  status: string;
  survivor: string;
  survivorMobile: string;
  survivorCity: string;
  merged: string;
  mergedMobile: string;
  mergedCity: string;
  reason: string;
  requestedByRef: string;
  requestedAt: string;
  decidedByRef: string | null;
  loyaltyRebuiltTo: number | null;
};

export type AuditView = {
  id: string;
  at: string;
  actorRef: string;
  actorRole: string | null;
  entity: string;
  entityId: string;
  action: string;
  reason: string | null;
};

const newKey = () => `admin-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/** "ACCOUNTS" → "Accounts": the name ROLE_LABELS opens with. */
const roleName = (role: StaffRole) => ROLE_LABELS[role].split(" — ")[0];

export default function AdministrationClient(props: {
  role: StaffRole;
  actorName: string;
  staffAccountId: string;
  canEmergencyDisable: boolean;
  canReassign: boolean;
  canMerge: boolean;
  canManagePermissions: boolean;
  canRevealIdentity: boolean;
  /** Each job's starting ticks: MD's saved set, else the built-in one. */
  roleStarts: Record<StaffRole, string[]>;
  /** "ROLE:taskType" → the staff account that job's automatic tasks of that type go to. */
  autoAssignees: Record<string, string>;
  staff: StaffRowView[];
  queuedTasks: QueuedTaskView[];
  queuedEnquiries: QueuedEnquiryView[];
  merges: MergeView[];
  audit: AuditView[];
  cities: CityRow[];
  /** Sections rendered by the page itself, inside the shell's content column. */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [tab, setTab] = React.useState("staff");
  const [result, setResult] = React.useState<ActionResult | null>(null);

  const queueSize = props.queuedTasks.length + props.queuedEnquiries.length;
  const pendingMerges = props.merges.filter((m) => m.status === "PENDING").length;

  function done(outcome: ActionResult) {
    setResult(outcome);
    if (outcome.ok) router.refresh();
  }

  return (
    <AppShell role={props.role} actorName={props.actorName} staffAccountId={props.staffAccountId}>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Administration</h1>

        {result && (
          <Card
            role={result.ok ? "status" : "alert"}
            className={`p-4 text-sm ${
              result.ok ? "border-emerald-500/40 text-emerald-700" : "border-red-500/40 text-red-700"
            }`}
          >
            {result.ok ? result.message : result.error}
          </Card>
        )}

        <Tabs
          value={tab}
          onValueChange={(next) => {
            setTab(next);
            setResult(null);
          }}
          className="overflow-x-auto"
        >
          <TabsList>
            <TabsTrigger value="staff">Staff ({props.staff.length})</TabsTrigger>
            {props.canManagePermissions && <TabsTrigger value="roles">Roles</TabsTrigger>}
            <TabsTrigger value="queue">
              Unassigned Work{queueSize ? ` (${queueSize})` : ""}
            </TabsTrigger>
            <TabsTrigger value="merge">
              Merge Duplicates{pendingMerges ? ` (${pendingMerges})` : ""}
            </TabsTrigger>
            <TabsTrigger value="identity">Aadhaar / PAN</TabsTrigger>
            <TabsTrigger value="cities">Cities ({props.cities.length})</TabsTrigger>
            <TabsTrigger value="audit">Activity History</TabsTrigger>
          </TabsList>
        </Tabs>

        {tab === "staff" && (
          <StaffTab
            rows={props.staff}
            canEmergencyDisable={props.canEmergencyDisable}
            canManagePermissions={props.canManagePermissions}
            canReveal={props.canRevealIdentity}
            actorAccountId={props.staff.find((s) => s.staffAccountId === props.staffAccountId)?.id ?? ""}
            isMd={props.role === "MD"}
            roleStarts={props.roleStarts}
            onResult={done}
          />
        )}
        {tab === "roles" && props.canManagePermissions && (
          <AutoAssignCard autoAssignees={props.autoAssignees} staff={props.staff} onResult={done} />
        )}
        {tab === "roles" && props.canManagePermissions && (
          <RolesTab
            key={JSON.stringify(props.roleStarts)}
            roleStarts={props.roleStarts}
            staff={props.staff}
            onResult={done}
          />
        )}
        {tab === "queue" && (
          <QueueTab
            tasks={props.queuedTasks}
            enquiries={props.queuedEnquiries}
            staff={props.staff.filter((s) => s.status === "ACTIVE")}
            canReassign={props.canReassign}
            onResult={done}
          />
        )}
        {tab === "merge" && (
          <MergeTab
            merges={props.merges}
            canMerge={props.canMerge}
            isMd={props.role === "MD"}
            onResult={done}
          />
        )}
        {tab === "identity" && <IdentityTab canReveal={props.canRevealIdentity} />}
        {tab === "cities" && <CitiesTab rows={props.cities} onResult={done} />}
        {tab === "audit" && <AuditTab rows={props.audit} />}
        {props.children}
      </div>
    </AppShell>
  );
}

/* --------------------------------------------------------------- staff */

function StaffTab({
  rows,
  canEmergencyDisable,
  canManagePermissions,
  canReveal,
  actorAccountId,
  isMd,
  roleStarts,
  onResult,
}: {
  rows: StaffRowView[];
  canEmergencyDisable: boolean;
  canManagePermissions: boolean;
  canReveal: boolean;
  /** The signed-in account's own row id, so its own controls can be withheld. */
  actorAccountId: string;
  /** Only MD may act on an MD account (refuseMdTarget). */
  isMd: boolean;
  roleStarts: Record<StaffRole, string[]>;
  onResult: (result: ActionResult) => void;
}) {
  const router = useRouter();
  const [target, setTarget] = React.useState<StaffRowView | null>(null);
  const [resetting, setResetting] = React.useState<StaffRowView | null>(null);
  const [reroling, setReroling] = React.useState<StaffRowView | null>(null);
  const [permitting, setPermitting] = React.useState<StaffRowView | null>(null);
  const [viewing, setViewing] = React.useState<StaffRowView | null>(null);
  const [deleting, setDeleting] = React.useState<StaffRowView | null>(null);
  const [creating, setCreating] = React.useState(false);

  return (
    <Card className="space-y-2 p-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setCreating(true)}>
          <UserPlus className="mr-2 h-3.5 w-3.5" /> Add staff
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Name</th>
              <th className="py-1.5 pr-3 font-medium">Role</th>
              <th className="py-1.5 pr-3 font-medium">Status</th>
              {/* On a phone these two are under View details, so ⋯ stays in reach. */}
              <th className="hidden py-1.5 pr-3 font-medium sm:table-cell">Open work</th>
              <th className="hidden py-1.5 pr-3 font-medium sm:table-cell">Last login</th>
              <th className="py-1.5 pl-2"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border/40">
                <td className="py-1.5 pr-3">
                  <button
                    type="button"
                    onClick={() => setViewing(row)}
                    className="text-left font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    {row.name}
                  </button>
                  <div className="text-muted-foreground">
                    <span className="whitespace-nowrap">{row.staffAccountId}</span> · {row.mobileMasked}
                    {row.city && ` · ${row.city}`}
                  </div>
                </td>
                <td className="py-1.5 pr-3">{roleName(row.role)}</td>
                <td className="py-1.5 pr-3">
                  {row.status === "ACTIVE" ? (
                    <Badge variant="secondary">Active</Badge>
                  ) : (
                    <div className="space-y-1">
                      <Badge variant="destructive">
                        {row.emergencyDisabled ? "Emergency disabled" : "Disabled"}
                      </Badge>
                      {row.disabledReason && (
                        <div className="text-muted-foreground">{row.disabledReason}</div>
                      )}
                    </div>
                  )}
                </td>
                <td className="hidden py-1.5 pr-3 sm:table-cell">{openWorkText(row.openTasks, row.openEnquiries)}</td>
                <td className="hidden py-1.5 pr-3 tabular-nums sm:table-cell">
                  {row.lastLoginAt ? formatIst(row.lastLoginAt) : "Never"}
                </td>
                <td className="py-1.5 pl-2 text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="outline" aria-label={`Actions for ${row.name}`}>
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setViewing(row)}>
                        <Eye className="h-3.5 w-3.5" /> View details
                      </DropdownMenuItem>
                      {/* A disabled login can only be deleted (owner, 17 Nov 2026). */}
                      {row.status !== "ACTIVE" && row.id !== actorAccountId && (isMd || row.role !== "MD") && (
                        <DropdownMenuItem
                          onSelect={() => setDeleting(row)}
                          className="text-red-700 focus:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete account
                        </DropdownMenuItem>
                      )}
                      {/* Every one of these ends in a refusal on your own row,
                          and on an MD row unless you are MD (the server
                          checks too) — so they are not offered there. */}
                      {row.status === "ACTIVE" && row.id !== actorAccountId && (isMd || row.role !== "MD") && (
                        <>
                          <DropdownMenuItem onSelect={() => setResetting(row)}>
                            <KeyRound className="h-3.5 w-3.5" /> Reset password
                          </DropdownMenuItem>
                          {canManagePermissions && (
                            <>
                              <DropdownMenuItem onSelect={() => setReroling(row)}>
                                <UserCheck className="h-3.5 w-3.5" /> Change role
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setPermitting(row)}>
                                <ShieldCheck className="h-3.5 w-3.5" /> Permissions
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() => setTarget(row)}
                            className="text-red-700 focus:text-red-700"
                          >
                            <ShieldOff className="h-3.5 w-3.5" /> Disable account
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {target && (
        <DisableModal
          target={target}
          canEmergencyDisable={canEmergencyDisable}
          onClose={() => setTarget(null)}
          onResult={onResult}
        />
      )}

      {deleting && (
        <DeleteStaffModal target={deleting} onClose={() => setDeleting(null)} onResult={onResult} />
      )}

      {creating && (
        <CreateStaffModal onClose={() => setCreating(false)} onRefresh={() => router.refresh()} />
      )}

      {resetting && (
        <ResetPasswordModal
          target={resetting}
          onClose={() => setResetting(null)}
          onRefresh={() => router.refresh()}
        />
      )}

      {reroling && (
        <ChangeRoleModal target={reroling} onClose={() => setReroling(null)} onResult={onResult} />
      )}

      {permitting && (
        <PermissionsModal
          target={permitting}
          roleStart={roleStarts[permitting.role]}
          onClose={() => setPermitting(null)}
          onResult={onResult}
        />
      )}

      {viewing && (
        <StaffDetailModal
          target={viewing}
          canReveal={canReveal}
          onClose={() => setViewing(null)}
          onResult={onResult}
        />
      )}
    </Card>
  );
}

function DisableModal({
  target,
  canEmergencyDisable,
  onClose,
  onResult,
}: {
  target: StaffRowView;
  canEmergencyDisable: boolean;
  onClose: () => void;
  onResult: (result: ActionResult) => void;
}) {
  const [reason, setReason] = React.useState("");
  const [emergency, setEmergency] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const hasOpenWork = target.openTasks + target.openEnquiries > 0;

  async function submit() {
    setBusy(true);
    setError(null);
    const outcome = await disableStaffAction(target.id, reason, emergency, newKey());
    setBusy(false);
    if (outcome.ok) {
      onResult(outcome);
      onClose();
    } else {
      setError(outcome.error);
    }
  }

  return (
    <Modal
      title={`Disable ${target.name}?`}
      description={`${target.staffAccountId} · ${roleName(target.role)}`}
      onClose={onClose}
    >
      <div className="space-y-3">
        {hasOpenWork && (
          <p className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Open work: {openWorkText(target.openTasks, target.openEnquiries)}. Give it to someone else first
            {canEmergencyDisable && ", or tick Emergency Disable"}.
          </p>
        )}

        <Field label="Reason">
          <RemarkSelect presets="disableStaff" value={reason} onChange={setReason} required />
        </Field>

        {canEmergencyDisable && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              className="accent-primary"
              checked={emergency}
              onChange={(e) => setEmergency(e.target.checked)}
            />
            Emergency Disable — open work becomes unassigned
          </label>
        )}

        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={submit}
            disabled={busy || !reason.trim() || (hasOpenWork && !emergency)}
          >
            {busy ? "Disabling…" : emergency ? "Emergency Disable" : "Disable account"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function DeleteStaffModal({
  target,
  onClose,
  onResult,
}: {
  target: StaffRowView;
  onClose: () => void;
  onResult: (result: ActionResult) => void;
}) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const outcome = await deleteStaffAccountAction(target.id, reason, newKey());
    setBusy(false);
    if (outcome.ok) {
      onResult(outcome);
      onClose();
    } else {
      setError(outcome.error);
    }
  }

  return (
    <Modal
      title={`Delete ${target.name}?`}
      description={`${target.staffAccountId} · This cannot be undone. Their past work stays.`}
      onClose={onClose}
    >
      <div className="space-y-3">
        <Field label="Reason">
          <RemarkSelect presets="deleteStaff" value={reason} onChange={setReason} required />
        </Field>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={submit} disabled={busy || !reason.trim()}>
            {busy ? "Deleting…" : "Delete account"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- queue */

function QueueTab({
  tasks,
  enquiries,
  staff,
  canReassign,
  onResult,
}: {
  tasks: QueuedTaskView[];
  enquiries: QueuedEnquiryView[];
  staff: StaffRowView[];
  canReassign: boolean;
  onResult: (result: ActionResult) => void;
}) {
  const [taskIds, setTaskIds] = React.useState<string[]>([]);
  const [enquiryIds, setEnquiryIds] = React.useState<string[]>([]);
  const [to, setTo] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  async function submit() {
    setBusy(true);
    const outcome = await reassignWorkAction(to, taskIds, enquiryIds, newKey());
    setBusy(false);
    onResult(outcome);
    if (outcome.ok) {
      setTaskIds([]);
      setEnquiryIds([]);
    }
  }

  if (tasks.length === 0 && enquiries.length === 0) {
    return (
      <Card className="p-4 text-sm text-muted-foreground">
        No unassigned work.
      </Card>
    );
  }

  return (
    <Card className="space-y-4 p-4">
      {tasks.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Tasks</h2>
          {tasks.map((task) => (
            <label key={task.id} className="flex items-center gap-3 text-xs">
              <input
                type="checkbox"
                className="accent-primary"
                checked={taskIds.includes(task.id)}
                onChange={() => setTaskIds((list) => toggle(list, task.id))}
              />
              <span className="font-medium">{task.title}</span>
              <span className="text-muted-foreground">{task.recordName}</span>
              <span className="text-muted-foreground">due {formatIst(task.dueAt)}</span>
            </label>
          ))}
        </div>
      )}

      {enquiries.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Enquiries</h2>
          {enquiries.map((enquiry) => (
            <label key={enquiry.id} className="flex items-center gap-3 text-xs">
              <input
                type="checkbox"
                className="accent-primary"
                checked={enquiryIds.includes(enquiry.id)}
                onChange={() => setEnquiryIds((list) => toggle(list, enquiry.id))}
              />
              <span className="font-medium">{enquiry.person}</span>
              <span className="text-muted-foreground">
                {enquiry.project}
                {enquiry.plot ? ` ${enquiry.plot}` : ""}
              </span>
              <span className="text-muted-foreground">since {formatIst(enquiry.createdAt)}</span>
            </label>
          ))}
        </div>
      )}

      {canReassign && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64 max-md:w-full">
            <Field label="Assign to">
              <select className={inputClass} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">Select staff</option>
                {staff.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} · {account.staffAccountId}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Button
            onClick={submit}
            disabled={busy || !to || taskIds.length + enquiryIds.length === 0}
          >
            <UserCheck className="mr-2 h-3.5 w-3.5" />
            {busy ? "Assigning…" : "Assign"}
          </Button>
        </div>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------- merge */

const MERGE_STATUS: Record<string, string> = { PENDING: "Waiting for MD", APPROVED: "Merged", REJECTED: "Rejected" };

function MergeTab({
  merges,
  canMerge,
  isMd,
  onResult,
}: {
  merges: MergeView[];
  canMerge: boolean;
  isMd: boolean;
  onResult: (result: ActionResult) => void;
}) {
  const [raising, setRaising] = React.useState(false);
  const [deciding, setDeciding] = React.useState<MergeView | null>(null);

  return (
    <Card className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Two Active Members cannot be merged. Deactivate one first.
        </p>
        {canMerge && (
          <Button size="sm" onClick={() => setRaising(true)}>
            <Merge className="mr-2 h-3.5 w-3.5" /> Merge two records
          </Button>
        )}
      </div>

      {merges.length === 0 ? (
        <p className="text-xs text-muted-foreground">No merges yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Status</th>
                <th className="py-1.5 pr-3 font-medium">Kept</th>
                <th className="py-1.5 pr-3 font-medium">Merged into it</th>
                <th className="py-1.5 pr-3 font-medium">Reason</th>
                <th className="py-1.5 pr-3 font-medium">Asked by</th>
                <th className="py-1.5 pr-3 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {merges.map((merge) => (
                <tr key={merge.id} className="border-t border-border/40">
                  <td className="py-1.5 pr-3">
                    <Badge variant={merge.status === "PENDING" ? "secondary" : "outline"}>
                      {MERGE_STATUS[merge.status] ?? merge.status}
                    </Badge>
                    {merge.loyaltyRebuiltTo !== null && (
                      <div className="mt-1 text-muted-foreground">
                        Loyalty Points: {merge.loyaltyRebuiltTo}
                      </div>
                    )}
                  </td>
                  <td className="py-1.5 pr-3">{merge.survivor}</td>
                  <td className="py-1.5 pr-3">{merge.merged}</td>
                  <td className="py-1.5 pr-3">{merge.reason}</td>
                  <td className="py-1.5 pr-3">
                    {merge.requestedByRef}
                    <div className="text-muted-foreground">{formatIst(merge.requestedAt)}</div>
                  </td>
                  <td className="py-1.5 pr-3">
                    {merge.status === "PENDING" && isMd && (
                      <Button size="sm" variant="outline" onClick={() => setDeciding(merge)}>
                        Decide
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {raising && <RaiseMergeModal onClose={() => setRaising(false)} onResult={onResult} />}
      {deciding && (
        <DecideMergeModal
          merge={deciding}
          onClose={() => setDeciding(null)}
          onResult={onResult}
        />
      )}
    </Card>
  );
}

export function RaiseMergeModal({
  onClose,
  onResult,
  initial,
}: {
  onClose: () => void;
  onResult: (result: ActionResult) => void;
  /** The profile the merge was raised from: offered, and chosen as the survivor. */
  initial?: PersonOption;
}) {
  const [query, setQuery] = React.useState("");
  const [options, setOptions] = React.useState<PersonOption[]>(initial ? [initial] : []);
  const [survivor, setSurvivor] = React.useState(initial?.id ?? "");
  const [merged, setMerged] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  // PRD §22 — no silent merge: both profiles are shown side by side, and the
  // person raising it says in so many words that they compared them.
  const [preview, setPreview] = React.useState<MergePreview[] | null>(null);
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setPreview(null);
    setConfirmed(false);
    if (!survivor || !merged || survivor === merged) return;
    let cancelled = false;
    mergePreviewAction([survivor, merged]).then((rows) => {
      if (!cancelled) setPreview(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [survivor, merged]);

  // The profile it was raised from, and both picks, stay choosable whatever a later search finds.
  const kept = React.useRef<string[]>([]);
  kept.current = [initial?.id ?? "", survivor, merged];

  React.useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const found = await searchPersonsAction(query);
      if (!cancelled) {
        setOptions((prev) => [
          ...prev.filter((p) => kept.current.includes(p.id) && !found.some((f) => f.id === p.id)),
          ...found,
        ]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  async function submit() {
    setBusy(true);
    setError(null);
    const outcome = await requestPersonMergeAction(survivor, merged, reason, newKey());
    setBusy(false);
    if (outcome.ok) {
      onResult(outcome);
      onClose();
    } else {
      setError(outcome.error);
    }
  }

  return (
    <Modal
      title="Merge two records"
      // Only MD holds PERSON_MERGE, and MD raising a merge is its approval.
      description="Merges at once. This cannot be undone."
      onClose={onClose}
    >
      <div className="space-y-3">
        <Field label="Search by name, mobile or ID">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type at least 2 characters" />
        </Field>

        <Field label="Keep this record">
          <select className={inputClass} value={survivor} onChange={(e) => setSurvivor(e.target.value)}>
            <option value="">Select</option>
            {options.filter((option) => option.id !== merged).map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Merge this record into it">
          <select className={inputClass} value={merged} onChange={(e) => setMerged(e.target.value)}>
            <option value="">Select</option>
            {options.filter((option) => option.id !== survivor).map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>

        {preview && preview.length === 2 && (
          <div className="space-y-2">
            <div className="grid gap-3 text-xs sm:grid-cols-2">
              {preview.map((p, index) => (
                <div key={p.id} className="rounded-lg border border-border/60 p-3">
                  <p className="text-muted-foreground">{index === 0 ? "Keep" : "Merge into it"}</p>
                  <p className="font-semibold text-foreground">{p.fullName}</p>
                  <p className="text-muted-foreground">
                    {[p.customerId, p.memberId].filter(Boolean).join(" · ") || "No Customer or Member ID"}
                  </p>
                  <p className="text-muted-foreground">
                    {p.mobile}
                    {p.city ? ` · ${p.city}` : ""}
                  </p>
                  {p.oldIds.length > 0 && (
                    <p className="text-muted-foreground">Old IDs: {p.oldIds.join(", ")}</p>
                  )}
                  <dl className="mt-2 space-y-0.5 border-t border-border/50 pt-2">
                    {p.records.map((r) => (
                      <div key={r.label} className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">{r.label}</dt>
                        <dd className="tabular-nums text-foreground">{r.count}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I have checked: both are the same person.
            </label>
          </div>
        )}

        <Field label="Reason">
          <RemarkSelect presets="raiseMerge" value={reason} onChange={setReason} required />
        </Field>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={
              busy || !survivor || !merged || survivor === merged || !reason.trim() || !confirmed
            }
          >
            {busy ? "Merging…" : "Merge"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function DecideMergeModal({
  merge,
  onClose,
  onResult,
}: {
  merge: MergeView;
  onClose: () => void;
  onResult: (result: ActionResult) => void;
}) {
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    const outcome = await decidePersonMergeAction(merge.id, approve, note, newKey());
    setBusy(false);
    if (outcome.ok) {
      onResult(outcome);
      onClose();
    } else {
      setError(outcome.error);
    }
  }

  return (
    <Modal
      title="Merge these two records?"
      description={`${merge.requestedByRef}: ${merge.reason}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 text-xs text-muted-foreground">
          <div>
            <p>Keep</p>
            <p className="font-semibold text-foreground">{merge.survivor}</p>
            <p>{merge.survivorMobile}</p>
            <p>{merge.survivorCity}</p>
          </div>
          <div className="border-l border-border/40 pl-4">
            <p>Merge into it</p>
            <p className="font-semibold text-foreground">{merge.merged}</p>
            <p>{merge.mergedMobile}</p>
            <p>{merge.mergedCity}</p>
          </div>
        </div>

        <Field label="Remark">
          <RemarkSelect presets="decideMerge" value={note} onChange={setNote} required />
        </Field>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="outline" onClick={() => decide(false)} disabled={busy || !note.trim()}>
            Reject
          </Button>
          <Button onClick={() => decide(true)} disabled={busy || !note.trim()}>
            Merge
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- roles */

const AUTO_ASSIGN_ROLES = ["CRM", "ACCOUNTS"] as const;

/**
 * Owner, 21 Dec 2026 — who gets each automatic task a job actually raises
 * (AUTO_TASKS): one chosen person, or the whole team as before. A task left
 * on "Same as all tasks" follows the first line. Saves on change.
 */
function AutoAssignCard({
  autoAssignees,
  staff,
  onResult,
}: {
  autoAssignees: Record<string, string>;
  staff: StaffRowView[];
  onResult: (result: ActionResult) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  // Open from the start only when a task already has its own person.
  const [open] = React.useState(() => Object.keys(autoAssignees).some((key) => !key.endsWith(":ALL")));

  async function change(role: StaffRole, taskType: string, staffAccountId: string) {
    setBusy(true);
    onResult(await setAutoAssigneeAction(role, taskType, staffAccountId, newKey()));
    setBusy(false);
  }

  return (
    <Card className="space-y-3 p-4">
      <div>
        <h2 className="text-sm font-semibold">Automatic tasks</h2>
        <p className="text-[11px] text-muted-foreground">Applies to new tasks only.</p>
      </div>
      <div className="grid items-start gap-x-8 gap-y-4 lg:grid-cols-2">
        {AUTO_ASSIGN_ROLES.map((role) => {
          const options = staff.filter((s) => s.role === role && s.status === "ACTIVE");
          const line = (purpose: string, label: string, unset: string) => {
            const saved = autoAssignees[`${role}:${purpose}`];
            const current = options.some((s) => s.id === saved) ? saved : "";
            return (
              <label
                key={purpose}
                className="grid grid-cols-2 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_16rem] border-t border-border/40 py-1"
              >
                <span>{label}</span>
                <select
                  className={`h-8 w-full rounded-lg border border-input bg-card px-2 text-xs ${current ? "font-semibold" : ""}`}
                  value={current}
                  disabled={busy}
                  onChange={(e) => change(role, purpose, e.target.value)}
                >
                  <option value="">{unset}</option>
                  {options.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.staffAccountId}
                    </option>
                  ))}
                </select>
              </label>
            );
          };
          return (
            <div key={role} className="text-xs">
              {line("ALL", `All ${roleName(role)} tasks`, `Whole ${roleName(role)} team`)}
              <details open={open}>
                <summary className="cursor-pointer border-t border-border/40 py-2 text-primary">
                  Choose for each task
                </summary>
                {AUTO_TASKS[role].map(({ purpose, label }) => line(purpose, label, "Same as all tasks"))}
              </details>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

const EDITABLE_ROLES = STAFF_ROLES.filter((role) => role !== "MD");

/**
 * Owner, 18 Nov 2026 — every job's permissions on one screen, and MD sets the
 * ticks each one starts with. MD's column is fixed: it holds everything.
 * Private details follow the job alone (PRD RD-05), so they are shown, not ticked.
 */
function RolesTab({
  roleStarts,
  staff,
  onResult,
}: {
  roleStarts: Record<StaffRole, string[]>;
  staff: StaffRowView[];
  onResult: (result: ActionResult) => void;
}) {
  const [sets, setSets] = React.useState(() =>
    Object.fromEntries(EDITABLE_ROLES.map((role) => [role, new Set(roleStarts[role])]))
  );
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const activeIn = (role: StaffRole) => staff.filter((s) => s.role === role && s.status === "ACTIVE").length;
  const changed = EDITABLE_ROLES.filter(
    (role) => sets[role].size !== roleStarts[role].length || roleStarts[role].some((a) => !sets[role].has(a))
  );
  const affected = changed.reduce((sum, role) => sum + activeIn(role), 0);

  function toggle(role: StaffRole, action: string) {
    setSets((current) => {
      const next = new Set(current[role]);
      if (next.has(action)) next.delete(action);
      else next.add(action);
      return { ...current, [role]: next };
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
    setBusy(true);
    setError(null);
    const outcome = await setRolePermissionsAction(
      Object.fromEntries(changed.map((role) => [role, [...sets[role]]])),
      reason,
      newKey()
    );
    setBusy(false);
    if (outcome.ok) onResult(outcome);
    else setError(outcome.error);
  }

  const cell = "px-2 py-1 text-center";

  return (
    <Card className="space-y-3 p-4">
      <div>
        <h2 className="text-sm font-semibold">Role permissions</h2>
        <p className="text-[11px] text-muted-foreground">
          Applies to everyone in the role. For one person: Staff → ⋯ → Permissions.
        </p>
      </div>

      <div className="max-h-[70vh] overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Permission</th>
              {STAFF_ROLES.map((role) => (
                <th key={role} className={`${cell} align-top font-medium`} title={ROLE_LABELS[role]}>
                  <div className="text-foreground">{roleName(role)}</div>
                  <div className="text-[11px] font-normal">{activeIn(role)} staff</div>
                  {role !== "MD" && (
                    <button
                      type="button"
                      aria-label={`Reset ${roleName(role)} ticks`}
                      className="text-[11px] font-normal text-primary underline-offset-2 hover:underline"
                      onClick={() =>
                        setSets((current) => ({ ...current, [role]: new Set(startingPermissions(role)) }))
                      }
                    >
                      Reset
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ACTION_GROUPS.map(({ group, actions }) => (
              <React.Fragment key={group}>
                <tr>
                  <td colSpan={STAFF_ROLES.length + 1} className="pb-1 pt-3 font-semibold">
                    {group}
                  </td>
                </tr>
                {actions.map((action) => {
                  const mdOnly = MD_ONLY_ACTIONS.includes(action);
                  return (
                    <tr key={action} className="border-t border-border/40 hover:bg-card">
                      <td className="py-1 pr-3">{ACTION_LABELS[action]}</td>
                      {(mdOnly ? (["MD"] as const) : STAFF_ROLES).map((role) => (
                        <td key={role} className={cell}>
                          <input
                            type="checkbox"
                            aria-label={`${role}: ${ACTION_LABELS[action]}`}
                            className="h-3.5 w-3.5 accent-primary"
                            checked={role === "MD" || sets[role].has(action)}
                            disabled={role === "MD"}
                            onChange={() => toggle(role, action)}
                          />
                        </td>
                      ))}
                      {mdOnly && (
                        <td colSpan={EDITABLE_ROLES.length} className={`${cell} text-[11px] text-muted-foreground`}>
                          MD only
                        </td>
                      )}
                    </tr>
                  );
                })}
              </React.Fragment>
            ))}
            <tr>
              <td colSpan={STAFF_ROLES.length + 1} className="pb-1 pt-3 font-semibold">
                Private details (fixed)
              </td>
            </tr>
            {SENSITIVE_FIELDS.map(({ field, label }) => (
              <tr key={field} className="border-t border-border/40">
                <td className="py-1 pr-3">{label}</td>
                {STAFF_ROLES.map((role) => (
                  <td key={role} className={`${cell} text-[11px] text-muted-foreground`}>
                    {rolesHolding(field).includes(role) ? "Shown" : "Hidden"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {changed.length > 0 && (
        <form className="space-y-3 border-t border-border/60 pt-3" onSubmit={submit}>
          <p className="text-xs">
            Changed: {changed.map(roleName).join(", ")} · {affected} staff
          </p>
          <Field label="Reason">
            <RemarkSelect presets="changeRolePermissions" name="reason" required />
          </Field>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------- audit */

function AuditTab({ rows }: { rows: AuditView[] }) {
  if (rows.length === 0) {
    return <Card className="p-4 text-sm text-muted-foreground">No activity to show.</Card>;
  }

  return (
    <Card className="p-4">
      <div className="max-h-[70vh] overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-muted text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3 font-medium">When</th>
              <th className="py-1.5 pr-3 font-medium">Who</th>
              <th className="py-1.5 pr-3 font-medium">What</th>
              <th className="py-1.5 pr-3 font-medium">Record</th>
              <th className="py-1.5 pr-3 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border/40">
                <td className="whitespace-nowrap py-2 pr-4 tabular-nums">{formatIst(row.at)}</td>
                <td className="py-1.5 pr-3">
                  {row.actorRef}
                  {/* "CRM-RAHUL" already says CRM. */}
                  {row.actorRole && !row.actorRef.startsWith(row.actorRole) && ` · ${row.actorRole}`}
                </td>
                <td className="py-1.5 pr-3">{plainWords(row.action)}</td>
                <td className="py-1.5 pr-3" title={row.entityId}>{plainWords(row.entity)}</td>
                <td className="py-1.5 pr-3">{row.reason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ------------------------------------------------ staff create / reset */

/** The one-time password is shown once, here, and never stored in clear. */
function OneTimePasswordCard({ password, onDone }: { password: string; onDone: () => void }) {
  return (
    <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
      <p className="text-xs text-amber-800">
        Give them this password now. It is shown only once.
      </p>
      <p className="break-all text-lg text-foreground">{password}</p>
      <p className="text-xs text-muted-foreground">
        They can change it under My Account.
      </p>
      <Button size="sm" onClick={onDone}>
        Done
      </Button>
    </div>
  );
}

function CreateStaffModal({
  onClose,
  onRefresh,
}: {
  onClose: () => void;
  onRefresh: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [issued, setIssued] = React.useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const outcome = await createStaffAccountAction(
      {
        fullName: String(f.get("fullName") ?? ""),
        mobile: String(f.get("mobile") ?? ""),
        city: String(f.get("city") ?? ""),
        role: String(f.get("role")) as StaffRole,
        staffAccountId: String(f.get("staffAccountId")),
      },
      newKey()
    );
    setBusy(false);
    if (outcome.ok) {
      setIssued(outcome.oneTimePassword);
      onRefresh();
    } else {
      setError(outcome.error);
    }
  }

  return (
    <Modal
      title="Add staff"
      onClose={onClose}
    >
      {issued ? (
        <OneTimePasswordCard
          password={issued}
          onDone={() => {
            setIssued(null);
            onClose();
          }}
        />
      ) : (
        <form className="space-y-3" onSubmit={submit}>
          <Field label="Full name">
            <Input name="fullName" required placeholder="Ramesh Kumar" />
          </Field>
          <Field label="Mobile">
            <Input
              name="mobile"
              required
              {...MOBILE_INPUT}
              autoComplete="off"
            />
          </Field>
          <Field label="City">
            <CityInput name="city" />
          </Field>
          <Field label="User ID">
            <Input name="staffAccountId" required placeholder="CRM-RAHUL" />
          </Field>
          <Field label="Role">
            <select name="role" className={inputClass} required defaultValue="CRM">
              {STAFF_ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </Field>
          <p className="text-[11px] text-muted-foreground">
            You can change permissions later under ⋯ → Permissions.
          </p>

          {error && <p className="text-xs text-red-700">{error}</p>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Adding…" : "Add staff"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function ResetPasswordModal({
  target,
  onClose,
  onRefresh,
}: {
  target: StaffRowView;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [issued, setIssued] = React.useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const reason = String(data.get("reason") ?? "");
    const chosen = String(data.get("newPassword") ?? "");
    setBusy(true);
    setError(null);
    const outcome = await resetStaffPasswordAction(target.id, reason, newKey(), chosen);
    setBusy(false);
    if (outcome.ok) {
      setIssued(outcome.oneTimePassword);
      onRefresh();
    } else {
      setError(outcome.error);
    }
  }

  return (
    <Modal
      title={`Reset password — ${target.name}`}
      description={`${target.staffAccountId} · ${roleName(target.role)}. They will be signed out.`}
      onClose={onClose}
    >
      {issued ? (
        <OneTimePasswordCard
          password={issued}
          onDone={() => {
            setIssued(null);
            onClose();
          }}
        />
      ) : (
        <form className="space-y-3" onSubmit={submit}>
          <Field label="Reason">
            <RemarkSelect presets="resetStaffPassword" name="reason" required />
          </Field>
          <Field label="New password">
            <PasswordInput
              name="newPassword"
              autoComplete="new-password"
              minLength={10}
              placeholder="Min 10 characters, or leave empty"
            />
          </Field>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Resetting…" : "Reset password"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/**
 * Everything held about one employee. The details taken down when the account
 * was created live here, and are corrected here — until now they were written
 * once and never seen again.
 */
function StaffDetailModal({
  target,
  canReveal,
  onClose,
  onResult,
}: {
  target: StaffRowView;
  canReveal: boolean;
  onClose: () => void;
  onResult: (result: ActionResult) => void;
}) {
  const router = useRouter();
  const [detail, setDetail] = React.useState<StaffDetail | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reveal, setReveal] = React.useState<IdentityReveal | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    staffDetailAction(target.id).then((outcome) => {
      if (cancelled) return;
      if (outcome.ok) setDetail(outcome.detail);
      else setError(outcome.error);
    });
    return () => {
      cancelled = true;
    };
  }, [target.id]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const outcome = await updateStaffDetailsAction(
      target.id,
      {
        fullName: String(f.get("fullName") ?? ""),
        mobile: String(f.get("mobile") ?? ""),
        altMobile: String(f.get("altMobile") ?? ""),
        email: String(f.get("email") ?? ""),
        city: String(f.get("city") ?? ""),
      },
      String(f.get("reason") ?? ""),
      newKey()
    );
    setBusy(false);
    if (outcome.ok) {
      onResult(outcome);
      onClose();
      router.refresh();
    } else {
      setError(outcome.error);
    }
  }

  async function doReveal() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    const outcome = await revealIdentityAction(detail.personId);
    setBusy(false);
    if (outcome.ok) setReveal(outcome.reveal);
    else setError(outcome.error);
  }

  return (
    <Modal
      title={detail?.fullName ?? target.name}
      description={`${target.staffAccountId} · ${roleName(target.role)}`}
      onClose={onClose}
    >
      {!detail ? (
        <p className="text-xs text-muted-foreground">{error ?? "Loading…"}</p>
      ) : editing ? (
        <form className="space-y-3" onSubmit={save}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name">
              <Input name="fullName" required defaultValue={detail.fullName} />
            </Field>
            <Field label="Mobile">
              <Input name="mobile" required {...MOBILE_INPUT} defaultValue={detail.primaryMobile} />
            </Field>
            <Field label="Alternate mobile">
              <Input name="altMobile" {...MOBILE_INPUT} placeholder="Optional" defaultValue={detail.altMobile ?? ""} />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" defaultValue={detail.email ?? ""} />
            </Field>
            <Field label="City">
              <CityInput name="city" defaultValue={detail.city ?? ""} />
            </Field>
          </div>
          <Field label="Reason">
            <RemarkSelect presets="editStaff" name="reason" required />
          </Field>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Contact</h3>
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                Edit
              </Button>
            </div>
            <DetailGrid
              rows={[
                ["Mobile", detail.primaryMobile],
                ["Alternate mobile", detail.altMobile ?? "—"],
                ["Email", detail.email ?? "—"],
                ["City", detail.city ?? "—"],
              ]}
            />
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Account</h3>
            <DetailGrid
              rows={[
                [
                  "Status",
                  detail.status === "ACTIVE"
                    ? "Active"
                    : `${detail.emergencyDisabled ? "Emergency disabled" : "Disabled"}${
                        detail.disabledReason ? ` — ${detail.disabledReason}` : ""
                      }`,
                ],
                [
                  "Permissions",
                  detail.role === "MD"
                    ? "Everything"
                    : `${detail.extraPermissions.length} of ${GRANTABLE_COUNT} ticked`,
                ],
                ["Added", formatIst(detail.createdAt)],
                ["Last login", detail.lastLoginAt ? formatIst(detail.lastLoginAt) : "Never"],
                ["Open work", openWorkText(detail.openTasks, detail.openEnquiries)],
              ]}
            />
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Aadhaar and PAN</h3>
            <DetailGrid
              rows={[
                [
                  "Aadhaar",
                  (reveal?.aadhaar ?? (detail.aadhaarLastFour ? `XXXX XXXX ${detail.aadhaarLastFour}` : "—")) +
                    verifiedMark(detail.aadhaarStatus),
                ],
                ["PAN", (reveal?.pan ?? detail.panMasked ?? "—") + verifiedMark(detail.panStatus)],
              ]}
            />
            {canReveal && !reveal && (detail.aadhaarLastFour || detail.panMasked) && (
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="outline" onClick={doReveal} disabled={busy}>
                  <Eye className="mr-2 h-3.5 w-3.5" /> Show
                </Button>
                <p className="text-[11px] text-muted-foreground">{REVEAL_NOTE}</p>
              </div>
            )}
          </section>

          {error && <p className="text-xs text-red-700">{error}</p>}
        </div>
      )}
    </Modal>
  );
}

const REVEAL_NOTE = "Each view is saved in Activity History.";
const verifiedMark = (status: string) => (status === "VERIFIED" ? " · Verified" : "");

function DetailGrid({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="divide-y divide-border/40 text-xs">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-3 py-1.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right font-medium tabular-nums text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ChangeRoleModal({
  target,
  onClose,
  onResult,
}: {
  target: StaffRowView;
  onClose: () => void;
  onResult: (result: ActionResult) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const outcome = await changeStaffRoleAction(
      target.id,
      String(f.get("role")) as StaffRole,
      String(f.get("reason") ?? ""),
      newKey()
    );
    setBusy(false);
    if (outcome.ok) {
      onResult(outcome);
      onClose();
    } else {
      setError(outcome.error);
    }
  }

  return (
    <Modal
      title={`Change role — ${target.name}`}
      description={`${target.staffAccountId} · ${roleName(target.role)}`}
      onClose={onClose}
    >
      <form className="space-y-3" onSubmit={submit}>
        <Field label="New role">
          <select name="role" className={inputClass} required defaultValue={target.role}>
            {STAFF_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reason">
          <RemarkSelect presets="changeStaffRole" name="reason" required />
        </Field>
        <p className="text-[11px] text-muted-foreground">Their permissions reset to the new role&apos;s.</p>
        {error && <p className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Changing…" : "Change role"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Every action MD can hand out, in screen order. */
const GRANTABLE = ACTION_GROUPS.map(({ group, actions }) => ({
  group,
  actions: actions.filter((action) => !MD_ONLY_ACTIONS.includes(action)),
})).filter(({ actions }) => actions.length > 0);
const GRANTABLE_COUNT = GRANTABLE.reduce((sum, { actions }) => sum + actions.length, 0);

/**
 * DESIGN §17.4, owner 17 Nov 2026 — the account's whole tick list: ticked is
 * allowed, unticked is not. Private details are the other half and cannot be
 * ticked: `canViewField` never reads this list (PRD RD-05), so Aadhaar, PAN
 * and bank follow the job alone.
 */
function PermissionsModal({
  target,
  roleStart,
  onClose,
  onResult,
}: {
  target: StaffRowView;
  /** What the "usual set" button puts back: the role's set under Roles. */
  roleStart: string[];
  onClose: () => void;
  onResult: (result: ActionResult) => void;
}) {
  const [granted, setGranted] = React.useState<Set<string>>(new Set(target.extraPermissions));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function toggle(action: string) {
    setGranted((current) => {
      const next = new Set(current);
      if (next.has(action)) next.delete(action);
      else next.add(action);
      return next;
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
    setBusy(true);
    setError(null);
    const outcome = await setStaffPermissionsAction(target.id, [...granted], reason, newKey());
    setBusy(false);
    if (outcome.ok) {
      onResult(outcome);
      onClose();
    } else {
      setError(outcome.error);
    }
  }

  return (
    <Modal
      title={`Permissions — ${target.name}`}
      description={`${target.staffAccountId} · ${roleName(target.role)}. Tick what they can do.`}
      onClose={onClose}
      wide
    >
      <form className="space-y-4" onSubmit={submit}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>
            {granted.size} of {GRANTABLE_COUNT} ticked
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setGranted(new Set(roleStart))}
          >
            Reset to {roleName(target.role)} set
          </Button>
        </div>

        <section className="space-y-3">
          {GRANTABLE.map(({ group, actions }) => (
            <div key={group} className="space-y-1">
              <h3 className="text-xs font-semibold">{group}</h3>
              <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {actions.map((action) => (
                  <label key={action} className="flex items-start gap-2 text-[11px] text-foreground">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-primary"
                      checked={granted.has(action)}
                      onChange={() => toggle(action)}
                    />
                    <span>{ACTION_LABELS[action]}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold">Private details (fixed by role)</h3>
          <ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
            {SENSITIVE_FIELDS.map(({ field, label }) => (
              <li key={field} className="flex items-baseline justify-between gap-3 text-[11px]">
                <span className="text-foreground">{label}</span>
                <span className="text-muted-foreground">
                  {rolesHolding(field).includes(target.role) ? "Shown" : "Hidden"}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <Field label="Reason">
          <RemarkSelect presets="changeStaffPermissions" name="reason" required />
        </Field>
        {error && <p className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------- protected identity (RD-05) */

/**
 * PRD RD-05 — MD and Admin may read a full Aadhaar or PAN. The list stays
 * masked and each reveal is its own audit row, so "who looked at
 * whose Aadhaar, and when" is always answerable.
 */
function IdentityTab({ canReveal }: { canReveal: boolean }) {
  const [query, setQuery] = React.useState("");
  const [rows, setRows] = React.useState<IdentityRow[]>([]);
  const [revealed, setRevealed] = React.useState<Record<string, IdentityReveal>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      const found = await identityDirectoryAction(query);
      if (!cancelled) {
        setRows(found);
        setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  async function reveal(personId: string) {
    setError(null);
    const outcome = await revealIdentityAction(personId);
    if (outcome.ok) {
      setRevealed((current) => ({ ...current, [personId]: outcome.reveal }));
    } else {
      setError(outcome.error);
    }
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {canReveal ? REVEAL_NOTE : "Only MD can see full numbers."}
        </p>
        <Input
          className="h-9 w-64 max-md:h-10 max-md:w-full"
          aria-label="Search name, mobile or ID"
          placeholder="Search name, mobile or ID"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {error && <p className="text-xs text-red-700">{error}</p>}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">No one found.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Name</th>
                <th className="py-1.5 pr-3 font-medium">Aadhaar</th>
                <th className="py-1.5 pr-3 font-medium">PAN</th>
                <th className="py-1.5 pr-3 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const open = revealed[row.id];
                return (
                  <tr key={row.id} className="border-t border-border/40">
                    <td className="py-1.5 pr-3">
                      <div className="font-medium text-foreground">{row.fullName}</div>
                      <div className="text-muted-foreground">
                        {row.reference !== "—" && `${row.reference} · `}
                        {row.mobileMasked}
                      </div>
                    </td>
                    <td className="py-2 pr-4 tabular-nums">
                      {(open ? open.aadhaar : row.aadhaarMasked) || "—"}
                      {verifiedMark(row.aadhaarStatus)}
                    </td>
                    <td className="py-2 pr-4">
                      {(open ? open.pan : row.panMasked) || "—"}
                      {verifiedMark(row.panStatus)}
                    </td>
                    <td className="py-1.5 pr-3">
                      {canReveal && !open && row.onFile && (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Show Aadhaar and PAN of ${row.fullName}`}
                          onClick={() => reveal(row.id)}
                        >
                          Show
                        </Button>
                      )}
                      {open && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setRevealed((current) => {
                              const next = { ...current };
                              delete next[row.id];
                              return next;
                            })
                          }
                        >
                          Hide
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
