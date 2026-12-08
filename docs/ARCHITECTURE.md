# Study Management — Architecture, Schema & Implementation Plan

## 1. Architecture Summary & Key Assumptions

1. **Unified Next.js App Router Monolith**:
   - Frontend: React 19 + Next.js App Router + Tailwind CSS + Radix UI primitives + Lucide icons.
   - Backend: Next.js Route Handlers (`app/api/**`) running on Node.js runtime with Zod validation.
   - Shared domain logic (`features/**` and `lib/**`) is pure TypeScript so both client (for offline optimistic UI & Dexie projections) and server (authoritative validation & Postgres writes) share exact attendance math, schedule generation, and conflict rules.

2. **Strict Separation of Auth vs Application Data**:
   - **Supabase Auth**: Owns identity, email OTP verification, password setup/reset, Google OAuth, and SSR cookie sessions (`@supabase/ssr`).
   - **Neon PostgreSQL**: Owns all student data (`profiles`, `semesters`, `subjects`, `timetable_versions`, `weekly_class_slots`, `dated_class_occurrences`, `holidays`, `attendance_records`, `audit_logs`, `push_subscriptions`, `reminder_deliveries`, `notifications`, `sync_mutations`).
   - Every `/api/**` endpoint verifies the Supabase session server-side via `requireAuthenticatedUser()` and filters every SQL query by `user_id = authUser.id`. Never trusts client-supplied `user_id`.

3. **Offline-First & Multi-Device Sync**:
   - **Dexie.js** stores per-user isolated IndexedDB database (`study_mgmt_<authUserId>`) containing snapshots of semesters, subjects, timetable versions, slots, occurrences, holidays, attendance records, and a persistent `sync_queue`.
   - Every offline mutation carries a client-generated UUID `mutationId` and `baseVersion`.
   - Server `/api/sync` processes mutations idempotently (`sync_mutations` table) and detects attendance version conflicts (`serverVersion !== baseVersion && serverStatus !== incomingStatus`), returning structured conflict payloads for explicit user resolution.
   - Logout checks `sync_queue` count, warns before discarding unsynced changes, and clears/isolates local user state.

4. **Timezone & Historical Integrity**:
   - Each semester has an explicit IANA timezone (e.g. `Asia/Kolkata`).
   - `dated_class_occurrences` stores both local `class_date` (`YYYY-MM-DD`), `start_time` (`HH:mm`), `end_time` (`HH:mm`), and computed `starts_at_utc` / `ends_at_utc` (`timestamptz`), plus `subject_name_snapshot` and `timetable_version_id`.
   - Changing a subject name or creating a new `timetable_version` effective on a future date never mutates past snapshots or past attendance.

5. **Assumptions**:
   - External credentials (Supabase, Neon, Resend, VAPID, optional Vision OCR, optional Holiday API) are supplied via `.env.local` in production/local setup; the codebase exposes clean adapter boundaries and runs full automated unit/DB/UI tests without fabricating credentials.
   - Web Push relies on an external cron trigger (Vercel Cron, GitHub Actions, or system cron) hitting `POST /api/cron/reminders` every 1–5 minutes with `Authorization: Bearer <SCHEDULER_SECRET>`.

---

## 2. External Services & Credentials Required

| Service | Purpose | Required / Optional | Key Variables |
| :--- | :--- | :--- | :--- |
| **Supabase Auth** | Email OTP, Password, Google OAuth, SSR sessions | Required | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| **Neon PostgreSQL** | Application database | Required | `DATABASE_URL` |
| **Resend** | Production auth emails (via Supabase SMTP or Send Email Hook) | Required for prod email | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `SUPABASE_SEND_EMAIL_HOOK_SECRET` |
| **VAPID Keys** | Web Push class reminders | Required for Push | `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` |
| **Cron Trigger** | Periodic invocation of `/api/cron/reminders` | Required for Push | `SCHEDULER_SECRET` |
| **Gemini / OpenAI** | Server-side timetable image extraction | Optional | `TIMETABLE_OCR_PROVIDER`, `TIMETABLE_OCR_API_KEY`, `TIMETABLE_OCR_MODEL` |
| **Calendarific** | Regional festival holiday suggestions | Optional | `HOLIDAY_PROVIDER`, `CALENDARIFIC_API_KEY` |

---

## 3. Database Schema (Neon PostgreSQL)

