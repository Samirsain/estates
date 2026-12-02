-- Owner, 2 Dec 2026: an Irregular Plot's side lengths (North, East, South, West, Other).
-- Nullable, no backfill: existing Plots keep their Width x Length or typed area.
ALTER TABLE "Plot" ADD COLUMN "sideNorthFt" DECIMAL(10,3),
                   ADD COLUMN "sideEastFt" DECIMAL(10,3),
                   ADD COLUMN "sideSouthFt" DECIMAL(10,3),
                   ADD COLUMN "sideWestFt" DECIMAL(10,3),
                   ADD COLUMN "sideOtherFt" DECIMAL(10,3);
