// Task service — prd-corrections.md §20; design.md §6.
// The duplicate-prevention key is Record + Purpose, backed by a partial unique
// index, so a retry or a concurrent job cannot create a second Pending task.

import type { StaffRole, TaskStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { projectLabel } from "@/lib/utils";
import { nextDue, taskFilter, type TaskFilter, type TaskSubject } from "@/lib/tasks";
import { lockKey, nextReference, type Tx } from "./command";

export type TaskInput = {
  recordKind: string;
  recordId: string;
  recordName: string;
  /** An optional Plot beside the record (manual tasks, owner 11 Nov 2026). */
  plotId?: string | null;
  purpose: string;
  title: string;
  assigneeRole: StaffRole;
  assigneeStaffId?: string | null;
  dueAt: Date;
  urgent?: boolean;
  decision?: boolean;
  latestResult?: string | null;
  recurrence?: string;
  origin?: "SYSTEM" | "MANUAL";
};

/**
 * Owner, 21 Dec 2026 — the staff member MD picked under Administration → Roles
 * for this job's automatic work of this Task List type, else for "ALL" its
 * other types — while they are Active and still in the job. Null leaves the
 * work with the whole team.
 */
export async function autoAssignee(tx: Tx, role: StaffRole, taskType: TaskFilter): Promise<string | null> {
  const rows = await tx.roleAutoAssignee.findMany({
    where: { role, taskType: { in: [taskType, "ALL"] } },
    select: { taskType: true, staffAccount: { select: { id: true, role: true, status: true } } },
  });
  const usable = (type: string) =>
    rows.find((r) => r.taskType === type && r.staffAccount.status === "ACTIVE" && r.staffAccount.role === role)
      ?.staffAccount.id;
  return usable(taskType) ?? usable("ALL") ?? null;
}

/**
 * Creates the Pending task unless one already exists for the same Record +
 * Purpose, in which case the existing task is returned untouched. Safe to call
 * repeatedly from a retried job.
 */
export async function ensureTask(tx: Tx, input: TaskInput) {
  // Two transactions raising the same task both found none and both created
  // one; the partial unique index then failed the loser's whole command.
  await lockKey(tx, `task:${input.recordKind}:${input.recordId}:${input.purpose}`);
  const existing = await tx.task.findFirst({
    where: {
      recordKind: input.recordKind,
      recordId: input.recordId,
      purpose: input.purpose,
      status: "PENDING",
    },
  });
  if (existing) return existing;
  // A system task with no one named goes to the job's chosen person, if any.
  const assigneeStaffId =
    input.assigneeStaffId ??
    ((input.origin ?? "SYSTEM") === "SYSTEM" ? await autoAssignee(tx, input.assigneeRole, taskFilter(input)) : null);

  const taskNo = await nextReference(tx, "TSK", "Task");
  // The CREATED event is written with the task, not after it: one round trip
  // instead of two, on a path every command that raises a task goes through.
  return tx.task.create({
    data: {
      taskNo,
      recordKind: input.recordKind,
      recordId: input.recordId,
      recordName: input.recordName,
      plotId: input.plotId ?? null,
      purpose: input.purpose,
      title: input.title,
      assigneeRole: input.assigneeRole,
      assigneeStaffId,
      dueAt: input.dueAt,
      urgent: input.urgent ?? false,
      decision: input.decision ?? false,
      latestResult: input.latestResult ?? null,
      recurrence: input.recurrence ?? "NONE",
      origin: input.origin ?? "SYSTEM",
      events: { create: { actorRef: "SYSTEM", action: "CREATED", toDue: input.dueAt } },
    },
  });
}

/** Completing a task is an event, never a delete. */
export async function completeTask(tx: Tx, taskId: string, actorRef: string, result?: string) {
  const task = await tx.task.update({
    where: { id: taskId },
    data: {
      status: "COMPLETED" as TaskStatus,
      completedAt: new Date(),
      latestResult: result ?? "Marked Done",
    },
  });
  await tx.taskEvent.create({
    data: { taskId, actorRef, action: "COMPLETED", detail: result },
  });
  // A repeating manual task raises its next one as it closes.
  if (task.origin === "MANUAL" && task.recurrence !== "NONE") {
    await ensureTask(tx, {
      recordKind: task.recordKind,
      recordId: task.recordId,
      recordName: task.recordName,
      purpose: task.purpose,
      title: task.title,
      assigneeRole: task.assigneeRole,
      assigneeStaffId: task.assigneeStaffId,
      dueAt: nextDue(task.dueAt, task.recurrence, new Date()),
      urgent: task.urgent,
      recurrence: task.recurrence,
      origin: "MANUAL",
    });
  }
  return task;
}


/** Revise keeps the task Pending and records the new date, result and remark. */
export async function reviseTask(
  tx: Tx,
  taskId: string,
  actorRef: string,
  dueAt: Date,
  result: string,
  remark?: string
) {
  const before = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
  const task = await tx.task.update({
    where: { id: taskId },
    data: {
      dueAt,
      status: "PENDING",
      revisions: before.revisions + 1,
      latestResult: remark ? `${result} — ${remark}` : result,
    },
  });
  await tx.taskEvent.create({
    data: {
      taskId,
      actorRef,
      action: "REVISED",
      detail: remark ? `${result} — ${remark}` : result,
      fromDue: before.dueAt,
      toDue: dueAt,
    },
  });
  return task;
}

/**
 * Closes a Pending task when the underlying process closes — used by Hold
 * expiry, Enquiry close and the schedulers. Idempotent.
 */
export async function closeTasksFor(
  tx: Tx,
  recordKind: string,
  recordId: string,
  actorRef: string,
  reason: string,
  purpose?: string
) {
  const tasks = await tx.task.findMany({
    where: { recordKind, recordId, status: "PENDING", ...(purpose ? { purpose } : {}) },
  });
  for (const task of tasks) await completeTask(tx, task.id, actorRef, reason);
  return tasks.length;
}

export function listTasks() {
  return db.task.findMany({ orderBy: { dueAt: "asc" } });
}

/* ------------------------------------------------------------ subjects */

/**
 * Resolves what each task is actually about — DESIGN §6.2.
 *
 * The Dashboard prints a Project, a Plot, a Member or Customer ID and a name in
 * columns of their own, and a task stores none of that: it stores a record kind,
 * an internal id and one line of display text somebody composed when they raised
 * it. So the records are read back here, one query per kind present, and the
 * parts are handed over separately.
 *
 * A task whose record cannot be resolved — a manual task typed against free
 * text, an unlinked one — simply gets no subject, and the row falls back to the
 * stored line. Nothing is invented to fill a column.
 */
export async function taskSubjects(
  rows: readonly { id: string; recordKind: string; recordId: string }[]
): Promise<Map<string, TaskSubject>> {
  const idsFor = (...kinds: string[]) => [
    ...new Set(rows.filter((r) => kinds.includes(r.recordKind)).map((r) => r.recordId)),
  ];

  const bookingIds = idsFor("Booking", "Booking Request");
  const enquiryIds = idsFor("Enquiry");
  const memberIds = idsFor("Member", "MemberProfile");
  const customerIds = idsFor("Customer");
  const plotIds = idsFor("Plot");
  const projectIds = idsFor("Project");
  const acquisitionIds = idsFor("Acquisition");
  const commissionIds = idsFor("Commission");
  const redemptionIds = idsFor("Token Redemption");
  const tripRewardIds = idsFor("Trip Reward");
  const tripBucketIds = idsFor("Trip Bucket");
  const personIds = idsFor("Person");
  const reviewIds = idsFor("Circumvention Review");

  /** A Person carries at most one of each id; the task is about the Person. */
  const party = (person: {
    id: string;
    fullName: string;
    memberProfile: { memberId: string } | null;
    customerProfile: { customerId: string } | null;
  } | null) => !person ? { partyRef: null, partyName: null, partyPersonId: null } : ({
    partyRef: person.memberProfile?.memberId ?? person.customerProfile?.customerId ?? null,
    partyName: person.fullName,
    // An id on the row, so the Member or Customer ID printed in it opens the
    // person it belongs to rather than being a reference nobody can follow.
    partyPersonId: person.id,
  });
  const personSelect = {
    id: true,
    fullName: true,
    memberProfile: { select: { memberId: true } },
    customerProfile: { select: { customerId: true } },
  } as const;

  const [bookings, enquiries, members, customers, plots, projects, acquisitions, commissions, redemptions, tripOwners, persons, reviews] =
    await Promise.all([
      bookingIds.length
        ? db.booking.findMany({
            where: { id: { in: bookingIds } },
            select: {
              id: true,
              bookingNumber: true,
              project: { select: { name: true, projectCode: true } },
              plot: { select: { id: true, plotNumber: true, plotType: true } },
              primaryPerson: { select: personSelect },
            },
          })
        : [],
      enquiryIds.length
        ? db.enquiry.findMany({
            where: { id: { in: enquiryIds } },
            select: {
              id: true,
              project: { select: { name: true, projectCode: true } },
              plot: { select: { id: true, plotNumber: true, plotType: true } },
              person: { select: personSelect },
            },
          })
        : [],
      memberIds.length
        ? db.memberProfile.findMany({
            where: { id: { in: memberIds } },
            select: { id: true, memberId: true, person: { select: { id: true, fullName: true } } },
          })
        : [],
      customerIds.length
        ? db.customerProfile.findMany({
            where: { id: { in: customerIds } },
            select: { id: true, customerId: true, person: { select: { id: true, fullName: true } } },
          })
        : [],
      plotIds.length
        ? db.plot.findMany({
            where: { id: { in: plotIds } },
            select: { id: true, plotNumber: true, plotType: true, project: { select: { name: true, projectCode: true } } },
          })
        : [],
      projectIds.length
        ? db.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true, projectCode: true } })
        : [],
      acquisitionIds.length
        ? db.acquisition.findMany({
            where: { id: { in: acquisitionIds } },
            select: {
              id: true,
              propertyName: true,
              propertyNumber: true,
              plot: { select: { id: true, plotNumber: true, plotType: true, project: { select: { name: true, projectCode: true } } } },
              sellerPerson: { select: personSelect },
            },
          })
        : [],
      commissionIds.length
        ? db.commissionRecord.findMany({
            where: { id: { in: commissionIds } },
            select: {
              id: true,
              booking: {
                select: {
                  id: true,
                  bookingNumber: true,
                  project: { select: { name: true, projectCode: true } },
                  plot: { select: { id: true, plotNumber: true, plotType: true } },
                },
              },
              acquisition: {
                select: {
                  id: true,
                  propertyName: true,
                  propertyNumber: true,
                  plot: { select: { id: true, plotNumber: true, plotType: true, project: { select: { name: true, projectCode: true } } } },
                },
              },
              beneficiaryPerson: { select: personSelect },
            },
          })
        : [],
      // docss/11 — a token redemption's work is about the Member who spends.
      redemptionIds.length
        ? db.tokenRedemption.findMany({
            where: { id: { in: redemptionIds } },
            select: { id: true, tokens: true, memberProfile: { select: { person: { select: personSelect } } } },
          })
        : [],
      // SSOT §65 — Trip work is about the Member who owns the reward or bucket.
      tripRewardIds.length + tripBucketIds.length
        ? db.tripBucket.findMany({
            where: { OR: [{ id: { in: tripBucketIds } }, { reward: { id: { in: tripRewardIds } } }] },
            select: {
              id: true,
              programmeCode: true,
              reward: { select: { id: true } },
              memberProfile: { select: { person: { select: personSelect } } },
            },
          })
        : [],
      // The joint bank account task hangs off the Person.
      personIds.length ? db.person.findMany({ where: { id: { in: personIds } }, select: personSelect }) : [],
      // CP §55 — a Recovery Review is about the person whose benefit it holds,
      // and is decided on that person's own page.
      reviewIds.length
        ? db.circumventionReview.findMany({
            where: { id: { in: reviewIds } },
            select: { id: true, recovery: { select: { recoveryNo: true } }, subjectPerson: { select: personSelect } },
          })
        : [],
    ]);

  const subjects = new Map<string, TaskSubject>();
  const add = (recordId: string, subject: TaskSubject) => subjects.set(recordId, subject);

  for (const b of bookings) {
    add(b.id, {
      project: projectLabel(b.project),
      plot: b.plot.plotNumber,
      plotType: b.plot.plotType,
      plotId: b.plot.id,
      // REQ, ENQ and ACQ numbers are off the screens (ID Guide §5): the record
      // reads as what it is, and the Plot and Name columns say which one.
      reference: b.bookingNumber ?? "Booking Request",
      ...party(b.primaryPerson),
    });
  }
  for (const e of enquiries) {
    add(e.id, {
      project: projectLabel(e.project),
      plot: e.plot?.plotNumber ?? null,
      plotType: e.plot?.plotType ?? null,
      plotId: e.plot?.id ?? null,
      reference: "Enquiry",
      ...party(e.person),
    });
  }
  for (const m of members) {
    add(m.id, {
      project: null,
      plot: null,
      plotId: null,
      reference: m.memberId,
      partyRef: m.memberId,
      partyName: m.person.fullName,
      partyPersonId: m.person.id,
    });
  }
  for (const c of customers) {
    add(c.id, {
      project: null,
      plot: null,
      plotId: null,
      reference: c.customerId,
      partyRef: c.customerId,
      partyName: c.person.fullName,
      partyPersonId: c.person.id,
    });
  }
  for (const p of plots) {
    add(p.id, {
      project: projectLabel(p.project),
      plot: p.plotNumber,
      plotType: p.plotType,
      plotId: p.id,
      reference: null,
      partyRef: null,
      partyName: null,
      partyPersonId: null,
    });
  }
  for (const p of projects) {
    // Reads as what it is: the Project column under the Plot already names it.
    add(p.id, { project: projectLabel(p), plot: null, plotId: null, reference: "Project", partyRef: null, partyName: null, partyPersonId: null });
  }
  for (const a of acquisitions) {
    // A Purchase for Resale has no Plot until approval, and carries the
    // external property's own name and number instead (prd-complete §17.4).
    add(a.id, {
      project: a.plot ? projectLabel(a.plot.project) : a.propertyName,
      plot: a.plot?.plotNumber ?? a.propertyNumber,
      plotType: a.plot?.plotType ?? null,
      plotId: a.plot?.id ?? null,
      reference: "Buyback / Resale",
      ...party(a.sellerPerson),
    });
  }
  for (const r of commissions) {
    // A Buying Commission has no Booking: it sits on its Buyback / Resale deal.
    const deal = r.acquisition;
    add(r.id, {
      project: r.booking
        ? projectLabel(r.booking.project)
        : deal?.plot
          ? projectLabel(deal.plot.project)
          : (deal?.propertyName ?? null),
      plot: r.booking?.plot.plotNumber ?? deal?.plot?.plotNumber ?? deal?.propertyNumber ?? null,
      plotType: r.booking?.plot.plotType ?? deal?.plot?.plotType ?? null,
      plotId: r.booking?.plot.id ?? deal?.plot?.id ?? null,
      reference: r.booking ? (r.booking.bookingNumber ?? "Booking Request") : deal ? "Buyback / Resale" : null,
      // A Commission review happens on the Booking (or the deal), so the row
      // needs that record's id, not only its number.
      bookingId: r.booking?.id ?? null,
      acquisitionId: deal?.id ?? null,
      ...party(r.beneficiaryPerson),
    });
  }

  for (const b of tripOwners) {
    const subject = { project: null, plot: null, plotId: null, reference: b.programmeCode, ...party(b.memberProfile.person) };
    add(b.id, subject);
    if (b.reward) add(b.reward.id, subject);
  }
  for (const p of persons) {
    add(p.id, { project: null, plot: null, plotId: null, reference: null, ...party(p) });
  }
  for (const r of redemptions) {
    add(r.id, { project: null, plot: null, plotId: null, reference: `${r.tokens} points`, ...party(r.memberProfile.person) });
  }
  for (const r of reviews) {
    add(r.id, { project: null, plot: null, plotId: null, reference: r.recovery.recoveryNo, ...party(r.subjectPerson) });
  }

  return subjects;
}
