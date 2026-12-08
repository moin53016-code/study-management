-- Study Management — Initial PostgreSQL Schema (Neon & PGlite compatible)
-- All personal application data is keyed by user_id (Supabase Auth user UUID).

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  college TEXT NOT NULL DEFAULT '',
  course TEXT NOT NULL DEFAULT '',
  batch_section TEXT,
  default_target_percent INTEGER NOT NULL DEFAULT 75 CHECK (default_target_percent BETWEEN 1 AND 100),
  timezone TEXT NOT NULL DEFAULT 'UTC',
  time_format TEXT NOT NULL DEFAULT '12h' CHECK (time_format IN ('12h', '24h')),
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_minutes_before INTEGER NOT NULL DEFAULT 10 CHECK (reminder_minutes_before IN (5, 10, 15, 30)),
  quiet_hours_start TEXT,
  quiet_hours_end TEXT,
  onboarding_step TEXT NOT NULL DEFAULT 'profile' CHECK (onboarding_step IN ('password', 'profile', 'semester', 'timetable', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS semesters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  name TEXT NOT NULL,
  start_date TEXT NOT NULL, -- YYYY-MM-DD in semester timezone
  timezone TEXT NOT NULL DEFAULT 'UTC',
  weekly_off_days INTEGER[] NOT NULL DEFAULT '{0}', -- 0=Sun..6=Sat
  target_percent INTEGER NOT NULL DEFAULT 75 CHECK (target_percent BETWEEN 1 AND 100),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_semesters_user_status ON semesters(user_id, status);

CREATE TABLE IF NOT EXISTS subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#4f46e5',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (semester_id, normalized_name)
);

CREATE INDEX IF NOT EXISTS idx_subjects_user_sem ON subjects(user_id, semester_id);

CREATE TABLE IF NOT EXISTS timetable_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  effective_from TEXT NOT NULL, -- YYYY-MM-DD
  label TEXT NOT NULL DEFAULT 'Initial timetable',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (semester_id, effective_from)
);

CREATE INDEX IF NOT EXISTS idx_tt_versions_sem_eff ON timetable_versions(semester_id, effective_from DESC);

CREATE TABLE IF NOT EXISTS weekly_class_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  timetable_version_id UUID NOT NULL REFERENCES timetable_versions(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  subject_name_snapshot TEXT NOT NULL,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TEXT NOT NULL, -- HH:mm
  end_time TEXT NOT NULL,   -- HH:mm
  room TEXT,
  class_type TEXT NOT NULL DEFAULT 'theory' CHECK (class_type IN ('theory', 'practical')),
  batch_section TEXT,
  color TEXT NOT NULL DEFAULT '#4f46e5',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_weekly_slots_version_day ON weekly_class_slots(timetable_version_id, day_of_week);

CREATE TABLE IF NOT EXISTS holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  start_date TEXT NOT NULL, -- YYYY-MM-DD
  end_date TEXT NOT NULL,   -- YYYY-MM-DD
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'suggested_confirmed')),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_holidays_sem_dates ON holidays(semester_id, start_date, end_date) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS dated_class_occurrences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  subject_name_snapshot TEXT NOT NULL,
  timetable_version_id UUID REFERENCES timetable_versions(id) ON DELETE SET NULL,
  weekly_slot_id UUID REFERENCES weekly_class_slots(id) ON DELETE SET NULL,
  class_date TEXT NOT NULL, -- YYYY-MM-DD in semester timezone
  start_time TEXT NOT NULL, -- HH:mm
  end_time TEXT NOT NULL,   -- HH:mm
  starts_at_utc TIMESTAMPTZ NOT NULL,
  ends_at_utc TIMESTAMPTZ NOT NULL,
  room TEXT,
  class_type TEXT NOT NULL DEFAULT 'theory' CHECK (class_type IN ('theory', 'practical')),
  color TEXT NOT NULL DEFAULT '#4f46e5',
  is_extra BOOLEAN NOT NULL DEFAULT FALSE,
  overrides_holiday BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled', 'holiday_excluded')),
  previous_status TEXT,
  cancel_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate regular dated classes for the same slot and date
CREATE UNIQUE INDEX IF NOT EXISTS idx_occ_unique_regular_slot_date
  ON dated_class_occurrences(semester_id, weekly_slot_id, class_date)
  WHERE weekly_slot_id IS NOT NULL AND is_extra = FALSE AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_occ_user_sem_date ON dated_class_occurrences(user_id, semester_id, class_date);
CREATE INDEX IF NOT EXISTS idx_occ_reminders_window ON dated_class_occurrences(starts_at_utc) WHERE status = 'scheduled' AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS attendance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  occurrence_id UUID NOT NULL UNIQUE REFERENCES dated_class_occurrences(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'unmarked' CHECK (status IN ('unmarked', 'present', 'absent')),
  previous_status_before_exclusion TEXT,
  marked_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by_device_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attendance_user_sem ON attendance_records(user_id, semester_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  action TEXT NOT NULL,
  reason TEXT,
  before_state JSONB,
  after_state JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_user_sem ON audit_logs(user_id, semester_id, created_at DESC);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  device_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subs_user_active ON push_subscriptions(user_id, is_active);

CREATE TABLE IF NOT EXISTS reminder_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  occurrence_id UUID NOT NULL REFERENCES dated_class_occurrences(id) ON DELETE CASCADE,
  push_subscription_id UUID REFERENCES push_subscriptions(id) ON DELETE SET NULL,
  reminder_minutes INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'expired', 'skipped_quiet_hours')),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE,
  occurrence_id UUID REFERENCES dated_class_occurrences(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  class_date TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sync_mutations (
  mutation_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  device_id TEXT NOT NULL,
  mutation_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('applied', 'conflict')),
  result_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sync_mutations_user ON sync_mutations(user_id, processed_at DESC);
