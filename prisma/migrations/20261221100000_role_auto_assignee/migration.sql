-- Owner, 21 Dec 2026: per job, the staff member automatic tasks and new Enquiries go to. No row = the whole team.
CREATE TABLE "RoleAutoAssignee" (
  "role" "StaffRole" PRIMARY KEY,
  "staffAccountId" TEXT NOT NULL REFERENCES "StaffAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "updatedByRef" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
