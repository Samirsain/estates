-- Owner, 25 Nov / 2 Dec 2026 — Agricultural joins the Plot Types (Residential,
-- Commercial, Informal Sector). Adding an enum value rewrites no row.
ALTER TYPE "PlotType" ADD VALUE IF NOT EXISTS 'AGRICULTURAL';
