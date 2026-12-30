// Delete Member through the real command, against the LOCAL trial database.
// Every record is tagged ZZ-MDEL and purged again. Run: npm run member-delete:check
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { assertCheckDatabase } from "./check-guard.ts";
import { purgeCheckData } from "./check-cleanup.ts";
import { activateMember, deleteMember } from "@/lib/services/network-service";
import { ensureTask } from "@/lib/services/task-service";

assertCheckDatabase();

const db = new PrismaClient();
const TAG = "ZZ-MDEL";
const key = () => crypto.randomUUID();
const md = { actorRef: `${TAG}-MD`, actorRole: "MD" };
let seq = 0;

async function join(name: string, invitedByMemberId: string | null = null) {
  const person = await db.person.create({
    data: { fullName: `${TAG} ${name}`, primaryMobile: `95${String(10_000_000 + ++seq).slice(-8)}` },
  });
  await activateMember({ idempotencyKey: key(), ...md, personId: person.id, invitedByMemberId });
  return db.memberProfile.findUniqueOrThrow({ where: { personId: person.id } });
}
const remove = (memberProfileId: string, over: object = {}) =>
  deleteMember({ idempotencyKey: key(), ...md, memberProfileId, reason: "Member added by mistake", ...over });
const clean = async () => {
  await db.auditEvent.deleteMany({ where: { actorRef: md.actorRef } });
  await purgeCheckData(db, TAG);
};

async function main() {
  await clean();

  const inviter = await join("INVITER");
  const last = await join("LAST", inviter.id);

  // Refused: no reason, not MD, someone they invited.
  await assert.rejects(remove(last.id, { reason: " " }), /compulsory reason/);
  await assert.rejects(remove(last.id, { actorRole: "CRM" }), /tick/);
  await assert.rejects(remove(inviter.id), /1 invited Member on record/);

  // The Person goes with their bank details, and a repeating task stops for good.
  await db.bankDetail.create({
    data: { personId: last.personId, accountHolder: TAG, bankName: "B", accountCipher: "x", accountLastFour: "0000", ifsc: "X", enteredByRef: md.actorRef },
  });
  await db.$transaction((tx) =>
    ensureTask(tx, {
      recordKind: "Member", recordId: last.id, recordName: `${TAG} LAST`, purpose: "MANUAL", title: "Call",
      assigneeRole: "CRM", dueAt: new Date(), recurrence: "DAILY", origin: "MANUAL",
    })
  );
  const once = key();
  assert.equal((await remove(last.id, { idempotencyKey: once })).memberId, last.memberId);
  assert.equal((await remove(last.id, { idempotencyKey: once })).memberId, last.memberId, "a double click replays");
  await assert.rejects(remove(last.id), /already been deleted/);
  assert.equal(await db.memberProfile.count({ where: { id: last.id } }), 0);
  assert.equal(await db.person.count({ where: { id: last.personId } }), 0);
  assert.equal(await db.bankDetail.count({ where: { personId: last.personId } }), 0);
  const tasks = await db.task.findMany({ where: { recordId: last.id } });
  assert.deepEqual(tasks.map((t) => t.status), ["COMPLETED"], "closed, and no next one raised");
  const audit = await db.auditEvent.findFirstOrThrow({ where: { entityId: last.id, action: "MEMBER_DELETED" } });
  assert.equal((audit.beforeMasked as { memberId: string }).memberId, last.memberId);

  // The deleted number was the highest; the next Member still gets a new one.
  const next = await join("NEXT");
  assert.notEqual(next.memberId, last.memberId, "a Member ID is never reused");

  // Also a Customer: only the membership goes.
  await db.customerProfile.create({ data: { personId: next.personId, customerId: `${TAG}-CU` } });
  await remove(next.id);
  assert.equal(await db.memberProfile.count({ where: { id: next.id } }), 0);
  assert.equal(await db.customerProfile.count({ where: { personId: next.personId } }), 1, "the Customer stays");

  // The invited Member is gone, so the inviter may go now.
  await remove(inviter.id);
  console.log("member-delete (database): ok");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await clean();
    await db.$disconnect();
  });
