BEGIN;
CREATE TABLE admin_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email text UNIQUE NOT NULL CHECK(email=lower(email)),
 password_hash text NOT NULL,
 enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE admin_sessions (
 token_hash text PRIMARY KEY,
 admin_id uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE TABLE admin_login_attempts (
 key text PRIMARY KEY,
 attempts integer NOT NULL,
 window_start timestamptz NOT NULL
);
CREATE TABLE master_timetable_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 department text NOT NULL,
 course text NOT NULL,
 semester integer NOT NULL CHECK(semester BETWEEN 1 AND 8),
 batch text NOT NULL CHECK(batch IN ('A','B','Both')),
 semester_start date NOT NULL,
 effective_from date NOT NULL CHECK(effective_from>=semester_start),
 version bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 slots jsonb NOT NULL CHECK(jsonb_typeof(slots)='array'),
 replace_specific boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL REFERENCES admin_accounts(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX master_lookup ON master_timetable_versions(department,course,semester,semester_start,effective_from);
CREATE TABLE admin_audit_logs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 admin_id uuid NOT NULL REFERENCES admin_accounts(id),
 action text NOT NULL,
 target text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
