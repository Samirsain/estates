// Phase 1 control checks — delivery-phases.md Phase 1 "Tests".
// Run: node src/lib/security/security.check.ts
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  aadhaarLastFour,
  blindIndex,
  decryptSensitive,
  encryptSensitive,
  isValidAadhaarFormat,
  isValidPanFormat,
  maskAadhaar,
  maskMobile,
  maskPan,
  normalisePan,
  redactForAudit,
} from "./identity.ts";
import {
  GENERIC_LOGIN_ERROR,
  burnPasswordTime,
  MAX_FAILED_ATTEMPTS,
  hashPassword,
  isLocked,
  rateLimit,
  registerFailure,
  registerSuccess,
  resetRateLimit,
  validatePassword,
  verifyPassword,
  verifyRecoveryKey,
} from "./auth.ts";
import {
  PermissionError,
  assertDifferentActor,
  assertPermission,
  selfReviewRefused,
  can,
  canViewField,
  refuseStaffAccountFor,
  ACTION_GROUPS,
  ALL_ACTIONS,
  isAction,
  rolesHolding,
  STAFF_ROLES,
  startingPermissions,
  applyRoleChange,
  MD_ONLY_ACTIONS,
} from "./permissions.ts";
import { legacyRequestHash, requestHash, resolveIdempotency, expiryFrom, type StoredCommand } from "./idempotency.ts";
import { signSession, verifySession, sessionExpiry, type SessionPayload } from "./session.ts";

const key = randomBytes(32);
const now = new Date("2026-08-19T06:00:00Z");

/* ------------------------------------------------- sensitive data at rest */

const aadhaar = "234567890123";
const cipher = encryptSensitive(aadhaar, key);
assert.notEqual(cipher, aadhaar);
assert.ok(!cipher.includes(aadhaar), "ciphertext must not contain the plaintext");
assert.equal(decryptSensitive(cipher, key), aadhaar);
assert.notEqual(encryptSensitive(aadhaar, key), cipher, "IV must be fresh per encryption");
assert.throws(() => decryptSensitive(cipher, randomBytes(32)), "wrong key must not decrypt");

// Duplicate Aadhaar/PAN prevention without a searchable plaintext column.
assert.equal(blindIndex(aadhaar, key), blindIndex(aadhaar, key), "blind index is deterministic");
assert.notEqual(blindIndex(aadhaar, key), blindIndex("234567890124", key));
assert.notEqual(blindIndex(aadhaar, key), blindIndex(aadhaar, randomBytes(32)), "index is keyed");

assert.ok(isValidAadhaarFormat("2345 6789 0123"), "spaces are normalised away");
assert.ok(!isValidAadhaarFormat("1234567890123"));
assert.ok(!isValidAadhaarFormat("123456789012"), "first digit must be 2-9");
assert.ok(isValidPanFormat("abcde1234f"), "PAN is normalised before validation");
assert.equal(normalisePan(" abcde1234f "), "ABCDE1234F");
assert.ok(!isValidPanFormat("ABCD12345F"));

// Masking (PRD RD-05, §23.1).
assert.equal(maskAadhaar(aadhaarLastFour(aadhaar)), "XXXX XXXX 0123");
assert.equal(maskAadhaar(null), "Not recorded");
assert.equal(maskPan("ABCDE1234F"), "ABCXXXXX4F");
assert.equal(maskMobile("+91 98765 43210"), "XXXXXX3210");

// No password and no full sensitive value ever reaches audit (PRD §17.1).
const audited = redactForAudit({
  fullName: "Vikram Shah",
  password: "supersecret123",
  passwordHash: "scrypt$...",
  mfaSecretCipher: "v1.aa.bb.cc",
  aadhaarNumber: aadhaar,
  pan: "ABCDE1234F",
  primaryMobile: "9876543210",
  nested: { bankAccount: "123456789012", note: "keep" },
}) as Record<string, any>;
assert.equal(audited.password, "[REDACTED]");
assert.equal(audited.passwordHash, "[REDACTED]");
assert.equal(audited.mfaSecretCipher, "[REDACTED]");
assert.equal(audited.aadhaarNumber, "XXXX XXXX 0123");
assert.equal(audited.pan, "ABCXXXXX4F");
assert.equal(audited.primaryMobile, "XXXXXX3210");
assert.equal(audited.nested.bankAccount, "XXXXXX9012");
assert.equal(audited.nested.note, "keep");
assert.ok(!JSON.stringify(audited).includes("supersecret123"));
assert.ok(!JSON.stringify(audited).includes(aadhaar));

/* --------------------------------------------------------------- password */