1. `profiles`: `id` (uuid PK), `auth_user_id` (uuid unique), `email`, `display_name`, `college`, `course`, `batch_section`, `default_target_percent` (int 1..100, default 75), `timezone` (text), `time_format` (`'12h' | '24h'`), `theme` (`'system' | 'light' | 'dark'`), `reminder_enabled` (bool), `reminder_minutes_before` (int: 5/10/15/30), `quiet_hours_start` (text nullable), `quiet_hours_end` (text nullable), `onboarding_step` (`'password' | 'profile' | 'semester' | 'timetable' | 'completed'`), `created_at`, `updated_at`.
2. `semesters`: `id` (uuid PK), `user_id` (uuid), `name` (text), `start_date` (date/text YYYY-MM-DD), `timezone` (text), `weekly_off_days` (int[] default `{0}`), `target_percent` (int default 75), `status` (`'active' | 'archived'`), `ended_at` (timestamptz nullable), `created_at`, `updated_at`.
3. `subjects`: Internal class/subject identities (not exposed as a separate management page): `id` (uuid PK), `user_id` (uuid), `semester_id` (uuid FK), `name` (text), `normalized_name` (text), `color` (text), `created_at`, `updated_at`. Unique `(semester_id, normalized_name)`.
4. `timetable_versions`: `id` (uuid PK), `user_id` (uuid), `semester_id` (uuid FK), `version_number` (int), `effective_from` (text YYYY-MM-DD), `label` (text), `created_at`.
5. `weekly_class_slots`: `id` (uuid PK), `user_id` (uuid), `semester_id` (uuid FK), `timetable_version_id` (uuid FK), `subject_id` (uuid FK), `subject_name_snapshot` (text), `day_of_week` (int 0..6), `start_time` (text HH:mm), `end_time` (text HH:mm), `room` (text nullable), `class_type` (`'theory' | 'practical'`), `batch_section` (text nullable), `color` (text), `created_at`.
6. `holidays`: `id` (uuid PK), `user_id` (uuid), `semester_id` (uuid FK), `title` (text), `start_date` (text YYYY-MM-DD), `end_date` (text YYYY-MM-DD), `source` (`'manual' | 'suggested_confirmed'`), `deleted_at` (timestamptz nullable), `created_at`, `updated_at`.
7. `dated_class_occurrences`: `id` (uuid PK), `user_id` (uuid), `semester_id` (uuid FK), `subject_id` (uuid FK), `subject_name_snapshot` (text), `timetable_version_id` (uuid nullable), `weekly_slot_id` (uuid nullable), `class_date` (text YYYY-MM-DD), `start_time` (text HH:mm), `end_time` (text HH:mm), `starts_at_utc` (timestamptz), `ends_at_utc` (timestamptz), `room` (text nullable), `class_type` (`'theory' | 'practical'`), `color` (text), `is_extra` (bool default false), `overrides_holiday` (bool default false), `status` (`'scheduled' | 'cancelled' | 'holiday_excluded'`), `previous_status` (text nullable), `cancel_reason` (text nullable), `version` (int default 1), `deleted_at` (timestamptz nullable), `created_at`, `updated_at`.
8. `attendance_records`: `id` (uuid PK), `user_id` (uuid), `semester_id` (uuid FK), `occurrence_id` (uuid unique FK), `status` (`'unmarked' | 'present' | 'absent'`), `previous_status_before_exclusion` (text nullable), `marked_at` (timestamptz nullable), `version` (int default 1), `updated_by_device_id` (text nullable), `created_at`, `updated_at`.
9. `audit_logs`: `id` (uuid PK), `user_id` (uuid), `semester_id` (uuid nullable), `entity_type` (text), `entity_id` (uuid), `action` (text), `reason` (text nullable), `before_state` (jsonb), `after_state` (jsonb), `created_at`.
10. `push_subscriptions`: `id` (uuid PK), `user_id` (uuid), `device_id` (text), `endpoint` (text unique), `p256dh` (text), `auth` (text), `user_agent` (text), `is_active` (bool default true), `created_at`, `updated_at`.
11. `reminder_deliveries`: `id` (uuid PK), `user_id` (uuid), `occurrence_id` (uuid FK), `push_subscription_id` (uuid nullable), `reminder_minutes` (int), `idempotency_key` (text unique), `status` (`'sent' | 'failed' | 'expired' | 'skipped_quiet_hours'`), `sent_at` (timestamptz).
12. `notifications`: `id` (uuid PK), `user_id` (uuid), `semester_id` (uuid nullable), `occurrence_id` (uuid nullable), `title` (text), `body` (text), `class_date` (text nullable), `is_read` (bool default false), `created_at`.
13. `sync_mutations`: `mutation_id` (uuid PK), `user_id` (uuid), `device_id` (text), `mutation_type` (text), `status` (`'applied' | 'conflict'`), `result_payload` (jsonb), `processed_at` (timestamptz).

---

## 4. Staged Implementation Plan

1. **Stage 1**: Project scaffolding, Tailwind/design tokens, theme switcher, Drizzle + Neon SQL migration runner, Supabase SSR auth, Email OTP + Password + Google OAuth + Onboarding wizard.
2. **Stage 2**: Semester creation (no planned end date, past start date allowed), Active/Archived management, Manual Timetable creation + validation + Day/Week responsive views.
3. **Stage 3**: Historical & daily occurrence generation, Attendance marking rules (blocked before end time, bulk actions, undo, explicit edit), Attendance calculations & target math, Simple History with filters & pagination, Today Dashboard.
4. **Stage 4**: Holidays (single day, date range, weekly offs, festival suggestions, exclusion preview & undo/restore), Cancellations, Extra classes (including holiday override), Timetable versioning ("From which date...") with conflict preview.
5. **Stage 5**: IndexedDB/Dexie per-user offline persistence, mutation queue, Service Worker app-shell caching, Sync Engine with idempotency, conflict detection UI, and safe logout isolation.
6. **Stage 6**: Timetable Image Import (server-side configurable OCR/vision adapter + editable preview + overlap/batch warnings), Web Push VAPID subscriptions, reminder cron scheduler, notification history, iOS guidance.
7. **Stage 7**: CSV export, downloadable PDF Semester Summary, Versioned JSON & AES-GCM Encrypted Backup + Restore preview (merge/replace), Account deletion (Neon + Supabase Admin).
8. **Stage 8**: Comprehensive automated test suite (PGlite DB/ownership/sync/calculation tests + Playwright responsive Chromium/WebKit tests) and deployment/README documentation.
