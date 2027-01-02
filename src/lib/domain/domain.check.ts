// Phase 2 to 6 domain checks — delivery-phases.md Phase 2-6 "Tests".
// Run: node src/lib/domain/domain.check.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchPeople, personLabel } from "./person-search.ts";
import { cityLabel, citiesToCsv, cleanCity, pickCityState, readCityCsv, suggestCityCode } from "./city.ts";
import { projectSlug, projectSlugs, publicPlotStatus } from "./public-portal.ts";
import { capPercent, capShare, fillShares, percentRoom, percentSum, shareRoom, shareSum, splitEqually } from "./shares.ts";
import {
  addDays,
  fillForward,
  removeRow,
  scheduleTotal as typedTotal,
} from "./schedule-edit.ts";
import {
  buildQuote,
  calculateRate,
  formatRupees,
  parsePercent,
  rupeesInWords,
} from "./rate-calculator.ts";
import {
  canReopenDelivered,
  maskExportRow,
  readyForCompletion,
  validateCompletion,
  validateFinalBuyers,
  validateMergeRequest,
} from "./completion.ts";
import {
  buildPlcSnapshot,
  calculateAreas,
  canAllocate,
  displayStatus,
  shortSides,
  greenAreaLabel,
  normaliseLink,
  releaseOnActivation,
  derivedFacing,
  plcComponentLabel,
  plcComponentLabels,
  plcDisplayComponents,
  plotReturnState,
  restrictionBlocksSale,
  validatePlcComponents,
  type PlcComponentRule,
  locationChargeLabel,
  isOpenSide,
  canEditPlotDetails,
  canSetRestriction,
  sidesSize,
} from "./inventory.ts";
import {
  DEFAULT_CALENDAR,
  HOLD_HOURS,
  decideExtension,
  extensionRequiresMd,
  holdExpiry,
  holdRequestExpiry,
  isValidExtensionHours,
  isWorkingDay,
} from "./holds.ts";
import * as holdsRules from "./holds.ts";
import { parseTerms } from "../terms.ts";
import { isValidAadhaarFormat, isValidPanFormat } from "../security/identity.ts";
import {
  AADHAAR_INPUT,
  ACCOUNT_NUMBER_INPUT,
  IFSC_INPUT,
  MOBILE_INPUT,
  PAN_INPUT,
} from "../../components/ui/field-formats.ts";
import {
  SQ_FT_PER_SQ_M,
  SQ_M_PER_HECTARE,
  SQ_M_PER_SQ_FT,
  isValidEmail,
  isValidMobile,
  isValidStatusStage,
  mapPinError,
  metricViews,
  normaliseJamabandi,
  normaliseMobile,
  normaliseOwners,
  ownerError,
  parseAmount,
  planReopen,
  planStageChange,
  rateError,
  toSquareMetres,
  validateReceivedFrom,
} from "./land-inquiry.ts";
import {
  duplicateKey,
  enquiryStatusAfterBookingCancelled,
  validateSource,
} from "./enquiry.ts";
import {
  FROZEN_REVIEW_FIELDS,
  allocatePayment,
  assertProcessFree,
  canTransition,
  canonicalSnapshot,
  freezeHold,
  holdsAllocation,
  instalmentStatus,
  isPaymentComplete,
  normaliseReference,
  notFutureDated,
  progressAfter,
  restoreHold,
  scheduleTotal,
  snapshotChanged,
  validateBookingDate,
  validateRejectReason,
  validateSchedule,
  validateScheduleRevision,
  validateShares,
  paidInstalment,
  carryReceived,
  type Check,
} from "./booking.ts";
import { percentInputError } from "./booking.ts";
assert.equal(percentInputError("33.3333"), null);
assert.equal(percentInputError(" 25 "), null);
for (const bad of ["abc", "1e2", "33.33335", "-5", ""]) assert.ok(percentInputError(bad), bad);
import {
  payoutStep,
  recoveryStep,
  BUYBACK_MIN_SOURCE_PAYMENT,
  afterAffectingChange,
  anniversaryDay,
  buybackAccelerates,
  buybackMilestoneMet,
  canMarkPaid,
  classifyApprovedBooking,
  countsAsUnpaid,
  experienceSince,
  generateCommission,
  isLeapYear,
  needsLoyaltyException,
  needsPaymentTask,
  previewInput,
  rateLabel,
  resolveEligibility,
  totalOf,
  validateCommissionTerms,
  type CommissionInput,
  type CommissionOutcome,
  type CommissionTermsInput,
  type FrozenTerms,
  type PersonFacts,
  commissionRateLabel,
  samePercent,
} from "./commission.ts";
import {
  BUYING_CAP_PERCENT,
  DEAL_CANCELLED_MESSAGE,
  MIN_PAYMENT_GIVEN_FOR_APPROVAL,
  PAYMENT_PENDING_MESSAGE,
  acquisitionDuplicateKey,
  buyingCommissionMilestoneReached,
  canApproveAcquisition,
  cancelAcquisition,
  likelyDuplicateReasons,
  plotStateAfterAcquisitionApproval,
  plotStateAfterAcquisitionCancelled,
  plotStateAfterChangePlot,
  resolvePaymentGivenCorrection,
  validateBuyingCommission,
  validateChangePlot,
} from "./acquisition.ts";
import { istDay, formatIst, formatIstDateTime, parseDimension } from "../tasks.ts";
import { primaryRoadSide, sketchEdges } from "./plot-sketch.ts";
import { allocate, CREDIT_REASON, creditStatus, validateTripSettings, type AllocatableCredit } from "./trip.ts";
import { MAX_TOKENS, allocate as allocateTokens, tokenFigures, validateBusinessDay, validateTokenQuantity } from "./tokens.ts";
import { createsInviteCycle } from "./network.ts";
import { cleanDealsIn, cleanExperience, dealsInLabel, cleanMemberBusiness, experienceLabel, socialUrl } from "./member-business.ts";

/** Reads the reason off a failed Check so the assertions stay one-liners. */
const asReason = (check: Check) => (check.ok ? "" : check.reason);

/* ------------------------------------------------------------------ area */

const regular = calculateAreas({ kind: "REGULAR", widthFt: "30", lengthFt: "45" });
// PRD §23.1 — Plot area is exact to four decimal places.
assert.equal(regular.areaSqFt.toFixed(4), "1350.0000");
assert.equal(regular.areaSqYd.toFixed(4), "150.0000");
assert.equal(regular.areaSqM.toFixed(4), "125.4191");

// Deterministic: the same input always produces the same string.
assert.equal(
  calculateAreas({ kind: "REGULAR", widthFt: "30", lengthFt: "45" }).areaSqM.toFixed(4),
  regular.areaSqM.toFixed(4)
);
// Exact decimal, not binary float: 0.1 + 0.2 style drift must not appear.
assert.equal(calculateAreas({ kind: "REGULAR", widthFt: "0.1", lengthFt: "0.2" }).areaSqFt.toFixed(4), "0.0200");

assert.throws(() => calculateAreas({ kind: "REGULAR", widthFt: "0", lengthFt: "45" }));
assert.throws(
  () => calculateAreas({ kind: "EXACT", exactAreaSqFt: "1200", reason: "  " }),
  /compulsory reason/,
  "an irregular Plot override needs a reason"
);
assert.equal(
  calculateAreas({ kind: "EXACT", exactAreaSqFt: "1234.5678", reason: "Irregular corner" }).areaSqFt.toFixed(4),
  "1234.5678"
);

/* ------------------------------------------------------------------- PLC */

const rules: PlcComponentRule[] = [
  { category: "ROAD_WIDTH", threshold: "60", percent: "5" },
  { category: "ROAD_WIDTH", threshold: "40", percent: "3" },
  { category: "ROAD_WIDTH", threshold: "30", percent: "2" },
  { category: "OPEN_SIDES", threshold: "4", percent: "6" },
  { category: "OPEN_SIDES", threshold: "3", percent: "4" },
  { category: "OPEN_SIDES", threshold: "2", percent: "2" },
  { category: "PARK_FACING", threshold: null, percent: "2" },
  { category: "PLAYGROUND_FACING", threshold: null, percent: "1.5" },
];

// A width lands in the band it reaches, not the one it matches exactly.
const banded = buildPlcSnapshot([{ side: "NORTH", kind: "ROAD", roadWidthFt: "45" }], rules);
assert.equal(banded.components[0].label, "Road 40 ft");
assert.equal(banded.totalPercent.toFixed(4), "3.0000");

// Two Road sides are still one Road charge (PRD §16.3), and the widest decides
// the band — 3% for the road, plus 2% for being open on two sides, never 6%.
const twoRoads = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "ROAD", roadWidthFt: "40" },
    { side: "EAST", kind: "ROAD", roadWidthFt: "30" },
  ],
  rules
);
assert.equal(twoRoads.components.filter((c) => c.category === "ROAD_WIDTH").length, 1);
assert.equal(twoRoads.totalPercent.toFixed(4), "5.0000");

// Three open sides charge Three side open alone; Two side open never rides along.
const threeOpen = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "ROAD", roadWidthFt: "40" },
    { side: "EAST", kind: "ROAD", roadWidthFt: "30" },
    { side: "SOUTH", kind: "PARK" },
    { side: "WEST", kind: "FACILITIES" },
  ],
  rules
);
const openSides = threeOpen.components.filter((c) => c.category === "OPEN_SIDES");
assert.equal(openSides.length, 1);
assert.equal(openSides[0].label, "Three side open");
// Road 40-59 = 3, Three side open = 4, Park facing = 2. The park is faced, so
// the three open sides are the two roads and the facility.
assert.equal(threeOpen.totalPercent.toFixed(4), "9.0000");

// The snapshot names the sides that qualified (PLC spec §7.1).
assert.match(openSides[0].evidence, /North, East, West open/);
assert.match(threeOpen.components.find((c) => c.category === "PARK_FACING")!.evidence, /South facing/);

// Park and playground are one combined green-area category, charged once.
const both = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "PARK" },
    { side: "SOUTH", kind: "PLAYGROUND" },
  ],
  rules
);
// The green area once, at 2 — not 2 + 1.5 — and no open-sides charge: a park
// or playground is faced, not open (owner, 1 Dec 2026).
assert.equal(both.totalPercent.toFixed(4), "2.0000");

// A Project may configure the green area under either category name. Charging
// it depended on the category the rule happened to carry, so a version that
// named only Playground facing charged nothing at all — silently.
const playgroundOnly = buildPlcSnapshot(
  [{ side: "NORTH", kind: "PLAYGROUND" }],
  [{ category: "PLAYGROUND_FACING", threshold: null, percent: "1.5" }]
);
assert.equal(playgroundOnly.totalPercent.toFixed(4), "1.5000");
assert.equal(playgroundOnly.components.length, 1);

// Charged once means the dearer of the two, not whichever the array listed
// first: the order of a configured version must not decide the price.
const greenReversed = buildPlcSnapshot(
  [{ side: "NORTH", kind: "PARK" }],
  [
    { category: "PLAYGROUND_FACING", threshold: null, percent: "1.5" },
    { category: "PARK_FACING", threshold: null, percent: "2" },
  ]
);
assert.equal(greenReversed.totalPercent.toFixed(4), "2.0000");

// An open side is one nothing is built against — a facility leaves it open, and
// Other Land, being land the way a Plot is land, closes it.
const withFacility = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "ROAD", roadWidthFt: "30" },
    { side: "EAST", kind: "PLOT" },
    { side: "SOUTH", kind: "PLOT" },
    { side: "WEST", kind: "FACILITIES" },
  ],
  rules
);
// Road 30-39 = 2, and Road + Facilities = two open sides = 2.
assert.equal(withFacility.totalPercent.toFixed(4), "4.0000");

// Parking (owner, 23 Nov 2026) opens its side like a facility, and is no park.
const withParking = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "ROAD", roadWidthFt: "30" },
    { side: "EAST", kind: "PLOT" },
    { side: "SOUTH", kind: "PLOT" },
    { side: "WEST", kind: "PARKING" },
  ],
  rules
);
assert.equal(withParking.totalPercent.toFixed(4), "4.0000");
assert.ok(!withParking.components.some((c) => c.category === "PARK_FACING"), "Parking is not a green area");

// Path (owner, 1 Dec 2026) opens its side like Parking. It is no Road: no width
// band, no green area, and a Road beside it is not a corner.
const pathSides = [
  { side: "NORTH", kind: "ROAD", roadWidthFt: "30" },
  { side: "EAST", kind: "PATH" },
  { side: "SOUTH", kind: "PLOT" },
  { side: "WEST", kind: "PLOT" },
] as const;
const withPath = buildPlcSnapshot(pathSides, rules);
// Road 30 = 2, Two side open = 2.
assert.equal(withPath.totalPercent.toFixed(4), "4.0000");
assert.deepEqual(locationChargeLabel(pathSides), ["NORTH-EAST TWO SIDE OPEN"]);
assert.doesNotMatch(derivedFacing(pathSides), /Corner/);
assert.match(
  withFacility.components.find((c) => c.category === "OPEN_SIDES")!.evidence,
  /North, West open/
);

const withOther = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "ROAD", roadWidthFt: "30" },
    { side: "EAST", kind: "PLOT" },
    { side: "SOUTH", kind: "PLOT" },
    { side: "WEST", kind: "OTHER" },
  ],
  rules
);
// One open side reaches no band, so the Road is the whole charge.
assert.equal(withOther.totalPercent.toFixed(4), "2.0000");
assert.equal(
  withOther.components.find((c) => c.category === "OPEN_SIDES"),
  undefined,
  "Other Land closes its side, so the Road is alone and no band is reached"
);

// A Plot is a Plot whatever its type: Commercial and Informal Sector close a
// side just as a Residential one does, while a facility or utility does not.
const mixedNeighbours = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "ROAD", roadWidthFt: "40" },
    { side: "EAST", kind: "COMMERCIAL" },
    { side: "SOUTH", kind: "PUBLIC_UTILITY" },
    { side: "WEST", kind: "PLOT" },
  ],
  rules
);
const mixedOpen = mixedNeighbours.components.find((c) => c.category === "OPEN_SIDES")!;
assert.equal(mixedOpen.label, "Two side open");
assert.match(mixedOpen.evidence, /North, South open/, "Commercial and Plot both close their side");
// Road 40-59 = 3, Two side open = 2.
assert.equal(mixedNeighbours.totalPercent.toFixed(4), "5.0000");

// Test distinct Corner Plot (2.5) vs Two Side Open (2) rules:
const rulesWithCorner: PlcComponentRule[] = [
  ...rules,
  { category: "OPEN_SIDES", threshold: "2.5", percent: "3.5" },
];

const cornerPlot = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "ROAD", roadWidthFt: "30" },
    { side: "EAST", kind: "PLOT" },
    { side: "SOUTH", kind: "PLOT" },
    { side: "WEST", kind: "ROAD", roadWidthFt: "30" },
  ],
  rulesWithCorner
);
assert.equal(cornerPlot.components.find((c) => c.category === "OPEN_SIDES")!.label, "Corner Plot");
assert.equal(cornerPlot.totalPercent.toFixed(4), "5.5000");

// 1 Dec — a corner is two roads meeting, and a park is faced, not open: a
// Road with a park beside it is that road's facing plus Park facing, never a
// corner and never two side open (owner, S-25: Road North, Park South).
const roadAndPark = [
  { side: "NORTH", kind: "ROAD", roadWidthFt: "30" },
  { side: "EAST", kind: "PARK" },
  { side: "SOUTH", kind: "PLOT" },
  { side: "WEST", kind: "PLOT" },
] as const;
const roadAndParkPlc = buildPlcSnapshot(roadAndPark, rulesWithCorner);
assert.ok(!roadAndParkPlc.components.some((c) => c.category === "OPEN_SIDES"), "one open side has no band");
// Road 30 = 2, Park facing = 2.
assert.equal(roadAndParkPlc.totalPercent.toFixed(4), "4.0000");
assert.doesNotMatch(derivedFacing(roadAndPark), /Corner/);
const s25 = [
  { side: "NORTH", kind: "ROAD", roadWidthFt: "150" },
  { side: "SOUTH", kind: "PARK" },
  { side: "EAST", kind: "PLOT" },
  { side: "WEST", kind: "PLOT" },
] as const;
assert.deepEqual(locationChargeLabel(s25), ["NORTH FACING", "PARK FACING"]);
assert.equal(isOpenSide("PLAYGROUND"), false, "a playground is faced, not open");
assert.equal(isOpenSide("PARKING"), true, "Parking still opens its side (owner, 23 Nov)");
assert.equal(
  buildPlcSnapshot(
    [
      { side: "NORTH", kind: "ROAD", roadWidthFt: "30" },
      { side: "WEST", kind: "FACILITIES" },
      { side: "EAST", kind: "PLOT" },
      { side: "SOUTH", kind: "PLOT" },
    ],
    rulesWithCorner
  ).components.find((c) => c.category === "OPEN_SIDES")!.label,
  "Two side open",
  "one road and a facility do not make a corner"
);

const oppositePlot = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "ROAD", roadWidthFt: "30" },
    { side: "EAST", kind: "PLOT" },
    { side: "SOUTH", kind: "ROAD", roadWidthFt: "30" },
    { side: "WEST", kind: "PLOT" },
  ],
  rulesWithCorner
);
assert.equal(oppositePlot.components.find((c) => c.category === "OPEN_SIDES")!.label, "Two side open");
assert.equal(oppositePlot.totalPercent.toFixed(4), "4.0000");

assert.equal(
  buildPlcSnapshot(
    [
      { side: "NORTH", kind: "FACILITIES" },
      { side: "EAST", kind: "PUBLIC_UTILITY" },
      { side: "SOUTH", kind: "INFORMAL_SECTOR" },
      { side: "WEST", kind: "PLOT" },
    ],
    rules
  ).totalPercent.toFixed(4),
  "2.0000",
  "facilities and a utility leave two sides open; the informal-sector Plot does not"
);

// Only neighbouring Plots close a side, so four Plot sides charge nothing.
assert.equal(
  buildPlcSnapshot(
    [
      { side: "NORTH", kind: "PLOT" },
      { side: "EAST", kind: "PLOT" },
      { side: "SOUTH", kind: "PLOT" },
      { side: "WEST", kind: "PLOT" },
    ],
    rules
  ).totalPercent.toFixed(4),
  "0.0000"
);

// A Plot with nothing open evaluates to 0%, and says so rather than failing.
assert.equal(buildPlcSnapshot([{ side: "NORTH", kind: "PLOT" }], rules).totalPercent.toFixed(4), "0.0000");
assert.equal(buildPlcSnapshot([], rules).totalPercent.toFixed(4), "0.0000");

// A road with no width cannot be banded, and guessing is forbidden (§5.3).
assert.throws(
  () => buildPlcSnapshot([{ side: "NORTH", kind: "ROAD" }], rules),
  /no width recorded/,
  "an unmeasured Road blocks rather than falling back"
);

// A version that configures the same band twice must not publish (§5.2).
assert.throws(
  () =>
    validatePlcComponents([
      { category: "ROAD_WIDTH", threshold: "40", percent: "3" },
      { category: "ROAD_WIDTH", threshold: "40", percent: "4" },
    ]),
  /configured twice/
);
assert.throws(() => validatePlcComponents([{ category: "ROAD_WIDTH", percent: "3" }]), /needs a band/);
// Unparseable text is refused by name, not by a raw Decimal error.
assert.throws(
  () => validatePlcComponents([{ category: "ROAD_WIDTH", threshold: ".", percent: "3" }]),
  /invalid band value/
);
assert.throws(
  () => validatePlcComponents([{ category: "PARK_FACING", percent: "abc" }]),
  /invalid percentage/
);
assert.throws(
  () => validatePlcComponents([{ category: "PARK_FACING", threshold: "2", percent: "3" }]),
  /does not take a band/
);
// DB12 — 30.125 and 30.13 would both store as 30.13; 1000% overflows Decimal(7,4).
assert.throws(() => validatePlcComponents([{ category: "ROAD_WIDTH", threshold: "30.125", percent: "3" }]), /at most 2 decimal/);
assert.throws(() => validatePlcComponents([{ category: "PARK_FACING", percent: "1000" }]), /more than 100%/);
assert.throws(() => validatePlcComponents([{ category: "PARK_FACING", percent: "1.23456" }]), /at most 4 decimal/);
validatePlcComponents([{ category: "ROAD_WIDTH", threshold: "30.13", percent: "2.5" }]);
assert.throws(
  () => validatePlcComponents([{ category: "OPEN_SIDES", threshold: "5", percent: "3" }]),
  /Open sides must be 2 \(Two Side Open\), 2.5 \(Corner Plot\), 3 \(Three Side Open\), or 4 \(Four Side Open\)/,
  "a Plot has four sides"
);

// The highest band reads as open-ended; the ones below it read as ranges.
assert.equal(plcComponentLabel("ROAD_WIDTH", "60"), "Road 60 ft");
assert.equal(plcComponentLabel("ROAD_WIDTH", "40"), "Road 40 ft");
assert.equal(plcComponentLabel("OPEN_SIDES", "4"), "Four side open");
// The two green-area rows are named apart now. They still charge once; the
// names exist so a Plot facing a park, a playground, or both can be told apart.
assert.equal(plcComponentLabel("PARK_FACING"), "Park facing");
assert.equal(plcComponentLabel("PLAYGROUND_FACING"), "Playground facing");