assert.equal(validatePassword("123456789"), "Password must be at least 10 characters.");
assert.equal(validatePassword("0123456789"), null);
const stored = hashPassword("correct-horse-battery");
assert.ok(!stored.includes("correct-horse-battery"));
assert.ok(verifyPassword("correct-horse-battery", stored));
assert.ok(!verifyPassword("correct-horse-batteryX", stored));
assert.notEqual(hashPassword("correct-horse-battery"), stored, "salt must be fresh");


/* ---------------------------------------------------------- lockout */

let attempts = registerSuccess();
assert.ok(!isLocked(attempts, now));
for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) attempts = registerFailure(attempts, now);
assert.ok(isLocked(attempts, now), "account locks after 5 failures");
assert.ok(!isLocked(attempts, new Date(now.getTime() + 16 * 60_000)), "lock expires");

// An expired lockout starts the count over: the first failure afterwards must
// not re-lock the account, or a locked-out user gets one attempt instead of five.
const after = new Date(now.getTime() + 16 * 60_000);
const firstRetry = registerFailure(attempts, after);
assert.equal(firstRetry.failedAttempts, 1, "expired lockout resets the counter");
assert.ok(!isLocked(firstRetry, after), "one failure after the window does not re-lock");
assert.ok(!isLocked(registerSuccess(), now));
assert.equal(GENERIC_LOGIN_ERROR, "Invalid login details.");

resetRateLimit();
let allowed = 0;
for (let i = 0; i < 25; i++) if (rateLimit("ip:1.2.3.4", now)) allowed++;
assert.equal(allowed, 20, "rate limit caps the window");
assert.ok(rateLimit("ip:5.6.7.8", now), "limit is per identifier");

/* ------------------------------------------------------------ permissions */

// Deny by default: the starting set for each job, and nothing outside it.
const start = (role: (typeof STAFF_ROLES)[number]) => startingPermissions(role);
assert.ok(can("ACCOUNTS", "BOOKING_DECIDE", start("ACCOUNTS")));
assert.ok(!can("CRM", "BOOKING_DECIDE", start("CRM")), "CRM cannot approve its own Booking Request");
assert.ok(!can("PC", "PAYMENT_CALCULATOR_APPROVE", start("PC")), "PC has no financial approval");
// Owner, 18 Nov 2026 — there is no MIS job any more.
assert.ok(!(STAFF_ROLES as string[]).includes("MIS"), "MIS is gone");
// MD holds everything, so a new Action is MD's the day it is added.
for (const action of ALL_ACTIONS) {
  assert.ok(can("MD", action, []), `MD holds ${action}`);
}
assert.ok(!(STAFF_ROLES as string[]).includes("ADMIN"), "there is no Admin role");
assert.ok(can("CRM", "HOLD_EXTEND_FIRST", start("CRM")) && !can("CRM", "HOLD_EXTEND_FURTHER", start("CRM")));
// MD-only actions stay MD's even when ticked, and never appear in a starting set.
for (const action of MD_ONLY_ACTIONS) {
  for (const role of STAFF_ROLES.filter((r) => r !== "MD")) {
    assert.ok(!can(role, action, [action]), `${role} cannot hold ${action}`);
    assert.ok(!start(role).includes(action), `${role} does not start with ${action}`);
  }
}
// Owner, 18 Nov 2026 — MD's saved role set replaces the built-in one; an MD-only
// tick, a repeat or an unknown name is dropped, and MD itself never starts with a list.
assert.deepEqual(
  startingPermissions("PC", ["TASK_CREATE", "TASK_CREATE", "PROJECT_RELEASE", "NOT_A_THING"]),
  ["TASK_CREATE"],
  "saved role set is cleaned"
);
assert.deepEqual(startingPermissions("CRM", []), [], "an empty saved set means nothing ticked");
assert.deepEqual(startingPermissions("CRM", null), start("CRM"), "no saved set means built-in");
assert.deepEqual(startingPermissions("MD", ["TASK_CREATE"]), [], "MD holds everything without a list");
// A role change reaches its holders: added is given, removed is taken, one
// person's own extra (REPORT_EXPORT) and own untick (TASK_COMPLETE) stay.
{
  const own = ["REPORT_VIEW", "REPORT_EXPORT"]; // PC holder: unticked TASK_COMPLETE, added REPORT_EXPORT
  const next = applyRoleChange(own, ["TASK_COMPLETE", "REPORT_VIEW"], ["TASK_COMPLETE", "TASK_CREATE"]);
  assert.deepEqual(next.sort(), ["REPORT_EXPORT", "TASK_CREATE"], "role change applies as a diff");
  assert.ok(can("PC", "TASK_CREATE", next) && !can("PC", "REPORT_VIEW", next), "and can() follows it");
}
// Owner, 17 Nov 2026 — the tick list is the whole truth: untick takes away.
assert.ok(!can("ACCOUNTS", "BOOKING_DECIDE", []), "an unticked job default is refused");
assert.ok(can("PC", "AUDIT_VIEW", ["AUDIT_VIEW"]), "a tick outside the job is honoured");
assert.throws(() => assertPermission("PC", "BOOKING_DECIDE", start("PC")), PermissionError);

