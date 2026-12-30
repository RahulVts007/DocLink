# DocLink bug-fix verification report

Verification date: 30 December 2026

Input: DocLink-v2(1).zip

Original Git HEAD: `d861d09df88b898770237719ef98edeccd17d7fe` (11 existing commits). The original archive was not overwritten.

## Summary

All 15 reported defects were addressed. Tests use fictional accounts and disposable databases, never live medical records or real patient data. The application still uses the existing Node/Express, PostgreSQL/PGlite, vanilla JavaScript and Tailwind stack; no new dependency was added.

| Verification | Result |
|---|---|
| Clean npm ci with the original lockfile | PASS — 179 packages |
| npm run check | PASS |
| npm run build | PASS — Tailwind CSS 4.3.5 |
| npm run dev and health endpoint | PASS |
| API suite, embedded PostgreSQL (PGlite) | PASS — 9 tests, 0 failed |
| API suite, native PostgreSQL | PASS — 10 tests, 0 failed |
| Browser workflow, embedded PostgreSQL | PASS — 1 expanded workflow |
| Browser workflow, native PostgreSQL | PASS — 1 expanded workflow |
| Idle native PostgreSQL connection loss | PASS — real backend connection terminated; health and authenticated session recovered |
| Full native PostgreSQL stop/restart while Node remained running | PASS — same process, HTTP 500 during outage, HTTP 200 after restart |
| Real spring-forward slot listing and booking, New York time zone | PASS |
| npm audit including development dependencies | PASS — zero known vulnerabilities at verification time |

## Issue-by-issue verification

| # | Reported issue | Applied fix | Verification evidence |
|---|---|---|---|
| 1 | Birth date moves back one day on profile saves | PostgreSQL DATE parser returns plain text. Profile queries explicitly return the date as text in both adapters. | Both API suites round-tripped 2000-01-01 three times with server process TZ=Asia/Kolkata and asserted exact YYYY-MM-DD. Both browser suites saved the profile repeatedly and checked the input value. |
| 2 | Database restarts / idle connections crash Node | Attach PostgreSQL pool error event handler; let pg remove failed connections and acquire replacements. Rollback errors do not hide the original transaction failure. | Native API test terminated idle application database connections with pg_terminate_backend, checked the logged pool event, and made authenticated and health requests again. Independently stopped the entire database server, checked Node was alive and returned HTTP 500, restarted PostgreSQL, then checked HTTP 200 from the same Node PID. |
| 3 | Invalid booking date over 90 days blocks picker | Date inputs have both clinic-local min and max, invalid edits retain a valid date, and slot-fetch errors stay within the booking panel. Reschedule dialog also validates range and retains the previous date. | Both browser modes attempted day 91 in booking and rescheduling, checked the error and restored value, and selected a valid date; normal booking succeeded. |
| 4 | Deactivated doctors can still sign in/use session | Login and session lookup require active doctor and enabled login. Deactivation deletes sessions and disconnects live sockets. Session creation checks the current password hash and account state under a user-row lock. | API in both modes logged in a doctor, connected Socket.IO, deactivated the doctor, awaited disconnection, verified old cookie and password login returned 401, and reactivated the doctor. |
| 5 | Cannot reset or independently disable a doctor login | Add users.login_enabled (idempotent migration) and an admin-only account PATCH endpoint; add Manage login interface. Reset/disable revokes existing sessions and sockets. | Both API modes verified unauthorized access (403), disable/re-enable, session invalidation, old-password rejection, and successful new-password login. Both browser modes disabled the doctor, saw the doctor return to sign-in, reset/re-enabled the login, and signed in using the new password. |
| 6 | Non-English document names garbled | Configure Multer multipart filename charset to UTF-8. | API and browser in both DB modes uploaded, listed and downloaded रिपोर्ट-é.pdf; checked exact filename and PDF contents. Browser downloaded with the correct suggested filename. |
| 7 | Late cancellation avoids a no-show | Patients may cancel only upcoming pending or confirmed visits; check at the API, hide unavailable actions in UI. Staff may mark a past confirmed visit as no-show. | Both API modes moved a synthetic confirmed appointment into the past in a disposable database; patient cancellation returned 409 and status remained scheduled, then an administrator marked it no-show. |
| 8 | Shared 20-attempt authentication limit includes successes | Separate signup, login-IP, login-email/IP and authenticated password-change limits. Successful login/password changes don't consume failed-attempt budgets. | Both API modes made 22 consecutive successful logins from one IP, then ten wrong attempts for an unrelated email, verified the next returned 429, and verified admin login was still possible. Original password-change workflow also passed. |
| 9 | Doctor/admin notification lists empty | Notify the assigned doctor account and administrators along with the patient when appointments are requested, rescheduled, updated or expired. Staff messages omit clinical content. | API assertions in both modes checked staff notifications for requests, rescheduling and completion, exclusion of sample clinical advice, and mark-all-read. Browser verified notifications appeared for doctor and admin. |
| 10 | Existing appointments keep old contact details | Update linked appointment name and phone atomically in patient profile update; lock patient during booking to prevent concurrent stale snapshots. Staff details include phone and email. | Both API modes changed a patient's name and phone, checked both admin and doctor appointment responses, then restored original data. Existing browsing and consultation tests continued to pass. |
| 11 | Popup errors hard to see | Render a visible alert inside the native dialog, above the form, retaining the dialog/form. | Both browser modes attempted a premature no-show and verified visible dialog alert; out-of-range reschedule also produced an in-dialog error. |
| 12 | Past pending requests stay pending forever | New Expired status; atomic expiration on startup, appointment requests and 30-second background interval. Record audit and notifications, without marking unconfirmed visits as a patient no-show. | Both API modes simulated past pending requests in the disposable database, restarted the app, asserted Expired details, filter/stats and one expiration notification despite repeated reads. The startup path was exercised; the 30-second timer itself was not separately timed. |
| 13 | Same-time reschedule resets confirmed appointment | Reject an unchanged UTC appointment instant (HTTP 409) before modifying state. | Both API modes tried the same confirmed slot, asserted the specific conflict message and that the status remained scheduled. |
| 14 | Percent search matches everyone | Escape SQL LIKE percent, underscore and backslash in patient and appointment search terms. | Both API modes checked literal percent and underscore patient searches returned zero for fixtures, and literal percent on appointment search returned zero; ordinary name search still worked. |
| 15 | DST transition slots shifted or unbookable | Generate real instants from each wall-clock time, skip nonexistent spring times, enumerate both fall-back offsets, label repeated slots distinctly, and use the same generator in booking verification. | Deterministic Luxon unit tests checked spring-forward and fall-back days in America/New_York with exact wall times and distinct offsets. Actual development server in America/New_York listed 1:00, 1:30, 3:00 and 3:30 AM on 2027-03-14, and the 3 AM appointment booked successfully. The fall-back date was tested in the generator, not by a live appointment booking. |