// A band being typed is empty, then half-typed, before it is ever a number.
// Labelling is display, not validation: it must describe an incomplete row, not
// throw and take the screen down with it.
assert.equal(plcComponentLabel("ROAD_WIDTH", ""), "Road width — band not set");
assert.equal(plcComponentLabel("ROAD_WIDTH", "."), "Road width — band not set");
assert.equal(plcComponentLabel("ROAD_WIDTH", "-"), "Road width — band not set");
assert.equal(plcComponentLabel("OPEN_SIDES", ""), "Open sides — band not set");
assert.equal(plcComponentLabel("ROAD_WIDTH", "40"), "Road 40 ft");
assert.deepEqual(
  plcComponentLabels([{ category: "ROAD_WIDTH", threshold: "", percent: "" }]),
  ["Road width — band not set"]
);

assert.deepEqual(plcComponentLabels(rules), [
  "Road 60 ft",
  "Road 40 ft",
  "Road 30 ft",
  "Four side open",
  "Three side open",
  "Two side open",
  "Park facing",
  "Playground facing",
]);

// plcComponentLabels maps one label per configured row, which is what an editor
// of the version needs. A reader of the version needs the charges instead: the
// two green-area rows are one line, at the price the snapshot would use.
assert.deepEqual(plcDisplayComponents(rules), [
  { label: "Road 60 ft", percent: "5" },
  { label: "Road 40 ft", percent: "3" },
  { label: "Road 30 ft", percent: "2" },
  { label: "Four side open", percent: "6" },
  { label: "Three side open", percent: "4" },
  { label: "Two side open", percent: "2" },
  // One line, at the price the snapshot would use — and named for both,
  // because this version configures both.
  { label: "Park and Playground facing", percent: "2" },
]);

/* ------------------------------------------------------ terms and privacy */

// The document numbers its own clauses and only sometimes marks them with #,
// so the reader keys off the numbering rather than the hashes.
const parsed = parseTerms(
  [
    "2. Member Terms & Conditions",
    "2.1 Parties and acceptance",
    "These Terms govern the relationship between the Company and the Member.",
    "A person becomes a Member only after:",
    "- The required information is submitted.",
    "- The Company completes its review.",
    "",
    "## 2.5 What a Member may not do",
    "A Member may not approve a Booking.",
    "The Company may allow 3 days for a response.",
  ].join(String.fromCharCode(10))
);

assert.deepEqual(parsed[0], { kind: "heading", level: 1, text: "2. Member Terms & Conditions" });
assert.deepEqual(parsed[1], { kind: "heading", level: 2, text: "2.1 Parties and acceptance" });
// Consecutive prose lines are one paragraph, not one per line.
assert.deepEqual(parsed[2], {
  kind: "paragraph",
  text:
    "These Terms govern the relationship between the Company and the Member. " +
    "A person becomes a Member only after:",
});
assert.deepEqual(
  parsed.find((b) => b.kind === "bullets"),
  { kind: "bullets", items: ["The required information is submitted.", "The Company completes its review."] }
);
// A hashed heading reads the same as an unhashed one.
assert.deepEqual(
  parsed.find((b) => b.kind === "heading" && b.text.startsWith("2.5")),
  { kind: "heading", level: 2, text: "2.5 What a Member may not do" }
);
// A sentence opening with a figure is prose, not a clause number.
assert.ok(
  parsed.some((b) => b.kind === "paragraph" && b.text.includes("3 days")),
  "a sentence beginning with a number is not mistaken for a heading"
);

/* ----------------------------------------------- restriction-aware return */

assert.deepEqual(plotReturnState("NONE"), { status: "AVAILABLE", message: null });
assert.equal(plotReturnState("NOT_FOR_SALE", "Owner instruction").status, "NOT_AVAILABLE");
assert.match(plotReturnState("PLEDGE", "Bank pledge").message!, /Pledge: Bank pledge/);
assert.equal(plotReturnState("NOT_YET_RELEASED").status, "NOT_AVAILABLE");
assert.ok(restrictionBlocksSale("NOT_FOR_SALE") && restrictionBlocksSale("PLEDGE"));
assert.ok(!restrictionBlocksSale("NONE"));

// The same rule governs every return path, so cancellation and Change Plot
// cannot drift apart.
for (const path of ["HOLD_EXPIRY", "BOOKING_REJECTED", "BOOKING_CANCELLED", "CHANGE_PLOT"]) {
  assert.equal(plotReturnState("NONE").status, "AVAILABLE", path);
  assert.equal(plotReturnState("PLEDGE", "r").status, "NOT_AVAILABLE", path);
}

assert.deepEqual(canAllocate("AVAILABLE", "NONE", "ACTIVE"), { ok: true });
assert.equal(canAllocate("AVAILABLE", "PLEDGE", "ACTIVE").ok, false);
assert.equal(canAllocate("HOLD", "NONE", "ACTIVE").ok, false);
assert.equal(canAllocate("BOOKED", "NONE", "ACTIVE").ok, false);

// PRD §16.1 — a Project still in Setup / Not Active accepts no Hold or Booking,
// however Available the Plot looks.
const setup = canAllocate("AVAILABLE", "NONE", "SETUP_NOT_ACTIVE");
assert.equal(setup.ok, false);
// The reason reaches the user verbatim (DESIGN §5.4), so it carries the
// screen wording rather than the enum name (DEVIATIONS D-03).
assert.match(setup.ok === false ? setup.reason : "", /Unreleased/);
// Sold Out and Completed still allow it: a returned RESALE Plot in such a
// Project stays sellable as Available (Resale) (PRD §8.8).
assert.deepEqual(canAllocate("AVAILABLE", "NONE", "SOLD_OUT"), { ok: true });
assert.deepEqual(canAllocate("AVAILABLE", "NONE", "COMPLETED"), { ok: true });

/* --------------------------------------------------------------- facing */

assert.match(
  derivedFacing(
    [
      { side: "NORTH", kind: "ROAD", roadWidthFt: 30 },
      { side: "EAST", kind: "ROAD", roadWidthFt: 20 },
      { side: "SOUTH", kind: "PLOT" },
      { side: "WEST", kind: "PLOT" },
    ]
  ),
  /North \/ East road facing · Corner · 2 open sides/
);
assert.match(
  derivedFacing([{ side: "NORTH", kind: "PARK" }, { side: "SOUTH", kind: "PLAYGROUND" }]),
  /Park facing · Playground facing · 0 open sides/,
  "a park or playground is faced, not open (owner, 1 Dec 2026)"
);
assert.match(
  derivedFacing([{ side: "NORTH", kind: "OTHER" }, { side: "SOUTH", kind: "PLOT" }]),
  /0 open sides/,
  "Other Land closes its side the way a neighbouring Plot does"
);
assert.match(
  derivedFacing([{ side: "NORTH", kind: "FACILITIES" }, { side: "SOUTH", kind: "PLOT" }]),
  /1 open side/,
  "a facility still leaves the side open"
);

/* ---------------------------------------------------------------- holds */

const start = new Date("2026-08-19T06:00:00Z");
assert.equal(holdExpiry(start).toISOString(), "2026-08-22T06:00:00.000Z");
assert.equal(HOLD_HOURS, 72);

// CR-032 (24 Nov 2026) — no per-Customer position limit: the rule is gone, not hidden.
assert.ok(!["MAX_OPEN_POSITIONS", "checkOpenPositions", "openPositionCount"].some((name) => name in holdsRules));

// First extension is CRM's; any further extension needs MD (PRD §8.5).
assert.equal(extensionRequiresMd(0), false);
assert.equal(extensionRequiresMd(1), true);
assert.equal(extensionRequiresMd(4), true);

// The timer never pauses: a decision after expiry closes the request as Expired.
const expiry = new Date("2026-08-22T06:00:00Z");
const approved = decideExtension(true, expiry, 24, new Date("2026-08-21T06:00:00Z"));
assert.equal(approved.outcome, "APPROVED");
assert.equal(
  approved.outcome === "APPROVED" ? approved.newExpiresAt.toISOString() : "",
  "2026-08-23T06:00:00.000Z"
);
const late = decideExtension(true, expiry, 24, new Date("2026-08-22T06:00:01Z"));
assert.equal(late.outcome, "EXPIRED", "an expired Hold can never be revived by an old request");
assert.equal(decideExtension(false, expiry, 24, new Date("2026-08-20T06:00:00Z")).outcome, "REJECTED");

// An extension is 1 to 7 whole days.
assert.equal(isValidExtensionHours(24), true);
assert.equal(isValidExtensionHours(168), true);
assert.equal(isValidExtensionHours(192), false, "8 days is over the limit");
assert.equal(isValidExtensionHours(0), false);
assert.equal(isValidExtensionHours(36), false, "half a day is not a whole day");

/* ------------------------------------------- Member Hold Request expiry */

// Wednesday 19 Aug 2026, 11:30 IST — before the 17:00 cut-off.
const beforeCutOff = new Date("2026-08-19T06:00:00Z");
assert.equal(istDay(holdRequestExpiry(beforeCutOff)), "2026-08-19");
// A Hold expiry is one of the few facts that keeps its clock time: the cut-off
// is inside the day, and the date alone would read as end of day.
assert.match(formatIstDateTime(holdRequestExpiry(beforeCutOff)), /19\/08\/2026 11:59 PM/);
assert.equal(
  formatIst(holdRequestExpiry(beforeCutOff)),
  "19/08/2026",
  "everything else is the date alone"
);

// Same day 18:00 IST — after the cut-off, so it rolls to the next working day.
const afterCutOff = new Date("2026-08-19T12:30:00Z");
assert.equal(istDay(holdRequestExpiry(afterCutOff)), "2026-08-20");

// Saturday after cut-off rolls past Sunday to Monday.
assert.equal(isWorkingDay("2026-08-23", DEFAULT_CALENDAR), false, "Sunday is the configured weekly off");
assert.equal(istDay(holdRequestExpiry(new Date("2026-08-22T12:30:00Z"))), "2026-08-24");
// A request created on the weekly off day expires at the end of the next working day.
assert.equal(istDay(holdRequestExpiry(new Date("2026-08-23T06:00:00Z"))), "2026-08-24");
// Holidays are honoured.
assert.equal(
  istDay(holdRequestExpiry(new Date("2026-08-19T12:30:00Z"), { ...DEFAULT_CALENDAR, holidays: ["2026-08-20"] })),
  "2026-08-21"
);

/* -------------------------------------------------------------- enquiry */

// CR-001 — an Enquiry no longer resolves anything to freeze, so the only
// attribution left on it is that its Source Person is recorded correctly.
assert.equal(validateSource("BY_MEMBER", null, null), "Select the Member who sourced this Enquiry.");
assert.equal(validateSource("BY_MEMBER", "MEM-1", null), null);
assert.equal(validateSource("DIRECT", "MEM-1", null), "Source Member applies only to a By Member Enquiry.");
assert.equal(validateSource("DIRECT", null, null), null);

// Plot-wise Enquiries stay separate records.
assert.notEqual(duplicateKey("P1", "PRJ1", "PLT1"), duplicateKey("P1", "PRJ1", "PLT2"));
assert.notEqual(duplicateKey("P1", "PRJ1", null), duplicateKey("P1", "PRJ1", "PLT1"));
assert.equal(duplicateKey("P1", "PRJ1", null), duplicateKey("P1", "PRJ1", null));

assert.equal(enquiryStatusAfterBookingCancelled("BOOKED"), "ACTIVE");
assert.equal(enquiryStatusAfterBookingCancelled("CLOSED"), "CLOSED");

/* ======================================================= Phase 3 — booking */

const bookingDate = new Date("2026-08-19T06:00:00Z"); // 19/08/2026 11:30 IST
const line = (seq: number, percent: string, day: string, got?: string) => ({
  seq,
  scheduledPercent: percent,
  dueDate: new Date(`${day}T06:00:00Z`),
  receivedPercent: got,
});

/* ------------------------------------------------------- payment schedule */

const schedule = [line(1, "30", "2026-08-19"), line(2, "40", "2026-09-19"), line(3, "30", "2026-10-19")];
assert.deepEqual(validateSchedule(schedule, bookingDate), { ok: true });
assert.equal(scheduleTotal(schedule).toFixed(4), "100.0000");

// Exact decimal, not binary float: three thirds plus a hundredth is exactly 100.
assert.deepEqual(
  validateSchedule(
    [line(1, "33.3333", "2026-08-19"), line(2, "33.3333", "2026-09-19"), line(3, "33.3334", "2026-10-19")],
    bookingDate
  ),
  { ok: true }
);

const short = validateSchedule([line(1, "30", "2026-08-19"), line(2, "60", "2026-09-19")], bookingDate);
assert.equal(short.ok, false);
assert.match(short.ok === false ? short.reason : "", /exactly 100%, found 90.0000%/);

assert.equal(validateSchedule([], bookingDate).ok, false);
assert.equal(validateSchedule([line(1, "0", "2026-08-19"), line(2, "100", "2026-09-19")], bookingDate).ok, false);
// No due date before the Booking Date (PRD §11.4).
assert.match(
  asReason(validateSchedule([line(1, "100", "2026-08-18")], bookingDate)),
  /due before the Booking Date/
);
// Due dates stay chronological.
assert.match(
  asReason(validateSchedule([line(1, "50", "2026-10-19"), line(2, "50", "2026-09-19")], bookingDate)),
  /chronological/
);
// A due date on the Booking Date itself is allowed.
assert.deepEqual(validateSchedule([line(1, "100", "2026-08-19")], bookingDate), { ok: true });
assert.match(
  asReason(validateSchedule([line(1, "50.00005", "2026-08-19"), line(2, "49.99995", "2026-09-19")], bookingDate)),
  /at most 4 decimal places/
);

/* ------------------------------------------------------- schedule revision */

// Owner 1 Dec 2026: everything received becomes instalment 1, fixed; only the
// unpaid remainder is split, combined or moved after it (PRD §10.2).
const partlyPaid = [line(1, "30", "2026-08-19", "30"), line(2, "40", "2026-09-19"), line(3, "30", "2026-10-19")];

// Splitting and moving the unpaid 70% is allowed.
assert.deepEqual(
  validateScheduleRevision(
    partlyPaid,
    [line(1, "30", "2026-08-19", "30"), line(2, "35", "2026-11-19"), line(3, "35", "2026-12-19")],
    bookingDate
  ),
  { ok: true }
);
// Combining the unpaid portion into one instalment is allowed.
assert.deepEqual(
  validateScheduleRevision(partlyPaid, [line(1, "30", "2026-08-19", "30"), line(2, "70", "2026-12-19")], bookingDate),
  { ok: true }
);
// A part-received instalment splits: instalment 1 is the 40% received, the 30% left inside it moves after.
const halfPaid = [line(1, "70", "2026-08-19", "40"), line(2, "30", "2026-09-19")];
assert.deepEqual(
  validateScheduleRevision(
    halfPaid,
    [line(1, "40", "2026-08-19", "40"), line(2, "30", "2026-09-19"), line(3, "30", "2026-12-19")],
    bookingDate
  ),
  { ok: true },
  "the unpaid 30% inside a part-received instalment can be moved out"
);
// Money received over two instalments is gathered into instalment 1.
const spread = [line(1, "30", "2026-08-19", "30"), line(2, "40", "2026-09-19", "10"), line(3, "30", "2026-10-19")];
assert.deepEqual(
  validateScheduleRevision(spread, [line(1, "40", "2026-09-19", "40"), line(2, "60", "2026-11-19")], bookingDate),
  { ok: true }
);
// Instalment 1 cannot be anything but what has been received.
assert.match(
  asReason(validateScheduleRevision(halfPaid, [line(1, "70", "2026-08-19", "40"), line(2, "30", "2026-09-19")], bookingDate)),
  /Instalment 1 is the 40% already received and cannot be changed/
);
assert.match(
  asReason(validateScheduleRevision(spread, [line(1, "30", "2026-08-19", "30"), line(2, "70", "2026-11-19", "10")], bookingDate)),
  /Instalment 1 is the 40% already received/
);
// Scheduling less than what an instalment has received is refused.
assert.match(
  asReason(
    validateScheduleRevision(partlyPaid, [line(1, "20", "2026-08-19", "30"), line(2, "80", "2026-11-19")], bookingDate)
  ),
  /credited beyond the percentage it schedules/
);
// A receipt can never be dropped.
assert.match(
  asReason(validateScheduleRevision(partlyPaid, [line(2, "100", "2026-11-19")], bookingDate)),
  /must preserve the 30% already received/
);
assert.match(
  asReason(validateScheduleRevision(partlyPaid, [line(1, "30", "2026-08-19"), line(2, "70", "2026-11-19")], bookingDate)),
  /must preserve the 30% already received/
);
// Already received + revised unpaid still totals exactly 100%.
assert.match(
  asReason(validateScheduleRevision(halfPaid, [line(1, "40", "2026-08-19", "40"), line(2, "30", "2026-09-19")], bookingDate)),
  /exactly 100%, found 70.0000%/
);
assert.match(
  asReason(validateScheduleRevision(partlyPaid, [line(1, "30", "2026-08-19", "30"), line(2, "60", "2026-11-19")], bookingDate)),
  /exactly 100%/
);
// A worksheet receipt has eight places: instalment 1 keeps four, the millionths sit on instalment 2.
assert.equal(paidInstalment("33.33333333").toString(), "33.3333");
assert.equal(paidInstalment("0.00009").toString(), "0", "under 0.0001% fixes no instalment");
const carried = carryReceived([line(1, "33.3333", "2026-08-19"), line(2, "66.6667", "2026-12-19")], "33.33333333");
assert.deepEqual([...carried], [[1, "33.33330000"], [2, "0.00003333"]], "received is laid oldest first");
assert.deepEqual([...carryReceived([line(1, "100", "2026-08-19")], "0")], [], "nothing received, nothing carried");
assert.deepEqual(
  validateScheduleRevision(
    [line(1, "100", "2026-08-19", "33.33333333")],
    [line(1, "33.3333", "2026-08-19", "33.3333"), line(2, "66.6667", "2026-12-19", "0.00003333")],
    bookingDate
  ),
  { ok: true }
);

/* --------------------------------------------------- instalment statuses */

// Received only when Remaining is zero — part payment has no separate status.
assert.equal(instalmentStatus(line(1, "30", "2026-08-19", "30")), "RECEIVED");
assert.equal(instalmentStatus(line(1, "30", "2026-08-19", "10"), new Date("2026-08-19T06:00:00Z")), "UPCOMING");
// Overdue starts the day after the due date, not on it.
assert.equal(instalmentStatus(line(1, "30", "2026-08-19"), new Date("2026-08-19T18:29:00Z")), "UPCOMING");
assert.equal(instalmentStatus(line(1, "30", "2026-08-19"), new Date("2026-08-19T18:30:00Z")), "OVERDUE");

/* ------------------------------------------------------ payment allocation */

// Oldest unpaid instalment first, spilling into the next (PRD §12.1).
assert.deepEqual(allocatePayment(schedule, "50").allocations, [
  { seq: 1, percent: "30.00000000" },
  { seq: 2, percent: "20.00000000" },
]);
// Part payment stops inside the instalment it lands in.
assert.deepEqual(allocatePayment(schedule, "10").allocations, [{ seq: 1, percent: "10.00000000" }]);
// A fully received instalment is skipped.
assert.deepEqual(allocatePayment(partlyPaid, "10").allocations, [{ seq: 2, percent: "10.00000000" }]);
assert.throws(() => allocatePayment(schedule, "0"), /greater than 0%/);
// Payment Received keeps eight places since the payment trial's owner review.
assert.ok(allocatePayment(schedule, "0.00000004").allocations.length === 1);
assert.throws(() => allocatePayment(schedule, "0.000000004"), /at most 8 decimal places/, "stored as 0.00000000 otherwise");
// PRD §10.4 — no Excess Receipt entry is ever created above 100%.
assert.throws(() => allocatePayment(schedule, "101"), /cannot go above 100%/);
assert.throws(() => allocatePayment(partlyPaid, "71"), /exceeds the outstanding schedule by 1%/);
assert.throws(() => allocatePayment(partlyPaid, "70.00000001"), /exceeds the outstanding schedule by 0.00000001%/);

assert.equal(progressAfter("25", "75").toFixed(4), "100.0000");
// The refusal names what was allowed, not only what was exceeded — a fully
// paid Booking has nothing left, and says so.
assert.throws(() => progressAfter("100", "0.0001"), /cannot exceed the remaining 0%/);
// Payment Received This Time is one payment against what is left, not a fresh
// 100 each time: 30% then 80% is 110% and must be refused, however many
// payments a Booking takes to get there.
assert.equal(progressAfter("30", "70").toFixed(4), "100.0000");
assert.throws(() => progressAfter("30", "80"), /cannot exceed the remaining 70%/);
assert.throws(() => progressAfter("30", "80"), /would take Payment Received to 110\.0000%/);
// Four payments of 40 + 30 + 20 leave 10, and the fourth is measured against
// that — not against a fresh 100.
assert.throws(() => progressAfter("90", "11"), /cannot exceed the remaining 10%/);
assert.equal(progressAfter("90", "10").toFixed(4), "100.0000");
assert.equal(
  ["30", "20", "25", "25"].reduce((t, p) => progressAfter(t, p).toString(), "0"),
  "100"
);
assert.ok(isPaymentComplete("100") && !isPaymentComplete("99.9999"));

/* ---------------------------------------------------------- ownership shares */

// A single buyer may omit the share and is treated as 100% (PRD §12.1).
assert.deepEqual(validateShares([{ personId: "P1" }]), { ok: true });
assert.deepEqual(validateShares([{ personId: "P1", sharePercent: "100" }]), { ok: true });
assert.equal(validateShares([{ personId: "P1", sharePercent: "60" }]).ok, false);
assert.equal(validateShares([]).ok, false);

