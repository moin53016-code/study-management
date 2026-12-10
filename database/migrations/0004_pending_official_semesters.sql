CREATE TABLE IF NOT EXISTS pending_official_semesters (
 user_id text PRIMARY KEY REFERENCES profiles(auth_user_id) ON DELETE CASCADE,
 department text NOT NULL,
 course text NOT NULL,
 semester_number integer NOT NULL CHECK(semester_number BETWEEN 1 AND 8),
 batch text NOT NULL CHECK(batch IN ('A','B')),
 timezone text NOT NULL,
 weekly_off_days integer[] NOT NULL,
 target_percent integer NOT NULL CHECK(target_percent BETWEEN 1 AND 100),
 requested_at timestamptz NOT NULL DEFAULT now()
);
