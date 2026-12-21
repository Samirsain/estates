// Administration — prd-corrections.md §17.2, §21, §22; design.md §17.

import { shownReceiptEventReason } from "@/lib/domain/payment-percent";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/security/current-actor";
import {
  STAFF_ROLES,
  can,
  canViewField,
  startingPermissions,
  type Action,
  type StaffRole,
} from "@/lib/security/permissions";
import { maskMobile } from "@/lib/security/identity";
import { shownRecordName } from "@/lib/tasks";
import AdministrationClient from "./administration-client";

export const dynamic = "force-dynamic";

export default async function AdministrationPage() {
  const actor = await requireStaff("STAFF_MANAGE");
  // A staff mobile is the company's own employee contact, and nothing in
  // prd-complete.md's Visibility rule masks it — that rule names Aadhaar and PAN.
  // Whoever administers staff has to be able to phone them: "verified by
  // phone" is the reason a password reset asks for. Customers and Members are
  // outside people and stay masked wherever they appear.
  const canSeeStaffContact = can(actor.role, "STAFF_MANAGE", actor.extraPermissions);

  const [staff, queuedTasks, queuedEnquiries, merges, recentAudit, cities, savedRoles, autoAssignees] = await Promise.all([
    db.staffAccount.findMany({
      include: { person: true, _count: { select: { assignedTasks: { where: { status: "PENDING" } }, assignedEnquiries: { where: { status: "ACTIVE" } } } } },
      orderBy: [{ status: "asc" }, { staffAccountId: "asc" }],
    }),
    db.task.findMany({
      where: { needsReassignment: true, status: "PENDING" },
      orderBy: { dueAt: "asc" },
      take: 100,
    }),
    db.enquiry.findMany({
      where: { needsReassignment: true, status: "ACTIVE" },
      include: { person: true, project: true, plot: true },
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
    db.personMergeRequest.findMany({
      include: { survivingPerson: true, mergedPerson: true },
      orderBy: [{ status: "asc" }, { requestedAt: "desc" }],
      take: 50,
    }),
    can(actor.role, "AUDIT_VIEW", actor.extraPermissions)
      ? db.auditEvent.findMany({ orderBy: { at: "desc" }, take: 50 })
      : Promise.resolve([]),
    db.city.findMany({ orderBy: { name: "asc" } }),
    db.rolePermission.findMany(),
    db.roleAutoAssignee.findMany({ select: { role: true, taskType: true, staffAccountId: true } }),
  ]);
  const roleStarts = Object.fromEntries(
    STAFF_ROLES.map((role) => [
      role,
      startingPermissions(role, savedRoles.find((row) => row.role === role)?.permissions),
    ])
  ) as Record<StaffRole, Action[]>;

  return (
    <AdministrationClient
      role={actor.role}
      actorName={actor.name}
      staffAccountId={actor.staffAccountId}
      canEmergencyDisable={can(actor.role, "STAFF_EMERGENCY_DISABLE", actor.extraPermissions)}
      canReassign={can(actor.role, "WORK_REASSIGN", actor.extraPermissions)}
      canMerge={can(actor.role, "PERSON_MERGE", actor.extraPermissions)}
      canManagePermissions={can(actor.role, "ROLE_PERMISSION_MANAGE", actor.extraPermissions)}
      canRevealIdentity={canViewField(actor.role, "AADHAAR_FULL")}
      roleStarts={roleStarts}
      autoAssignees={Object.fromEntries(autoAssignees.map((row) => [`${row.role}:${row.taskType}`, row.staffAccountId]))}
      staff={staff.map((account) => ({
        id: account.id,
        staffAccountId: account.staffAccountId,
        name: account.person.fullName,
        mobileMasked: canSeeStaffContact
          ? account.person.primaryMobile
          : maskMobile(account.person.primaryMobile),
        city: account.person.city,
        createdAt: account.createdAt.toISOString(),
        role: account.role,
        extraPermissions: account.extraPermissions,
        status: account.status,
        emergencyDisabled: account.emergencyDisabled,
        disabledAt: account.disabledAt?.toISOString() ?? null,
        disabledReason: account.disabledReason,
        lastLoginAt: account.lastLoginAt?.toISOString() ?? null,
        openTasks: account._count.assignedTasks,
        openEnquiries: account._count.assignedEnquiries,
      }))}
      queuedTasks={queuedTasks.map((task) => ({
        id: task.id,
        title: task.title,
        recordName: shownRecordName(task.recordName),
        dueAt: task.dueAt.toISOString(),
      }))}
      queuedEnquiries={queuedEnquiries.map((enquiry) => ({
        id: enquiry.id,
        person: enquiry.person.fullName,
        project: enquiry.project.name,
        plot: enquiry.plot?.plotNumber ?? null,
        createdAt: enquiry.createdAt.toISOString(),
      }))}
      merges={merges.map((merge) => ({
        id: merge.id,
        status: merge.status,
        survivor: merge.survivingPerson.fullName,
        survivorMobile: maskMobile(merge.survivingPerson.primaryMobile),
        survivorCity: merge.survivingPerson.city ?? "—",
        merged: merge.mergedPerson.fullName,
        mergedMobile: maskMobile(merge.mergedPerson.primaryMobile),
        mergedCity: merge.mergedPerson.city ?? "—",
        reason: merge.reason,
        requestedByRef: merge.requestedByRef,
        requestedAt: merge.requestedAt.toISOString(),
        decidedByRef: merge.decidedByRef,
        loyaltyRebuiltTo: merge.loyaltyRebuiltTo,
      }))}
      cities={cities.map(({ createdAt: _c, updatedAt: _u, ...city }) => city)}
      audit={recentAudit.map((event) => ({
        id: event.id,
        at: event.at.toISOString(),
        actorRef: event.actorRef,
        actorRole: event.actorRole,
        entity: event.entity,
        entityId: event.entityId,
        action: event.action,
        reason: shownReceiptEventReason(event.action, event.reason),
      }))}
    />
  );
}
