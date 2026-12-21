-- Owner, 21 Dec 2026: the chosen staff per job AND Task List type; existing rows become "ALL" (every other type).
ALTER TABLE "RoleAutoAssignee" ADD COLUMN "taskType" TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE "RoleAutoAssignee" DROP CONSTRAINT "RoleAutoAssignee_pkey";
ALTER TABLE "RoleAutoAssignee" ADD CONSTRAINT "RoleAutoAssignee_pkey" PRIMARY KEY ("role", "taskType");