// What the database refuses is refused here first, in words: a 0% share
// (share_percent_bounds), a fifth decimal (Decimal(7,4) rounds it, and the 100%
// trigger then fails at commit), and one Person listed twice.
assert.match(
  asReason(validateShares([{ personId: "P1", sharePercent: "100" }, { personId: "P2", sharePercent: "0" }])),
  /more than 0%/
);
assert.match(
  asReason(validateShares([{ personId: "P1", sharePercent: "60.00005" }, { personId: "P2", sharePercent: "39.99995" }])),
  /at most 4 decimal places/
);
assert.match(
  asReason(validateShares([{ personId: "P1", sharePercent: "50" }, { personId: "P1", sharePercent: "50" }])),
  /listed twice/
);
// Not a number: a refusal in words, not a DecimalError thrown at the user.
for (const typed of ["abc", "1e", "NaN"]) {
  assert.match(
    asReason(validateShares([{ personId: "P1", sharePercent: typed }, { personId: "P2", sharePercent: "50" }])),
    /as a number/,
    typed
  );
}
// A first-time buyer has no personId yet, so two blanks are not a duplicate.
assert.deepEqual(
  validateShares([{ personId: "", sharePercent: "50" }, { personId: "", sharePercent: "50" }]),
  { ok: true }
);
assert.deepEqual(
  validateShares([
    { personId: "P1", sharePercent: "33.3333" },
    { personId: "P2", sharePercent: "33.3333" },
    { personId: "P3", sharePercent: "33.3334" },
  ]),
  { ok: true },
  "four places is what the column holds"
);

// Two or more buyers: every share compulsory, total exactly 100%.
assert.deepEqual(
  validateShares([
    { personId: "P1", sharePercent: "60" },
    { personId: "P2", sharePercent: "40" },
  ]),
  { ok: true }
);
assert.match(
  asReason(
    validateShares([
      { personId: "P1", sharePercent: "60" },
      { personId: "P2", sharePercent: "30" },
    ])
  ),
  /exactly 100%, found 90.0000%/
);
assert.match(
  asReason(validateShares([{ personId: "P1", sharePercent: "60" }, { personId: "P2" }])),
  /Every buyer needs an ownership share/
);

/* --------------------------------------------------------- Accounts decision */

// Accounts may approve at 0%, so Payment Not Received needs a claimed payment.
assert.equal(validateRejectReason("PAYMENT_NOT_RECEIVED", false).ok, false);
assert.match(asReason(validateRejectReason("PAYMENT_NOT_RECEIVED", false)), /Incomplete Details or Other/);
assert.deepEqual(validateRejectReason("PAYMENT_NOT_RECEIVED", true), { ok: true });
assert.deepEqual(validateRejectReason("INCOMPLETE_DETAILS", false), { ok: true });

/* ----------------------------------------------------------- date validation */

const noon = new Date("2026-08-19T06:00:00Z");
assert.deepEqual(notFutureDated("Payment Date", noon, noon), { ok: true });
assert.equal(notFutureDated("Payment Date", new Date("2026-08-20T06:00:00Z"), noon).ok, false);
// Later the same IST day is not a future date.
assert.deepEqual(notFutureDated("Payment Date", new Date("2026-08-19T18:00:00Z"), noon), { ok: true });

assert.deepEqual(validateBookingDate(noon, null, noon), { ok: true });
assert.equal(validateBookingDate(new Date("2026-08-25T06:00:00Z"), "x", noon).ok, false);
assert.match(
  asReason(validateBookingDate(new Date("2026-08-10T06:00:00Z"), "  ", noon)),
  /backdated Booking Date requires a compulsory reason/
);
assert.deepEqual(validateBookingDate(new Date("2026-08-10T06:00:00Z"), "Agreement signed 10/08", noon), {
  ok: true,
});

/* -------------------------------------------------------- external reference */

// Normalised for spaces and case, so these are one and the same reference.
assert.equal(normaliseReference("utr 4471"), "UTR4471");
assert.equal(normaliseReference("  UTR   4471 "), "UTR4471");
assert.equal(normaliseReference("Utr4471"), "UTR4471");
assert.throws(() => normaliseReference("   "), /required/);

/* ------------------------------------------------------------ state machine */

assert.deepEqual(canTransition("REQUEST_PENDING", "BOOKED"), { ok: true });
assert.equal(canTransition("REQUEST_PENDING", "REFUND_PENDING").ok, false);
assert.equal(canTransition("REQUEST_REJECTED", "BOOKED").ok, false, "a rejected request is final");
assert.equal(canTransition("DELIVERED", "BOOKED").ok, false, "Delivered does not reopen through the state machine");
// CR-016 — an unwound Buyback puts the old sale back exactly as it stood, so
// Buyback Completed is no longer terminal. The target is never chosen: it is
// read from the snapshot taken when the Buyback was approved.
assert.deepEqual(canTransition("BUYBACK_COMPLETED", "BOOKED"), { ok: true });
assert.deepEqual(canTransition("BUYBACK_COMPLETED", "PAYMENT_COMPLETED"), { ok: true });
assert.deepEqual(canTransition("BUYBACK_COMPLETED", "DELIVERED"), { ok: true });
assert.equal(
  canTransition("BUYBACK_COMPLETED", "CANCELLED").ok,
  false,
  "an unwind restores what was there, and a Buyback was never a cancellation"
);
// A reversal below 100% returns Payment Completed to Booked (PRD §12.7).
assert.deepEqual(canTransition("PAYMENT_COMPLETED", "BOOKED"), { ok: true });
// Accounts rejection of a refund restores the exact previous state (PRD §15.4).
assert.deepEqual(canTransition("REFUND_PENDING", "BOOKED"), { ok: true });
assert.deepEqual(canTransition("REFUND_PENDING", "PAYMENT_COMPLETED"), { ok: true });

// Cancel Booking before approval never enters Refund Pending (PRD §9.2).
assert.deepEqual(canTransition("REQUEST_PENDING", "REQUEST_CANCELLED"), { ok: true });
assert.equal(canTransition("REQUEST_PENDING", "CANCELLED").ok, false);
// Cancel Booking after approval does (PRD §9.3).
assert.deepEqual(canTransition("BOOKED", "REFUND_PENDING"), { ok: true });

// Only a live Booking holds the Plot; a rejected or cancelled one releases it.
assert.ok(holdsAllocation("REQUEST_PENDING") && holdsAllocation("BOOKED") && holdsAllocation("REFUND_PENDING"));
assert.ok(!holdsAllocation("REQUEST_REJECTED") && !holdsAllocation("REQUEST_CANCELLED") && !holdsAllocation("CANCELLED"));

assert.deepEqual(assertProcessFree("NONE", "Change Plot"), { ok: true });
const conflict = assertProcessFree("REFUND_PENDING", "Change Plot");
assert.equal(conflict.ok, false);
// The blocked message names the exact process, in the approved wording (DESIGN §4.2).
assert.match(asReason(conflict), /Change Plot is blocked .* already under Refund Pending/);
assert.match(asReason(assertProcessFree("MANAGEMENT_ACTION_REQUIRED", "Buyback")), /Selling Buyback\/Resale Plot/);

/* ------------------------------------------------------------ Hold freezing */

// Submitting freezes the remainder; rejection restores exactly that remainder.
const holdExpiresAt = new Date("2026-08-22T06:00:00Z");
const submittedAt = new Date("2026-08-20T06:00:00Z");
const remaining = freezeHold(holdExpiresAt, submittedAt);
assert.equal(remaining, 48 * 3_600_000);
const decidedAt = new Date("2026-08-21T06:00:00Z");
assert.equal(restoreHold(remaining, decidedAt).toISOString(), "2026-08-23T06:00:00.000Z");
// An already expired Hold restores nothing.
assert.equal(freezeHold(holdExpiresAt, new Date("2026-08-23T06:00:00Z")), 0);

/* ----------------------------------------------------------- review snapshot */

assert.ok(FROZEN_REVIEW_FIELDS.includes("schedule") && FROZEN_REVIEW_FIELDS.includes("soldByType"));
// Key order and Date instances must not make two identical submissions differ.
const snapA = { plotId: "PLT1", bookingDate: new Date("2026-08-19T06:00:00Z"), parties: [{ p: 1, s: "60" }] };
const snapB = { parties: [{ s: "60", p: 1 }], bookingDate: new Date("2026-08-19T06:00:00Z"), plotId: "PLT1" };
assert.ok(!snapshotChanged(snapA, snapB), "canonical snapshots ignore key order");
assert.ok(snapshotChanged(snapA, { ...snapA, plotId: "PLT2" }), "a changed Plot needs a new review version");
assert.equal(
  JSON.stringify(canonicalSnapshot({ b: 1, a: undefined, c: new Date("2026-01-01T00:00:00Z") })),
  '{"b":1,"c":"2026-01-01T00:00:00.000Z"}'
);

/* ============================================ Phase 4 — commission (v2.1) */

/* ------------------------------------------------------------ anniversary */

assert.ok(isLeapYear(2024) && isLeapYear(2000));
assert.ok(!isLeapYear(2026) && !isLeapYear(1900));

// A 29 February activation uses 28 February in a non-leap year.
assert.equal(anniversaryDay("2024-02-29", 2026), "2026-02-28");
assert.equal(anniversaryDay("2024-02-29", 2028), "2028-02-29");
assert.equal(anniversaryDay("2024-08-19", 2026), "2026-08-19");

/* ------------------------------------- v2 engine (v2.1 §11, §19–§24) */

const T = (directPercent: string | null, loyaltyPercent: string | null): FrozenTerms => ({
  version: 2,
  directPercent,
  loyaltyPercent,
});
const base = {
  soldByPersonId: null as string | null,
  buyerPersonId: "buyer",
  buyerIsActiveMember: false,
  buyerHasPriorPurchase: false,
  loyaltySubjectDeactivated: false,
};
const comps = (o: CommissionOutcome) => {
  assert.ok(o.ok, o.ok ? "" : o.conflict);
  return o.components.map(
    (c) =>
      `${c.type}|${c.beneficiaryRole}|${c.beneficiaryPersonId}|${c.percent}|${c.milestonePercent}|${c.ruleVersion}`
  );
};

// CR-029 — booked under a Member before the Customer is known: the Member's
// Direct stands; nothing customer-dependent is generated.
assert.deepEqual(
  comps(generateCommission({ ...base, buyerPersonId: null, soldByType: "MEMBER", soldByPersonId: "seller", terms: T("3", "1") })),
  ["DIRECT|SELLING_MEMBER|seller|3|25|DIRECT/THIRD_PARTY/V2/3%@25"]
);
// Ticked with no rate (owner, 3 Dec 2026): the line is made with no %, its amount set by MD.
assert.deepEqual(
  comps(generateCommission({ ...base, buyerPersonId: null, soldByType: "MEMBER", soldByPersonId: "seller", terms: { ...T(null, null), directEnabled: true } })),
  ["DIRECT|SELLING_MEMBER|seller|null|25|DIRECT/THIRD_PARTY/V2/MD@25"]
);
assert.deepEqual(comps(generateCommission({ ...base, buyerPersonId: null, soldByType: "MEMBER", soldByPersonId: "seller", terms: T(null, "1") })), [], "null without the flag is Disabled");
assert.deepEqual(
  comps(generateCommission({ ...base, buyerPersonId: null, buyerHasPriorPurchase: true, soldByType: "THREE_PERCENT_CLUB", soldByPersonId: null, terms: T("3", "1") })),
  [],
  "no repeat-purchase Loyalty without a buyer"
);

// Third-party Member sale — Direct at 25%.
assert.deepEqual(
  comps(generateCommission({ ...base, soldByType: "MEMBER", soldByPersonId: "seller", terms: T("3", "1") })),
  ["DIRECT|SELLING_MEMBER|seller|3|25|DIRECT/THIRD_PARTY/V2/3%@25"]
);
// Self-purchase — Direct at 100%, nothing else.
assert.deepEqual(
  comps(
    generateCommission({
      ...base,
      buyerIsActiveMember: true,
      soldByType: "MEMBER",
      soldByPersonId: "buyer",
      buyerHasPriorPurchase: true,
      terms: T("3", "1"),
    })
  ),
  ["DIRECT|SELLING_MEMBER|buyer|3|100|DIRECT/SELF_PURCHASE/V2/3%@100"]
);
// Customer closes — Loyalty to the closer.
assert.deepEqual(
  comps(generateCommission({ ...base, soldByType: "CUSTOMER", soldByPersonId: "closer", terms: T("3", "1") })),
  ["LOYALTY|CLOSING_CUSTOMER|closer|1|100|LOYALTY/INTRODUCED_BUYER/V2/1%@100"]
);
// 3% Club repeat purchase — Loyalty to the buyer.
assert.deepEqual(
  comps(
    generateCommission({ ...base, soldByType: "THREE_PERCENT_CLUB", buyerHasPriorPurchase: true, terms: T("3", "1") })
  ),
  ["LOYALTY|REPEAT_PURCHASE_CUSTOMER|buyer|1|100|LOYALTY/REPEAT_PURCHASE/V2/1%@100"]
);
// 3% Club first purchase — nothing.
assert.deepEqual(comps(generateCommission({ ...base, soldByType: "THREE_PERCENT_CLUB", terms: T("3", "1") })), []);
// Member-closed repeat purchase — Direct only, never Loyalty (v2.1 §23).
assert.deepEqual(
  comps(
    generateCommission({
      ...base,
      soldByType: "MEMBER",
      soldByPersonId: "seller",
      buyerHasPriorPurchase: true,
      terms: T("3", "1"),
    })
  ),
  ["DIRECT|SELLING_MEMBER|seller|3|25|DIRECT/THIRD_PARTY/V2/3%@25"]
);
// Direct Disabled, Loyalty Disabled, Deactivated Loyalty subject.
assert.deepEqual(
  comps(generateCommission({ ...base, soldByType: "MEMBER", soldByPersonId: "seller", terms: T(null, "1") })),
  []
);
assert.deepEqual(
  comps(generateCommission({ ...base, soldByType: "CUSTOMER", soldByPersonId: "closer", terms: T("3", null) })),
  []
);
assert.deepEqual(
  comps(
    generateCommission({
      ...base,
      soldByType: "CUSTOMER",
      soldByPersonId: "closer",
      loyaltySubjectDeactivated: true,
      terms: T("3", "1"),
    })
  ),
  []
);
assert.deepEqual(
  comps(
    generateCommission({
      ...base,
      soldByType: "THREE_PERCENT_CLUB",
      buyerHasPriorPurchase: true,
      loyaltySubjectDeactivated: true,
      terms: T("3", "1"),
    })
  ),
  []
);
// No cap, even at the 5% ceiling.
assert.deepEqual(
  comps(generateCommission({ ...base, soldByType: "MEMBER", soldByPersonId: "seller", terms: T("5", "3") })),
  ["DIRECT|SELLING_MEMBER|seller|5|25|DIRECT/THIRD_PARTY/V2/5%@25"]
);
// Kept conflicts, and the new one.
const conflictOf = (i: CommissionInput) => {
  const o = generateCommission(i);
  assert.equal(o.ok, false);
  return o.ok ? "" : o.conflict;
};
assert.match(conflictOf({ ...base, buyerIsActiveMember: true, soldByType: "THREE_PERCENT_CLUB", terms: T("3", "1") }), /^Buyer is a Member\. Set Sold By to this Member\.$/);
assert.match(conflictOf({ ...base, soldByType: "MEMBER", terms: T("3", "1") }), /^Sold By is Member, but no Member is chosen\.$/);
assert.match(conflictOf({ ...base, soldByType: "CUSTOMER", terms: T("3", "1") }), /^Sold By is Customer, but no Customer is chosen\.$/);
assert.match(
  conflictOf({ ...base, soldByType: "CUSTOMER", soldByPersonId: "buyer", terms: T("3", "1") }),
  /^Buyer cannot be their own Sold By\. Set Sold By to 3% Club\.$/
);
assert.match(
  conflictOf({ ...base, soldByType: "MEMBER", soldByPersonId: "seller", terms: null }),
  /^No commission rates saved on this Booking\. Send the request again\.$/
);

/* ---------------------------------------- version validation (v2.1 §13) */

const termsIn = (o: Partial<CommissionTermsInput>): CommissionTermsInput => ({
  directEnabled: true,
  directPercent: "3",
  loyaltyEnabled: true,
  loyaltyPercent: "1",
  loyaltyExceptionReason: null,
  ...o,
});
assert.ok(validateCommissionTerms(termsIn({})).ok);
// Owner, 3 Dec 2026: ticked with no rate is set in the Payment Worksheet — only while it is on.
assert.equal(validateCommissionTerms(termsIn({ directPercent: null })).ok, false, "no rate without the worksheet");
assert.ok(validateCommissionTerms(termsIn({ directPercent: null }), { blankRateAllowed: true }).ok, "ticked, set in worksheet");
assert.ok(validateCommissionTerms(termsIn({ directPercent: "  " }), { blankRateAllowed: true }).ok, "blank = no rate");
assert.ok(validateCommissionTerms(termsIn({ directPercent: null, loyaltyPercent: "3" }), { blankRateAllowed: true }).ok, "no exception when Direct has no rate");
assert.equal(validateCommissionTerms(termsIn({ directPercent: "0" }), { blankRateAllowed: true }).ok, false, "still never 0%");
assert.equal(commissionRateLabel(null), "Set by MD");
assert.equal(commissionRateLabel("3"), "3.00%");
assert.ok(samePercent(null, null));
assert.ok(!samePercent("3", null));
assert.ok(samePercent("3", "3.0000"));
assert.ok(validateCommissionTerms(termsIn({ directPercent: "5", loyaltyPercent: "3", loyaltyExceptionReason: null })).ok);
assert.equal(validateCommissionTerms(termsIn({ directPercent: "5.01" })).ok, false);
assert.equal(validateCommissionTerms(termsIn({ loyaltyPercent: "3.01", loyaltyExceptionReason: "x" })).ok, false);
assert.equal(validateCommissionTerms(termsIn({ directPercent: "0" })).ok, false, "Disabled, never 0%");
assert.equal(
  validateCommissionTerms(termsIn({ directEnabled: false, directPercent: "3", loyaltyExceptionReason: "x" })).ok,
  false
);
assert.equal(validateCommissionTerms(termsIn({ directEnabled: true, directPercent: null })).ok, false);
// Review Focus 1 — malformed and over-precise rates.
for (const bad of ["3.12345", "3,5", "abc", " ", "-1", "1e1"]) {
  assert.equal(validateCommissionTerms(termsIn({ directPercent: bad })).ok, false, bad);
}
// Review Focus 2 — equal is not lower.
assert.equal(validateCommissionTerms(termsIn({ directPercent: "3", loyaltyPercent: "3" })).ok, false);
assert.ok(
  validateCommissionTerms(
    termsIn({ directPercent: "3", loyaltyPercent: "3", loyaltyExceptionReason: "MD exception: launch offer" })
  ).ok
);
assert.equal(validateCommissionTerms(termsIn({ directEnabled: false, directPercent: null })).ok, false);
assert.ok(
  validateCommissionTerms(termsIn({ directEnabled: false, directPercent: null, loyaltyExceptionReason: "Loyalty only" })).ok
);
assert.ok(
  validateCommissionTerms(
    termsIn({ directEnabled: false, directPercent: null, loyaltyEnabled: false, loyaltyPercent: null })
  ).ok
);
assert.equal(needsLoyaltyException(termsIn({ loyaltyPercent: "2.9999" })), false);
assert.equal(rateLabel("3.0000"), "3");
assert.equal(rateLabel("2.5000"), "2.5");

/* ------------------------------ Payout steps on a profile (owner, 27 Oct 2026) */

{
  const line = (eligibility: string, holdReason: string | null = null, requested = false) => ({
    payment: "NOT_PAID",
    eligibility,
    holdReason,
    earlyRequestedAt: requested ? new Date() : null,
    earlyApprovedAt: null,
  });
  assert.equal(payoutStep(line("READY"), "ACCOUNTS", true), "PAY");
  assert.equal(payoutStep(line("MILESTONE_PENDING"), "MD", true), "PAY_EARLY", "MD pays early straight away");
  assert.equal(payoutStep(line("MILESTONE_PENDING"), "ACCOUNTS", true), "REQUEST", "Accounts asks MD first");
  assert.equal(payoutStep(line("MILESTONE_PENDING", null, true), "ACCOUNTS", true), null, "then waits for MD");
  assert.equal(payoutStep(line("ON_HOLD", "RECOVERY_CIRCUMVENTION_REVIEW"), "MD", true), "PAY_EARLY", "a Recovery Review may be paid early");
  assert.equal(payoutStep(line("ON_HOLD", "BANK_VERIFICATION_PENDING"), "MD", true), null, "other holds clear first");
  assert.equal(payoutStep(line("READY"), "CRM", false), null, "only who may process commission");
}

/* ----------------------------------- Buyback (v2.1 §20, §41) — Loyalty only */

assert.equal(buybackAccelerates("LOYALTY"), true);
assert.equal(buybackAccelerates("DIRECT"), false);
assert.equal(buybackAccelerates("BUYING"), false);
assert.equal(BUYBACK_MIN_SOURCE_PAYMENT, "25");
assert.equal(buybackMilestoneMet({ type: "LOYALTY", buybackApproved: true, progressPercent: "24.99" }), false);
assert.equal(buybackMilestoneMet({ type: "LOYALTY", buybackApproved: true, progressPercent: "25" }), true);
assert.equal(buybackMilestoneMet({ type: "DIRECT", buybackApproved: true, progressPercent: "90" }), false);
assert.equal(buybackMilestoneMet({ type: "LOYALTY", buybackApproved: false, progressPercent: "90" }), false);

