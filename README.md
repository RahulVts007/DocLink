# DocLink

A clinic-management application for patients, doctors and clinic administrators. It brings patient intake, appointment scheduling, document handling and consultation workflows into one responsive web application.

DocLink was originally an appointment-management prototype. Version 2 keeps its Node.js/Express/PostgreSQL architecture and existing visual assets, while replacing the insecure intake flow and developer console with authenticated dashboards.

> This is a portfolio/demo application. Use fictional data. Deployment for actual healthcare records requires independent privacy/security review, operational controls, formal consent and retention policies.

## Screens and features

| Patient | Doctor | Administrator |
| --- | --- | --- |
| Create an account and sign in | Sign in using an admin-created account | Individual administrator login |
| Save medical profile and consent | View assigned appointments | Create/edit/deactivate doctors |
| Search doctors by specialty | View authorized patient details and documents | Provision doctor accounts |
| Book available 30-minute slots | Edit weekly working hours | Manage clinic appointment requests |
| Reschedule or cancel requests | Confirm, check in, start and complete visits | Check in / cancel / mark no-show |
| See status and check-in queue position | Enter consultation notes and prescription/advice | Search/filter/paginate appointments |
| View consultation notes and prescription | Mark no-show when applicable | Search patients and inspect activity log |
| Upload/download/delete own documents | Account password change | Export scheduling records as CSV |
| In-app notifications | Role-specific dashboard | Role-specific dashboard |

The app includes patient-specific and staff dashboards, authenticated live appointment updates, conflict-free scheduling, and private downloads. It does **not** send email or SMS, process payments, verify professional credentials, or support multiple clinics.

## Tech stack

- **Frontend:** Vanilla JavaScript, HTML, Tailwind CSS 4, responsive dashboard components
- **Backend:** Node.js, Express 4, Socket.IO
- **Storage:** PostgreSQL through `pg`; persistent embedded PostgreSQL through PGlite for local development
- **Identity:** bcrypt password hashing, random opaque session tokens, HttpOnly cookies
- **Dates:** Luxon, explicit clinic time zone and UTC database timestamps
- **Uploads:** Multer, private local file storage
- **Tests:** Node's test runner, Socket.IO client, Playwright (Chromium)

The frontend is intentionally framework-free. This avoids rewriting the entire project in React just to add new functionality and makes the core code easy to follow.

## Getting started

### Requirements

- Node.js 22 or newer (use a supported LTS release)
- npm
- Optional: a PostgreSQL database for external database mode

```sh
git clone https://github.com/RahulVts007/DocLink.git
cd DocLink
npm ci
```

If you received an archive containing the updated Git repository, extract it and open that folder instead of cloning again.

Copy the environment template:

```sh
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Edit `.env` and set an initial administrator email and password of at least 12 characters (maximum 72 bytes). Do not commit your `.env`.

```dotenv
PORT=4000
DATABASE_URL=
CLINIC_TIMEZONE=Asia/Kolkata
ADMIN_EMAIL=admin@example.test
ADMIN_PASSWORD=replace-with-your-own-strong-password
NODE_ENV=development
```

Build the Tailwind CSS and start the application:

```sh
npm run build
npm start
```

Visit **http://localhost:4000**. Create a patient account on the sign-in page, or sign in as the initial administrator. To try a doctor account, sign in as admin, select Doctors, and create a login for a seeded doctor.

For backend development with automatic restarts:

```sh
npm run dev
```

When editing frontend styles or adding Tailwind classes, run `npm run build` again. The generated stylesheet is checked in so the server can serve it immediately.

### Database modes

| Setting | Storage |
| --- | --- |
| Empty `DATABASE_URL` | PGlite stores data in `backend/local-db/` (persistent across restarts) |
| PostgreSQL URL | Same SQL is executed against an external PostgreSQL server |

Example external connection string:

```dotenv
DATABASE_URL=postgresql://doclink:YOUR_PASSWORD@localhost:5432/doclink
```

The configured database is opened **before** the HTTP server starts. Connection or schema failures stop startup instead of silently switching to another store.

The initial administrator is created only when no admin exists. Updating `ADMIN_PASSWORD` after first startup does not reset an existing account; use Account settings to change the password. Seed doctors are created only when the directory is empty, with Mon–Fri 09:00–17:00 working hours in the clinic time zone.

### Environment variables

| Variable | Default / purpose |
| --- | --- |
| PORT | 4000 |
| DATABASE_URL | Empty: persistent embedded local DB |
| CLINIC_TIMEZONE | Asia/Kolkata, an IANA time zone |
| ADMIN_EMAIL | admin@example.test (only used for initial admin) |
| ADMIN_PASSWORD | Required for initial admin; no default password |
| NODE_ENV | development; production enables secure cookies and requires database URL |
| DATA_DIR | backend/local-db; optional custom local storage path |
| UPLOADS_DIR | backend/storage; private file directory |

## Architecture

```mermaid
flowchart TD
    P[Patient dashboard] --> API[Express REST API]
    D[Doctor dashboard] --> API
    A[Admin dashboard] --> API
    API --> Auth[Session and role middleware]
    Auth --> Routes[Patient / Doctor / Appointment routes]
    Routes --> Schedule[Scheduling rules]
    Routes --> DB[Database access and transactions]
    Schedule --> DB
    DB --> PG[(PostgreSQL / PGlite)]
    Routes --> Files[(Private document directory)]
    Routes --> Events[Socket.IO authenticated invalidation]
    Events --> P
    Events --> D
    Events --> A
