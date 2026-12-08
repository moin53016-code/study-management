-- =============================================================================
-- Study Management
-- Migration 0002: Neon Auth Identity Compatibility
-- =============================================================================
-- Authentication identifiers are treated as opaque strings.
--
-- Supabase UUID identifiers remain valid as text.
-- Neon Auth identifiers can be stored without requiring UUID format.
--
-- Application entity IDs remain UUID.
-- Existing indexes, unique constraints and relationships are preserved.
-- =============================================================================

-- User profiles

ALTER TABLE public.profiles
  ALTER COLUMN auth_user_id TYPE TEXT
  USING auth_user_id::TEXT;


-- Semester management

ALTER TABLE public.semesters
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Subject management

ALTER TABLE public.subjects
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Timetable version history

ALTER TABLE public.timetable_versions
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Weekly timetable slots

ALTER TABLE public.weekly_class_slots
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Holiday management

ALTER TABLE public.holidays
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Dated class occurrences

ALTER TABLE public.dated_class_occurrences
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Attendance records

ALTER TABLE public.attendance_records
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Audit history

ALTER TABLE public.audit_logs
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Push notification subscriptions

ALTER TABLE public.push_subscriptions
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Reminder delivery history

ALTER TABLE public.reminder_deliveries
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- User notifications

ALTER TABLE public.notifications
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Offline synchronization mutations

ALTER TABLE public.sync_mutations
  ALTER COLUMN user_id TYPE TEXT
  USING user_id::TEXT;


-- Document authentication ownership fields

COMMENT ON COLUMN public.profiles.auth_user_id IS
  'Server-verified authentication user identifier stored as opaque text.';

COMMENT ON COLUMN public.semesters.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.subjects.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.timetable_versions.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.weekly_class_slots.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.holidays.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.dated_class_occurrences.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.attendance_records.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.audit_logs.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.push_subscriptions.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.reminder_deliveries.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.notifications.user_id IS
  'Server-verified authentication owner identifier.';

COMMENT ON COLUMN public.sync_mutations.user_id IS
  'Server-verified authentication owner identifier.';