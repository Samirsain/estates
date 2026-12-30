// Delete Member is refused while anything is on record, and says what.
// Run: node --import ./prisma/alias-loader.mjs src/lib/services/member-delete.check.ts
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import type { Tx } from "./command.ts";
import { MEMBER_LINKS, MEMBER_PERSON_LINKS, PERSON_OWN_LINKS, memberDeleteBlocker } from "./network-service.ts";

const zero = (links: Record<string, string>) => Object.fromEntries(Object.keys(links).map((k) => [k, 0]));
function client(opts: { member?: object; person?: object; customer?: boolean; corrections?: number; own?: number } | null) {
  return {
    memberProfile: {
      findUnique: async () =>
        opts && {
          personId: "p",
          _count: { ...zero(MEMBER_LINKS), ...opts.member },
          person: {
            customerProfile: opts.customer ? { id: "c" } : null,
            staffAccount: null,
            _count: { ...zero({ ...MEMBER_PERSON_LINKS, ...PERSON_OWN_LINKS }), ...opts.person },
          },
        },
    },
    soldByCorrection: { count: async () => opts?.corrections ?? 0 },
    primaryCustomerChange: { count: async () => 0 },
    booking: { count: async () => opts?.own ?? 0 },
  } as unknown as Tx;
}
const why = (opts: Parameters<typeof client>[0]) => memberDeleteBlocker(client(opts), "m");

assert.equal(await why({}), null, "a Member with nothing on record may go");
assert.equal(await why(null), null, "a missing Member is the caller's 404");
assert.equal(
  await why({ member: { invitedMembers: 1, sourcedEnquiries: 2 }, person: { soldBookings: 3 } }),
  "Cannot delete: this Member has 1 invited Member, 2 Enquiries, 3 sold Bookings on record."
);
assert.match((await why({ member: { tripCredits: 1, tripBuckets: 1 } }))!, /2 Reward credits/, "one label, one count");
assert.match((await why({ corrections: 1 }))!, /1 Sold By correction/);
// What they did as a buyer stays with the Customer profile; without one it would be lost.
assert.equal(await why({ customer: true, person: { primaryBookings: 1, enquiries: 1 } }), null);
assert.match((await why({ person: { enquiries: 1 } }))!, /1 Enquiry/);
assert.match((await why({ customer: true, own: 1 }))!, /1 own Booking/);

// A new relation must be sorted here: an optional one would be blanked silently.
const lists = (model: string) =>
  Prisma.dmmf.datamodel.models.find((m) => m.name === model)!.fields.filter((f) => f.kind === "object" && f.isList).map((f) => f.name).sort();
assert.deepEqual(lists("MemberProfile"), [...Object.keys(MEMBER_LINKS), "termsAcceptances"].sort(), "every Member link is counted");
assert.deepEqual(
  lists("Person"),
  [...Object.keys(MEMBER_PERSON_LINKS), ...Object.keys(PERSON_OWN_LINKS), "bankDetails"].sort(),
  "every Person link is counted"
);

console.log("member-delete.check: ok");