```

- The browser uses same-origin REST endpoints; it never talks directly to the database.
- Auth middleware reads the HttpOnly cookie and verifies the stored, hashed, unexpired session.
- Route modules validate input and check resource ownership and roles.
- Scheduling helpers handle time zones, 30-minute working-hour slots and availability.
- The database layer owns initialization, query execution and transactions.
- Socket.IO sends an authenticated **change signal**, not patient records. Browsers fetch updated data through authorized endpoints.
- Files are private and retrieved through a permission-checked download route.

### Folder structure

```text
DocLink/
├── backend/
│   ├── data/doctors.js          # Initial doctor directory
│   ├── db/schema.sql            # Schema and additive migration
│   └── src/
│       ├── index.js             # HTTP server, Socket.IO, error handling
│       ├── config.js            # Environment initialization
│       ├── db.js                # PostgreSQL / PGlite and transactions
│       ├── auth.js              # Sessions, passwords, roles and audit
│       ├── errors.js            # Validation and HTTP errors
│       ├── scheduling.js        # Slot generation and conflict checking
│       └── routes/
│           ├── appointments.js
│           ├── doctors.js
│           ├── patients.js
│           └── operations.js
├── frontend/
│   ├── src/styles.css          # Tailwind input and reusable classes
│   └── static/
│       ├── index.html
│       ├── app.js               # Browser views, forms and state
│       ├── app.css              # Generated Tailwind stylesheet
│       └── assets/
├── tests/
│   ├── server.js               # Isolated database/server helper
│   ├── api.test.js             # Workflow and security regression tests
│   └── browser.test.js         # Playwright UI workflows
├── .env.example
└── package.json
```

Local databases, uploaded files, dependencies, secrets and test screenshots are ignored by Git.

## Data model

```mermaid
erDiagram
    PATIENTS ||--o| USERS : account
    DOCTORS ||--o| USERS : account
    USERS ||--o{ SESSIONS : authenticates
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ AUDIT_LOGS : performs
    DOCTORS ||--o{ DOCTOR_HOURS : works
    PATIENTS ||--o{ APPOINTMENTS : requests
    DOCTORS ||--o{ APPOINTMENTS : assigned
    PATIENTS ||--o{ DOCUMENTS : owns
```

| Table | Purpose |
| --- | --- |
| patients | Contact, consent and medical profiles |
| users | Individual patient, doctor and admin accounts |
| sessions | Hashed opaque session tokens, expiring after 8 hours |
| doctors | Searchable doctor directory |
| doctor_hours | One working-hour interval per weekday |
| appointments | Booking, status, date/time and consultation notes |
| documents | Private file metadata and patient ownership |
| notifications | In-app appointment changes and read state |
| audit_logs | Actor, resource, action and timestamp |

The original `patients` and `appointments` tables are preserved. The bug-fix update adds an idempotent `users.login_enabled` column (existing accounts default to enabled). New columns and tables are additive, and schema initialization is centralized. Back up an existing database before upgrading. Legacy patient records are **not** automatically linked to newly created accounts, historical appointments without a doctor ID do not reserve a new-system slot, and pre-v2 file paths are not exposed. A real data migration needs verified identity matching and manual reconciliation of legacy appointments/documents.

### Booking and concurrency

1. A registered patient selects a doctor and date.
2. The server generates available slots from working hours, excludes past and occupied slots, and returns UTC timestamps plus local labels.
3. Booking uses a database transaction. It locks the patient and doctor rows, rechecks the hours and existing booking, then inserts the request.
4. Partial unique database indexes prevent simultaneous active bookings for the same doctor or patient and starting time, even if two requests race.
5. The patient, assigned doctor account and administrators receive in-app notifications on requests and status changes. Staff notifications contain generic scheduling messages, not clinical notes. Affected sockets receive an invalidation event.

Appointments have a fixed 30-minute duration. Weekly working hours cannot be changed if that would invalidate upcoming active bookings. All appointment times use the configured clinic time zone at input/output and UTC internally. Date-of-birth values remain calendar dates (YYYY-MM-DD), not UTC timestamps. Booking and rescheduling allow today through 90 days ahead. Daylight-saving gaps are skipped and repeated times display their distinct time-zone abbreviations.

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> scheduled
    pending --> cancelled
    pending --> expired
    scheduled --> checked_in
    scheduled --> cancelled
    scheduled --> no_show
    checked_in --> in_progress
    checked_in --> cancelled
    in_progress --> completed
```

A patient can request a **different** time for an upcoming pending or confirmed appointment, returning it to pending for approval. Patients cannot cancel appointments after their scheduled start. Unconfirmed requests automatically become Expired when their slot passes (checked at startup, during appointment requests and every 30 seconds); confirmed overdue appointments remain available for staff to mark as no-show. Patient name and phone changes update existing appointment contact fields. Check-in is allowed on the clinic appointment date. Doctors can start one consultation at a time. Queue position is based on check-in order and active consultations; it is not a predicted waiting time.

## REST API

All listed endpoints other than signup, login, health and config require an authenticated session. Access rules are checked at resource level.

| Method | Route | Access / purpose |
| --- | --- | --- |
| GET | /api/health | Database readiness |
| GET | /api/config | Clinic time zone, slot length |
| POST | /api/auth/signup | Patient signup |
| POST | /api/auth/login | All account types |
| GET | /api/auth/me | Current session |
| POST | /api/auth/logout | Revoke current session |
| POST | /api/auth/password | Change password and revoke other sessions |
| GET / PUT | /api/patients/me | Own profile |
| GET | /api/patients/:id/profile | Owner, admin or treating doctor |
| GET | /api/patients/:id/documents | Authorized document list |
| POST | /api/patients/me/documents | Patient upload (multipart document field) |
| GET | /api/patients/documents/:id/download | Authorized attachment |
| DELETE | /api/patients/documents/:id | Patient owner |
| GET | /api/doctors | Doctor directory |
| POST | /api/doctors | Admin adds doctor |
| PATCH | /api/doctors/:id | Admin edits doctor |
| POST | /api/doctors/:id/account | Admin provisions doctor login |
| PATCH | /api/doctors/:id/account | Admin resets password and/or sets login enabled state |
| GET | /api/doctors/:id/slots?date=YYYY-MM-DD | Available slots |
| GET / PUT | /api/doctors/:id/hours | Admin / assigned doctor |
| GET | /api/appointments | Role-scoped, filterable list (20/page) |
| GET | /api/appointments/stats | Role-scoped aggregate counts |
| POST | /api/appointments | Registered patient requests booking |
| GET | /api/appointments/:id | Authorized detail and queue position |
| PATCH | /api/appointments/:id/reschedule | Patient owner |
| PATCH | /api/appointments/:id/status | Role-restricted state transition |
| GET | /api/notifications | Own notifications |
| PATCH | /api/notifications/:id | Mark own notification read |
| POST | /api/notifications/read-all | Mark all own notifications read |
| GET | /api/admin/patients | Admin search/pagination |
| GET | /api/admin/audit | Admin recent activity |
| GET | /api/admin/appointments.csv | Admin schedule export |

### Security choices and limits

- No shared admin passkey, predictable signing key, localStorage tokens or public uploads.
- Passwords are hashed with bcrypt. Session tokens are generated from cryptographic randomness and only their SHA-256 hashes are stored.
- Cookies are HttpOnly, SameSite=Strict, and Secure in production. Logout revokes the session; changing passwords revokes all other sessions. Deactivating a doctor blocks their login and revokes their sessions. Doctors → Manage login lets an admin disable or enable access independently of directory availability and reset a password. Password resets and disabling login revoke existing HTTP sessions and Socket.IO connections; enabling login does not override doctor deactivation.
- Signup is limited to 60 attempts per IP per 15 minutes. Login is limited to 100 failed attempts per IP and 10 failed attempts per email/IP per 15 minutes; successful logins do not consume the failed-login budget. Password changes have a separate 10-failure limit per authenticated user. The general API limit remains 240 requests/minute/IP. These in-memory limits are single-instance defaults; tune and share storage for production.
- Centralized input validation, permission checks, rate limits, same-origin mutation checks, Helmet security headers, parameterized queries and escaped HTML.
- Each patient may store up to 20 documents. Uploaded documents have a 5 MB cap and PDF/JPEG/PNG signature checks. They use random filenames outside the public directory and attachment-only downloads. This is not malware scanning or a guarantee that a document is safe.
- Audit logs record important actions; they are not tamper-evident.
- Local PGlite and uploads are not encrypted by this app; use an encrypted disk and encrypted backup storage for sensitive data.
- All clinic users live in one clinic. No email verification, password-recovery service, MFA, patient identity verification or tenant isolation is implemented.
- For real deployment, use TLS, external PostgreSQL, protected storage, a configured trusted proxy, properly managed rate limits and backups. Review the production security configuration and applicable privacy requirements independently.

## Testing

```sh
npm run check
npm run format  # Optional: format code before committing
npm run build
npm test
npx playwright install chromium
npm run test:browser
npm run test:all
```

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` if you use a custom Chromium executable. The suites start real application servers on ephemeral ports, use new temporary embedded PostgreSQL databases, run without external services, and delete synthetic test data at teardown. To test the native PostgreSQL adapter, set `TEST_DATABASE_URL` to a **dedicated, empty, disposable database ending in _test** before running `npm test` or `npm run test:browser` (use a fresh database per suite). Test server Node timezone defaults to Asia/Kolkata; set `TEST_SERVER_TZ` to override. The workflow test clinic timezone is selected to allow same-day appointment checks. The suite writes fictional records, does not clear that external database, and deliberately terminates idle PostgreSQL connections in the idle-connection-loss regression. Never point it at real data.

API scenarios cover guest access, signup and login, role/ownership rejection, malformed input, CSRF protection, consent and profile persistence, doctor management and hours, document upload/access/deletion, duplicate booking under concurrent requests, rescheduling/cancelling, appointment state transitions, queue updates, clinical note access, notifications, admin search/export and audit, socket authentication, password changes, logout and persistence across server restart.

Browser scenarios exercise login/signup, profile, admin doctor/account/hours, booking and live confirmation, documents, notifications, doctor patient details, audit, text escaping and responsive navigation. Screenshots are written to `test-results/` and excluded from Git. The regression tests additionally check repeated birth-date saves, Unicode document names, real PostgreSQL idle-connection loss, doctor account revocation and password reset, successful clinic logins, staff notifications, expiry, late cancellation, literal searches, identical-time rescheduling, DST wall-clock slots, date-picker recovery and visible dialog errors.

For the recorded verification results, see [TEST_REPORT.md](TEST_REPORT.md).

## Roadmap

- Password recovery and verified account invitations
- Clinic-specific holiday schedules and waitlist
- Email/SMS reminder jobs with retries
- Multi-clinic separation
- Managed private object storage and malware scanning
- Additional deployment monitoring, accessibility and load tests
- Formal medical consent workflow, retention rules and independent security review

## Notes

This project retains the original DocLink repository history and its provided visual assets. It is a learning project, not certified clinical software.
