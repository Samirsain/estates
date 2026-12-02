-- Owner, 2 Dec 2026: the corner an Irregular Plot's Other side cuts. Nullable, no backfill.
CREATE TYPE "PlotCorner" AS ENUM ('NE', 'NW', 'SW', 'SE');
ALTER TABLE "Plot" ADD COLUMN "sideOtherCorner" "PlotCorner";
