# 🩺 DocLink

A full-stack clinic management platform connecting patients, doctors and administrators through secure appointment scheduling, medical document management and real-time consultation workflows.

**JavaScript · Node.js · Express · PostgreSQL · Socket.IO · Tailwind CSS**

## Key Features

- **Patient Dashboard** — Medical profiles, appointment booking, rescheduling and consultation history.
- **Doctor Dashboard** — Appointment management, working hours, patient records and prescriptions.
- **Admin Dashboard** — Doctor account management, patient search, audit logs and CSV exports.
- **Smart Scheduling** — Dynamic 30-minute appointment slots with double-booking prevention.
- **Live Queue Management** — Real-time check-in status, queue positions and consultation updates.
- **Private Documents** — Secure medical document uploads and permission-controlled downloads.
- **Real-Time Notifications** — Socket.IO-powered appointment and status updates.
- **Responsive UI** — Mobile-friendly dashboards built with Tailwind CSS.

## Performance & Testing

| Metric | Result |
|---|---:|
| Lighthouse Mobile Performance | **99/100** |
| Lighthouse Desktop Performance | **96/100** |
| Backend Line Coverage | **98.17%** |
| Backend Function Coverage | **93.65%** |
| PostgreSQL API Tests | **10/10 Passed** |
| Embedded Database API Tests | **9/9 Passed** |
| Playwright Browser Workflows | **2/2 Passed** |
| Burst Load Test | **100/100 Successful Requests** |
| Peak Observed Throughput | **181 req/sec** |
| Average Paced API Response | **56 ms** |
| Load Test Failure Rate | **0%** |
| Dependency Security Audit | **0 Known Vulnerabilities** |

> Benchmarked locally using 1,000 synthetic appointments, PostgreSQL, automated browser testing and 10 concurrent clients in the paced load test. Results represent controlled test conditions, not guaranteed production capacity.

## Engineering Highlights

- **34 REST API routes** with server-side authorization.
- **9 relational database tables** and **20 database indexes**.
- **3 role-based access levels** — Patient, Doctor and Administrator.
- **Dual database support** — Native PostgreSQL and embedded PGlite.
- Transactional booking with row-level locking and unique indexes to prevent concurrent double bookings.
- Timezone-aware scheduling with UTC storage and daylight-saving support.
- Cryptographically random session tokens, SHA-256 hashing and HttpOnly cookies.
- Private document storage with file validation and ownership checks.
- Real-time event-driven updates through authenticated Socket.IO connections.
- Centralized validation, rate limiting, CSRF protection and audit logging.

## Architecture

```mermaid
flowchart TD
    P[Patient Dashboard] --> API[Express REST API]
    D[Doctor Dashboard] --> API
    A[Admin Dashboard] --> API
    API --> Auth[Authentication & RBAC]
    Auth --> Logic[Application Services]
    Logic --> S[Scheduling Engine]
    Logic --> DB[(PostgreSQL / PGlite)]
    S --> DB
    Logic --> F[Private File Storage]
    Logic --> WS[Socket.IO]
    WS --> P
    WS --> D
    WS --> A
```

DocLink follows a **modular client-server architecture** with centralized authentication, reusable scheduling logic, transactional database operations and real-time communication.

### Appointment Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Scheduled
    Pending --> Cancelled
    Pending --> Expired
    Scheduled --> CheckedIn
    Scheduled --> Cancelled
    Scheduled --> NoShow
    CheckedIn --> InProgress
    CheckedIn --> Cancelled
    InProgress --> Completed
```

Appointment transitions are validated on the server to maintain consistent booking and consultation states.

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | JavaScript, HTML, Tailwind CSS 4 |
| Backend | Node.js, Express, REST API |
| Database | PostgreSQL, PGlite, pg |
| Authentication | bcrypt, SHA-256, HttpOnly Cookies |
| Real-Time | Socket.IO |
| File Handling | Multer, Private File Storage |
| Date & Time | Luxon |
| Testing | Node.js Test Runner, Playwright |

## Getting Started

**Prerequisites:** Node.js 22+ and npm. External PostgreSQL is optional for local development.

### 1. Clone the repository

```bash
git clone https://github.com/RahulVts007/DocLink.git
cd DocLink
npm ci
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and configure:

```env
PORT=4000
DATABASE_URL=
CLINIC_TIMEZONE=Asia/Kolkata
ADMIN_EMAIL=admin@example.test
ADMIN_PASSWORD=YOUR_STRONG_PASSWORD
NODE_ENV=development
```

Leave `DATABASE_URL` empty to use the persistent embedded PostgreSQL database. Set a PostgreSQL connection URL to use an external database.

Use an administrator password of at least 12 characters. Never commit real credentials.

### 3. Build and start

```bash
npm run build
npm start
```

Open **http://localhost:4000**.

## Testing

```bash
npm run check
npm test
npx playwright install chromium
npm run test:browser
```

Automated tests cover authentication, authorization, concurrent bookings, appointment transitions, document security, session revocation, real-time updates and database persistence.

See [TEST_REPORT.md](TEST_REPORT.md) for detailed verification results.

## Roadmap

- [ ] Email and SMS appointment reminders
- [ ] Multi-clinic management
- [ ] Automated waitlist and holiday scheduling
- [ ] Cloud-based private document storage
- [ ] Password recovery and verified invitations
- [ ] Deployment monitoring and observability

## Disclaimer

DocLink is a portfolio project demonstrating full-stack engineering and healthcare workflow management. It is not certified clinical software. Use fictional patient data.

## Author

**Rahul Vats**

[GitHub](https://github.com/RahulVts007) · [Repository](https://github.com/RahulVts007/DocLink)