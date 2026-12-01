-- Owner, 1 Dec 2026: an MD account may hold several worksheet passkeys.
-- Each one registered so far moves to its own row, so it keeps working.

CREATE TABLE "PaymentCalculatorPasskey" (
  "id" TEXT PRIMARY KEY,
  "staffAccountId" TEXT NOT NULL REFERENCES "StaffAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "credentialId" TEXT NOT NULL,
  "publicKey" BYTEA NOT NULL,
  "counter" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "PaymentCalculatorPasskey_credentialId_key" ON "PaymentCalculatorPasskey"("credentialId");
CREATE INDEX "PaymentCalculatorPasskey_staffAccountId_idx" ON "PaymentCalculatorPasskey"("staffAccountId");

ALTER TABLE "PaymentCalculatorPasskey" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "PaymentCalculatorPasskey" FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public."PaymentCalculatorPasskey" FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

INSERT INTO "PaymentCalculatorPasskey" ("id", "staffAccountId", "credentialId", "publicKey", "counter")
SELECT gen_random_uuid()::text, "staffAccountId", "credentialId", "publicKey", "counter"
FROM "PaymentCalculatorGate"
WHERE "credentialId" IS NOT NULL AND "publicKey" IS NOT NULL;

ALTER TABLE "PaymentCalculatorGate"
  DROP COLUMN "credentialId",
  DROP COLUMN "publicKey",
  DROP COLUMN "counter",
  ADD COLUMN "enrolling" BOOLEAN NOT NULL DEFAULT false;