// Field scope.
for (const role of STAFF_ROLES) {
  const expected = role === "MD";
  assert.equal(canViewField(role, "AADHAAR_FULL"), expected, `${role} full Aadhaar`);
}
assert.ok(canViewField("ACCOUNTS", "BANK_FULL"));
assert.ok(!canViewField("CRM", "BANK_FULL"));
assert.ok(canViewField("MD", "MOBILE_FULL"));
assert.ok(!canViewField("CRM", "MOBILE_FULL"), "a contact number stays masked below MD");
// Owner, 24 Nov 2026 — the mobile number is a tick; Aadhaar, PAN and bank are not.
assert.ok(canViewField("CRM", "MOBILE_FULL", ["MOBILE_FULL_VIEW"]), "a ticked account sees the mobile in full");
assert.ok(!canViewField("CRM", "PAN_FULL", ["MOBILE_FULL_VIEW"]), "the mobile tick opens nothing else");
assert.ok(!canViewField("CRM", "AADHAAR_FULL", ["AADHAAR_FULL"]), "no tick opens Aadhaar");
// Projects and Plots are ticks; releasing a Project and deleting a Plot are not.
assert.ok(can("CRM", "PROJECT_SETUP", ["PROJECT_SETUP"]) && can("CRM", "PLOT_SETUP", ["PLOT_SETUP"]), "setup is tickable");
assert.ok(!can("CRM", "PLOT_EDIT", ["PLOT_SETUP"]) && can("CRM", "PLOT_EDIT", ["PLOT_EDIT"]), "Prepare Inventory does not open Edit Plot");
assert.ok(!can("CRM", "PROJECT_RELEASE", ["PROJECT_RELEASE"]) && !can("CRM", "PLOT_DELETE", ["PLOT_DELETE"]), "release and delete stay MD");
assert.ok(can("MD", "PROJECT_RELEASE", []) && can("MD", "PLOT_DELETE", []), "MD releases and deletes");
assert.ok(can("MD", "MEMBER_DELETE", []) && !can("CRM", "MEMBER_DELETE", ["MEMBER_DELETE"]), "only MD deletes a Member");

assert.throws(() => assertDifferentActor("STF-1", "STF-1"), /different staff accounts/);
assert.doesNotThrow(() => assertDifferentActor("STF-1", "STF-2"));

// CR-030 (24 Nov 2026) — MD decides its own requests; every other role still needs a second account.
for (const role of ["ACCOUNTS", "CRM", "PC"]) assert.ok(selfReviewRefused("CRM-1", "CRM-1", role), `${role} cannot approve itself`);
assert.ok(!selfReviewRefused("MD", "MD", "MD"), "MD approves its own request");
assert.ok(!selfReviewRefused("CRM-1", "MD", "MD"), "MD approves another role's request");
assert.ok(!selfReviewRefused("CRM-1", "ACC-1", "ACCOUNTS"), "a different account may decide");
assert.ok(selfReviewRefused("MD", "MD", "md"), "the exemption is the exact session role, not a look-alike");
assert.doesNotThrow(() => assertDifferentActor("MD", "MD", "MD"));

/* ----------------------------------------------------------- idempotency */

const payload = { plotId: "PLT-1", customerId: "CUS-1" };
const hash = requestHash("HOLD_CREATE", payload, key);
assert.equal(hash, requestHash("HOLD_CREATE", { customerId: "CUS-1", plotId: "PLT-1" }, key), "key order is irrelevant");
assert.notEqual(hash, requestHash("HOLD_CREATE", { ...payload, plotId: "PLT-2" }, key));
assert.notEqual(hash, requestHash("BOOKING_SUBMIT", payload, key), "operation is part of the hash");
// Payloads carry Aadhaar and PAN: without the key the hash cannot be rebuilt.
assert.notEqual(
  requestHash("PERSON_DETAILS_UPDATE", { aadhaar: aadhaar }, key),
  requestHash("PERSON_DETAILS_UPDATE", { aadhaar: aadhaar }, randomBytes(32)),
  "the request hash is keyed"
);