## Original workflows retained

The expanded original API workflow still tests signup, login, profile and consent, audit, document authorization, booking conflicts and slot release, working hours, rescheduling, appointment role/ownership checks, check-in and queue order, consultation completion, clinical note separation, notifications, search, CSV export, authenticated live updates, password change, logout and application restart persistence.

The expanded original browser workflow still exercises patient, administrator and doctor interfaces, profile completion, admin doctor/account/hours, appointment booking and live confirmation, document download/deletion, doctor patient profile, audit, escaped HTML, patient mobile navigation and password changes.

## Reproduce

- Node.js 24.24.0, npm 11.21.3, native PostgreSQL 19.0, PGlite from the original lockfile, Chromium headless 158.0.8127.0, Tailwind CSS 4.3.5.
- Fresh online npm ci passed in a separate clean directory using the exact original package lock. Test runs used installed dependencies from the matching lockfile; no dependency version or lockfile was changed.
- Run `npm run check`, `npm run build`, `npm test`, and `npm run test:browser`. See README for environment configuration and Chromium setup.
- Native PostgreSQL: set TEST_DATABASE_URL to a dedicated empty disposable database ending in _test (use a separate database per suite). API test intentionally kills idle connections belonging to that dedicated database and writes fictional records. The test helper checks the database name suffix; never point it at real data. Test servers default their process TZ to Asia/Kolkata. The clinic timezone in the main workflow is independently selected to allow same-day check-in tests; the separate daylight-saving check used America/New_York.
- The original browser regression surfaced a self-password-change sign-out race after revocation was introduced; the UI was corrected to ignore its own session revocation while changing the password, and the subsequent browser reruns passed in both modes.

## Decisions and remaining limits

- Existing date-of-birth records that were already incorrectly shifted are not automatically changed; their correct values cannot be inferred. Verify potentially affected records against authoritative patient information before correcting them.
- Existing garbled document filenames are not rewritten. New uploads preserve Unicode.
- Expiration has no grace period: an unconfirmed request expires at its scheduled start. Confirmed appointments are not automatically marked no-show. A doctor may remain available for booking while their login is separately disabled; admins should manage availability as appropriate.
- Login policies are chosen defaults (60 signup attempts/IP, 100 failed logins/IP, 10 failed logins/email+IP, 10 failed password changes/user in 15 minutes). The general 240 requests/minute/IP limit remains. Review and tune them for clinic capacity and proxy topology; rate-limit storage is in memory.
- Administrator password resets are available, not self-service password recovery or email verification. Share temporary credentials securely.
- During a database outage the API returns an error; the service recovers after the database returns, rather than providing offline functionality.
- No real medical data, external production TLS deployment, load test, Firefox, Safari, physical phone, or formal security/privacy audit was used. Zero known vulnerabilities is not proof of overall security. Regulatory compliance is not certified.
- The clean installation reported an npm install-script policy warning for @parcel/watcher; the install, build and dev startup nonetheless passed.
- Existing Git history is preserved; no remote push. The ZIP excludes dependencies, private DB/storage directories, local environment secrets, and temporary test output. The checked-in generated Tailwind CSS is included.
