# Admin timetable development branch

This branch is incomplete and must not be deployed to production yet.

Implemented foundation: independent admin database migration, hashed session tokens, scrypt password verification, admin login, master timetable publication, editable weekly schedule, protected two-stage AI extraction, normalized academic codes and matching helper.

Remaining release blockers:
- Restricted student directory and deactivate/reactivate/delete integration with Neon Auth, session revocation, and audit.
- Onboarding and semester creation, academic key migration for existing users, pending semester behavior.
- Transactional effective-date student sync, idempotency, batch filtering, personal overrides and historical attendance protection.
- Remove student OCR UI and disable original student OCR API only when replacement is ready.
- Admin account provisioning, migration runner, environment configuration, admin shell isolation and service worker cache review.
- Validate batch-specific extraction and master slot overlap rules, secure login rate limiting, end-to-end security tests, build and deployment.

Use a separate PostgreSQL database with ADMIN_DATABASE_URL; do not apply admin migration to the student database. No credentials are included. Do not use real student data in development until authorization and data protection tests pass.
