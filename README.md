# Study Management

A responsive, offline-first **Attendance & Timetable Web Application / PWA** built with Next.js App Router, TypeScript, Tailwind CSS, Supabase Auth, Neon PostgreSQL, Dexie.js, and VAPID Web Push.

---

## Features Implemented

- **Authentication & Guided Onboarding**
  - Email signup via 6-digit OTP (`signInWithOtp` / `verifyOtp`) followed by secure password setup, profile, semester, and timetable onboarding.
  - Google OAuth (`Continue with Google`) skipping email OTP and preventing duplicate profile creation.
  - Password reset, OTP resend cooldown, safe logout with unsynced-change warning, and full account deletion (Neon + Supabase Admin).
- **Semester Lifecycle**
  - Active semesters stay open until manually ended (`End Semester` — no planned end-date field).
  - Supports past start dates with automatic historical schedule generation (no classes before start date; historical attendance starts as Unmarked).
  - Archived semester summary with overall & subject-wise stats, CSV export, PDF download, and explicit audit-logged corrections.
- **Timetable & Versioning**
  - Manual slot editor with duplicate detection, batch-aware overlap warnings, Day view (mobile) and Week grid (desktop).
  - Effective-dated timetable versions (`From which date does this timetable apply?`) preserving prior attendance and timings, with reconciliation preview when affecting marked dates or extra classes.
  - Optional server-side Timetable Image Import (Gemini or OpenAI Vision) with editable preview and graceful unconfigured fallback.
- **Attendance Rules & Target Calculator**
  - Attendance locked until a class ends (`ends_at_utc <= now`).
  - Present, Absent, Unmarked, Undo toast, Bulk Mark Present/Absent (fills unmarked ended eligible classes; requires confirmation to overwrite).
  - Exact integer-arithmetic calculations: `Present / (Present + Absent) × 100`, safe miss margin, required consecutive classes, 100%-with-absences explanation, and prominent Unmarked counts.
- **Holidays, Weekly Offs, Cancellations & Extra Classes**
  - Single-day & range holidays, configurable weekly-off days (Sunday default), optional Calendarific festival suggestions (require explicit confirmation), marked-attendance conflict preview & Undo/Restore.
  - Extra classes (including explicit holiday/weekly-off override) and single-class cancel/restore.
- **Offline Persistence & Multi-Device Sync**
  - Per-user isolated IndexedDB (`StudyManagement_<userId>`) via Dexie.js + persistent mutation queue + Service Worker app-shell cache.
  - Automatic sync on startup, reconnect, tab visibility return, and manual Sync Now; idempotent server processing (`mutation_id`) and two-device conflict resolution dialog.
- **Class Reminders (Web Push)**
  - VAPID Web Push subscriptions, 5/10/15/30 min lead times, quiet hours, notification history, test notification, iOS/iPadOS Home Screen instructions, and idempotent server-side scheduler (`/api/cron/reminders`).
- **Reports & Backups**
  - Attendance CSV export, downloadable PDF Semester Summary, versioned JSON backup, optional AES-256-GCM password-encrypted backup, and Merge/Replace restore preview.

---

## Tech Stack

- **Frontend / App**: Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Radix UI, Lucide Icons
- **Auth**: Supabase Auth (`@supabase/ssr`, `@supabase/supabase-js`)
- **Database**: Neon PostgreSQL (`pg`)
- **Offline**: Dexie.js (`IndexedDB`) + Service Worker (`/sw.js`)
- **Email**: Resend (via Supabase Send Email HTTPS Hook or Custom SMTP)
- **Push**: `web-push` (VAPID)
- **Testing**: Vitest + `@electric-sql/pglite` (real in-process Postgres) + Playwright

---

## Setup Instructions

### 1. Prerequisites

- **Node.js** 20+ (tested on v22.23.1)
- **pnpm** 10+ (or `npm`)
- A **Neon PostgreSQL** database
- A **Supabase** project (for Auth only)
- A **Resend** account with a verified sending domain (recommended for production email delivery)

### 2. Install Dependencies

```bash
pnpm install
```

> **Windows PowerShell note**: If PowerShell script execution policy blocks `pnpm`, use `pnpm.cmd install` (and `pnpm.cmd run ...`).

### 3. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
```

Generate VAPID keys for Web Push:

```bash
npx web-push generate-vapid-keys
```

Copy the public key to `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and private key to `VAPID_PRIVATE_KEY`.

### 4. Apply Database Migrations to Neon

```bash
pnpm db:migrate
```

This runs `database/migrations/0001_initial_schema.sql` against `DATABASE_URL`.

### 5. Configure Supabase Auth & Resend

1. **Email OTP Template**: In Supabase Dashboard → **Authentication → Email Templates → Magic Link / Email OTP**, include `{{ .Token }}` so users receive a 6-digit OTP code.
2. **Google OAuth**: Enable Google under **Authentication → Providers → Google**, and add `https://your-domain.com/auth/callback` (and `http://localhost:3000/auth/callback`) to Redirect URLs.
3. **Resend Production Email Delivery** (choose either):
   - **Option A — Supabase Send Email Hook (included in this repo)**:
     In Supabase Dashboard → **Authentication → Hooks → Send Email**, point the HTTPS Hook URL to `https://your-domain.com/api/auth/email-hook` and copy the signing secret into `SUPABASE_SEND_EMAIL_HOOK_SECRET`. Ensure `RESEND_API_KEY` and `RESEND_FROM_EMAIL` are set using your verified Resend domain.
   - **Option B — Resend Custom SMTP**:
     In Supabase Dashboard → **Project Settings → Authentication → SMTP Settings**, enable Custom SMTP with host `smtp.resend.com`, port `465`, username `resend`, password `<RESEND_API_KEY>`, and your verified sender address.

### 6. Run Locally (One Command After Configuration)

```bash
pnpm dev
```

Open `http://localhost:3000`.

---

## Reminder Scheduler & Hosting Limitations

Web Push reminders require a server-side scheduled trigger calling `POST /api/cron/reminders` with header `Authorization: Bearer <SCHEDULER_SECRET>` every **1 to 5 minutes** (or run `pnpm reminders:tick` via system cron / Railway / Render / GitHub Actions).

**Important limitations**:
- Free-tier serverless cron plans (such as Vercel Hobby, which limits cron jobs to once per day) **cannot** deliver 5–30 minute pre-class reminders reliably on their own. Use an external scheduler (e.g., cron-job.org, GitHub Actions, Fly.io/VPS cron, or Vercel Pro) invoking `/api/cron/reminders` every 1–2 minutes.
- Web Push notifications are OS-level alerts, not a continuously ringing alarm clock; Focus/DND modes, battery optimizations, and offline state affect delivery timing.
- Schedule edits made while offline cannot update server-side reminders until synced.

---

## Scripts & Verification

```bash
pnpm typecheck   # TypeScript verification
pnpm lint        # ESLint
pnpm test        # Vitest unit + PGlite PostgreSQL integration tests
pnpm build       # Production Next.js build
pnpm start       # Start production server
pnpm test:e2e    # Playwright responsive & route checks
```
