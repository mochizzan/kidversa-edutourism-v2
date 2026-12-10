-- 0007_assessment_level — Assessment rating becomes a 0–3 level scale.
--
-- The old 1–4 star rating (BB/MB/BSH/BSB) is replaced by an explicit level:
-- 0 = Not yet started (Belum), 1 = Beginning (Mulai), 2 = Competent (Bisa),
-- 3 = Independent (Mandiri). Historic 0001–0006 are immutable; fresh
-- installs run 0001 → … → 0007. Deploy once, with a backup.
--
-- DDL in MariaDB is not transactional, so every statement below is
-- independently valid. The old CHECK must be dropped BEFORE the rename and
-- the backfill; the new CHECK is added AFTER the backfill (old 4 → new 3).
-- Column nullability and indexes are unchanged. Zero FK constraints and
-- utf8mb4_unicode_ci stay as-is.

-- 1. Drop the old 1–4 constraint so the backfill can shift values.
ALTER TABLE assessments DROP CONSTRAINT chk_assessments_stars;

-- 2. Rename the stored rating column (type TINYINT UNSIGNED, NOT NULL kept).
ALTER TABLE assessments RENAME COLUMN stars TO level;

-- 3. Shift historic data: 1→0, 2→1, 3→2, 4→3.
UPDATE assessments SET level = level - 1;

-- 4. New explicit range; 0 is a real, stored value (not NULL).
ALTER TABLE assessments ADD CONSTRAINT chk_assessments_level CHECK (level BETWEEN 0 AND 3);
