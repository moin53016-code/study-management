ALTER TABLE profiles ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE semesters ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE semesters ADD COLUMN IF NOT EXISTS course text;
ALTER TABLE semesters ADD COLUMN IF NOT EXISTS semester_number integer CHECK(semester_number BETWEEN 1 AND 8);
ALTER TABLE semesters ADD COLUMN IF NOT EXISTS batch text CHECK(batch IN ('A','B'));
ALTER TABLE semesters ADD COLUMN IF NOT EXISTS official_master_id uuid;
CREATE TABLE IF NOT EXISTS admin_account_actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 admin_id uuid NOT NULL,
 target_profile_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('deactivate','reactivate')),
 created_at timestamptz NOT NULL DEFAULT now()
);