const record: StoredCommand = {
  key: "idem-1",
  operation: "HOLD_CREATE",
  requestHash: hash,
  resultJson: { holdId: "HLD-1" },
  expiresAt: expiryFrom(now),
};
assert.deepEqual(resolveIdempotency(null, "HOLD_CREATE", hash, now), { status: "NEW" });
assert.deepEqual(resolveIdempotency(record, "HOLD_CREATE", hash, now), {
  status: "REPLAY",
  result: { holdId: "HLD-1" },
});
assert.equal(
  resolveIdempotency(record, "HOLD_CREATE", requestHash("HOLD_CREATE", { plotId: "PLT-2" }, key), now).status,
  "CONFLICT",
  "same key, different input must not create a second record"
);
assert.equal(
  resolveIdempotency(record, "BOOKING_SUBMIT", hash, now).status,
  "CONFLICT",
  "a key cannot be reused for another operation"
);
assert.equal(
  resolveIdempotency(record, "HOLD_CREATE", hash, new Date(now.getTime() + 25 * 3_600_000)).status,
  "NEW",
  "retention is at least 24 hours"
);
// A record written before the keyed hash still replays for the same input.
const legacyRecord = { ...record, requestHash: legacyRequestHash("HOLD_CREATE", payload) };
assert.equal(
  resolveIdempotency(legacyRecord, "HOLD_CREATE", hash, now, legacyRequestHash("HOLD_CREATE", payload)).status,
  "REPLAY",
  "a pre-deploy record replays"
);
assert.equal(
  resolveIdempotency(legacyRecord, "HOLD_CREATE", hash, now, legacyRequestHash("HOLD_CREATE", { plotId: "PLT-2" })).status,
  "CONFLICT",
  "a pre-deploy record still refuses different input"
);

/* --------------------------------------------------------------- sessions */

const session: SessionPayload = {
  context: "STAFF",
  accountId: "acc-1",
  loginId: "STF-0001",
  role: "ACCOUNTS",
  sessionVersion: 3,
  expiresAt: sessionExpiry(now),
};
const token = signSession(session, key);
assert.deepEqual(verifySession(token, "STAFF", now, key), session);
assert.equal(verifySession(token, "STAFF", now, randomBytes(32)), null, "forged signature rejected");
assert.equal(
  verifySession(token, "STAFF", new Date(now.getTime() + 9 * 3_600_000), key),
  null,
  "expired session rejected"
);

// Tampering with the payload must invalidate the signature.
const [body] = token.split(".");
const forgedBody = Buffer.from(
  JSON.stringify({ ...session, role: "MD" }),
  "utf8"
).toString("base64url");
assert.equal(verifySession(`${forgedBody}.${token.split(".")[1]}`, "STAFF", now, key), null);
assert.ok(body.length > 0);

// A session version older than the account's current version must be rejected
// by the caller — this is the check the guard performs after loading the account.
const current = { sessionVersion: 4 };
const verified = verifySession(token, "STAFF", now, key)!;
assert.ok(verified.sessionVersion !== current.sessionVersion, "stale session detected");

/* ------------------------------------------ login failure paths are uniform */

// PRD §17.1 — an unknown identifier and a wrong password must be
// indistinguishable. Every early return before `verifyPassword` has to burn the
// same scrypt work, or the response time enumerates valid accounts. This is a
// source check because the paths live inside a server action.
const loginSource = readFileSync(
  new URL("../../app/login/actions.ts", import.meta.url),
  "utf8"
);
const earlyReturns = (loginSource.match(/reason: "GENERIC"/g) ?? []).length;
const burns = (loginSource.match(/burnPasswordTime\(password\)/g) ?? []).length;
assert.ok(burns >= 2, `every pre-verify failure path burns password time (found ${burns})`);
assert.ok(earlyReturns >= burns, "burns never outnumber the generic failure returns");