/* ---------------------- previewInput — the Calculator's input, from two people */

const person = (id: string, o: Partial<PersonFacts> = {}): PersonFacts => ({
  id,
  memberActive: false,
  memberDeactivated: false,
  hasPriorPurchase: false,
  ...o,
});
assert.equal(
  previewInput("CUSTOMER", person("closer", { memberDeactivated: true }), person("buyer"), T("3", "1"))
    .loyaltySubjectDeactivated,
  true
);
assert.equal(
  previewInput("THREE_PERCENT_CLUB", person("closer", { memberDeactivated: true }), person("buyer"), T("3", "1"))
    .loyaltySubjectDeactivated,
  false
);
assert.equal(previewInput("THREE_PERCENT_CLUB", null, person("buyer"), T("3", "1")).soldByPersonId, null);
assert.equal(previewInput("MEMBER", person("seller"), person("buyer"), null).terms, null);



/* ------------------------------------------------------------ eligibility */

const eligibilityBase = {
  type: "DIRECT" as const,
  progressPercent: "100",
  milestonePercent: "25",
  beneficiaryAadhaarAvailable: true,
  beneficiaryBankVerified: true,
  memberStatus: "ACTIVE" as const,
  memberCommissionHold: false,
  reraStatus: "REGISTERED" as const,
  bookingProcess: "NONE" as const,
  acquisitionPaymentPending: false,
  closer: null,
};

assert.deepEqual(resolveEligibility(eligibilityBase), { state: "READY", holdReason: null });

/* v2.1 §21, §41 — an Approved Buyback is an *alternative* milestone for Loyalty. */
const loyaltyAt40 = {
  ...eligibilityBase,
  type: "LOYALTY" as const,
  milestonePercent: "100",
  progressPercent: "40",
  memberStatus: null,
  reraStatus: null,
};
assert.equal(resolveEligibility(loyaltyAt40).state, "MILESTONE_PENDING");
assert.equal(resolveEligibility({ ...loyaltyAt40, buybackMilestoneMet: true }).state, "READY");
// Accelerating the milestone accelerates nothing else.
assert.equal(
  resolveEligibility({ ...loyaltyAt40, buybackMilestoneMet: true, beneficiaryBankVerified: false }).holdReason,
  "BANK_VERIFICATION_PENDING"
);

/* v2.1 §22, §77 — the Customer closer's own conditions, after Aadhaar and bank. */
const closing = { ...loyaltyAt40, progressPercent: "100" };
assert.equal(
  resolveEligibility({ ...closing, closer: { kycVerified: false } }).holdReason,
  "CLOSER_KYC_PENDING"
);
// Customer Terms are no longer a condition (owner, 29 Oct 2026).
assert.deepEqual(resolveEligibility({ ...closing, closer: { kycVerified: true } }), {
  state: "READY",
  holdReason: null,
});
assert.equal(
  resolveEligibility({ ...closing, beneficiaryBankVerified: false, closer: { kycVerified: false } }).holdReason,
  "BANK_VERIFICATION_PENDING",
  "the ordinary beneficiary conditions come first"
);

/* CP §54 — a Recovery Outstanding holds a reached benefit, and only a reached one. */
assert.deepEqual(resolveEligibility({ ...closing, recoveryOutstanding: true }), {
  state: "ON_HOLD",
  holdReason: "RECOVERY_OUTSTANDING",
});
assert.equal(resolveEligibility({ ...loyaltyAt40, recoveryOutstanding: true }).state, "MILESTONE_PENDING");

// The milestone decides only once the deal-level holds are clear.
assert.equal(
  resolveEligibility({ ...eligibilityBase, progressPercent: "24" }).state,
  "MILESTONE_PENDING"
);
assert.deepEqual(resolveEligibility({ ...eligibilityBase, progressPercent: "25" }).state, "READY");

// Deal-level holds apply whether or not the milestone was reached (PRD §15.3).
assert.deepEqual(
  resolveEligibility({ ...eligibilityBase, progressPercent: "0", bookingProcess: "REFUND_PENDING" }),
  { state: "ON_HOLD", holdReason: "REFUND_PENDING" }
);
assert.equal(
  resolveEligibility({ ...eligibilityBase, bookingProcess: "CHANGE_PLOT_PENDING" }).holdReason,
  "CHANGE_PLOT_PENDING"
);
assert.equal(
  resolveEligibility({ ...eligibilityBase, acquisitionPaymentPending: true }).holdReason,
  "PAYMENT_PENDING"
);

// Member-level holds.
assert.equal(
  resolveEligibility({ ...eligibilityBase, memberStatus: "DEACTIVATED" }).holdReason,
  "MEMBER_DEACTIVATED"
);
assert.equal(
  resolveEligibility({ ...eligibilityBase, memberCommissionHold: true }).holdReason,
  "MEMBER_COMMISSION_HOLD"
);

// Beneficiary conditions. PAN is deliberately absent — it never holds (§14.7).
assert.equal(
  resolveEligibility({ ...eligibilityBase, beneficiaryAadhaarAvailable: false }).holdReason,
  "AADHAAR_PENDING"
);
assert.equal(
  resolveEligibility({ ...eligibilityBase, beneficiaryBankVerified: false }).holdReason,
  "BANK_VERIFICATION_PENDING"
);
assert.equal(resolveEligibility({ ...eligibilityBase, reraStatus: "PENDING" }).holdReason, "RERA_PENDING");
assert.equal(resolveEligibility({ ...eligibilityBase, reraStatus: "EXPIRED" }).holdReason, "RERA_EXPIRED");
// Registered or Not Applicable both satisfy the condition.
assert.equal(resolveEligibility({ ...eligibilityBase, reraStatus: "NOT_APPLICABLE" }).state, "READY");
// RERA is a Member condition; a Customer's Loyalty is never held for it.
assert.equal(
  resolveEligibility({
    ...eligibilityBase,
    type: "LOYALTY",
    milestonePercent: "100",
    memberStatus: null,
    reraStatus: null,
  }).state,
  "READY"
);
assert.equal(
  resolveEligibility({
    ...eligibilityBase,
    type: "LOYALTY",
    milestonePercent: "100",
    memberStatus: "DEACTIVATED",
    reraStatus: "EXPIRED",
  }).state,
  "READY",
  "a Customer's Loyalty does not carry the Member conditions"
);

/* ------------------------- AC-01 · classifying an already-approved Booking */

// Approved Changes §1 — an approved Customer Booking stays Customer business
// after the buyer becomes a Member. The rule that recovers a legacy row's
// classification must therefore never be able to answer from today's status.
{
  const APPROVED = new Date("2026-03-01T00:00:00Z");
  const base = {
    earliestDirectRuleVersion: null as string | null,
    hasAnyCommission: false,
    approvedAt: APPROVED as Date | null,
    memberActivationDate: null as Date | null,
  };
  const resolved = (d: ReturnType<typeof classifyApprovedBooking>) => {
    assert.ok(d.resolved, "expected a resolved classification");
    return d;
  };

  // The commission frozen at approval is the engine's own verdict.
  assert.equal(
    resolved(
      classifyApprovedBooking({ ...base, earliestDirectRuleVersion: "DIRECT/SELF_PURCHASE/3%@100" })
    ).classification,
    "MEMBER",
    "a self-purchase Direct means the buyer held an Active Member capability"
  );
  assert.equal(
    resolved(
      classifyApprovedBooking({ ...base, earliestDirectRuleVersion: "DIRECT/THIRD_PARTY/3%@25" })
    ).classification,
    "CUSTOMER",
    "a third-party Direct means they did not"
  );

  // Commission generated with no Direct component at all — a Sold By Customer
  // close, say. An Active Member buyer always produces a Direct, so this is not
  // one, and the rule must not fall through to the dates.
  assert.equal(
    resolved(classifyApprovedBooking({ ...base, hasAnyCommission: true })).classification,
    "CUSTOMER",
    "commission without a Direct component is Customer business"
  );

  // THE CASE THE PACK IS ABOUT. Approved as Customer business; the buyer was
  // activated as a Member afterwards. Recovery must still say CUSTOMER.
  const converted = classifyApprovedBooking({
    ...base,
    earliestDirectRuleVersion: "DIRECT/THIRD_PARTY/3%@25",
    memberActivationDate: new Date("2026-09-01T00:00:00Z"), // six months later
  });
  assert.equal(
    resolved(converted).classification,
    "CUSTOMER",
    "a later Member activation never reclassifies an approved Customer Booking"
  );
  assert.equal(resolved(converted).note, null, "and the two signals agree, so there is no note");

  // A Member who bought and has since been DEACTIVATED. The dates say MEMBER,
  // the commission says CUSTOMER because the engine read the real status. The
  // commission wins, and the disagreement is reported rather than buried.
  const deactivated = classifyApprovedBooking({
    ...base,
    earliestDirectRuleVersion: "DIRECT/THIRD_PARTY/3%@25",
    memberActivationDate: new Date("2025-01-01T00:00:00Z"), // before approval
  });
  assert.equal(resolved(deactivated).classification, "CUSTOMER", "the commission is authoritative");
  assert.match(
    resolved(deactivated).note ?? "",
    /authoritative/,
    "and the date disagreement is surfaced, not silently dropped"
  );

  // No commission at all — a first 3% Club direct purchase earns nothing. The
  // dates answer it, on either side of the approval date.
  assert.equal(
    resolved(classifyApprovedBooking(base)).classification,
    "CUSTOMER",
    "never activated is Customer business, with no date comparison needed"
  );
  assert.equal(
    resolved(
      classifyApprovedBooking({ ...base, memberActivationDate: new Date("2025-01-01T00:00:00Z") })
    ).classification,
    "MEMBER",
    "activated before approval, and nothing to contradict it"
  );
  assert.equal(
    resolved(
      classifyApprovedBooking({ ...base, memberActivationDate: new Date("2026-09-01T00:00:00Z") })
    ).classification,
    "CUSTOMER",
    "activated after approval is Customer business at the time it was approved"
  );

  // Activated on the approval date itself counts as a Member: activation cannot
  // be backdated (prd-complete §7.1), so it genuinely preceded the approval.
  assert.equal(
    resolved(classifyApprovedBooking({ ...base, memberActivationDate: APPROVED })).classification,
    "MEMBER",
    "the boundary is inclusive"
  );

  // Nothing to go on. Reported, never guessed.
  const unknown = classifyApprovedBooking({
    ...base,
    approvedAt: null,
    memberActivationDate: new Date("2025-01-01T00:00:00Z"),
  });
  assert.equal(unknown.resolved, false, "no commission and no approval date cannot be resolved");
  assert.match(
    unknown.resolved === false ? unknown.reason : "",
    /Nothing on the record says/,
    "and it says why rather than defaulting"
  );

  // No approval date but no activation either is still answerable.
  assert.equal(
    resolved(classifyApprovedBooking({ ...base, approvedAt: null })).classification,
    "CUSTOMER",
    "a buyer who was never a Member needs no approval date to classify"
  );
}

/* ---------------------------------------------------------- payment states */

assert.deepEqual(canMarkPaid("NOT_PAID", "READY", false), { ok: true });
assert.equal(canMarkPaid("NOT_PAID", "ON_HOLD", false).ok, false);
// AC-03 — Paid Early works before Ready, but only with a recorded MD approval.
assert.deepEqual(canMarkPaid("NOT_PAID", "MILESTONE_PENDING", true, true), { ok: true });
assert.match(
  asReason(canMarkPaid("NOT_PAID", "MILESTONE_PENDING", true)),
  /requires a recorded MD approval/,
  "Paid Early without approval is refused"
);
assert.equal(
  canMarkPaid("NOT_PAID", "ON_HOLD", true, false).ok,
  false,
  "an unapproved Paid Early is refused whatever the hold reason"
);
assert.deepEqual(
  canMarkPaid("NOT_PAID", "READY", false, false),
  { ok: true },
  "an ordinary Paid needs no MD approval — AC-03 changes Paid Early only"
);
assert.equal(
  canMarkPaid("PAID", "READY", true, true).ok,
  false,
  "an approval never reopens a record that is already Paid"
);
assert.equal(canMarkPaid("PAID", "READY", false).ok, false);
assert.match(
  asReason(canMarkPaid("PAID_EARLY", "READY", false)),
  /cannot be marked Paid again/,
  "Paid Early is never paid a second time"
);
assert.equal(canMarkPaid("CANCELLED", "READY", true, true).ok, false);
assert.equal(canMarkPaid("ACCOUNTS_ADJUSTMENT_REQUIRED", "READY", true, true).ok, false);
// Paid Early skips the milestone and a Recovery Review only: an approval never
// pays a deactivated Member or an unverified bank account.
assert.equal(canMarkPaid("NOT_PAID", "ON_HOLD", true, true, "MEMBER_DEACTIVATED").ok, false);
assert.equal(canMarkPaid("NOT_PAID", "ON_HOLD", true, true, "BANK_VERIFICATION_PENDING").ok, false);
assert.equal(canMarkPaid("NOT_PAID", "ON_HOLD", true, true, "RECOVERY_CIRCUMVENTION_REVIEW").ok, true);

// No second payment task once it is externally processed, and Paid Early is
// excluded from Not Paid totals.
assert.ok(needsPaymentTask("NOT_PAID", "READY"));
assert.ok(!needsPaymentTask("PAID_EARLY", "READY"), "no second task at the normal milestone");
assert.ok(!needsPaymentTask("NOT_PAID", "MILESTONE_PENDING"));
assert.ok(countsAsUnpaid("NOT_PAID") && !countsAsUnpaid("PAID_EARLY"));

// A later change moves an externally processed record to Accounts Adjustment
// Required; an unpaid one simply steps back. Nothing is deleted.
assert.equal(afterAffectingChange("PAID", "MILESTONE_LOST"), "ACCOUNTS_ADJUSTMENT_REQUIRED");
assert.equal(afterAffectingChange("PAID_EARLY", "CANCELLED_BEFORE_COMPLETION"), "ACCOUNTS_ADJUSTMENT_REQUIRED");
assert.equal(afterAffectingChange("NOT_PAID", "MILESTONE_LOST"), "NOT_PAID");
assert.equal(afterAffectingChange("NOT_PAID", "CANCELLED_BEFORE_COMPLETION"), "CANCELLED");
assert.equal(afterAffectingChange("NOT_PAID", "BENEFICIARY_CORRECTED"), "CANCELLED");
assert.equal(afterAffectingChange("CANCELLED", "MILESTONE_LOST"), "CANCELLED");

/* ================================================= Phase 5 — acquisition */

/* --------------------------------------------------- approval threshold */

assert.equal(MIN_PAYMENT_GIVEN_FOR_APPROVAL.toFixed(0), "20");
assert.deepEqual(canApproveAcquisition("20"), { ok: true }, "exactly 20% is enough");
assert.deepEqual(canApproveAcquisition("55.5"), { ok: true });
const underThreshold = canApproveAcquisition("19.9999");
assert.equal(underThreshold.ok, false);
assert.match(asReason(underThreshold), /at least 20% Payment Given/);
assert.equal(canApproveAcquisition("0").ok, false);

/* ------------------------------------------------- duplicate detection */

// PRD §11.5 — spaces, punctuation and case are all normalised away.
assert.equal(
  acquisitionDuplicateKey({ propertyName: "Green Valley", location: "Jaipur", propertyNumber: "Plot 12" }),
  acquisitionDuplicateKey({ propertyName: "green  valley", location: "JAIPUR", propertyNumber: "plot-12" }),
  "the same property normalises to the same key"
);
assert.notEqual(
  acquisitionDuplicateKey({ propertyName: "Green Valley", location: "Jaipur", propertyNumber: "12" }),
  acquisitionDuplicateKey({ propertyName: "Green Valley", location: "Jaipur", propertyNumber: "13" })
);
assert.throws(
  () => acquisitionDuplicateKey({ propertyName: "Green Valley", location: "", propertyNumber: "12" }),
  /all required/
);

const dupCandidate = {
  propertyName: "Green Valley",
  location: "Jaipur",
  propertyNumber: "12",
  sellerPersonId: "P-SELLER",
  areaSqFt: "1350",
};
assert.deepEqual(likelyDuplicateReasons(dupCandidate, dupCandidate).length, 5, "every signal matches itself");
assert.deepEqual(
  likelyDuplicateReasons(dupCandidate, { ...dupCandidate, sellerPersonId: "P-OTHER", areaSqFt: "900" }),
  ["same Property/Project Name", "same Location", "same Plot/Property Number"],
  "a different seller and area narrow the warning rather than silencing it"
);
assert.deepEqual(
  likelyDuplicateReasons(dupCandidate, { ...dupCandidate, propertyName: "Blue Ridge", location: "Ajmer", propertyNumber: "9" }),
  ["same Seller", "same Area"]
);

/* ------------------------------------------ approval and cancellation */

// prd-complete §17.6 — Available + RESALE, and Payment Pending while below 100%.
const acqApproved = plotStateAfterAcquisitionApproval("NONE", null, "40");
assert.equal(acqApproved.status, "AVAILABLE");
assert.equal(acqApproved.isResale, true);
assert.equal(acqApproved.message, PAYMENT_PENDING_MESSAGE);
assert.equal(plotStateAfterAcquisitionApproval("NONE", null, "100").message, null, "no message at 100%");

// PRD §15 — an active restriction still keeps the Plot Not Available, and the
// RESALE tag is independent of availability.
const acqRestricted = plotStateAfterAcquisitionApproval("PLEDGE", "Bank pledge", "100");
assert.equal(acqRestricted.status, "NOT_AVAILABLE");
assert.equal(acqRestricted.isResale, true, "RESALE is independent of availability");
assert.match(acqRestricted.message!, /Pledge: Bank pledge/);

// PRD §11.4 — with a buyer process the deal cannot simply be acqCancelled.
assert.deepEqual(cancelAcquisition(false), { ok: true });
const blockedCancel = cancelAcquisition(true);
assert.equal(blockedCancel.ok, false);
assert.match(asReason(blockedCancel), /Complete the acquisition or unwind the buyer process/);

// PRD §11.4 — an outside property we bought stays Not Available — Deal Cancelled.
const acqCancelled = plotStateAfterAcquisitionCancelled({ type: "PURCHASE_FOR_RESALE", status: "APPROVED", restore: null });
assert.equal(acqCancelled?.status, "NOT_AVAILABLE");
assert.equal(acqCancelled?.message, DEAL_CANCELLED_MESSAGE);
// A pending Buyback took nothing: its old sale still holds the Plot.
assert.equal(plotStateAfterAcquisitionCancelled({ type: "BUYBACK", status: "PENDING_APPROVAL", restore: null }), null);
// CR-016 — an approved one restores the old sale, and the Plot as the approval found it.
assert.deepEqual(
  plotStateAfterAcquisitionCancelled({ type: "BUYBACK", status: "APPROVED", restore: { status: "BOOKED", plotStatus: "BOOKED", plotIsResale: false } }),
  { status: "BOOKED", message: null, isResale: false }
);
// A snapshot taken before the Plot was recorded in it falls back to the sale's status.
assert.deepEqual(
  plotStateAfterAcquisitionCancelled({ type: "BUYBACK", status: "APPROVED", restore: { status: "PAYMENT_COMPLETED" } }),
  { status: "PAYMENT_COMPLETED", message: null, isResale: false }
);

/* --------------------------- PRD §11.3 Payment Given correction paths */

// Below 20% with no buyer process: the Plot goes Not Available and waits.
const belowNoBuyer = resolvePaymentGivenCorrection({
  previousPercent: "40",
  newPercent: "10",
  hasBuyerProcess: false,
});
assert.equal(belowNoBuyer.plotStatus, "NOT_AVAILABLE");
assert.equal(belowNoBuyer.managementActionRequired, false);
assert.match(belowNoBuyer.note, /returns to 20% or the deal is cancelled/);

// Below 20% with a buyer process: nothing is released, management decides.
const belowWithBuyer = resolvePaymentGivenCorrection({
  previousPercent: "40",
  newPercent: "10",
  hasBuyerProcess: true,
});
assert.equal(belowWithBuyer.plotStatus, null, "nothing is acqCancelled or released automatically");
assert.equal(belowWithBuyer.managementActionRequired, true);
assert.equal(belowWithBuyer.processMessage, "Selling Buyback/Resale Plot");

// From 100% to below: Payment Pending again and the Buying Commission steps back.
const fellFromFull = resolvePaymentGivenCorrection({
  previousPercent: "100",
  newPercent: "80",
  hasBuyerProcess: false,
});
assert.equal(fellFromFull.plotStatus, null);
assert.equal(fellFromFull.processMessage, PAYMENT_PENDING_MESSAGE);
assert.equal(fellFromFull.buyingCommissionMilestoneLost, true);
assert.equal(fellFromFull.newSaleCommissionOnHold, true);

// A correction that stays above 20% and below 100% is just progress.
const ordinary = resolvePaymentGivenCorrection({
  previousPercent: "60",
  newPercent: "45",
  hasBuyerProcess: false,
});
assert.equal(ordinary.plotStatus, null);
assert.equal(ordinary.buyingCommissionMilestoneLost, false);
assert.equal(ordinary.newSaleCommissionOnHold, true, "new-sale commission waits for 100%");

// Reaching 100% clears the pending message entirely.
const givenComplete = resolvePaymentGivenCorrection({
  previousPercent: "60",
  newPercent: "100",
  hasBuyerProcess: false,
});
assert.equal(givenComplete.processMessage, null);
assert.equal(givenComplete.newSaleCommissionOnHold, false);

