-- 0006_session_logo — per-session brand logo shown in the A4 report's
-- top-left header slot. Nullable: sessions created without a logo keep the
-- slot empty (no monogram, no placeholder). VARCHAR(512) matches the other
-- stored upload paths (photos.image_path, users.photo_path).
ALTER TABLE sessions
    ADD COLUMN logo_path VARCHAR(512) NULL AFTER location;
