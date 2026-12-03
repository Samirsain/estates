-- Owner, 3 Dec 2026: a Direct or Loyalty line ticked on with no rate carries no percentage;
-- the MD sets its amount in the Payment Worksheet.
ALTER TABLE "CommissionRecord" ALTER COLUMN "percent" DROP NOT NULL;