/* ------------------------------------------------- Buying Commission */

const buying = {
  beneficiaryPersonId: "P-ARRANGER",
  sellerPersonId: "P-SELLER",
  buybackPartyPersonIds: ["P-BUYER", "P-COBUYER"],
  percent: "2",
};
assert.deepEqual(validateBuyingCommission(buying), { ok: true });

// SSOT §84 — Buying Commission is separate from sale-side benefits; 4.5% is fine.
assert.deepEqual(validateBuyingCommission({ ...buying, percent: "4.5" }), { ok: true });
assert.equal(validateBuyingCommission({ ...buying, percent: "0" }).ok, false);

// AC-04 — but it has a 5% cap of its own, enforced here rather than on a screen.
assert.equal(BUYING_CAP_PERCENT.toFixed(0), "5");
assert.deepEqual(
  validateBuyingCommission({ ...buying, percent: "5" }),
  { ok: true },
  "exactly 5% is inside the cap"
);
assert.match(
  asReason(validateBuyingCommission({ ...buying, percent: "5.0001" })),
  /capped at 5%/,
  "a hair above the cap is refused, judged on exact decimals"
);
assert.match(asReason(validateBuyingCommission({ ...buying, percent: "6" })), /capped at 5%/);
assert.match(asReason(validateBuyingCommission({ ...buying, percent: "100" })), /capped at 5%/);
assert.equal(
  validateBuyingCommission({ ...buying, percent: "-1" }).ok,
  false,
  "a negative percentage is refused before the cap is reached"
);

assert.match(
  asReason(validateBuyingCommission({ ...buying, beneficiaryPersonId: "P-SELLER" })),
  /cannot receive Buying Commission for arranging their own acquisition/
);
assert.match(
  asReason(validateBuyingCommission({ ...buying, beneficiaryPersonId: "P-COBUYER" })),
  /arranging their own return/
);

assert.ok(buyingCommissionMilestoneReached("100"));
assert.ok(!buyingCommissionMilestoneReached("99.9999"));

/* -------------------------------------------------------- Change Plot */

const changePlot = {
  fromProjectId: "PRJ-1",
  toProjectId: "PRJ-1",
  fromPlotId: "PLT-1",
  toPlotId: "PLT-2",
  toPlotStatus: "AVAILABLE" as const,
  toPlotRestriction: "NONE" as const,
  heldBySameCustomer: false,
  remark: "Buyer prefers the corner plot.",
};
assert.deepEqual(validateChangePlot(changePlot), { ok: true });

// PRD §5.3 — same Project only.
assert.match(
  asReason(validateChangePlot({ ...changePlot, toProjectId: "PRJ-2" })),
  /same Project only/
);
assert.match(asReason(validateChangePlot({ ...changePlot, remark: "  " })), /compulsory remark/);
assert.match(asReason(validateChangePlot({ ...changePlot, toPlotId: "PLT-1" })), /different Plot/);
assert.match(
  asReason(validateChangePlot({ ...changePlot, toPlotRestriction: "PLEDGE" })),
  /active restriction/
);
assert.match(
  asReason(validateChangePlot({ ...changePlot, toPlotStatus: "BOOKED" })),
  /not Available/
);
// The same Customer already holding the replacement may move onto it, and its
// Hold PLC snapshot is the one that carries (PRD §5.3).
assert.deepEqual(
  validateChangePlot({ ...changePlot, toPlotStatus: "HOLD", heldBySameCustomer: true }),
  { ok: true }
);
assert.equal(
  validateChangePlot({ ...changePlot, toPlotStatus: "HOLD", heldBySameCustomer: false }).ok,
  false,
  "someone else's Hold still blocks it"
);

// PRD §5.3 — the old Plot returns underThreshold its restriction and never gets RESALE.
const returnedPlot = plotStateAfterChangePlot("NONE", null);
assert.equal(returnedPlot.status, "AVAILABLE");
assert.equal(returnedPlot.isResale, false, "Change Plot adds no RESALE tag");
assert.equal(plotStateAfterChangePlot("NOT_FOR_SALE", "Owner instruction").status, "NOT_AVAILABLE");

/* =====================================================================
   Phase 6 — Allotment/Registry, Delivered, exports and Person Merge
   ===================================================================== */

const allotment = {
  route: "ALLOTMENT" as const,
  allotmentGiven: true,
  allotmentDate: new Date("2026-03-01"),
  allotmentNumber: "ALT-9001",
  allotmentGivenTo: "Ravi Kumar",
  pattaStatus: "YES" as const,
  pattaDate: new Date("2026-03-05"),
};
const registry = {
  route: "REGISTRY" as const,
  advocateName: "S. Menon",
  registryDate: new Date("2026-03-01"),
};

// PRD §4.2, §4.3 — each route needs its own complete field set.
assert.deepEqual(validateCompletion(allotment), { ok: true });
assert.deepEqual(validateCompletion(registry), { ok: true });
assert.equal(validateCompletion({ ...allotment, allotmentNumber: "  " }).ok, false);
assert.equal(validateCompletion({ ...allotment, allotmentGiven: false }).ok, false);
assert.equal(
  validateCompletion({ ...allotment, pattaStatus: "DONT_KNOW" }).ok,
  false,
  "a Patta Date cannot survive Don't Know"
);
assert.deepEqual(
  validateCompletion({ ...allotment, pattaStatus: "DONT_KNOW", pattaDate: null }),
  { ok: true }
);
assert.equal(validateCompletion({ ...registry, registryDate: null }).ok, false);

// prd-complete §18.2, §18.6 — the completion preconditions.
const buyer = {
  personId: "p1",
  aadhaarRecorded: true,
  dateOfBirth: new Date("1985-07-02"),
  address: "12 Lake Road",
};
const ready = {
  status: "PAYMENT_COMPLETED",
  activeProcess: "NONE",
  paymentReceivedPercent: "100",
  finalBuyers: [buyer],
  alreadyCompleted: false,
};
assert.deepEqual(readyForCompletion(ready), { ok: true });
assert.equal(
  readyForCompletion({ ...ready, paymentReceivedPercent: "99.5" }).ok,
  false,
  "delivery is blocked below 100% Payment Received"
);
assert.equal(readyForCompletion({ ...ready, status: "BOOKED" }).ok, false);
assert.equal(readyForCompletion({ ...ready, activeProcess: "REFUND_PENDING" }).ok, false);
assert.equal(
  readyForCompletion({ ...ready, alreadyCompleted: true }).ok,
  false,
  "Delivered happens once (PRD §4.4)"
);
assert.equal(readyForCompletion({ ...ready, finalBuyers: [] }).ok, false);
assert.equal(
  readyForCompletion({ ...ready, finalBuyers: [{ ...buyer, aadhaarRecorded: false }] }).ok,
  false
);
assert.equal(readyForCompletion({ ...ready, finalBuyers: [{ ...buyer, address: " " }] }).ok, false);

// PRD §12.1 — a single final buyer needs no share; several must total 100%.
assert.deepEqual(validateFinalBuyers([buyer]), { ok: true });
assert.equal(
  validateFinalBuyers([
    { ...buyer, sharePercent: "60" },
    { ...buyer, personId: "p2", sharePercent: "30" },
  ]).ok,
  false,
  "shares must total 100%"
);
assert.deepEqual(
  validateFinalBuyers([
    { ...buyer, sharePercent: "60" },
    { ...buyer, personId: "p2", sharePercent: "40" },
  ]),
  { ok: true }
);

// PRD §4.4 — only MD reopens a Delivered Booking, always with a reason.
assert.deepEqual(canReopenDelivered("MD", "Recorded against the wrong Plot."), { ok: true });
assert.equal(canReopenDelivered("CRM", "Wrong Plot.").ok, false);
assert.equal(canReopenDelivered("MD", "   ").ok, false);

// PRD §21 — exports stay masked; already-masked columns survive.
assert.deepEqual(
  maskExportRow({
    customer: "Ravi Kumar",
    primaryMobile: "9876543210",
    aadhaarCipher: "xxx",
    aadhaarLastFour: "4471",
    panStatus: "AVAILABLE",
    accountLastFour: "9921",
    ifsc: "HDFC0001234",
    percent: "3.00",
  }),
  {
    customer: "Ravi Kumar",
    primaryMobile: "••••",
    aadhaarCipher: "••••",
    aadhaarLastFour: "4471",
    panStatus: "AVAILABLE",
    accountLastFour: "9921",
    ifsc: "••••",
    percent: "3.00",
  }
);
assert.equal(maskExportRow({ panCipher: null }).panCipher, null, "an absent value stays absent");

// PRD §22 — two Active Members cannot merge; one must be deactivated first.
assert.equal(
  validateMergeRequest(
    { personId: "a", memberStatus: "ACTIVE" },
    { personId: "b", memberStatus: "ACTIVE" }
  ).ok,
  false
);
assert.deepEqual(
  validateMergeRequest(
    { personId: "a", memberStatus: "ACTIVE" },
    { personId: "b", memberStatus: "DEACTIVATED" }
  ),
  { ok: true }
);
assert.equal(validateMergeRequest({ personId: "a" }, { personId: "a" }).ok, false);

/* ---------------------------- Member experience (derived, never stored) */

// Nothing to show until the Member is activated.
assert.equal(experienceSince(null), null);
assert.equal(experienceSince(undefined), null);
// An activation dated in the future is not experience yet.
assert.equal(experienceSince(new Date("2026-09-01"), new Date("2026-08-21")), null);

// Activated today.
assert.deepEqual(experienceSince(new Date("2026-08-21"), new Date("2026-08-21")), {
  years: 0,
  months: 0,
  days: 0,
  label: "Less than a month",
  ago: "Today",
});

// The Member profile reads down to the day.
assert.equal(experienceSince(new Date("2025-05-18"), new Date("2026-08-21"))?.ago, "1 year 3 months 3 days ago");
assert.equal(experienceSince(new Date("2026-06-16"), new Date("2026-08-21"))?.ago, "2 months 5 days ago");
assert.equal(experienceSince(new Date("2026-08-20"), new Date("2026-08-21"))?.ago, "1 day ago");
assert.equal(experienceSince(new Date("2025-08-21"), new Date("2026-08-21"))?.ago, "1 year ago");
// A 31st counts its month from the shorter month's last day.
assert.equal(experienceSince(new Date("2026-01-31"), new Date("2026-03-01"))?.ago, "1 month 1 day ago");

assert.equal(
  experienceSince(new Date("2025-07-21"), new Date("2026-08-21"))?.label,
  "1 year 1 month",
  "thirteen months reads as one year and one month, singular"
);
assert.equal(
  experienceSince(new Date("2023-04-10"), new Date("2026-08-21"))?.label,
  "3 years 4 months"
);
assert.equal(
  experienceSince(new Date("2023-08-21"), new Date("2026-08-21"))?.label,
  "3 years",
  "on the anniversary itself the months are not mentioned"
);
assert.equal(
  experienceSince(new Date("2026-06-30"), new Date("2026-08-21"))?.label,
  "1 month",
  "a day short of the second month still reads as one"
);

// A 29 February Member gains the year on 28 February in a non-leap year.
assert.equal(experienceSince(new Date("2024-02-29"), new Date("2025-02-28"))?.years, 1);
assert.equal(experienceSince(new Date("2024-02-29"), new Date("2025-02-27"))?.years, 0);

// PRD §16.1 — activating a Project releases the inventory that was waiting on
// it, and nothing else. The two filters are the whole rule, so both directions
// are worth pinning: what must move, and what must be left exactly as it is.
assert.equal(releaseOnActivation("NOT_AVAILABLE", "NOT_YET_RELEASED"), "RELEASE");
assert.equal(
  releaseOnActivation("NOT_AVAILABLE", "NONE"),
  "RELEASE",
  "a Plot released and put back Not Available goes out again"
);

// Somebody decided these about one Plot. A Project-wide action does not undo them.
assert.equal(releaseOnActivation("NOT_AVAILABLE", "NOT_FOR_SALE"), "RESTRICTED");
assert.equal(releaseOnActivation("NOT_AVAILABLE", "PLEDGE"), "RESTRICTED");

// Anything already in play is untouched, whatever its restriction says.
for (const status of [
  "AVAILABLE",
  "HOLD",
  "WAITING_FOR_BOOKING_APPROVAL",
  "BOOKED",
  "PAYMENT_COMPLETED",
  "REFUND_PENDING",
  "DELIVERED",
] as const) {
  assert.equal(
    releaseOnActivation(status, "NONE"),
    "ALLOCATED",
    `${status} is never rewritten by a Project activation`
  );
}

// The release and the sale gate must agree: every Plot activation makes
// Available has to be one canAllocate then accepts, or the screen offers a Plot
// the next click refuses.
assert.equal(releaseOnActivation("NOT_AVAILABLE", "NOT_YET_RELEASED"), "RELEASE");
assert.deepEqual(canAllocate("AVAILABLE", "NONE", "ACTIVE"), { ok: true });

// The row must not offer what the next click refuses. An Unreleased Project
// blocks every Hold and Booking (canAllocate), so an Available badge inside one
// would be a promise nothing can keep.
assert.deepEqual(displayStatus("AVAILABLE", "SETUP_NOT_ACTIVE"), {
  status: "NOT_AVAILABLE",
  because: "Project is Unreleased",
});
assert.deepEqual(displayStatus("AVAILABLE", "ACTIVE"), {
  status: "AVAILABLE",
  because: null,
});

// Everything else keeps its own word, Unreleased Project or not — those states
// are more specific than "not available" and stay true regardless.
for (const status of ["HOLD", "BOOKED", "DELIVERED", "NOT_AVAILABLE"] as const) {
  assert.equal(
    displayStatus(status, "SETUP_NOT_ACTIVE").status,
    status,
    `${status} is not rewritten by an Unreleased Project`
  );
}

// And the tie between the two: wherever the row still says Available, the sale
// gate must actually agree. This is the pair that would drift apart silently.
for (const projectStatus of ["SETUP_NOT_ACTIVE", "ACTIVE", "SOLD_OUT", "COMPLETED"] as const) {
  const shown = displayStatus("AVAILABLE", projectStatus);
  if (shown.status === "AVAILABLE") {
    assert.equal(
      canAllocate("AVAILABLE", "NONE", projectStatus).ok,
      true,
      `a row reading Available under ${projectStatus} must really be allocatable`
    );
  }
}

// A Project link becomes an href on a page other people open, so the scheme is
// the whole check: javascript: runs on click and data: can carry a document.
assert.equal(normaliseLink("", "Location link"), null, "empty is not a link, it is no link");
assert.equal(normaliseLink(null, "Location link"), null);
assert.equal(normaliseLink("  https://maps.app.goo.gl/x  ", "Location link"), "https://maps.app.goo.gl/x");
assert.equal(normaliseLink("http://example.com/a", "Drive link"), "http://example.com/a");

for (const bad of [
  "javascript:alert(1)",
  "JavaScript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "file:///etc/passwd",
]) {
  assert.throws(() => normaliseLink(bad, "Drive link"), /Drive link/, `${bad} is refused`);
}
// Not a URL at all, which is what a pasted place name looks like.
assert.throws(() => normaliseLink("Ajmer Road, Jaipur", "Location link"), /full link/);

// Park and Playground are one charge with two rows. The rows exist so a Plot's
// own facing can be told apart afterwards; the charge must not double.
assert.equal(greenAreaLabel(true, false), "Park facing");
assert.equal(greenAreaLabel(false, true), "Playground facing");
assert.equal(greenAreaLabel(true, true), "Park and Playground facing");

const greenPair = [
  { category: "PARK_FACING" as const, threshold: null, percent: "5" },
  { category: "PLAYGROUND_FACING" as const, threshold: null, percent: "5" },
];

// One side each, and greenBoth configured: still one charge, named for greenBoth.
const greenBoth = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "PARK" },
    { side: "EAST", kind: "PLAYGROUND" },
  ] as never,
  greenPair
);
assert.equal(greenBoth.components.length, 1, "a Plot facing greenBoth is charged once, not twice");
assert.equal(greenBoth.totalPercent.toString(), "5");
assert.equal(greenBoth.components[0].label, "Park and Playground facing");

// Park only.
const greenParkOnly = buildPlcSnapshot([{ side: "NORTH", kind: "PARK" }] as never, greenPair);
assert.equal(greenParkOnly.components[0].label, "Park facing");
assert.equal(greenParkOnly.totalPercent.toString(), "5");

// Playground only — this could not even be configured before, because
// PLAYGROUND_FACING was missing from PLC_CATEGORY_ORDER and a category absent
// from it is dropped from the snapshot without a word.
const greenPlayOnly = buildPlcSnapshot([{ side: "SOUTH", kind: "PLAYGROUND" }] as never, greenPair);
assert.equal(greenPlayOnly.components[0].label, "Playground facing");
assert.equal(greenPlayOnly.totalPercent.toString(), "5");

// Two park sides are still one charge (plc-location-charge.md §2.3).
const greenTwoParks = buildPlcSnapshot(
  [
    { side: "NORTH", kind: "PARK" },
    { side: "SOUTH", kind: "PARK" },
  ] as never,
  greenPair
);
assert.equal(greenTwoParks.totalPercent.toString(), "5", "the same category on two sides charges once");

// Compass shorthand is display only — the stored evidence keeps the full word,
// so this has to work on any string the snapshot happens to hold.
assert.equal(shortSides("North, East facing"), "N, E facing");
assert.equal(shortSides("North, South, East, West open"), "N, S, E, W open");
assert.equal(shortSides("2 open sides"), "2 open sides", "nothing to shorten is left alone");
// Only the whole word, or "Northgate Road" would become "Ngate Road".
assert.equal(shortSides("Northgate Road facing"), "Northgate Road facing");
assert.equal(shortSides("Eastern Avenue"), "Eastern Avenue");

/* -------------------------------------- Location Charge for: the catalogue */

const SIDES = ["NORTH", "EAST", "SOUTH", "WEST"] as const;
const open = (...sides: (typeof SIDES)[number][]) =>
  SIDES.map((side) => ({ side, kind: sides.includes(side) ? "ROAD" : "PLOT" }));

assert.deepEqual(locationChargeLabel(open("NORTH") as never), ["NORTH FACING"]);
assert.deepEqual(locationChargeLabel(open("WEST") as never), ["WEST FACING"]);
// Two adjacent sides are a corner, always named North or South first.
assert.deepEqual(locationChargeLabel(open("EAST", "NORTH") as never), ["NORTH-EAST CORNER"]);
assert.deepEqual(locationChargeLabel(open("WEST", "SOUTH") as never), ["SOUTH-WEST CORNER"]);
// Two opposite sides are a through Plot, not a corner.
assert.deepEqual(locationChargeLabel(open("NORTH", "SOUTH") as never), ["NORTH-SOUTH TWO SIDE OPEN"]);
assert.deepEqual(locationChargeLabel(open("EAST", "WEST") as never), ["EAST-WEST TWO SIDE OPEN"]);
// Three open sides are named by the one that is closed.
assert.deepEqual(locationChargeLabel(open("NORTH", "EAST", "SOUTH") as never), [
  "N-E-S THREE SIDE OPEN",
]);
assert.deepEqual(locationChargeLabel(open("EAST", "NORTH", "WEST") as never), [
  "E-N-W THREE SIDE OPEN",
]);
assert.deepEqual(locationChargeLabel(open(...SIDES) as never), ["N-E-S-W FOUR SIDE OPEN"]);
assert.deepEqual(locationChargeLabel(open() as never), ["NO OPEN SIDE"]);

// A green side adds one line and never changes the one above it. Park and
// Playground are two catalogue categories, so each is named for what it is.
assert.deepEqual(
  locationChargeLabel([
    { side: "NORTH", kind: "ROAD" },
    { side: "EAST", kind: "PARK" },
    { side: "SOUTH", kind: "PLOT" },
    { side: "WEST", kind: "PLOT" },
  ] as never),
  ["NORTH FACING", "PARK FACING"],
  "a park beside the road is park facing: not a corner, not two side open"
);
// Nothing open but a playground: the green line alone, not "NO OPEN SIDE" too.
assert.deepEqual(
  locationChargeLabel([
    { side: "NORTH", kind: "PLAYGROUND" },
    { side: "EAST", kind: "PLOT" },
    { side: "SOUTH", kind: "PLOT" },
    { side: "WEST", kind: "PLOT" },
  ] as never),
  ["PLAYGROUND FACING"]
);
// A Plot on both keeps both lines, in catalogue order.
assert.deepEqual(
  locationChargeLabel([
    { side: "NORTH", kind: "PARK" },
    { side: "EAST", kind: "PLAYGROUND" },
    { side: "SOUTH", kind: "PLOT" },
    { side: "WEST", kind: "PLOT" },
  ] as never),
  ["PARK FACING", "PLAYGROUND FACING"]
);

/*
 * The whole vocabulary, and nothing outside it: every one of the sixteen
 * open/closed combinations, with and without a green side, must land on one of
 * the thirty-one names below — thirty from the catalogue plus the closed Plot.
 */
