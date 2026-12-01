-- A side can be a Path (owner, 1 Dec 2026). Adding a value rewrites no row,
-- and the Road-width check does not mention it, so nothing else moves.
ALTER TYPE "BoundaryKind" ADD VALUE IF NOT EXISTS 'PATH' AFTER 'PARKING';
