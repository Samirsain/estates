"use client";

// Administration — design.md §17; prd-corrections.md §17.2, §21, §22.

import React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Eye, History, KeyRound, Merge, MoreHorizontal, Plus, ShieldCheck, ShieldOff, Trash2, UserCheck, UserPlus } from "lucide-react";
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
import { TASK_FILTERS, formatIst } from "@/lib/tasks";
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

  function done(outcome: ActionResult) {
    setResult(outcome);
    if (outcome.ok) router.refresh();
  }

  return (
    <AppShell role={props.role} actorName={props.actorName} staffAccountId={props.staffAccountId}>
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-semibold">Administration</h1>
          <p className="text-xs text-muted-foreground">
            Staff status, Roles, the Unassigned Review queue, Person Merge, Cities and Activity History.
          </p>
        </div>

        {result && (
          <Card
            className={`p-4 text-sm ${
              result.ok ? "border-emerald-500/40 text-emerald-700" : "border-red-500/40 text-red-700"
            }`}
          >
            {result.ok ? result.message : result.error}
          </Card>
        )}

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="staff">Staff ({props.staff.length})</TabsTrigger>
            {props.canManagePermissions && <TabsTrigger value="roles">Roles</TabsTrigger>}
            <TabsTrigger value="queue">
              Unassigned Review{queueSize ? ` (${queueSize})` : ""}
            </TabsTrigger>
            <TabsTrigger value="merge">
              Person Merge ({props.merges.filter((m) => m.status === "PENDING").length})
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
    <Card className="space-y-2 p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Staff accounts</h2>
        <Button size="sm" onClick={() => setCreating(true)}>
          <UserPlus className="mr-2 h-3.5 w-3.5" /> Create account
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Account</th>
              <th className="py-1.5 pr-3 font-medium">Role</th>
              <th className="py-1.5 pr-3 font-medium">Status</th>
              <th className="py-1.5 pr-3 font-medium">Open work</th>
              <th className="py-1.5 pr-3 font-medium">Last login</th>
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
                    className="font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    {row.name}
                  </button>
                  <div className="text-muted-foreground">
                    {row.staffAccountId} · {row.mobileMasked}
                    {row.city && ` · ${row.city}`}
                  </div>
                </td>
                <td className="py-1.5 pr-3">{row.role}</td>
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
                <td className="py-1.5 pr-3">
                  {row.openTasks} task(s), {row.openEnquiries} enquiry(ies)
                </td>
                <td className="py-1.5 pr-3">
                  {row.lastLoginAt ? formatIst(row.lastLoginAt) : "Never"}
                  <div className="text-muted-foreground">Added {formatIst(row.createdAt)}</div>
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
  const openWork = target.openTasks + target.openEnquiries;

  async function submit() {
    setBusy(true);
    const outcome = await disableStaffAction(target.id, reason, emergency, newKey());
    setBusy(false);
    onResult(outcome);
    if (outcome.ok) onClose();
  }

  return (
    <Modal
      title={`Disable ${target.name}`}
      description={`${target.staffAccountId} · ${target.role}`}
      onClose={onClose}
    >
      <div className="space-y-3">
        {openWork > 0 && (
          <p className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            This account holds {target.openTasks} open task(s) and {target.openEnquiries}{" "}
            Enquiry(ies). A planned disable is refused until they are reassigned; Emergency Disable
            blocks the login now and queues them for review.
          </p>
        )}

        <Field label="Compulsory reason">
          <RemarkSelect presets="disableStaff" value={reason} onChange={setReason} required />
        </Field>

        {canEmergencyDisable && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={emergency}
              onChange={(e) => setEmergency(e.target.checked)}
            />
            Emergency Disable — block access immediately and queue the open work
          </label>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={submit} disabled={busy || !reason.trim()}>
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

  async function submit() {
    setBusy(true);
    const outcome = await deleteStaffAccountAction(target.id, reason, newKey());
    setBusy(false);
    onResult(outcome);
    if (outcome.ok) onClose();
  }

  return (
    <Modal
      title={`Delete ${target.name}?`}
      description={`${target.staffAccountId} will be removed for good and can never sign in again. Their past work and history stay as they are.`}
      onClose={onClose}
    >
      <div className="space-y-3">
        <Field label="Compulsory reason">
          <RemarkSelect presets="deleteStaff" value={reason} onChange={setReason} required />
        </Field>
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
        Nothing is waiting for reassignment.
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
          <div className="w-64">
            <Field label="Reassign to">
              <select className={inputClass} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">Select an active account</option>
                {staff.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.staffAccountId} · {account.name} ({account.role})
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
            {busy ? "Reassigning…" : "Reassign selected"}
          </Button>
        </div>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------- merge */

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
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Person Merge</h2>
        {canMerge && (
          <Button size="sm" onClick={() => setRaising(true)}>
            <Merge className="mr-2 h-3.5 w-3.5" /> Raise a merge
          </Button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Two Active Members cannot be merged — deactivate one first. Only the MD decides. Loyalty Points are
        rebuilt from unique qualifying events, and old IDs stay searchable.
      </p>

      {merges.length === 0 ? (
        <p className="text-xs text-muted-foreground">No merges raised.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Status</th>
                <th className="py-1.5 pr-3 font-medium">Survivor</th>
                <th className="py-1.5 pr-3 font-medium">Merged away</th>
                <th className="py-1.5 pr-3 font-medium">Reason</th>
                <th className="py-1.5 pr-3 font-medium">Raised</th>
                <th className="py-1.5 pr-3 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {merges.map((merge) => (
                <tr key={merge.id} className="border-t border-border/40">
                  <td className="py-1.5 pr-3">
                    <Badge variant={merge.status === "PENDING" ? "secondary" : "outline"}>
                      {merge.status}
                    </Badge>
                    {merge.loyaltyRebuiltTo !== null && (
                      <div className="mt-1 text-muted-foreground">
                        Loyalty Points rebuilt to {merge.loyaltyRebuiltTo}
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
    const outcome = await requestPersonMergeAction(survivor, merged, reason, newKey());
    setBusy(false);
    onResult(outcome);
    if (outcome.ok) onClose();
  }

  return (
    <Modal
      title="Raise a Person Merge"
      description="The MD decides it. Nothing changes until then."
      onClose={onClose}
    >
      <div className="space-y-3">
        <Field label="Search by name, mobile, Customer ID or Member ID">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type at least 2 characters" />
        </Field>

        <Field label="Surviving identity (this one remains)">
          <select className={inputClass} value={survivor} onChange={(e) => setSurvivor(e.target.value)}>
            <option value="">Select</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Merged away (its old IDs stay searchable)">
          <select className={inputClass} value={merged} onChange={(e) => setMerged(e.target.value)}>
            <option value="">Select</option>
            {options.map((option) => (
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
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    {index === 0 ? "Remains" : "Merged away"}
                  </p>
                  <p className="mt-1 font-semibold text-foreground">{p.fullName}</p>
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
            <p className="text-xs text-muted-foreground">
              Nothing changes until the MD approves. Then the merged-away identity keeps its records
              and history and points to the one that remains, its IDs stay searchable as Old IDs,
              and the Loyalty Points count is rebuilt.
            </p>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I have compared both profiles and they are the same person.
            </label>
          </div>
        )}

        <Field label="Compulsory reason">
          <RemarkSelect presets="raiseMerge" value={reason} onChange={setReason} required />
        </Field>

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
            {busy ? "Raising…" : "Raise merge"}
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

  async function decide(approve: boolean) {
    setBusy(true);
    const outcome = await decidePersonMergeAction(merge.id, approve, note, newKey());
    setBusy(false);
    onResult(outcome);
    if (outcome.ok) onClose();
  }

  return (
    <Modal
      title="Decide the merge"
      description={`${merge.merged} merges into ${merge.survivor}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <p className="text-xs text-muted-foreground">Raised by {merge.requestedByRef}: {merge.reason}</p>
        
        <div className="grid grid-cols-2 gap-4 rounded-xl border border-border/40 p-4 bg-muted/20 text-xs">
          <div>
            <h4 className="font-semibold text-emerald-600 mb-1.5">Surviving Identity (Remains)</h4>
            <div className="space-y-1 text-muted-foreground">
              <p><span className="font-medium text-foreground">Name:</span> {merge.survivor}</p>
              <p><span className="font-medium text-foreground">Mobile:</span> {merge.survivorMobile}</p>
              <p><span className="font-medium text-foreground">City:</span> {merge.survivorCity}</p>
            </div>
          </div>
          <div className="border-l border-border/40 pl-4">
            <h4 className="font-semibold text-rose-600 mb-1.5">Merged Away (Deactivated)</h4>
            <div className="space-y-1 text-muted-foreground">
              <p><span className="font-medium text-foreground">Name:</span> {merge.merged}</p>
              <p><span className="font-medium text-foreground">Mobile:</span> {merge.mergedMobile}</p>
              <p><span className="font-medium text-foreground">City:</span> {merge.mergedCity}</p>
            </div>
          </div>
        </div>

        <Field label="Compulsory remark">
          <RemarkSelect presets="decideMerge" value={note} onChange={setNote} required />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="outline" onClick={() => decide(false)} disabled={busy || !note.trim()}>
            Reject
          </Button>
          <Button onClick={() => decide(true)} disabled={busy || !note.trim()}>
            Approve merge
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- roles */

const AUTO_ASSIGN_ROLES: StaffRole[] = ["CRM", "ACCOUNTS"];
/** "ALL" first, then each Task List type that can be raised automatically. */
const AUTO_ASSIGN_TYPES = ["ALL", ...TASK_FILTERS.filter((type) => type !== "Manual")];

/**
 * Owner, 21 Dec 2026 — who a job's automatic tasks of each type and new
 * Enquiries go to: one chosen person, or the whole team as before. A type
 * left blank follows "All other tasks". Saves on change.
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

  async function change(role: StaffRole, taskType: string, staffAccountId: string) {
    setBusy(true);
    onResult(await setAutoAssigneeAction(role, taskType, staffAccountId, newKey()));
    setBusy(false);
  }

  return (
    <Card className="mb-3 space-y-2 p-3">
      <div>
        <h2 className="text-sm font-semibold">Automatic tasks go to</h2>
        <p className="text-[11px] text-muted-foreground">
          Pick who gets each type of automatic task. A type left on &quot;Same as All other
          tasks&quot; follows the first row. Tasks already open stay where they are.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="text-left text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Task type</th>
              {AUTO_ASSIGN_ROLES.map((role) => (
                <th key={role} className="px-2 py-1.5 font-medium">{role}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {AUTO_ASSIGN_TYPES.map((taskType) => (
              <tr key={taskType} className="border-t border-border/40">
                <td className="py-1 pr-3 font-medium">{taskType === "ALL" ? "All other tasks" : taskType}</td>
                {AUTO_ASSIGN_ROLES.map((role) => {
                  const options = staff.filter((s) => s.role === role && s.status === "ACTIVE");
                  const saved = autoAssignees[`${role}:${taskType}`];
                  const current = options.some((s) => s.id === saved) ? saved : "";
                  return (
                    <td key={role} className="px-2 py-1">
                      <select
                        aria-label={`${role}: ${taskType === "ALL" ? "All other tasks" : taskType}`}
                        className="h-8 w-56 rounded-lg border border-input bg-card px-2 text-xs"
                        value={current}
                        disabled={busy}
                        onChange={(e) => change(role, taskType, e.target.value)}
                      >
                        <option value="">
                          {taskType === "ALL" ? `Whole ${role} team (Unassigned)` : "Same as All other tasks"}
                        </option>
                        {options.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} · {s.staffAccountId}
                          </option>
                        ))}
                      </select>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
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
    <Card className="space-y-3 p-3">
      <div>
        <h2 className="text-sm font-semibold">Role permissions</h2>
        <p className="text-[11px] text-muted-foreground">
          What each job can do. Saving gives the change to everyone in that job from their next
          click, and a new account or role change starts with these ticks. One person&apos;s own
          ticks are under Staff → ⋯ → Permissions.
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Permission</th>
              {STAFF_ROLES.map((role) => (
                <th key={role} className={`${cell} align-top font-medium`} title={ROLE_LABELS[role]}>
                  <div className="text-foreground">{role}</div>
                  <div className="text-[11px] font-normal">{activeIn(role)} staff</div>
                  {role !== "MD" && (
                    <button
                      type="button"
                      className="text-[11px] font-normal underline-offset-2 hover:underline"
                      onClick={() =>
                        setSets((current) => ({ ...current, [role]: new Set(startingPermissions(role)) }))
                      }
                    >
                      Built-in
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
                    <tr key={action} className="border-t border-border/40">
                      <td className="py-1 pr-3">
                        {ACTION_LABELS[action]}
                        {mdOnly && <span className="text-[11px] text-muted-foreground"> · MD only</span>}
                      </td>
                      {STAFF_ROLES.map((role) => (
                        <td key={role} className={cell}>
                          <input
                            type="checkbox"
                            aria-label={`${role}: ${ACTION_LABELS[action]}`}
                            className="h-3.5 w-3.5"
                            checked={role === "MD" || (!mdOnly && sets[role].has(action))}
                            disabled={role === "MD" || mdOnly}
                            onChange={() => toggle(role, action)}
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </React.Fragment>
            ))}
            <tr>
              <td colSpan={STAFF_ROLES.length + 1} className="pb-1 pt-3 font-semibold">
                Private details — follow the job, not the ticks
              </td>
            </tr>
            {SENSITIVE_FIELDS.map(({ field, label }) => (
              <tr key={field} className="border-t border-border/40">
                <td className="py-1 pr-3">🔒 {label}</td>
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
            Changed: {changed.join(", ")} · {affected} current staff get the change. Ticks added are
            given to them, ticks removed are taken away; ticks set on one person stay.
          </p>
          <Field label="Compulsory reason">
            <RemarkSelect presets="changeRolePermissions" name="reason" required />
          </Field>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save role permissions"}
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
    return <Card className="p-4 text-sm text-muted-foreground">No audit entries visible to this role.</Card>;
  }

  return (
    <Card className="space-y-3 p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <History className="h-4 w-4" /> Activity History
      </h2>
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-card text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3 font-medium">When</th>
              <th className="py-1.5 pr-3 font-medium">Actor</th>
              <th className="py-1.5 pr-3 font-medium">Record</th>
              <th className="py-1.5 pr-3 font-medium">Action</th>
              <th className="py-1.5 pr-3 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border/40">
                <td className="whitespace-nowrap py-2 pr-4">{formatIst(row.at)}</td>
                <td className="py-1.5 pr-3">
                  {row.actorRef}
                  {row.actorRole && <span className="text-muted-foreground"> · {row.actorRole}</span>}
                </td>
                <td className="py-1.5 pr-3">
                  {row.entity}
                  <div className="text-muted-foreground">{row.entityId.slice(0, 8)}</div>
                </td>
                <td className="py-1.5 pr-3">{row.action}</td>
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
        Give this to the account holder now. It is shown only once and cannot be recovered — if it is
        lost, issue a reset.
      </p>
      <p className="break-all text-lg text-foreground">{password}</p>
      <p className="text-xs text-muted-foreground">
        They change it themselves under My Account at first sign in.
      </p>
      <Button size="sm" onClick={onDone}>
        I have passed it on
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
      title="Create a staff account"
      description="Staff are the company's own employees. Members and Customers are not given staff logins."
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
            The role gives the usual permissions for that job. You can tick or untick any of them
            later under ⋯ → Permissions.
          </p>

          {error && <p className="text-xs text-red-700">{error}</p>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Creating…" : "Create account"}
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
      description={`${target.staffAccountId} · ${target.role}. Every session of this account is signed out immediately.`}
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
          <Field label="Compulsory reason">
            <RemarkSelect presets="resetStaffPassword" name="reason" required />
          </Field>
          <Field label="New password">
            <PasswordInput
              name="newPassword"
              autoComplete="new-password"
              minLength={10}
              placeholder="Leave empty to generate one — min 10 characters"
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
      description={`${target.staffAccountId} · ${target.role}`}
      onClose={onClose}
      wide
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
          <Field label="Compulsory reason">
            <RemarkSelect presets="editStaff" name="reason" required />
          </Field>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save details"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold">Employee</h3>
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                Edit details
              </Button>
            </div>
            <DetailGrid
              rows={[
                ["Full name", detail.fullName],
                ["Mobile", detail.primaryMobile],
                ["Alternate Mobile", detail.altMobile ?? "—"],
                ["Email", detail.email ?? "—"],
                ["City", detail.city ?? "—"],
              ]}
            />
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold">Account</h3>
            <DetailGrid
              rows={[
                ["User ID", detail.staffAccountId],
                ["Role", detail.role],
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
                ["Open work", `${detail.openTasks} task(s), ${detail.openEnquiries} enquiry(ies)`],
              ]}
            />
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold">Protected identity</h3>
            <DetailGrid
              rows={[
                [
                  "Aadhaar",
                  reveal?.aadhaar ??
                    `${detail.aadhaarStatus}${detail.aadhaarLastFour ? ` · XXXX${detail.aadhaarLastFour}` : ""}`,
                ],
                ["PAN", reveal?.pan ?? `${detail.panStatus}${detail.panMasked ? ` · ${detail.panMasked}` : ""}`],
              ]}
            />
            {canReveal && !reveal && (
              <Button size="sm" variant="outline" onClick={doReveal} disabled={busy}>
                <Eye className="mr-2 h-3.5 w-3.5" />
                {busy ? "Revealing…" : "Reveal in full"}
              </Button>
            )}
            <p className="text-[11px] text-muted-foreground">
              Every reveal is written to the Activity History against this Person, with who read it and
              when (PRD RD-05).
            </p>
          </section>

          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end">
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function DetailGrid({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-1.5 rounded-xl border border-border/60 bg-secondary px-3 py-2.5 text-[11px] sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right font-medium text-foreground">{value}</dd>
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
      description={`${target.staffAccountId} is ${target.role}. The new role applies on their next action; they are not signed out.`}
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
        <Field label="Compulsory reason">
          <RemarkSelect presets="changeStaffRole" name="reason" required />
        </Field>
        <p className="rounded-lg border border-border/60 bg-secondary px-3 py-2 text-[11px] text-muted-foreground">
          Their ticks are reset to the usual set for the new role. You can change them again under
          Permissions.
        </p>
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
      description={`${target.staffAccountId} · ${target.role}. Ticked means they can do it; unticked means they cannot. Everyone can view; these are the things they can change.`}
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
            Reset to the usual {target.role} set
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
                      className="mt-0.5 h-3.5 w-3.5 shrink-0"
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
          <h3 className="text-xs font-semibold">Private details — follow the job, not the ticks</h3>
          <ul className="space-y-1 rounded-xl border border-border/60 bg-secondary px-3 py-2.5">
            {SENSITIVE_FIELDS.map(({ field, label }) => (
              <li key={field} className="flex items-baseline justify-between gap-3 text-[11px]">
                <span className="text-foreground">🔒 {label}</span>
                <span className="text-muted-foreground">
                  {rolesHolding(field).includes(target.role) ? "Shown" : "Hidden"}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-muted-foreground">
            To change these, change the person&apos;s job. Every time one is opened, it is written to
            the history.
          </p>
        </section>

        <Field label="Compulsory reason">
          <RemarkSelect presets="changeStaffPermissions" name="reason" required />
        </Field>
        {error && <p className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save permissions"}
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
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Eye className="h-4 w-4" /> Aadhaar and PAN
        </h2>
        <Input
          className="h-9 w-64"
          placeholder="Search name, mobile, Customer ID, Member ID"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        {canReveal
          ? "Values are masked until you reveal them. Every reveal is written to the Activity History with your account and the Person it was read for (PRD RD-05)."
          : "Your role sees masked values only. Full Aadhaar and PAN are limited to MD."}
      </p>

      {error && <p className="text-xs text-red-700">{error}</p>}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nobody matches that search.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Person</th>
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
                        {row.reference} · {row.mobileMasked}
                      </div>
                    </td>
                    <td className="py-2 pr-4">
                      {open ? (open.aadhaar ?? "Not recorded") : row.aadhaarMasked}
                      <div className="text-muted-foreground">{row.aadhaarStatus}</div>
                    </td>
                    <td className="py-2 pr-4">
                      {open ? (open.pan ?? "Not recorded") : row.panMasked}
                      <div className="text-muted-foreground">{row.panStatus}</div>
                    </td>
                    <td className="py-1.5 pr-3">
                      {canReveal && !open && (
                        <Button size="sm" variant="outline" onClick={() => reveal(row.id)}>
                          Reveal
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