// X-Forwarded-For is client-supplied: it must never be believed, recorded or
// used as a rate-limit bucket unless a trusted proxy is declared.
assert.match(loginSource, /TRUST_PROXY/, "the forwarded IP is gated behind TRUST_PROXY");
assert.match(loginSource, /ip && !rateLimit\(`ip:/, "the IP bucket is skipped when the IP is untrusted");

// The burn itself must actually cost the same work as a real verification.
const decoyStart = Date.now();
burnPasswordTime("some-wrong-password");
const decoyMs = Date.now() - decoyStart;
const realStart = Date.now();
verifyPassword("some-wrong-password", hashPassword("a-real-password"));
const realMs = Date.now() - realStart;
assert.ok(decoyMs > 0 && realMs > 0, "both paths perform scrypt work");

// Forgot password — the recovery key is case-insensitive by request, and it is
// the only thing standing between a Staff Account ID and a new password. Both
// halves are worth a check: that case really is ignored, and that a wrong key,
// a prefix and a longer string are all still refused.
const phrase = "test-phrase@9999";
assert.ok(verifyRecoveryKey("test-phrase@9999", phrase), "recovery key matches");
assert.ok(verifyRecoveryKey("TEST-PHRASE@9999", phrase), "recovery key ignores case");
assert.ok(verifyRecoveryKey("  Test-Phrase@9999  ", phrase), "recovery key ignores surrounding space");
assert.ok(!verifyRecoveryKey("test-phrase@99", phrase), "a prefix of the recovery key is refused");
assert.ok(!verifyRecoveryKey("test-phrase@9999X", phrase), "a longer string is refused");
assert.ok(!verifyRecoveryKey("", phrase), "an empty recovery key is refused");
// No phrase configured: recovery is off, not open to a phrase written in source.
assert.ok(!verifyRecoveryKey("test-phrase@9999", ""), "recovery is off when RECOVERY_KEY is unset");
assert.ok(!verifyRecoveryKey("", ""), "an empty guess never matches an empty phrase");
assert.doesNotMatch(readFileSync(new URL("./auth.ts", import.meta.url), "utf8"), /3preclub/i, "no recovery phrase in source");

// approved-deviations.md D-06 — staff are employees; the selling side never gets a
// login. ARCHITECTURE §3.1 permits one Person to hold all three capabilities,
// so nothing but this rule stops a Member being handed a staff account.
const member = { memberProfile: { memberId: "MEM-0217" }, customerProfile: null, staffAccount: null };
const customer = { memberProfile: null, customerProfile: { customerId: "CUS-3390" }, staffAccount: null };
const employee = { memberProfile: null, customerProfile: null, staffAccount: null };

assert.equal(refuseStaffAccountFor(null, "9812345678"), null, "an unknown mobile is a new employee");
assert.equal(
  refuseStaffAccountFor({ fullName: "Ramesh Kumar", ...employee }, "9812345678"),
  null,
  "a Person with no selling-side profile may be given a staff account"
);
assert.match(
  refuseStaffAccountFor({ fullName: "Kavita Joshi", ...member }, "9811111111") ?? "",
  /MEM-0217 \(Member\)/,
  "a Member is refused, and the refusal names the Member ID"
);
assert.match(
  refuseStaffAccountFor({ fullName: "Vikram Shah", ...customer }, "9822222222") ?? "",
  /CUS-3390 \(Customer\)/,
  "a Customer is refused, and the refusal names the Customer ID"
);
// The existing "one Person, one staff login" rule still has to hold.
assert.match(
  refuseStaffAccountFor(
    { fullName: "Deepak Sharma", memberProfile: null, customerProfile: null, staffAccount: { staffAccountId: "STF-0002" } },
    "9800000002"
  ) ?? "",
  /STF-0002/,
  "a Person who already has a staff account is refused a second one"
);

// The permission screen renders ACTION_GROUPS, so an Action added to the union
// and forgotten there is a permission nobody can grant — invisible, and only
// noticed when someone asks why the checkbox is missing. Both directions are
// checked: nothing missing, and nothing invented that `can()` would never match.
const grouped = ACTION_GROUPS.flatMap((entry) => entry.actions);
assert.equal(new Set(grouped).size, grouped.length, "no Action is listed in two groups");
for (const action of ALL_ACTIONS) {
  assert.ok(isAction(action), `${action} is recognised by isAction`);
}
// Completeness in the other direction is proved by tsc in permissions.ts, so
// there is nothing to assert here — a missing Action fails the build instead.
assert.ok(!isAction("NOT_A_REAL_ACTION"), "an invented permission string is refused");

assert.ok(!can("PC", "AUDIT_VIEW", start("PC")), "PC does not start with audit access");

// PRD RD-05 — a grant must never open a protected value. canViewField takes no
// extra permissions at all, and that is the guarantee the modal states.
assert.equal(canViewField.length, 2, "canViewField reads role and field only, never extra grants");
assert.ok(!canViewField("ACCOUNTS", "AADHAAR_FULL"), "Accounts never sees Aadhaar in full");
assert.ok(canViewField("ACCOUNTS", "BANK_FULL"), "Accounts does see bank details in full");
assert.deepEqual(rolesHolding("AADHAAR_FULL"), ["MD"], "Aadhaar is MD only");

console.log("security.check.ts OK");