const CATALOGUE = new Set([
  "NO OPEN SIDE",
  "NORTH FACING",
  "SOUTH FACING",
  "EAST FACING",
  "WEST FACING",
  "NORTH-EAST CORNER",
  "NORTH-WEST CORNER",
  "SOUTH-EAST CORNER",
  "SOUTH-WEST CORNER",
  "NORTH-SOUTH TWO SIDE OPEN",
  "EAST-WEST TWO SIDE OPEN",
  // Two adjacent open sides that are not both roads (Parking, a Path or a
  // Facility beside a road).
  "NORTH-EAST TWO SIDE OPEN",
  "NORTH-WEST TWO SIDE OPEN",
  "SOUTH-EAST TWO SIDE OPEN",
  "SOUTH-WEST TWO SIDE OPEN",
  "N-E-S THREE SIDE OPEN",
  "N-W-S THREE SIDE OPEN",
  "E-S-W THREE SIDE OPEN",
  "E-N-W THREE SIDE OPEN",
  "N-E-S-W FOUR SIDE OPEN",
]);
const produced = new Set<string>();
for (let mask = 0; mask < 16; mask++) {
  for (const green of [false, true]) {
    // A green side is faced, not open (owner, 1 Dec 2026), so the park goes on
    // the first side this mask leaves closed — a Plot open on all four has no
    // green twin.
    const firstClosed = [0, 1, 2, 3].find((i) => !(mask & (1 << i)));
    if (green && firstClosed === undefined) continue;
    const boundaries = SIDES.map((side, i) => ({
      side,
      kind: mask & (1 << i) ? "ROAD" : green && i === firstClosed ? "PARK" : "PLOT",
    }));
    const lines = locationChargeLabel(boundaries as never);
    const position = lines.filter((line) => line !== "PARK FACING");
    if (position.length) assert.ok(CATALOGUE.has(position[0]), `${position[0]} is not in the catalogue`);
    assert.equal(lines.includes("PARK FACING"), green, "the park adds its own line and nothing else");
    produced.add(lines.join(" / "));
  }
}
assert.equal(produced.size, 31, "fifteen named positions plus the closed Plot, each but the four-side-open one with a green twin");

/* ------------------------------------------ what a committed Plot still allows */

// Unallocated inventory is the Plot's own to correct.
for (const status of ["NOT_AVAILABLE", "AVAILABLE"] as const) {
  assert.equal(canEditPlotDetails(status), true, `${status} is still editable`);
  assert.equal(canSetRestriction(status), true, `${status} can still be restricted`);
}

// A Hold answers "may this be sold", so a restriction has nothing left to say;
// the Plot's own measurements are still correctable until a Booking freezes them.
assert.equal(canSetRestriction("HOLD"), false, "a held Plot is already allocated");
assert.equal(canEditPlotDetails("HOLD"), true, "a Hold does not freeze the measurements");

// From the submitted request onward the Plot is inside a Booking snapshot.
for (const status of [
  "WAITING_FOR_BOOKING_APPROVAL",
  "BOOKED",
  "PAYMENT_COMPLETED",
  "REFUND_PENDING",
  "DELIVERED",
] as const) {
  assert.equal(canEditPlotDetails(status), false, `${status} freezes the Plot details`);
  // Owner, 2 Dec 2026: the MD corrects a booked Plot too (its frozen Location Charge follows); others still may not.
  assert.equal(canEditPlotDetails(status, "MD"), true, `MD corrects a ${status} Plot`);
  assert.equal(canEditPlotDetails(status, "CRM"), false, `CRM may not correct a ${status} Plot`);
  assert.equal(canSetRestriction(status), false, `${status} is past restricting`);
}

/* ------------------------------------------------ finding one Person, fast */

// The id leads the label, because that is what staff type in full.
assert.equal(
  personLabel({ fullName: "Samir Sain", primaryMobile: "9876543210", customerId: "CUS-3390" }),
  "CUS-3390 · Samir Sain · 9876543210"
);
// A Person with neither profile is still a name and a number, not a blank.
assert.equal(personLabel({ fullName: "Walk In", mobileMasked: "98****3210" }), "Walk In · 98****3210");
// mobileMasked wins over the raw number when a screen passes both.
assert.equal(
  personLabel({ fullName: "A", mobileMasked: "98****10", primaryMobile: "9876543210" }),
  "A · 98****10"
);

// A field headed Member leads with the Member ID, so typing it ranks the row
// first; a Person who is both still shows both ids either way.
const bothIds = { fullName: "Samir Sain", mobileMasked: "98****10", customerId: "CUS-3390", memberId: "MEM-0012" };
assert.equal(personLabel(bothIds), "CUS-3390 · MEM-0012 · Samir Sain · 98****10");
assert.equal(personLabel(bothIds, "MEMBER"), "MEM-0012 · CUS-3390 · Samir Sain · 98****10");
assert.equal(
  matchPeople([{ id: "b", label: personLabel(bothIds, "MEMBER") }], "mem-0012").length,
  1,
  "a Member ID finds the row it leads"
);

const directory = [
  { id: "1", label: "CUS-0001 · Anita Rao · 98****11" },
  { id: "2", label: "CUS-3390 · Samir Sain · 98****10" },
  { id: "3", label: "MEM-0012 · Sain Enterprises · 98****12" },
];

// Every word must appear, in any order.
assert.deepEqual(matchPeople(directory, "sain 3390").map((o) => o.id), ["2"]);
assert.deepEqual(matchPeople(directory, "3390 sain").map((o) => o.id), ["2"]);
// A word nobody has matches nobody — never "everyone" by accident.
assert.deepEqual(matchPeople(directory, "sain zzz"), []);
// An empty query is the whole list, so opening the picker shows everyone.
assert.equal(matchPeople(directory, "   ").length, 3);

// The id typed in full ranks first even though the name matches two rows.
assert.deepEqual(matchPeople(directory, "sain").map((o) => o.id), ["2", "3"]);
assert.equal(matchPeople(directory, "mem-0012")[0].id, "3", "an id prefix wins the top");
assert.equal(matchPeople(directory, "cus")[0].id, "1", "ties keep the caller's order");

// The cap is a cap, not a filter: nothing below it is lost, only unlisted.
assert.equal(matchPeople(directory, "", 2).length, 2);

/* --------------------------------- a percentage column a form cannot overfill */

// The same rule holds wherever a column of percentages has to reach exactly
// 100 — ownership shares and a Payment Given schedule are the same arithmetic.
assert.equal(percentSum(["25", "75"]), 100);
assert.equal(percentSum(["", "60"]), 60, "a blank counts as nothing");
assert.equal(percentRoom(["25", "75"], 1), 75, "the field being typed frees its own value");
// Typing past the remainder lands on the remainder, so the schedule can never
// be built past 100 in the first place.
assert.equal(capPercent(["60", ""], 1, "80"), "40");
assert.equal(capPercent(["60", ""], 1, "150"), "40");
assert.equal(capPercent(["100", ""], 1, "5"), "0");
assert.equal(capPercent(["25", "75"], 0, "30"), "25", "an instalment cannot grow past the rest");

/* ------------------------------------------- shares a form cannot overfill */

// The total is what a percentage field reads, not what a float holds.
assert.equal(shareSum([{ sharePercent: "33.33" }, { sharePercent: "33.33" }, { sharePercent: "33.34" }]), 100);
assert.equal(shareSum([{ sharePercent: "" }, { sharePercent: "60" }]), 60, "a blank counts as nothing");

// What is left is 100 minus everyone else, never the row's own share.
const two = [{ sharePercent: "60" }, { sharePercent: "40" }];
assert.equal(shareRoom(two, 0), 60, "the row being edited frees its own share");
assert.equal(shareRoom([{ sharePercent: "100" }, { sharePercent: "" }], 1), 0, "nothing left to give");

// Typing past the remainder lands on the remainder, not on a total above 100.
assert.equal(capShare([{ sharePercent: "60" }, { sharePercent: "" }], 1, "80"), "40");
assert.equal(capShare([{ sharePercent: "60" }, { sharePercent: "" }], 1, "25"), "25", "under the cap is untouched");
assert.equal(capShare([{ sharePercent: "100" }, { sharePercent: "" }], 1, "5"), "0");
const sharesOf = (rows: { sharePercent: string }[]) => rows.map((r) => r.sharePercent);
const blankShares = (n: number) => Array.from({ length: n }, () => ({ sharePercent: "" }));
assert.deepEqual(sharesOf(fillShares(blankShares(2), 0, "60")), ["60", "40"], "the last buyer takes what is left");
assert.deepEqual(sharesOf(fillShares([{ sharePercent: "6" }, { sharePercent: "94" }], 0, "60")), ["60", "40"], "and gives way as more is typed");
assert.deepEqual(sharesOf(fillShares([{ sharePercent: "60" }, { sharePercent: "40" }], 1, "25")), ["60", "25"], "typing the last moves nobody else");
assert.deepEqual(sharesOf(fillShares([{ sharePercent: "50" }, { sharePercent: "" }, { sharePercent: "50" }], 1, "80")), ["50", "50", "0"], "never over 100");
assert.deepEqual(sharesOf(splitEqually(blankShares(2))), ["50", "50"]);
assert.deepEqual(sharesOf(splitEqually(blankShares(3))), ["33.3333", "33.3333", "33.3334"]);
for (let n = 2; n <= 12; n++) assert.equal(shareSum(splitEqually(blankShares(n))), 100, `${n} equal shares make 100`);
// Blank stays blank: a sole buyer leaves it empty and is treated as 100%.
assert.equal(capShare([{ sharePercent: "" }], 0, ""), "");
assert.equal(capShare([{ sharePercent: "" }], 0, "  "), "");
// Nonsense and negatives never reach the server as a share.
assert.equal(capShare([{ sharePercent: "" }], 0, "abc"), "");
assert.equal(capShare([{ sharePercent: "" }], 0, "-5"), "0");
// Editing a row down and back up is not blocked by its own old value.
assert.equal(capShare([{ sharePercent: "40" }, { sharePercent: "60" }], 0, "40"), "40");

// However many buyers there are, the cap is still the whole remainder.
const five = [
  { sharePercent: "20" },
  { sharePercent: "20" },
  { sharePercent: "20" },
  { sharePercent: "20" },
  { sharePercent: "" },
];
assert.equal(shareRoom(five, 4), 20, "four at 20% leave 20% for the fifth");
assert.equal(capShare(five, 4, "90"), "20", "the fifth cannot take more than is left");
assert.equal(capShare(five, 4, "20"), "20");
assert.equal(shareSum([...five.slice(0, 4), { sharePercent: "20" }]), 100);
// A sixth buyer added onto a full 100% can only take nothing until room is made.
assert.equal(shareRoom([...five.slice(0, 4), { sharePercent: "20" }, { sharePercent: "" }], 5), 0);

// Shares are typed and stored to four places, so the total and the room are
// read to four: 33.333 × 3 is not 100, and a 33.334 is not capped to 33.33.
const thirds = [{ sharePercent: "33.333" }, { sharePercent: "33.333" }, { sharePercent: "" }];
assert.equal(shareSum([...thirds.slice(0, 2), { sharePercent: "33.333" }]), 99.999);
assert.equal(shareRoom(thirds, 2), 33.334);
assert.equal(capShare(thirds, 2, "33.334"), "33.334");
assert.equal(shareSum([...thirds.slice(0, 2), { sharePercent: "33.334" }]), 100);


/* ------------------------------------- Plot Rate & Area Calculator */

// The area rule is calculateAreas() and nothing else — the calculator reads
// what it produced rather than deriving a second set of numbers.
{
  const regular = calculateAreas({ kind: "REGULAR", widthFt: "30", lengthFt: "50" });
  assert.equal(regular.areaSqFt.toFixed(2), "1500.00", "30 x 50 ft is 1,500 Sq. Ft.");
  assert.equal(regular.areaSqYd.toFixed(4), "166.6667", "and 166.6667 Sq. Yd.");
  assert.equal(regular.areaSqM.toFixed(2), "139.35", "and 139.35 Sq. M.");

  // A rate per Sq. Ft. uses the Sq. Ft. area, and only that one.
  const perFt = calculateRate({
    rateType: "SQ_FT",
    rate: "2000",
    areaSqFt: regular.areaSqFt,
    areaSqYd: regular.areaSqYd,
  });
  assert.ok(perFt.ok);
  assert.equal(perFt.total.toFixed(2), "3000000.00", "1,500 Sq. Ft. at Rs 2,000");
  assert.equal(formatRupees(perFt.total), "\u20b930,00,000.00", "Indian grouping");

  // A rate per Sq. Yd. uses the Sq. Yd. area. Switching the type switches the
  // area with it — the two are never multiplied together.
  const perYd = calculateRate({
    rateType: "SQ_YD",
    rate: "18000",
    areaSqFt: regular.areaSqFt,
    areaSqYd: regular.areaSqYd,
  });
  assert.ok(perYd.ok);
  assert.equal(perYd.total.toFixed(2), "3000000.60", "166.6667 Sq. Yd. at Rs 18,000");
  assert.notEqual(perFt.total.toString(), perYd.total.toString());
  assert.equal(perFt.unit, "Sq. Ft.");
  assert.equal(perYd.unit, "Sq. Yd.");
}

// Decimal dimensions and a decimal rate both carry through.
{
  const areas = calculateAreas({ kind: "REGULAR", widthFt: "30.25", lengthFt: "20.75" });
  assert.equal(areas.areaSqFt.toFixed(4), "627.6875");
  const out = calculateRate({
    rateType: "SQ_FT",
    rate: "2150.75",
    areaSqFt: areas.areaSqFt,
    areaSqYd: areas.areaSqYd,
  });
  assert.ok(out.ok);
  assert.equal(out.total.toFixed(2), "1349998.89");
}

// An irregular Plot calculates on its approved exact area, and the stored
// width and length are not part of it.
{
  const exact = calculateAreas({
    kind: "EXACT",
    exactAreaSqFt: "1442",
    reason: "Surveyed after the boundary correction.",
  });
  assert.equal(exact.areaSqFt.toFixed(2), "1442.00");
  const out = calculateRate({
    rateType: "SQ_FT",
    rate: "2000",
    areaSqFt: exact.areaSqFt,
    areaSqYd: exact.areaSqYd,
  });
  assert.ok(out.ok);
  assert.equal(out.total.toFixed(2), "2884000.00");
}

// Zero and negative dimensions are refused by the existing area rule, so the
// calculator never gets an area to charge against.
assert.throws(
  () => calculateAreas({ kind: "REGULAR", widthFt: "0", lengthFt: "50" }),
  /greater than zero/
);
assert.throws(
  () => calculateAreas({ kind: "REGULAR", widthFt: "30", lengthFt: "-5" }),
  /greater than zero/
);

// A rate has to be a positive number, and every other shape a number input can
// hold is a refusal with a reason rather than a NaN on the screen.
{
  const area = { areaSqFt: "1500", areaSqYd: "166.6667" };
  const refused = (rate: string) => {
    const out = calculateRate({ rateType: "SQ_FT", rate, ...area });
    assert.equal(out.ok, false, `rate ${JSON.stringify(rate)} must be refused`);
    return out.ok ? "" : out.reason;
  };
  assert.match(refused("0"), /greater than zero/);
  assert.match(refused("-1"), /greater than zero/);
  assert.match(refused("-0.5"), /greater than zero/);
  assert.match(refused(""), /required/);
  assert.match(refused("   "), /required/);
  assert.match(refused("abc"), /must be a number/);
  assert.match(refused("Infinity"), /must be a number/);
  assert.match(refused("-Infinity"), /must be a number/);
  assert.match(refused("NaN"), /must be a number/);

  // 1e400 is not Infinity here: Decimal carries arbitrary precision, so an
  // absurd rate is still an exact number and is allowed to be one.
  const huge = calculateRate({ rateType: "SQ_FT", rate: "1e400", ...area });
  assert.ok(huge.ok, "a very large rate is a number, not an overflow");

  // A Rate Type is required, and nothing else is one.
  const noType = calculateRate({ rateType: "" as never, rate: "2000", ...area });
  assert.equal(noType.ok, false);
  assert.match(noType.ok ? "" : noType.reason, /Rate Type/);

  // No area means no calculation — a Plot with neither dimensions nor an exact
  // area cannot be charged against.
  const noArea = calculateRate({ rateType: "SQ_FT", rate: "2000", areaSqFt: "", areaSqYd: "" });
  assert.equal(noArea.ok, false);
  assert.match(noArea.ok ? "" : noArea.reason, /Area/);
}

// A commission percentage typed by hand on the calculator.
{
  assert.equal(parsePercent("3")?.toString(), "3");
  assert.equal(parsePercent(" 0.25 ")?.toString(), "0.25");
  // Zero is a real band rate — a network position past 9 earns exactly that.
  assert.equal(parsePercent("0")?.toString(), "0");
  assert.equal(parsePercent("100")?.toString(), "100");
  for (const bad of ["", "   ", "abc", "-1", "100.01", "NaN", "Infinity"]) {
    assert.equal(parsePercent(bad), null, `${bad || "blank"} is not a percentage`);
  }
}

// Very large dimensions stay exact rather than drifting into float noise.
{
  const areas = calculateAreas({ kind: "REGULAR", widthFt: "12000", lengthFt: "9500" });
  const out = calculateRate({
    rateType: "SQ_FT",
    rate: "7500",
    areaSqFt: areas.areaSqFt,
    areaSqYd: areas.areaSqYd,
  });
  assert.ok(out.ok);
  assert.equal(out.total.toFixed(2), "855000000000.00");
  assert.equal(formatRupees(out.total), "\u20b98,55,00,00,00,000.00");
}

// Grouping is Indian at every scale, and paise are kept.
assert.equal(formatRupees("0.5"), "\u20b90.50");
assert.equal(formatRupees("999"), "\u20b9999.00");
assert.equal(formatRupees("1000"), "\u20b91,000.00");
assert.equal(formatRupees("100000"), "\u20b91,00,000.00");
assert.equal(formatRupees("30000000"), "\u20b93,00,00,000.00");

/* --------------------------------------------------- land inquiry (spec §32) */

// The source is a discriminated union, and the database CHECK says the same
// thing. Every wrong pairing has to be refused here, or the constraint is the
// first thing that notices.
assert.equal(
  validateReceivedFrom({ receivedFrom: "MEMBER", sourcePersonId: "p1", anotherDealerMobile: null }),
  null
);
assert.match(
  validateReceivedFrom({ receivedFrom: "MEMBER", sourcePersonId: null, anotherDealerMobile: null }) ?? "",
  /Select the Member/
);
assert.match(
  validateReceivedFrom({ receivedFrom: "MEMBER", sourcePersonId: "p1", anotherDealerMobile: "9876543210" }) ?? "",
  /applies only to an Another Dealer/
);
assert.equal(
  validateReceivedFrom({
    receivedFrom: "ANOTHER_DEALER",
    sourcePersonId: null,
    anotherDealerMobile: "+91 98765-43210",
    anotherDealerName: "Ramesh Property Dealers",
  }),
  null,
  "a dealer mobile is accepted the way people type it"
);
assert.match(
  validateReceivedFrom({
    receivedFrom: "ANOTHER_DEALER",
    sourcePersonId: "p1",
    anotherDealerMobile: "9876543210",
    anotherDealerName: "Ramesh Property Dealers",
  }) ?? "",
  /never a Person on file/,
  "an Another Dealer inquiry can never carry a Person id"
);
assert.match(
  validateReceivedFrom({
    receivedFrom: "ANOTHER_DEALER",
    sourcePersonId: null,
    anotherDealerMobile: "12345",
    anotherDealerName: "Ramesh Property Dealers",
  }) ?? "",
  /valid 10-digit/
);

// A number with nobody attached is a call nobody can make twice.
assert.match(
  validateReceivedFrom({
    receivedFrom: "ANOTHER_DEALER",
    sourcePersonId: null,
    anotherDealerMobile: "9876543210",
    anotherDealerName: "  ",
  }) ?? "",
  /dealer's name/
);

// And the name is as inquiry-local as the mobile: neither belongs anywhere else.
assert.match(
  validateReceivedFrom({
    receivedFrom: "MEMBER",
    sourcePersonId: "p1",
    anotherDealerMobile: null,
    anotherDealerName: "Ramesh Property Dealers",
  }) ?? "",
  /applies only to an Another Dealer/
);
assert.equal(
  validateReceivedFrom({
    receivedFrom: "THREE_PERCENT_CLUB",
    sourcePersonId: null,
    anotherDealerMobile: null,
  }),
  null,
  "a 3% Club inquiry is the company's own and names nobody"
);
assert.equal(normaliseMobile("+91 98765 43210"), "9876543210");
assert.equal(normaliseMobile("09876543210"), "9876543210", "a trunk 0 is dropped");

// Spec §22 — Working with a Rejected / Closed stage is the one invalid pair.
assert.equal(isValidStatusStage("WORKING", "NEGOTIATION"), true);
assert.equal(isValidStatusStage("CLOSED", "REJECTED_CLOSED"), true);
assert.equal(isValidStatusStage("CLOSED", "APPROVED_FOR_ACQUISITION"), true);
assert.equal(isValidStatusStage("WORKING", "REJECTED_CLOSED"), false);

// Spec §21 — one step forward is ordinary; a skip or a step back is a decision
// and carries its reason. Rejected / Closed takes the Status with it.
{
  const forward = planStageChange({ status: "WORKING", from: "NEW", to: "DOCUMENTS_PENDING", reason: "" });
  assert.ok(forward.ok && forward.nextStatus === "WORKING" && !forward.reasonRequired);

  const skip = planStageChange({ status: "WORKING", from: "NEW", to: "NEGOTIATION", reason: "" });
  assert.ok(!skip.ok && /Skipping a stage/.test(skip.error));
  assert.ok(planStageChange({ status: "WORKING", from: "NEW", to: "NEGOTIATION", reason: "Arrived advanced" }).ok);
  // Approving skips the ladder with nothing said; moving back out of it still needs a reason.
  const approve = planStageChange({ status: "WORKING", from: "NEW", to: "APPROVED_FOR_ACQUISITION", reason: "" });
  assert.ok(approve.ok && !approve.reasonRequired);
  assert.ok(!planStageChange({ status: "WORKING", from: "APPROVED_FOR_ACQUISITION", to: "NEW", reason: "" }).ok);

  const back = planStageChange({ status: "WORKING", from: "NEGOTIATION", to: "SITE_VISIT", reason: "" });
  assert.ok(!back.ok && /back a stage/.test(back.error));

  const closed = planStageChange({ status: "WORKING", from: "NEW", to: "REJECTED_CLOSED", reason: "Owner withdrew" });
  assert.ok(closed.ok && closed.nextStatus === "CLOSED");
  assert.ok(!planStageChange({ status: "WORKING", from: "NEW", to: "REJECTED_CLOSED", reason: " " }).ok);

  // A Closed inquiry does not move until MD reopens it.
  assert.ok(!planStageChange({ status: "CLOSED", from: "REJECTED_CLOSED", to: "NEW", reason: "x" }).ok);
}

