# Study Management

A responsive attendance and timetable Progressive Web
Application built with Next.js, React, TypeScript,
Neon Auth, Neon PostgreSQL and Dexie.

## Features

- Email and password authentication
- Email OTP verification
- Password reset
- Account-scoped session management
- Student profile onboarding
- Active and archived semesters
- Timetable versioning
- Historical class generation
- Attendance tracking and target calculations
- Bulk attendance actions and undo
- Holidays and weekly offs
- Extra classes and cancellations
- Offline attendance mutation queue
- Multi-device synchronization and conflict handling
- Web Push notifications and class reminders
- CSV and PDF reports
- JSON and encrypted backup and restore
- Optional timetable image OCR
- Optional public holiday suggestions

Account deletion remains temporarily disabled until
coordinated authentication and application-data deletion
has been verified.

## Technology Stack

- Next.js 16 App Router
- React 19
- TypeScript
- Tailwind CSS
- Radix UI
- Lucide Icons
- Neon Auth
- Neon PostgreSQL
- Dexie and IndexedDB
- Service Worker
- Web Push and VAPID
- Vitest
- PGlite
- Playwright

## Database Architecture

The application uses two separate Neon projects.

### study-auth

Managed Neon Auth handles:

- User identities
- Email verification
- Password authentication
- Password reset
- Authentication sessions

### study-data

PostgreSQL stores:

- Student profiles
- Semesters
- Subjects
- Timetable versions
- Weekly class slots
- Dated class occurrences
- Holidays
- Attendance records
- Audit logs
- Notifications
- Push subscriptions
- Reminder deliveries
- Sync mutations

Authentication IDs are treated as opaque strings.
Application entity IDs remain UUIDs.

## Local Setup

Requirements:

- Node.js 22
- npm
- Two configured Neon projects

Install dependencies:

```bash
npm install
```

Copy `.env.example` to `.env.local` and provide
the required credentials.

Configure the application database connection using
the study-data project.

Configure the Neon Auth URL using the study-auth project.

Apply database migrations for a new database:

```bash
npm run db:migrate
```

The migration runner applies pending migrations
and skips migrations already recorded as applied.

## Neon Auth Configuration

Enable email/password authentication and email OTP
verification in the Neon Console.

Configure trusted application origins.

Enable session revocation after password reset.

Keep the application in preview mode until backend
authentication has been verified:

```env
NEXT_PUBLIC_NEON_APP_ENABLED=false
```

Enable dashboard access only after successful
integration verification:

```env
NEXT_PUBLIC_NEON_APP_ENABLED=true
```

## Run Locally

```bash
npm run dev
```

Open:

http://localhost:3000

## Offline Storage

Offline data is stored in account-specific IndexedDB
databases using Dexie.

The application verifies the current identity before
uploading queued mutations.

Offline attendance remains available within a previously
verified open application session.

A cold application restart requires online authentication.

Signing out requires connectivity. Unsynced changes
must be synchronized or explicitly discarded.

## Class Reminders

Configure VAPID keys and the scheduler secret.

An external scheduler must invoke:

POST /api/cron/reminders

Authorization:

Bearer YOUR_SCHEDULER_SECRET

The scheduling interval should be appropriate for the
configured reminder lead times.

Web Push delivery depends on connectivity, operating
system restrictions and browser permissions.

## Optional Integrations

Timetable OCR runs locally in the browser using Tesseract.js. No AI API key or image upload is required. The OCR engine and language assets may need an internet connection on first use. If automatic grid detection fails, outline the six daily tables and select the exact course header for each day. Review all extracted classes before saving.

Holiday suggestions:

- none
- calendarific

## Verification

```bash
npm run typecheck
npm run lint
npm run test
npm run build
npm run test:e2e
```

Live authentication, session revocation, offline sync
and account isolation must be verified before deployment.

## Security

Never commit `.env.local`.

Never expose database credentials, cookie secrets,
private VAPID keys or scheduler secrets to the browser.

Protected application APIs derive the authenticated
identity from Neon Auth.

Client-supplied identity headers are consistency checks
and are never substitutes for authentication.

Existing legacy account records must not be reassigned
without verified account ownership.