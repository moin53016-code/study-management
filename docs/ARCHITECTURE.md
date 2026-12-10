# Study Management Architecture

## 1. Application Architecture

Study Management is a Next.js App Router application
with React, TypeScript and PostgreSQL.

The application separates authentication, application
data, offline persistence and external integrations.

Shared domain logic remains in features and lib.

## 2. Authentication

Neon Auth is the application authentication provider.

The study-auth project manages:

- User identities
- Email/password authentication
- Email OTP verification
- Password reset
- Sessions

The authentication API proxy is located at:

app/api/auth/[...path]/route.ts

The server authentication configuration is located at:

lib/auth/server.ts

Protected application APIs use:

lib/auth/require-user.ts

The application session endpoint is:

GET /api/session

Authentication is verified server-side.

The application does not use client-provided IDs
as proof of identity.

## 3. Application Database

The study-data project stores application records
using PostgreSQL.

Database access is configured with DATABASE_URL.

The application database is separate from the
authentication database.

Application tables include:

| Table | Purpose |
| --- | --- |
| profiles | Student profiles and preferences |
| semesters | Semester lifecycle |
| subjects | Academic subject identities |
| timetable_versions | Historical timetable versions |
| weekly_class_slots | Weekly timetable definitions |
| holidays | Holidays and exclusions |
| dated_class_occurrences | Individual class instances |
| attendance_records | Attendance statuses |
| audit_logs | Historical changes |
| push_subscriptions | Browser push subscriptions |
| reminder_deliveries | Reminder delivery tracking |
| notifications | Notification history |
| sync_mutations | Synchronization mutation tracking |

All authentication ownership columns use TEXT.

Application entity IDs remain UUIDs.

The canonical schema and constraints are defined in
database/migrations.

Previously applied migrations must remain unchanged.

## 4. Account Ownership

Protected repositories scope application records
using the server-verified authenticated user ID.

Profile ownership uses auth_user_id.

Other user-owned application records use user_id.

Account identity headers are used to detect stale
requests after an account switch.

They do not grant access to another account.

Backup restoration validates ownership and rejects
foreign entity-ID collisions.

Legacy identities are not automatically linked
to newly created identities.

## 5. Session Management

AppDataProvider manages browser session state
and account-scoped application state.

Session revalidation occurs on relevant browser
events, including reconnect and visibility changes.

Account changes invalidate the previous application
state and trigger a new account-scoped provider.

The browser does not store an application-managed
authentication token in IndexedDB.

Session revocation behavior requires live verification.

## 6. Offline Synchronization

Dexie manages IndexedDB persistence.

Each account uses a separate local database.

The database contains:

- Profile snapshot
- Semesters
- Timetable data
- Class occurrences
- Attendance records
- Holidays
- Pending mutations
- Conflict metadata

The synchronization process:

1. Verify the current authenticated account.
2. Read pending mutations for that account.
3. Send account-bound requests to the sync API.
4. Validate the response account.
5. Acknowledge processed mutations.
6. Refresh and validate the server snapshot.
7. Persist the account-specific snapshot.

Pending mutations remain available when
authentication or connectivity fails.

A verified open application session can continue
offline.

Cold restart requires online authentication.

Cross-device exactly-once execution is not
guaranteed solely by mutation tracking.

## 7. Historical Integrity

Each semester has an explicit timezone.

Class occurrences retain historical subject names,
dates, timings and timetable version references.

Attendance calculations exclude cancelled,
holiday-excluded and unmarked classes as appropriate.

Timetable changes use effective dates and
reconciliation rules.

Historical corrections are explicit and audit logged.

## 8. Account Deletion

Self-service account deletion is temporarily disabled.

Authentication identities and application data are
stored in separate databases.

A complete deletion workflow must handle:

- Fresh authentication
- Explicit user confirmation
- Pending offline changes
- Session revocation
- Application-data deletion
- Authentication identity deletion
- Failure recovery
- Local storage cleanup

No account or academic data is deleted by the
disabled account endpoint.

## 9. External Integrations

| Integration | Configuration |
| --- | --- |
| Neon Auth | NEON_AUTH_BASE_URL |
| Cookie security | NEON_AUTH_COOKIE_SECRET |
| PostgreSQL | DATABASE_URL |
| Web Push | VAPID configuration |
| Scheduler | SCHEDULER_SECRET |
| Local timetable OCR | Browser Tesseract.js; no API credentials |
| Holiday suggestions | HOLIDAY_PROVIDER |

Email delivery is configured through Neon Auth.

The application does not require a separate
legacy email webhook.

## 10. Verification and Deployment

Before production deployment, verify:

- TypeScript compilation
- ESLint
- Unit and integration tests
- Production build
- Signup and email verification
- Password reset and session revocation
- Protected API authorization
- Account isolation
- Academic onboarding
- Attendance calculations
- Offline mutation persistence
- Reconnect synchronization
- Backup ownership validation
- Web Push and scheduler configuration

Account deletion remains disabled until its
coordinated implementation is verified.