// Reopening a rejected inquiry has to land on a stage it can actually work at.
assert.ok(!planReopen({ stage: "REJECTED_CLOSED", restoredStage: null, reason: "Owner returned" }).ok);
assert.ok(
  !planReopen({ stage: "REJECTED_CLOSED", restoredStage: "REJECTED_CLOSED", reason: "Owner returned" }).ok
);
assert.ok(planReopen({ stage: "REJECTED_CLOSED", restoredStage: "NEGOTIATION", reason: "Owner returned" }).ok);
assert.ok(!planReopen({ stage: "REJECTED_CLOSED", restoredStage: "NEW", reason: "  " }).ok);

// Spec §11 — the metric conversions are the exact published factors, and there
// is deliberately no Bigha or Biswa conversion anywhere in this module: the
// Rajasthan Land Revenue rules publish different equivalents per district, so
// one statewide factor would silently restate what an owner said.
assert.equal(SQ_M_PER_HECTARE, 10000);
assert.equal(SQ_M_PER_SQ_FT, 0.09290304);
assert.equal(SQ_FT_PER_SQ_M, 10.763910416709722);
assert.equal(toSquareMetres(1, "HECTARE"), 10000);
assert.equal(toSquareMetres(1, "SQ_M"), 1);
assert.equal(toSquareMetres(1, "SQ_FT"), 0.09290304);
assert.equal(metricViews(10000).hectare, 1);
assert.ok(Math.abs(metricViews(1).sqFt - 10.763910416709722) < 1e-12);
// Round trip: a square-foot entry comes back as the same square feet.
assert.ok(Math.abs(metricViews(toSquareMetres(1000, "SQ_FT")).sqFt - 1000) < 1e-9);
{
  const source = readFileSync(new URL("./land-inquiry.ts", import.meta.url), "utf8");
  assert.ok(
    !/BIGHA_|SQ_M_PER_BIGHA|bighaToSq/i.test(source),
    "no universal Bigha conversion exists — Rajasthan publishes different equivalents per district"
  );
}

// Spec §16 — a rate needs its basis and a basis needs its rate.
assert.equal(rateError([{ value: "5000", basis: "PER_SQ_FT", label: "Owner Asking Rate" }]), null);
assert.match(
  rateError([{ value: "5000", basis: null, label: "Owner Asking Rate" }]) ?? "",
  /needs a rate basis/
);
assert.match(
  rateError([{ value: "", basis: "PER_BIGHA", label: "DLC Rate" }]) ?? "",
  /basis but no rate/
);
assert.match(
  rateError([{ value: "0", basis: "TOTAL", label: "DLC Rate" }]) ?? "",
  /positive amount/
);
assert.equal(rateError([{ value: null, basis: null, label: "DLC Rate" }]), null);
// A rate is stored to two places: 0.001 would be stored as 0.00 and refused by
// land_inquiry_positive_numbers.
assert.match(
  rateError([{ value: "0.001", basis: "TOTAL", label: "DLC Rate" }]) ?? "",
  /at least 0\.01/
);
assert.equal(rateError([{ value: "0.01", basis: "TOTAL", label: "DLC Rate" }]), null);
assert.equal(parseAmount("1,25,00,000"), "12500000", "Indian grouping in, plain decimal out");

// Spec §8 — the first owner is Primary, exactly one is, and a removed Primary
// promotes the earliest one left.
{
  const owners = normaliseOwners([
    { ownerName: " Ram Lal ", mobile: "+91 98765 43210", isPrimary: false },
    { ownerName: "Sita Devi", mobile: "", isPrimary: false },
    { ownerName: "   ", mobile: "", isPrimary: false },
  ]);
  assert.equal(owners.length, 2, "a blank owner row is dropped, not rejected");
  assert.deepEqual(owners.map((o) => o.isPrimary), [true, false]);
  assert.equal(owners[0].ownerName, "Ram Lal");
  assert.equal(owners[0].mobile, "9876543210");
  assert.equal(owners[1].mobile, null, "an owner mobile is optional");
  assert.equal(normaliseOwners([]).length, 0, "zero owners is a valid partial inquiry");

  const promoted = normaliseOwners([
    { ownerName: "A", mobile: null, isPrimary: false },
    { ownerName: "B", mobile: null, isPrimary: true },
  ]);
  assert.deepEqual(promoted.map((o) => o.isPrimary), [false, true], "a chosen Primary is kept");
}
assert.match(
  ownerError([{ ownerName: "Ram", mobile: "12345", isPrimary: true }]) ?? "",
  /invalid mobile/
);

// Spec §10 — an all-blank Jamabandi row records nothing and never persists.
assert.equal(
  normaliseJamabandi([
    { murbbaNo: " ", patharNo: "", khasraNo: "" },
    { murbbaNo: "", patharNo: "", khasraNo: " 145/2 " },
  ]).length,
  1
);
assert.equal(
  normaliseJamabandi([{ murbbaNo: "", patharNo: "", khasraNo: "145/2" }])[0].khasraNo,
  "145/2"
);

// A map pin is a pair or it is nothing.
assert.equal(mapPinError("", ""), null);
assert.match(mapPinError("26.9124", "") ?? "", /both latitude and longitude/);
assert.match(mapPinError("95", "75.7873") ?? "", /Latitude/);
assert.match(mapPinError("26.9124", "200") ?? "", /Longitude/);
assert.equal(mapPinError("26.9124", "75.7873"), null);

/* ------------------------------------- Payment Schedule, while it is typed */
// PRD §11 — the column cannot be built past 100, and the last row carries what
// is left. A schedule the server would refuse never reaches the screen.
const sched = (...percents: string[]) =>
  percents.map((percent, i) => ({ seq: i + 1, percent, dueDate: `2026-01-0${i + 1}` }));
const percents = (rows: { percent: string }[]) => rows.map((r) => r.percent);

// 30 typed into the first: the second reads 70 on its own.
assert.deepEqual(percents(fillForward(sched("30", "0"), 0)), ["30", "70"]);
// 100 in the first leaves the second nothing — 50 typed into it lands on 0.
assert.deepEqual(percents(fillForward(sched("100", "50"), 1)), ["100", "0"]);
// And no order of typing gets the total over 100.
assert.equal(typedTotal(fillForward(sched("60", "60", "60"), 2)), 100);
// Typing the last row leaves it alone: the shortfall shows as Remaining.
assert.deepEqual(percents(fillForward(sched("30", "20"), 1)), ["30", "20"]);

// A schedule opens blank, so the whole 100 is still to be placed, and the row
// stays blank until it is typed into — no invented 100 to clear first.
assert.equal(typedTotal(sched("")), 0);
assert.deepEqual(percents(fillForward(sched(""), 0)), [""]);
// Typing the first row fills the second with what is left of the 100.
assert.deepEqual(percents(fillForward(sched("30", ""), 0)), ["30", "70"]);

// A removed instalment gives its percentage to the row above it.
assert.deepEqual(percents(removeRow(sched("30", "20", "50"), 1)), ["50", "50"]);
// The first row has no row above, so its share goes to the row taking its place.
assert.deepEqual(percents(removeRow(sched("30", "20", "50"), 0)), ["50", "50"]);
// Removing the last row hands it up rather than re-deriving it away.
assert.deepEqual(percents(removeRow(sched("30", "20", "50"), 2)), ["30", "70"]);
// Seq numbers close up behind the removed row.
assert.deepEqual(
  removeRow(sched("30", "20", "50"), 1).map((r) => r.seq),
  [1, 2]
);
// Revise: a fully received row (here the first) cannot take a removed share;
// it goes to the nearest row that can.
assert.deepEqual(percents(removeRow(sched("30", "30", "40"), 1, (r) => r.seq !== 1)), ["30", "70"]);
// Four places, as stored: 33.3333 twice leaves 33.3334, not 33.33.
assert.deepEqual(percents(fillForward(sched("33.3333", "33.3333", ""), 1)), ["33.3333", "33.3333", "33.3334"]);

/* ------------------------------------ CR-017 — Commissionable Sale Value */
// approved-changes-pack §18: (Base + Applicable PLC) − Authorised Discount,
// and mock-data-v2 §24 works it through on real numbers.
{
  const priced = calculateRate({
    rateType: "SQ_FT",
    rate: "5000",
    areaSqFt: "1000",
    areaSqYd: "111.1111",
  });
  assert.ok(priced.ok);
  assert.equal(priced.total.toFixed(2), "5000000.00", "the pack's base of 50,00,000");

  // The pack's own worksheet: base 50,00,000, PLC 2,00,000 (4%), discount
  // 1,00,000 → 51,00,000.
  const packed = buildQuote({
    base: priced.total,
    areaUsed: priced.areaUsed,
    plcPercent: "4",
    discountMode: "AMOUNT",
    discount: "100000",
  });
  assert.equal(packed.plc.toFixed(2), "200000.00");
  assert.equal(packed.gross.toFixed(2), "5200000.00");
  assert.equal(packed.commissionable.toFixed(2), "5100000.00", "CR-017 worked example");
  // Per Sq. Ft.: 5,000 base + 200 PLC − 100 discount = 5,100 final.
  assert.equal(packed.rates?.base.toFixed(2), "5000.00");
  assert.equal(packed.rates?.plc.toFixed(2), "200.00");
  assert.equal(packed.rates?.discount.toFixed(2), "100.00");
  assert.equal(packed.rates?.final.toFixed(2), "5100.00", "final rate = base + PLC − discount");

  const quote = (mode: "PERCENT" | "AMOUNT", raw: string, plc: string | null = "10") =>
    buildQuote({
      base: priced.total,
      areaUsed: priced.areaUsed,
      plcPercent: plc,
      discountMode: mode,
      discount: raw,
    });

  // A percentage discount comes off base and PLC together, not off the base
  // alone — the pack subtracts it from the sum of the two.
  assert.equal(quote("PERCENT", "10").gross.toFixed(2), "5500000.00");
  assert.equal(quote("PERCENT", "10").discount.toFixed(2), "550000.00");
  assert.equal(quote("PERCENT", "10").commissionable.toFixed(2), "4950000.00");

  // No PLC on the Plot is not an error; the base stands on its own.
  assert.equal(quote("PERCENT", "", null).plc.toFixed(2), "0.00");
  assert.equal(quote("PERCENT", "", null).commissionable.toFixed(2), "5000000.00");

  // Nothing typed, nonsense typed, and a negative all leave the figure alone.
  for (const raw of ["", "   ", "abc", "-5", "0"]) {
    assert.equal(quote("PERCENT", raw).commissionable.toFixed(2), "5500000.00", raw);
    assert.equal(quote("AMOUNT", raw).discount.toFixed(2), "0.00", raw);
  }

  // A quote never goes below zero, whichever way it is overshot.
  assert.equal(quote("PERCENT", "150").commissionable.toFixed(2), "0.00");
  assert.equal(quote("AMOUNT", "9999999").commissionable.toFixed(2), "0.00");
  assert.equal(quote("AMOUNT", "9999999").discount.toFixed(2), "5500000.00");
}

/* ------------------------------------------------------- rupees in words */
// The Indian system, because that is how the figure is read aloud here.
assert.equal(
  rupeesInWords("1061409"),
  "Ten Lakh Sixty One Thousand Four Hundred Nine Rupees Only"
);
assert.equal(rupeesInWords("0"), "Zero Rupees Only");
assert.equal(rupeesInWords("100"), "One Hundred Rupees Only");
assert.equal(rupeesInWords("10000000"), "One Crore Rupees Only", "a crore, not ten million");
assert.equal(
  rupeesInWords("28333.34"),
  "Twenty Eight Thousand Three Hundred Thirty Three Rupees Only",
  "rupees only, the paise are dropped"
);
assert.equal(
  rupeesInWords("18887850"),
  "One Crore Eighty Eight Lakh Eighty Seven Thousand Eight Hundred Fifty Rupees Only"
);
assert.equal(
  rupeesInWords("119"),
  "One Hundred Nineteen Rupees Only",
  "the teens are not tens plus ones"
);

/* ===== Trip — SSOT §40, §56, §57; CP §7.2, §33, §34; UAT TRP-15..18, SET-09 ===== */

const tripBase = {
  tripEnabled: true,
  tripTotalTarget: 5 as number | null,
  tripMinOwnCredits: 3 as number | null,
  tripMaxReferenceCredits: 2 as number | null,
  tripProgrammeCode: "TRIP-A" as string | null,
  tripProgrammeVersionRef: "TRIP-A v1" as string | null,
  tripTermsVersionRef: "TRIP-A-1" as string | null,
  tripCutOffAt: null as Date | null,
  tripWindDownAt: null as Date | null,
};
assert.deepEqual(validateTripSettings(tripBase), { ok: true });
assert.equal(validateTripSettings({ ...tripBase, tripTotalTarget: 0 }).ok, false, "SET-09 — target 0");
assert.equal(validateTripSettings({ ...tripBase, tripMinOwnCredits: 6 }).ok, false, "SET-09 — Min Own above target");
assert.equal(validateTripSettings({ ...tripBase, tripMaxReferenceCredits: -1 }).ok, false);
assert.equal(
  validateTripSettings({ ...tripBase, tripCutOffAt: new Date("2027-01-01"), tripWindDownAt: new Date("2026-12-01") }).ok,
  false,
  "wind-down cannot precede cut-off"
);
assert.deepEqual(
  validateTripSettings({
    tripEnabled: false,
    tripTotalTarget: null,
    tripMinOwnCredits: null,
    tripMaxReferenceCredits: null,
    tripProgrammeCode: null,
    tripProgrammeVersionRef: null,
    tripTermsVersionRef: null,
    tripCutOffAt: null,
    tripWindDownAt: null,
  }),
  { ok: true }
);
assert.equal(validateTripSettings({ ...tripBase, tripEnabled: false }).ok, false, "Disabled carries nothing");

const tc = (id: string, type: "OWN_SALE" | "REFERENCE", t: number): AllocatableCredit => ({
  id,
  type,
  qualifiedAt: new Date(Date.UTC(2026, 0, t)),
});
const rule532 = { target: 5, minOwn: 3, maxRef: 2 };
// TRP-15 — 3 Own + 2 Reference earns.
assert.deepEqual(
  allocate([tc("o1", "OWN_SALE", 1), tc("r1", "REFERENCE", 2), tc("o2", "OWN_SALE", 3), tc("r2", "REFERENCE", 4), tc("o3", "OWN_SALE", 5)], rule532)?.sort(),
  ["o1", "o2", "o3", "r1", "r2"]
);
// TRP-16 — 2 Own + 3 Reference does not.
assert.equal(
  allocate([tc("o1", "OWN_SALE", 1), tc("o2", "OWN_SALE", 2), tc("r1", "REFERENCE", 3), tc("r2", "REFERENCE", 4), tc("r3", "REFERENCE", 5)], rule532),
  null
);
// TRP-17 — Reference is optional: five Own earns.
assert.equal(allocate(["a", "b", "c", "d", "e"].map((id, i) => tc(id, "OWN_SALE", i + 1)), rule532)?.length, 5);
// TRP-18 — deterministic FIFO: the earliest qualified are taken, extras stay banked.
const pool = [tc("o4", "OWN_SALE", 9), tc("o1", "OWN_SALE", 1), tc("o2", "OWN_SALE", 2), tc("o3", "OWN_SALE", 3), tc("r1", "REFERENCE", 4), tc("r2", "REFERENCE", 5), tc("r3", "REFERENCE", 6)];
assert.deepEqual(allocate(pool, rule532), ["o1", "o2", "o3", "r1", "r2"]);
assert.deepEqual(allocate([...pool].reverse(), rule532), ["o1", "o2", "o3", "r1", "r2"], "the same answer in any order");
// CP §39 — backfill keeps the valid allocated credits and adds the earliest needed.
assert.deepEqual(allocate([tc("o9", "OWN_SALE", 9), tc("o8", "OWN_SALE", 8)], rule532, [tc("o1", "OWN_SALE", 1), tc("o2", "OWN_SALE", 2), tc("r1", "REFERENCE", 3), tc("r2", "REFERENCE", 4)]), ["o8"]);
assert.equal(
  allocate([tc("r9", "REFERENCE", 9)], rule532, [tc("o1", "OWN_SALE", 1), tc("o2", "OWN_SALE", 2), tc("r1", "REFERENCE", 3), tc("r2", "REFERENCE", 4)]),
  null,
  "a Reference cannot backfill a missing Own-Sale Credit, nor go past the Maximum"
);

/* ---------------------------------------------- Royalty Tokens (docss/11) */
assert.ok(validateTokenQuantity("Tokens", 12).ok);
for (const bad of [0, -3, 12.5, Number.NaN, 1e7, "12" as unknown]) {
  assert.ok(!validateTokenQuantity("Tokens", bad).ok, `refuses ${String(bad)}`);
}
assert.ok(validateTokenQuantity("Tokens", MAX_TOKENS).ok);
assert.ok(validateBusinessDay("Redemption date", "2026-10-13", "2026-10-13").ok);
for (const bad of ["2026-10-14", "2026-02-30", "13/10/2026", "", "1999-12-31"]) {
  assert.ok(!validateBusinessDay("Redemption date", bad, "2026-10-13").ok, `refuses ${bad}`);
}
// FIFO: oldest award first; one award may part-fund; a need may span awards.
assert.deepEqual(
  allocateTokens([{ awardId: "A", free: 10 }, { awardId: "B", free: 20 }], [{ redemptionId: "R1", unfunded: 12 }]),
  [
    { awardId: "A", redemptionId: "R1", tokens: 10 },
    { awardId: "B", redemptionId: "R1", tokens: 2 },
  ]
);
assert.deepEqual(allocateTokens([{ awardId: "A", free: 5 }], [{ redemptionId: "R1", unfunded: 3 }, { redemptionId: "R2", unfunded: 4 }]), [
  { awardId: "A", redemptionId: "R1", tokens: 3 },
  { awardId: "A", redemptionId: "R2", tokens: 2 },
]);
assert.deepEqual(allocateTokens([{ awardId: "A", free: 0 }], [{ redemptionId: "R1", unfunded: 3 }]), []);
// Handoff example: earn 30, spend 25, invalidate 10 → 20 / 25 / −5; earn 20 → 15.
const tokenExample = [
  { kind: "AWARD_POSTED" as const, tokens: 10 },
  { kind: "AWARD_POSTED" as const, tokens: 20 },
  { kind: "REDEMPTION" as const, tokens: -25 },
  { kind: "AWARD_REVERSED" as const, tokens: -10 },
];
assert.deepEqual(tokenFigures(tokenExample), { earned: 20, spent: 25, balance: -5 });
assert.deepEqual(tokenFigures([...tokenExample, { kind: "AWARD_POSTED", tokens: 20 }]), { earned: 40, spent: 25, balance: 15 });
assert.deepEqual(tokenFigures([...tokenExample, { kind: "REDEMPTION_CORRECTED", tokens: 25 }]), { earned: 20, spent: 0, balance: 20 });
// Invite cycles: A ← B ← C. Making C the inviter of A closes a loop; self is a loop.
const invitedUp = new Map([
  ["B", "A"],
  ["C", "B"],
]);
const inviterOf = (id: string) => invitedUp.get(id) ?? null;
assert.ok(createsInviteCycle("A", "C", inviterOf));
assert.ok(createsInviteCycle("A", "A", inviterOf));
assert.ok(!createsInviteCycle("D", "C", inviterOf));

/* ===== Credit status on screen — owner-approved 21 Oct 2026 ===== */
const shown = (state: string, route: string | null = null, reversalReason: string | null = null) => {
  const { status, reason } = creditStatus({ state, route, reversalReason });
  return `${status} · ${reason}`;
};
assert.equal(shown("PENDING"), "Pending · Payment Pending");
assert.equal(shown("HELD"), "Pending · Member Deactivated");
assert.equal(shown("QUALIFIED", "PAYMENT_100"), "Counted · Payment Paid");
assert.equal(shown("ALLOCATED", "APPROVED_BUYBACK"), "Counted · Buyback Approved");
assert.equal(shown("USED", "PAYMENT_100"), "Counted · Reward Completed");
assert.equal(shown("EXPIRED", "PAYMENT_100"), "Not Counted · Time Expired");
assert.equal(shown("REVERSED", null, CREDIT_REASON.BOOKING_NOT_LIVE), "Not Counted · Booking Cancelled");
assert.equal(shown("REVERSED", null, CREDIT_REASON.SOLD_BY_CORRECTED), "Not Counted · Record Corrected");
assert.equal(shown("REVERSED", null, CREDIT_REASON.PERSON_MERGE), "Not Counted · Record Corrected");
assert.equal(shown("REVERSED", null, "Approved after the programme cut-off (SSOT §48)."), "Not Counted · Not Eligible");

/* ------------------------------------------------ Public Project Portal */

