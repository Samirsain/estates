// Corrects PLC snapshots frozen as a Corner Plot that were never a corner.
//
// Until 1 Dec 2026 two adjacent open sides were charged the Corner Plot band
// whatever was on them, so a Road with a Park (or Facility, Parking…) beside it
// froze as a corner. A corner is two roads meeting (owner, 1 Dec 2026).
//
// Goes through correctPlcSnapshot, the one sanctioned way to change a frozen
// PLC (PLC spec §11): a new snapshot, the old one kept superseded for History,
// every Hold, Booking and Change Plot repointed, an audit row with before and
// after. Payments are percentages of the price and are not touched.
//
// Only snapshots whose open sides at freeze match the Plot's open sides now are
// corrected, so a boundary edited since does not ride in on this fix; those
// are listed for a hand correction instead.
//
// Dry run by default; --apply writes. Idempotent: a corrected snapshot is no
// longer a Corner Plot, so a second run finds nothing.
//
// Run: node --env-file=<env> --import ./prisma/alias-loader.mjs prisma/repair-corner-plc.ts [--apply]

import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { buildPlcSnapshot } from "@/lib/domain/inventory";
import { plcRules } from "@/lib/services/plc-service";
import { correctPlcSnapshot } from "@/lib/services/project-service";

const db = new PrismaClient();
const APPLY = process.argv.includes("--apply");
const ACTOR = "SYSTEM:CORNER_PLC_REPAIR";
const REASON = "Corner Plot charged on sides that were not two roads meeting (corner rule fix, 1 Dec 2026).";

type Component = { category: string; label: string; percent: string; evidence: string };

/** "North, East open" → {"North","East"}: order-free, since boundary order is not stored. */
const sidesOf = (evidence: string | undefined) =>
  new Set((evidence ?? "").replace(/ open$/, "").split(", ").filter(Boolean));
const sameSides = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((s) => b.has(s));

async function main() {
  console.log(`${APPLY ? "APPLY" : "DRY RUN"} on ${new URL(process.env.DATABASE_URL!).pathname.slice(1)}\n`);

  const current = await db.plcSnapshot.findMany({
    where: { isCurrent: true },
    include: {
      ruleVersion: { include: { components: true } },
      plot: { include: { boundaries: true, project: { select: { projectCode: true } } } },
      holds: { select: { status: true } },
      bookings: {
        select: { requestNo: true, bookingNumber: true, status: true, paymentReceivedPercent: true },
      },
    },
  });

  let fixed = 0;
  let skipped = 0;
  for (const snap of current) {
    const frozen = (snap.components as Component[]).find((c) => c.category === "OPEN_SIDES");
    if (!frozen?.label.startsWith("Corner Plot")) continue;

    const rebuilt = buildPlcSnapshot(snap.plot.boundaries, plcRules(snap.ruleVersion.components));
    const now = rebuilt.components.find((c) => c.category === "OPEN_SIDES");
    if (now?.label.startsWith("Corner Plot")) continue; // two roads meeting — a real corner

    const name = `${snap.plot.project.projectCode} plot ${snap.plot.plotNumber}`;
    const usedBy =
      [
        ...snap.bookings.map(
          (b) => `${b.bookingNumber ?? b.requestNo} ${b.status} paid ${b.paymentReceivedPercent.toFixed(2)}%`
        ),
        ...snap.holds.map((h) => `Hold ${h.status}`),
      ].join("; ") || "no Hold or Booking";

    if (!sameSides(sidesOf(frozen.evidence), sidesOf(now?.evidence))) {
      skipped++;
      console.log(`SKIP ${name}: open sides changed since freeze (${frozen.evidence} → ${now?.evidence ?? "none"}) — correct by hand. [${usedBy}]`);
      continue;
    }

    fixed++;
    console.log(
      `${name}: ${snap.totalPercent.toFixed(2)}% → ${rebuilt.totalPercent.toFixed(2)}%  ` +
        `(${frozen.label} → ${now?.label ?? "none"}; ${frozen.evidence}) [${usedBy}]`
    );
    if (APPLY) {
      await correctPlcSnapshot({
        idempotencyKey: `corner-plc-repair:${snap.id}:${randomUUID()}`,
        actorRef: ACTOR,
        actorRole: "MD",
        snapshotId: snap.id,
        reason: REASON,
      });
    }
  }

  console.log(
    `\n${fixed} ${APPLY ? "corrected" : "to correct"}, ${skipped} skipped.` +
      (APPLY || fixed === 0 ? "" : " Run again with --apply to write.")
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
