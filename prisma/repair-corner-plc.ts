// Corrects PLC snapshots frozen under the open-sides rule as it was before
// 1 Dec 2026 (owner):
//   - two adjacent open sides were charged the Corner Plot band whatever was on
//     them; a corner is two roads meeting;
//   - a Park or Playground counted as an open side, so Road + Park froze as Two
//     side open on top of Park facing; a green side is faced, not open.
//
// Goes through correctPlcSnapshot, the one sanctioned way to change a frozen
// PLC (PLC spec §11): a new snapshot, the old one kept superseded for History,
// every Hold, Booking and Change Plot repointed, an audit row with before and
// after. Payments are percentages of the price and are not touched.
//
// Only snapshots whose open sides at freeze match the Plot's sides now (read
// with the old rule) are corrected, so a boundary edited since does not ride in
// on this fix; those are listed for a hand correction instead.
//
// Also lists unfrozen Plots whose live PLC changes with the rule — nothing to
// write for those, the price follows the boundaries on its own.
//
// Dry run by default; --apply writes. Idempotent: a corrected snapshot already
// reads the new rule, so a second run finds nothing.
//
// Run: node --env-file=<env> --import ./prisma/alias-loader.mjs prisma/repair-corner-plc.ts [--apply]

import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { buildPlcSnapshot, isOpenSide, type BoundaryKind } from "@/lib/domain/inventory";
import { plcRules } from "@/lib/services/plc-service";
import { correctPlcSnapshot } from "@/lib/services/project-service";

const db = new PrismaClient();
const APPLY = process.argv.includes("--apply");
const ACTOR = "SYSTEM:CORNER_PLC_REPAIR";
const REASON =
  "Open sides re-read under the 1 Dec 2026 rule: a corner is two roads meeting, and a park or playground is faced, not open.";

/** The open-side rule before 1 Dec 2026: a park or playground opened its side too. */
const wasOpen = (kind: BoundaryKind) => isOpenSide(kind) || kind === "PARK" || kind === "PLAYGROUND";
const title = (side: string) => side.charAt(0) + side.slice(1).toLowerCase();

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
    // The rule only takes charges away, so a snapshot with no open-sides line
    // cannot be wrong under it.
    const frozen = (snap.components as Component[]).find((c) => c.category === "OPEN_SIDES");
    if (!frozen) continue;

    const rebuilt = buildPlcSnapshot(snap.plot.boundaries, plcRules(snap.ruleVersion.components));
    const now = rebuilt.components.find((c) => c.category === "OPEN_SIDES");
    if (now?.label === frozen.label) continue; // the new rule charges it the same

    const name = `${snap.plot.project.projectCode} plot ${snap.plot.plotNumber}`;
    const usedBy =
      [
        ...snap.bookings.map(
          (b) => `${b.bookingNumber ?? b.requestNo} ${b.status} paid ${b.paymentReceivedPercent.toFixed(2)}%`
        ),
        ...snap.holds.map((h) => `Hold ${h.status}`),
      ].join("; ") || "no Hold or Booking";

    const thenOpen = new Set(snap.plot.boundaries.filter((b) => wasOpen(b.kind)).map((b) => title(b.side)));
    if (!sameSides(sidesOf(frozen.evidence), thenOpen)) {
      skipped++;
      console.log(`SKIP ${name}: sides changed since freeze (${frozen.evidence} → ${[...thenOpen].join(", ")} open) — correct by hand. [${usedBy}]`);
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

  // Unfrozen Plots read their PLC live, so the rule already applies to them;
  // listed so the price change is not a surprise. Old rule = green sides open.
  const live = await db.plot.findMany({
    where: { status: { in: ["AVAILABLE", "NOT_AVAILABLE"] } },
    include: {
      boundaries: true,
      project: {
        select: {
          projectCode: true,
          plcRuleVersions: { where: { status: "PUBLISHED" }, include: { components: true }, take: 1 },
        },
      },
    },
  });
  const changed: string[] = [];
  for (const plot of live) {
    const version = plot.project.plcRuleVersions[0];
    if (!version || !plot.boundaries.some((b) => b.kind === "PARK" || b.kind === "PLAYGROUND")) continue;
    const rules = plcRules(version.components);
    const now = buildPlcSnapshot(plot.boundaries, rules);
    // The old reading: a green side opened its side like Parking, and was
    // still charged as the green area — which neither rule changes.
    const asOpen = plot.boundaries.map((b) => (isOpenSide(b.kind) ? b : wasOpen(b.kind) ? { ...b, kind: "PARKING" as const } : b));
    const greenPercent = now.components.find((c) => c.category === "PARK_FACING")?.percent ?? "0";
    const was = buildPlcSnapshot(asOpen, rules).totalPercent.add(greenPercent);
    if (!was.equals(now.totalPercent)) {
      changed.push(`${plot.project.projectCode} ${plot.plotNumber}: ${was.toFixed(2)}% → ${now.totalPercent.toFixed(2)}%`);
    }
  }
  console.log(`\nLive (not frozen) Plots whose PLC changes: ${changed.length}${changed.length ? "\n  " + changed.join("\n  ") : ""}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