// The link: lower case, one hyphen between words, none at either end.
assert.equal(projectSlug("Govind Vatika"), "govind-vatika");
assert.equal(projectSlug("  Test Nagar (All Cases) "), "test-nagar-all-cases");
// A name with no Latin letters made an empty link; the Project Code stands in.
assert.equal(projectSlug("गोविंद वाटिका", "GV01"), "gv01");
assert.equal(projectSlug("Govind Vatika", "GV01"), "govind-vatika", "a Latin name keeps its link");
// Owner 18 Nov 2026 — names may repeat, codes may not; a shared name adds the code.
{
  const links = projectSlugs([
    { id: "a", name: "GOVIND VATIKA", projectCode: "GV1" },
    { id: "b", name: "Govind Vatika", projectCode: "GV2" },
    { id: "c", name: "Shyam Nagar", projectCode: "SN1" },
  ]);
  assert.equal(links.get("a"), "govind-vatika-gv1");
  assert.equal(links.get("b"), "govind-vatika-gv2");
  assert.equal(links.get("c"), "shyam-nagar", "a name nobody shares keeps its plain link");
}

// Eight Plot statuses become three; a Plot not on sale is left out, not coloured.
assert.equal(publicPlotStatus("AVAILABLE", "NONE"), "AVAILABLE");
assert.equal(publicPlotStatus("AVAILABLE", "PLEDGE"), null, "a pledged Plot is not offered");
assert.equal(publicPlotStatus("NOT_AVAILABLE", "NOT_YET_RELEASED"), null);
assert.equal(publicPlotStatus("HOLD", "NONE"), "HOLD");
assert.equal(publicPlotStatus("WAITING_FOR_BOOKING_APPROVAL", "NONE"), "HOLD", "a Booking Request still holds the Plot");
for (const sold of ["BOOKED", "PAYMENT_COMPLETED", "DELIVERED", "REFUND_PENDING"]) {
  assert.equal(publicPlotStatus(sold, "NONE"), "SOLD", sold);
}

// Owner, 3 Nov 2026 — a Recovery Pending line offers Recover until it is recovered.
{
  const rec = (status: string) => ({ id: "r1", recoveryNo: "REC-000001", status, clearedAt: new Date("2026-10-20") });
  const owed = (recoveries: ReturnType<typeof rec>[]) => ({ payment: "ACCOUNTS_ADJUSTMENT_REQUIRED", recoveries });
  assert.equal(recoveryStep({ payment: "PAID", recoveries: [] }, true), null, "only a Recovery Pending line");
  assert.equal(recoveryStep(owed([]), true)?.kind, "OPEN", "no Recovery opened yet");
  assert.equal(recoveryStep(owed([rec("OUTSTANDING")]), false)?.kind, "PENDING");
  assert.equal(recoveryStep(owed([rec("CLEARED")]), false)?.kind, "RECOVERED", "cleared reads Recovered, not Recovery Pending");
  assert.equal(recoveryStep(owed([]), false)?.kind, "NONE", "closed without a Recovery");
}

/* ---------------------------- Member business (Add Member / Edit details) */
assert.deepEqual(cleanDealsIn(["RENTAL", "X", "RESIDENTIAL", "RENTAL"]), ["RESIDENTIAL", "RENTAL"]);
assert.equal(dealsInLabel(["RENTAL", "COMMERCIAL"]), "Commercial, Rental");
assert.equal(cleanExperience("", "12"), null, "blank band = not recorded");
assert.equal(cleanExperience("5-10", ""), "5-10");
assert.equal(cleanExperience("OTHER", " 07 "), "7");
assert.throws(() => cleanExperience("OTHER", "100"), "three digits refused");
assert.throws(() => cleanExperience("OTHER", ""), "Other needs the years");
assert.throws(() => cleanExperience("20+", ""), "unknown band refused");
assert.equal(experienceLabel("10+"), "Above 10 years");
assert.equal(experienceLabel("1"), "1 year");
assert.equal(experienceLabel("12"), "12 years");
assert.equal(experienceLabel(null), "");
assert.equal(socialUrl("instagram", " @ram.realty "), "https://www.instagram.com/ram.realty");
assert.equal(socialUrl("youtube", "ramrealty"), "https://www.youtube.com/@ramrealty");
assert.equal(socialUrl("facebook", "m.facebook.com/profile.php?id=12"), "https://m.facebook.com/profile.php?id=12");
assert.equal(socialUrl("youtube", "http://youtu.be/abc"), "https://youtu.be/abc");
for (const bad of ["https://facebook.com/ram", "https://evilinstagram.com/ram", "https://instagram.com@evil.com/ram", "javascript:alert(1)", "https://instagram.com/", "Ram Realty"]) {
  assert.equal(socialUrl("instagram", bad), null, `${bad} is not an Instagram profile`);
}
{
  const form = { firmName: " ram ", dealsIn: [], experienceBand: "", experienceYears: "", instagram: "@ram", facebook: " ", youtube: "" };
  const { firmName, instagram, facebook, youtube } = cleanMemberBusiness(form);
  assert.deepEqual([firmName, instagram, facebook, youtube], ["RAM", "https://www.instagram.com/ram", null, null]);
  assert.throws(() => cleanMemberBusiness({ ...form, facebook: "https://youtube.com/@ram" }), /Paste the Facebook profile link/);
}

/* ---------------------------------------------- full audit, 7 Nov 2026 */

// D07 — two roads on opposite sides are not a corner.
assert.doesNotMatch(
  derivedFacing([{ side: "NORTH", kind: "ROAD", roadWidthFt: "30" }, { side: "SOUTH", kind: "ROAD", roadWidthFt: "30" }]),
  /Corner/
);
assert.match(
  derivedFacing([{ side: "NORTH", kind: "ROAD", roadWidthFt: "30" }, { side: "EAST", kind: "ROAD", roadWidthFt: "30" }]),
  /Corner/
);
// D04 — a dimension that is not a number is refused in words.
for (const bad of ["abc", "NaN", "Infinity"]) {
  assert.throws(() => calculateAreas({ kind: "REGULAR", widthFt: bad, lengthFt: "40" }), /numbers greater than zero/, bad);
}
// D08 — a hundred crore and above.
assert.equal(rupeesInWords("1500000000"), "One Hundred Fifty Crore Rupees Only");
// D09 — activated on the 31st, the end of a short month is a whole month.
assert.match(experienceSince(new Date("2026-01-31T06:00:00Z"), new Date("2026-02-28T06:00:00Z"))!.label, /1 month/);
// D12 — each final share is bounded, and a near miss is named exactly.
assert.equal(
  validateFinalBuyers([
    { personId: "A", sharePercent: "150", aadhaarRecorded: true, dateOfBirth: new Date("1990-01-01"), address: "x" },
    { personId: "B", sharePercent: "-50", aadhaarRecorded: true, dateOfBirth: new Date("1990-01-01"), address: "x" },
  ]).ok,
  false
);
// D16 — masked by whole words of the column name.
assert.deepEqual(maskExportRow({ companyName: "Acme", panchayat: "Bassi", accountsApprovedBy: "STF-1", panNumber: "ABCDE1234F" }), {
  companyName: "Acme",
  panchayat: "Bassi",
  accountsApprovedBy: "STF-1",
  panNumber: "••••",
});
// D14 — Disabled carries no wind-down or version either.
assert.equal(
  validateTripSettings({
    tripEnabled: false,
    tripTotalTarget: null,
    tripMinOwnCredits: null,
    tripMaxReferenceCredits: null,
    tripProgrammeCode: null,
    tripProgrammeVersionRef: "P1",
    tripTermsVersionRef: null,
    tripCutOffAt: null,
    tripWindDownAt: null,
  }).ok,
  false
);
// D01 — a cleared date adds up to nothing, rather than throwing.
assert.equal(addDays("", 1), "");

// Field formats: each input's pattern accepts exactly what its server rule
// accepts, so a value the field lets through is never refused after Save,
// and one the server refuses is flagged at the field. Browsers compile a
// pattern as ^(?:…)$ with the v flag and silently drop one that fails to
// compile, so the check compiles it exactly that way.
{
  const fits = (pattern: string, value: string) => new RegExp(`^(?:${pattern})$`, "v").test(value);
  for (const v of ["9876543210", "6000000000", "5876543210", "987654321", "98765432101", "98765abcde"]) {
    assert.equal(fits(MOBILE_INPUT.pattern, v), isValidMobile(v), `mobile ${v}`);
  }
  for (const v of ["234567890123", "2345 6789 0123", "123456789012", "23456789012", "2345678901234", "2345-6789-0123"]) {
    assert.equal(fits(AADHAAR_INPUT.pattern, v), isValidAadhaarFormat(v), `aadhaar ${v}`);
  }
  for (const v of ["ABCDE1234F", "abcde1234f", "ABCD1234F", "ABCDE12345", "ABCDE1234"]) {
    assert.equal(fits(PAN_INPUT.pattern, v), isValidPanFormat(v), `pan ${v}`);
  }
  assert.ok(fits(IFSC_INPUT.pattern, "HDFC0001234") && !fits(IFSC_INPUT.pattern, "HDFC1001234"));
  assert.ok(fits(ACCOUNT_NUMBER_INPUT.pattern, "1234 5678 90") && !fits(ACCOUNT_NUMBER_INPUT.pattern, "12345"));

  assert.ok(isValidEmail("name@example.com") && isValidEmail(" a.b@x.co.in "));
  for (const v of ["name", "name@", "@x.com", "name@x", "na me@x.com", "a@b@c.com"]) {
    assert.equal(isValidEmail(v), false, `email ${v}`);
  }
}

// City Master (owner, 17 Nov 2026) — codes, validation, CSV round trip.
{
  // CR-031 — + Add City: the State chosen in any case, else the one most cities are in.
  const states = [
    { stateName: "Punjab", stateCode: "PB", countryName: "India", countryCode: "IN", cities: 2 },
    { stateName: "Rajasthan", stateCode: "RJ", countryName: "India", countryCode: "IN", cities: 26 },
  ];
  assert.equal(pickCityState(states)?.stateCode, "RJ");
  assert.equal(pickCityState(states, "  punjab ")?.stateCode, "PB");
  assert.equal(pickCityState(states, "Goa"), null, "an unknown State is refused, never invented");
  assert.equal(pickCityState([]), null);

  assert.equal(suggestCityCode("Jaipur", new Set()), "JAI");
  assert.equal(suggestCityCode("Jaisalmer", new Set(["JAI"])), "JAS");
  assert.equal(suggestCityCode("Sri Ganganagar", new Set()), "SRI");
  assert.equal(suggestCityCode("A", new Set()), null);
  assert.equal(suggestCityCode("Ab", new Set(["AB"])), null);
  const c = cleanCity({ name: "  Hanumangarh ", code: "hmh", stateName: "Rajasthan", stateCode: "rj", countryName: "India", countryCode: "in" });
  assert.ok(c.ok && c.city.code === "HMH" && c.city.stateCode === "RJ" && c.city.name === "Hanumangarh");
  assert.equal(cleanCity({ name: "Nohar", code: "N1", stateName: "Rajasthan", stateCode: "RJ", countryName: "India", countryCode: "IN" }).ok, false);
  assert.equal(cleanCity({ name: "", stateName: "Rajasthan", stateCode: "RJ", countryName: "India", countryCode: "IN" }).ok, false);
  const row = { id: 7, name: "Rawla, Mandi", code: "RWL", stateName: "Rajasthan", stateCode: "RJ", countryName: "India", countryCode: "IN", active: false };
  assert.equal(cityLabel(row), "Rawla, Mandi (RWL) — Rajasthan, India");
  const back = readCityCsv(citiesToCsv([row]));
  assert.ok(Array.isArray(back) && back.length === 1);
  if (Array.isArray(back)) assert.deepEqual(back[0], { line: 2, city: { name: "Rawla, Mandi", code: "RWL", stateName: "Rajasthan", stateCode: "RJ", countryName: "India", countryCode: "IN", active: false } });
  const loose = readCityCsv('city name,state name,state code,country name,country code\r\n"Nohar",Rajasthan,RJ,India,IN\n\n');
  assert.ok(Array.isArray(loose) && loose.length === 1 && loose[0].city.code === undefined && loose[0].city.active === true);
  assert.ok("error" in readCityCsv("Name,Code\nNohar,NHR"));
}

// Irregular Plot from its sides (owner, 2 Dec 2026): 4 sides average N/S and E/W, Other is
// never added, 3 sides use the triangle formula.
{
  const quad = sidesSize({ northFt: "30", southFt: "34", eastFt: "50", westFt: "46" });
  assert.equal(quad.widthFt!.toString(), "32");
  assert.equal(quad.lengthFt!.toString(), "48");
  assert.equal(quad.areaSqFt.toString(), "1536");
  // Other cuts one corner (owner, 2 Dec 2026, entry option B): North, East, South, West are the
  // full sides, Other the cut's slant at 45°; area = the four-side area minus Other² ÷ 4.
  for (const corner of ["NE", "NW", "SW", "SE"] as const) {
    const cut = sidesSize({ northFt: "20", eastFt: "20", southFt: "20", westFt: "20", otherFt: "8", otherCorner: corner });
    assert.equal(cut.areaSqFt.toString(), "384", `cut ${corner}`);
    assert.equal(cut.widthFt!.toString(), "20");
  }
  assert.equal(sidesSize({ northFt: "30", southFt: "34", eastFt: "50", westFt: "46", otherFt: "6", otherCorner: "SW" }).areaSqFt.toString(), "1527", "1,536 − 36 ÷ 4");
  assert.throws(() => sidesSize({ northFt: "30", southFt: "34", eastFt: "50", westFt: "46", otherFt: "6" }), /corner/, "Other needs its corner");
  assert.throws(() => sidesSize({ northFt: "10", eastFt: "10", southFt: "10", westFt: "10", otherFt: "20", otherCorner: "NE" }), /too long/);
  assert.throws(() => sidesSize({ northFt: "30", eastFt: "40", southFt: "40", westFt: "50", otherFt: "14", otherCorner: "XX" as "NE" }), /corner/);
  // Six sides make a step (owner, 8 Dec 2026, Plot 132TO137): each box is its edge as it runs.
  // N 30, E 89, S 35, W 49, Other 5, Other 2 40 at N-W → 35 × 89 − 5 × 40 = 2,915 sq ft.
  const step = sidesSize({ northFt: "30", eastFt: "89", southFt: "35", westFt: "49", otherFt: "5", other2Ft: "40", otherCorner: "NW" });
  assert.equal(step.widthFt!.toString(), "35");
  assert.equal(step.lengthFt!.toString(), "89");
  assert.equal(step.areaSqFt.toString(), "2915");
  assert.throws(() => sidesSize({ northFt: "30", eastFt: "89", southFt: "35", westFt: "49", other2Ft: "40", otherCorner: "NW" }), /Other first/);
  assert.throws(() => sidesSize({ northFt: "30", eastFt: "89", southFt: "35", westFt: "49", otherFt: "5", other2Ft: "40" }), /corner/);
  assert.throws(() => sidesSize({ northFt: "30", eastFt: "89", westFt: "49", otherFt: "5", other2Ft: "40", otherCorner: "NW" }), /North, East, South and West/);
  assert.throws(() => sidesSize({ northFt: "10", eastFt: "10", southFt: "10", westFt: "10", otherFt: "50", other2Ft: "5", otherCorner: "SE" }), /bigger/);
  const tri = sidesSize({ northFt: "30", eastFt: "40", westFt: "50" });
  assert.equal(tri.areaSqFt.toString(), "600");
  assert.equal(tri.widthFt, null);
  assert.equal(sidesSize({ northFt: "30", southFt: "40", eastFt: "50" }).areaSqFt.toString(), "600", "any three names");
  assert.throws(() => sidesSize({ northFt: "10", eastFt: "10", westFt: "30" }), /triangle/);
  assert.throws(() => sidesSize({ northFt: "30", eastFt: "40", westFt: "50", otherFt: "5" }), /Other/);
  assert.throws(() => sidesSize({ northFt: "30", eastFt: "40" }), /three/);
  assert.throws(() => sidesSize({ northFt: "0", eastFt: "40", westFt: "50" }));
  assert.equal(sidesSize({ northFt: parseDimension(`30'6"`), southFt: "30.5", eastFt: "40", westFt: "40" }).widthFt!.toString(), "30.5");
  assert.equal(calculateAreas({ kind: "SIDES", sides: { northFt: "30", southFt: "34", eastFt: "50", westFt: "46" } }).areaSqYd.toString(), "170.6667");

  // The drawing (owner, 2 Dec 2026: "layout sahi nahi"): every side drawn to its own length —
  // North level on top, West straight down from its left end, South angled so East closes true;
  // a triangle drawn true to its three lengths, whatever the three are named.
  const len = (e: { x1: number; y1: number; x2: number; y2: number }) => Math.round(Math.hypot(e.x2 - e.x1, e.y2 - e.y1));
  const lengthsOf = (edges: ReturnType<typeof sketchEdges>) => Object.fromEntries(edges.map((e) => [e.side, len(e)]));
  assert.deepEqual(lengthsOf(sketchEdges({ NORTH: 34, EAST: 23, SOUTH: 44, WEST: 8 })), { NORTH: 34, EAST: 23, SOUTH: 44, WEST: 8 }, "the owner's plot 12");
  assert.deepEqual(lengthsOf(sketchEdges({ NORTH: 30, EAST: 50, SOUTH: 34, WEST: 46 })), { NORTH: 30, EAST: 50, SOUTH: 34, WEST: 46 });
  const q = sketchEdges({ NORTH: 34, EAST: 23, SOUTH: 44, WEST: 8 });
  assert.deepEqual(q.find((e) => e.side === "NORTH"), { side: "NORTH", x1: 0, y1: 0, x2: 34, y2: 0 }, "North level on top");
  assert.ok(q.find((e) => e.side === "SOUTH")!.y2 > 8, "South runs down to the right, below West's foot");
  assert.ok(sketchEdges({ NORTH: 10, EAST: 10, SOUTH: 10, WEST: 100 }).every((e) => [e.x1, e.y1, e.x2, e.y2].every(Number.isFinite)), "sides that cannot close still draw");
  // With Other at a corner: the two sides meeting there lose Other ÷ √2 each and Other joins them.
  for (const corner of ["NE", "NW", "SW", "SE"] as const) {
    const drawn = lengthsOf(sketchEdges({ NORTH: 20, EAST: 20, SOUTH: 20, WEST: 20, OTHER: 8 }, corner));
    const cut = { NE: ["NORTH", "EAST"], NW: ["NORTH", "WEST"], SW: ["SOUTH", "WEST"], SE: ["SOUTH", "EAST"] }[corner];
    assert.equal(drawn.OTHER, 8, `cut ${corner}: Other drawn at its length`);
    for (const side of ["NORTH", "EAST", "SOUTH", "WEST"]) assert.equal(drawn[side], cut.includes(side) ? 14 : 20, `cut ${corner}: ${side}`);
  }
  // A step (owner, 8 Dec 2026): all six edges drawn at their typed lengths, at every corner; the
  // two sides at the step's corner are the short ones (30 and 49 of a 35 × 89 Plot).
  for (const corner of ["NE", "NW", "SW", "SE"] as const) {
    const ns = corner[0] === "N" ? { NORTH: 30, SOUTH: 35 } : { NORTH: 35, SOUTH: 30 };
    const ew = corner[1] === "E" ? { EAST: 49, WEST: 89 } : { EAST: 89, WEST: 49 };
    const typed = { ...ns, ...ew, OTHER: 5, OTHER2: 40 };
    assert.deepEqual(lengthsOf(sketchEdges(typed, corner)), typed, `step ${corner}`);
  }
  const notch = sketchEdges({ NORTH: 30, EAST: 89, SOUTH: 35, WEST: 49, OTHER: 5, OTHER2: 40 }, "NW");
  assert.deepEqual(notch.find((e) => e.side === "OTHER"), { side: "OTHER", x1: 0, y1: 40, x2: 5, y2: 40 }, "the step's floor");
  assert.deepEqual(notch.find((e) => e.side === "OTHER2"), { side: "OTHER2", x1: 5, y1: 0, x2: 5, y2: 40 }, "the step's wall");
  const t = sketchEdges({ NORTH: 30, WEST: 40, EAST: 50 });
  const edge = (s: string) => t.find((e) => e.side === s)!;
  assert.deepEqual([len(edge("NORTH")), len(edge("WEST")), len(edge("EAST"))], [30, 40, 50], "the triangle is drawn true to its lengths");
  const odd = sketchEdges({ NORTH: 30, SOUTH: 40, EAST: 50 });
  assert.equal(odd.length, 3, "odd names still draw");
  assert.deepEqual(odd.map(len).sort((a, b) => a - b), [30, 40, 50]);
  // Width runs along the Primary Road (owner, 3 Dec 2026, P-19): the widest Road; a tie or no
  // widths goes to a North/South road; no road, none.
  assert.equal(primaryRoadSide({ WEST: { road: true, roadFt: 30 }, EAST: { road: false } }), "WEST", "P-19");
  assert.equal(primaryRoadSide({ NORTH: { road: true, roadFt: 30 }, WEST: { road: true, roadFt: 30 } }), "NORTH", "tie → N/S");
  assert.equal(primaryRoadSide({ NORTH: { road: true, roadFt: 20 }, WEST: { road: true, roadFt: 30 } }), "WEST", "wider wins");
  assert.equal(primaryRoadSide({ EAST: { road: true } }), "EAST", "no width, only road");
  assert.equal(primaryRoadSide({ NORTH: { road: false } }), null, "no road");
}

console.log("domain.check.ts OK");
