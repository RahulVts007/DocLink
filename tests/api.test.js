import test from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { Client as PgClient } from "pg";
import { PGlite } from "@electric-sql/pglite";
import path from "node:path";
import { wallSlots } from "../backend/src/scheduling.js";
import { io } from "socket.io-client";
import {
  startServer,
  tempDir,
  clean,
  Client,
  adminEmail,
  adminPassword,
  patientPassword,
  testTimezone,
} from "./server.js";

test(
  "Complete clinic workflow and security regression tests",
  { timeout: 180000 },
  async (t) => {
    const dir = await tempDir();
    let server;
    t.after(async () => {
      await server?.stop();
      await clean(dir);
    });
    server = await startServer(dir);
    const guest = new Client(server.base),
      admin = new Client(server.base),
      p1 = new Client(server.base),
      p2 = new Client(server.base),
      doctor = new Client(server.base);
    let patient1,
      patient2,
      doctorId,
      booking1,
      booking2,
      documentId,
      notificationId;
    const clinicNow = DateTime.now().setZone(testTimezone);
    const date = clinicNow.toISODate();
    const next = clinicNow
      .plus({ minutes: 30 })
      .startOf("hour")
      .plus({ hours: 1 });
    const slots = [
      next,
      next.plus({ minutes: 30 }),
      next.plus({ minutes: 60 }),
    ].map((time) => time.toUTC().toISO());
    assert.equal(
      next.toISODate(),
      date,
      "Test requires three upcoming slots today",
    );
    const call = async (
      client,
      path,
      method = "GET",
      body,
      status = 200,
      headers,
    ) => {
      const response = await client.call("/api" + path, method, body, headers);
      assert.equal(
        response.status,
        status,
        method + " " + path + " " + JSON.stringify(response.data),
      );
      return response.data;
    };
    await t.test(
      "health, JSON errors, login, signup, roles and CSRF",
      async () => {
        await call(guest, "/health");
        await call(guest, "/config");
        await call(guest, "/patients/me", "GET", undefined, 401);
        await call(guest, "/missing", "GET", undefined, 404);
        await call(
          admin,
          "/auth/login",
          "POST",
          { email: adminEmail, password: "bad" },
          401,
        );
        await call(admin, "/auth/login", "POST", {
          email: adminEmail,
          password: adminPassword,
        });
        assert.match(admin.cookie, /^doclink_session=/);
        await call(
          guest,
          "/auth/signup",
          "POST",
          { name: "Invalid", email: "bad", phone: "1", password: "short" },
          400,
        );
        patient1 = (
          await call(p1, "/auth/signup", "POST", {
            name: "Test Patient One",
            email: "p1@example.test",
            phone: "9876543210",
            password: patientPassword,
            role: "admin",
          })
        ).user;
        patient2 = (
          await call(p2, "/auth/signup", "POST", {
            name: "Test Patient Two",
            email: "p2@example.test",
            phone: "+919876543210",
            password: patientPassword,
          })
        ).user;
        assert.equal(patient1.role, "patient");
        await call(
          guest,
          "/auth/signup",
          "POST",
          {
            name: "Duplicate",
            email: "p1@example.test",
            phone: "9876543210",
            password: patientPassword,
          },
          409,
        );
        await call(p1, "/admin/audit", "GET", undefined, 403);
        await call(
          p1,
          "/patients/" + patient2.patientId + "/profile",
          "GET",
          undefined,
          403,
        );
        await call(
          p1,
          "/patients/me",
          "PUT",
          { name: "Test", phone: "9876543210" },
          403,
          { Origin: "https://other.example" },
        );
      },
    );
    await t.test(
      "profile validation, consent and doctor management",
      async () => {
        await call(
          p1,
          "/patients/me",
          "PUT",
          {
            name: "Test",
            phone: "1",
            privacy_consent: true,
            treatment_consent: true,
          },
          400,
        );
        const profile = {
          name: "Test Patient One",
          phone: "9876543210",
          birth_date: "2000-01-01",
          gender: "Other",
          privacy_consent: true,
          treatment_consent: true,
          allergies: "None",
          disclosure_consent: false,
        };
        await call(
          p1,
          "/patients/me",
          "PUT",
          { ...profile, privacy_consent: false },
          400,
        );
        await call(
          p1,
          "/patients/me",
          "PUT",
          { ...profile, birth_date: "2099-01-01" },
          400,
        );
        await call(p1, "/patients/me", "PUT", profile);
        await call(p2, "/patients/me", "PUT", {
          ...profile,
          name: "Test Patient Two",
        });
        const saved = (await call(p1, "/patients/me")).profile;
        assert.equal(saved.privacy_consent, true);
        assert.equal(saved.disclosure_consent, false);
        assert.equal(saved.stage, "registered");
        // Round-trip date-only values repeatedly with a Node process in Asia/Kolkata.
        let current = saved;
        for (let i = 0; i < 3; i++) {
          assert.equal(current.birth_date, "2000-01-01");
          await call(p1, "/patients/me", "PUT", current);
          current = (await call(p1, "/patients/me")).profile;
        }
        assert.equal(current.birth_date, "2000-01-01");
        const list = await call(admin, "/doctors");
        assert.equal(list.doctors.length, 9);
        doctorId = (
          await call(
            admin,
            "/doctors",
            "POST",
            { name: "Test Doctor", specialty: "General Medicine" },
            201,
          )
        ).id;
        await call(admin, "/doctors/" + doctorId, "PATCH", {
          name: "Test Doctor",
          specialty: "Family Medicine",
          active: true,
        });
        await call(
          admin,
          "/doctors/" + doctorId + "/account",
          "POST",
          { email: "doctor@example.test", password: patientPassword },
          201,
        );
        await call(doctor, "/auth/login", "POST", {
          email: "doctor@example.test",
          password: patientPassword,
        });
        await call(
          doctor,
          "/doctors/" + doctorId + "/hours",
          "PUT",
          { hours: [{ weekday: 1, start_minute: 555, end_minute: 600 }] },
          400,
        );
        await call(doctor, "/doctors/" + doctorId + "/hours", "PUT", {
          hours: Array.from({ length: 7 }, (_, i) => ({
            weekday: i + 1,
            start_minute: 0,
            end_minute: 1440,
          })),
        });
        assert.equal(
          (await call(doctor, "/doctors/" + doctorId + "/hours")).hours.length,
          7,
        );
        await call(
          p1,
          "/doctors/" + doctorId + "/hours",
          "GET",
          undefined,
          403,
        );
        const available = await call(
          p1,
          "/doctors/" + doctorId + "/slots?date=" + date,
        );
        assert(
          available.slots.some(
            (s) => Date.parse(s.at) === Date.parse(slots[0]),
          ),
        );
      },
    );
    await t.test(
      "private uploads, downloads, content validation and authorization",
      async () => {
        const bad = new FormData();
        bad.append(
          "document",
          new Blob(["<html>hello</html>"], { type: "text/html" }),
          "bad.html",
        );
        await call(p1, "/patients/me/documents", "POST", bad, 400);
        const pdf = new FormData();
        pdf.append(
          "document",
          new Blob(["%PDF-1.4\nTest data"], { type: "application/pdf" }),
          "रिपोर्ट-é.pdf",
        );
        documentId = (
          await call(p1, "/patients/me/documents", "POST", pdf, 201)
        ).id;
        assert.equal(
          (await call(p1, "/patients/" + patient1.patientId + "/documents"))
            .documents.length,
          1,
        );
        await call(
          p2,
          "/patients/" + patient1.patientId + "/documents",
          "GET",
          undefined,
          403,
        );
        await call(
          p2,
          "/patients/documents/" + documentId + "/download",
          "GET",
          undefined,
          403,
        );
        await call(
          doctor,
          "/patients/" + patient1.patientId + "/profile",
          "GET",
          undefined,
          403,
        );
        const download = await p1.call(
          "/api/patients/documents/" + documentId + "/download",
        );
        assert.equal(download.status, 200);
        assert.match(download.data, /%PDF-1.4/);
        assert.match(
          decodeURIComponent(download.headers.get("content-disposition")),
          /रिपोर्ट-é.pdf/,
        );
        assert.equal(
          (await call(p1, "/patients/" + patient1.patientId + "/documents"))
            .documents[0].original_name,
          "रिपोर्ट-é.pdf",
        );
        assert.equal(
          (await guest.call("/uploads/" + documentId + ".pdf")).status,
          404,
        );
      },
    );
    await t.test(
      "booking, concurrent conflict, slot release, reschedule and role checks",
      async () => {
        const body = {
          doctorId,
          scheduleAt: slots[0],
          reason: "Routine visit",
          note: "Test",
        };
        await call(
          p1,
          "/appointments",
          "POST",
          { ...body, scheduleAt: "2000-01-01T09:00:00Z" },
          400,
        );
        await call(
          p1,
          "/appointments",
          "POST",
          { ...body, doctorId: "not-a-uuid" },
          400,
        );
        const results = await Promise.all([
          p1.call("/api/appointments", "POST", body),
          p2.call("/api/appointments", "POST", body),
        ]);
        assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
        const winner = results[0].status === 201 ? p1 : p2;
        const loser = winner === p1 ? p2 : p1;
        const original = results.find((r) => r.status === 201).data.appointment;
        await call(
          winner,
          "/appointments/" + original.id + "/status",
          "PATCH",
          { status: "cancelled", cancellationReason: "Testing release" },
        );
        booking1 = (await call(p1, "/appointments", "POST", body, 201))
          .appointment;
        booking2 = (
          await call(
            p2,
            "/appointments",
            "POST",
            { ...body, scheduleAt: slots[1] },
            201,
          )
        ).appointment;
        const other = (
          await call(
            admin,
            "/doctors",
            "POST",
            { name: "Other Doctor", specialty: "General Medicine" },
            201,
          )
        ).id;
        await call(admin, "/doctors/" + other + "/hours", "PUT", {
          hours: Array.from({ length: 7 }, (_, i) => ({
            weekday: i + 1,
            start_minute: 0,
            end_minute: 1440,
          })),
        });
        await call(
          p1,
          "/appointments",
          "POST",
          { ...body, doctorId: other },
          409,
        );
        await call(p2, "/appointments/" + booking1.id, "GET", undefined, 403);
        await call(
          p1,
          "/appointments/" + booking1.id + "/status",
          "PATCH",
          { status: "scheduled" },
          403,
        );
        await call(
          p1,
          "/appointments/" + booking1.id + "/reschedule",
          "PATCH",
          { scheduleAt: slots[1] },
          409,
        );
        await call(
          p1,
          "/appointments/" + booking1.id + "/reschedule",
          "PATCH",
          { scheduleAt: slots[2] },
        );
        await call(
          admin,
          "/doctors/" + doctorId,
          "PATCH",
          { name: "Test Doctor", specialty: "Family Medicine", active: false },
          409,
        );
        await call(
          doctor,
          "/doctors/" + doctorId + "/hours",
          "PUT",
          { hours: [] },
          409,
        );
        const filtered = await call(
          admin,
          "/appointments?search=Test%20Doctor&status=pending",
        );
        assert.equal(filtered.total, 2);
        assert.equal((await call(p1, "/appointments/stats")).stats.pending, 1);
        assert.equal(
          (await call(loser, "/appointments")).appointments.length >= 1,
          true,
        );
      },
    );
    await t.test(
      "authenticated live updates, queue, visit completion and notifications",
      async () => {
        const unauthorized = io(server.base, {
          transports: ["websocket"],
          reconnection: false,
        });
        await new Promise((resolve, reject) => {
          unauthorized.once("connect_error", resolve);
          unauthorized.once("connect", () =>
            reject(new Error("Guest socket connected")),
          );
        });
        unauthorized.disconnect();
        const live = io(server.base, {
          transports: ["websocket"],
          extraHeaders: { Cookie: p1.cookie },
          reconnection: false,
        });
        t.after(() => live.disconnect());
        await new Promise((resolve, reject) => {
          live.once("connect", resolve);
          live.once("connect_error", reject);
        });
        const update = new Promise((resolve) =>
          live.once("clinic:changed", resolve),
        );
        await call(admin, "/appointments/" + booking1.id + "/status", "PATCH", {
          status: "scheduled",
        });
        await update;
        const sameTime = await call(
          p1,
          "/appointments/" + booking1.id + "/reschedule",
          "PATCH",
          { scheduleAt: slots[2] },
          409,
        );
        assert.match(sameTime.message, /different appointment time/);
        assert.equal(
          (await call(p1, "/appointments/" + booking1.id)).appointment.status,
          "scheduled",
        );
        const updatedContact = (await call(p1, "/patients/me")).profile;
        await call(p1, "/patients/me", "PUT", {
          ...updatedContact,
          name: "Updated Contact",
          phone: "1234567890",
        });
        const staffView = (await call(admin, "/appointments/" + booking1.id))
          .appointment;
        assert.equal(staffView.patient_name, "Updated Contact");
        assert.equal(staffView.patient_phone, "1234567890");
        assert.equal(
          (await call(doctor, "/appointments/" + booking1.id)).appointment
            .patient_name,
          "Updated Contact",
        );
        await call(p1, "/patients/me", "PUT", updatedContact);
        await call(admin, "/appointments/" + booking2.id + "/status", "PATCH", {
          status: "scheduled",
        });
        await call(doctor, "/patients/" + patient1.patientId + "/profile");
        await call(doctor, "/patients/" + patient1.patientId + "/documents");
        await call(admin, "/appointments/" + booking1.id + "/status", "PATCH", {
          status: "checked_in",
        });
        await call(
          doctor,
          "/appointments/" + booking2.id + "/status",
          "PATCH",
          { status: "checked_in" },
        );
        const q1 = (await call(p1, "/appointments/" + booking1.id)).queue;
        const q2 = (await call(p2, "/appointments/" + booking2.id)).queue;
        assert.deepEqual([q1, q2], [1, 2]);
        await call(
          admin,
          "/appointments/" + booking1.id + "/status",
          "PATCH",
          { status: "in_progress" },
          403,
        );
        await call(
          doctor,
          "/appointments/" + booking1.id + "/status",
          "PATCH",
          { status: "in_progress" },
        );
        await call(
          doctor,
          "/appointments/" + booking2.id + "/status",
          "PATCH",
          { status: "in_progress" },
          409,
        );
        await call(
          doctor,
          "/appointments/" + booking1.id + "/status",
          "PATCH",
          {
            status: "completed",
            consultationNote: "Test consultation",
            prescription: "Test sample advice",
          },
        );
        assert.equal(
          (await call(p1, "/appointments/" + booking1.id)).appointment
            .prescription,
          "Test sample advice",
        );
        assert.equal(
          (await call(admin, "/appointments/" + booking1.id)).appointment
            .prescription,
          undefined,
        );
        assert.equal((await call(p2, "/appointments/" + booking2.id)).queue, 1);
        const n = await call(p1, "/notifications");
        for (const staff of [doctor, admin]) {
          const { notifications } = await call(staff, "/notifications");
          assert(
            notifications.some((n) =>
              n.message.includes("new appointment request"),
            ),
          );
          assert(
            notifications.some((n) => n.message.includes("reschedule request")),
          );
          assert(notifications.some((n) => n.message.includes("completed")));
          assert(
            !notifications.some((n) =>
              n.message.includes("Test sample advice"),
            ),
          );
          await call(staff, "/notifications/read-all", "POST");
          assert(
            (await call(staff, "/notifications")).notifications.every(
              (n) => n.read_at,
            ),
          );
        }
        assert(n.notifications.length >= 4);
        notificationId = n.notifications[0].id;
        await call(
          p2,
          "/notifications/" + notificationId,
          "PATCH",
          undefined,
          404,
        );
        await call(p1, "/notifications/" + notificationId, "PATCH");
        await call(p1, "/notifications/read-all", "POST");
        assert(
          (await call(p1, "/notifications")).notifications.every(
            (n) => n.read_at,
          ),
        );
        assert((await call(admin, "/admin/audit")).logs.length > 0);
        assert.equal(
          (await call(admin, "/admin/patients?search=Patient%20One")).total,
          1,
        );
        assert.equal(
          (await call(admin, "/admin/patients?search=%25")).total,
          0,
        );
        assert.equal((await call(admin, "/admin/patients?search=_")).total, 0);
        assert.equal((await call(admin, "/appointments?search=%25")).total, 0);
        const csv = await admin.call("/api/admin/appointments.csv");
        assert.equal(csv.status, 200);
        assert.match(csv.data, /patient_name,doctor_name/);
        assert(!csv.data.includes("Test sample advice"));
        await call(p1, "/patients/documents/" + documentId, "DELETE");
        assert.equal(
          (await call(p1, "/patients/" + patient1.patientId + "/documents"))
            .documents.length,
          0,
        );
        live.disconnect();
      },
    );
    await t.test(
      "password change, logout revocation and persistence after restart",
      async () => {
        const oldCookie = p1.cookie;
        await call(p1, "/auth/password", "POST", {
          currentPassword: patientPassword,
          newPassword: "Changed-patient-password-123!",
        });
        const old = new Client(server.base);
        old.cookie = oldCookie;
        await call(old, "/auth/me", "GET", undefined, 401);
        const revoked = p2.cookie;
        await call(p2, "/auth/logout", "POST");
        const stale = new Client(server.base);
        stale.cookie = revoked;
        await call(stale, "/auth/me", "GET", undefined, 401);
        await server.stop();
        server = await startServer(dir);
        p1.base = server.base;
        await call(p1, "/auth/me");
        assert.equal(
          (await call(p1, "/appointments/" + booking1.id)).appointment.status,
          "completed",
        );
        assert.equal(
          (await call(p1, "/patients/me")).profile.name,
          "Test Patient One",
        );
      },
    );

    await t.test(
      "doctor login disable, password reset, session revocation and clinic login limits",
      async () => {
        admin.base = server.base;
        doctor.base = server.base;
        const idleId = (
          await call(
            admin,
            "/doctors",
            "POST",
            { name: "Idle Doctor", specialty: "General" },
            201,
          )
        ).id;
        const idle = new Client(server.base);
        const credentials = {
          email: "idle@example.test",
          password: patientPassword,
        };
        await call(
          admin,
          "/doctors/" + idleId + "/account",
          "POST",
          credentials,
          201,
        );
        await call(idle, "/auth/login", "POST", credentials);
        const live = io(server.base, {
          transports: ["websocket"],
          extraHeaders: { Cookie: idle.cookie },
          reconnection: false,
        });
        await new Promise((resolve, reject) => {
          live.once("connect", resolve);
          live.once("connect_error", reject);
        });
        const revoked = new Promise((resolve) =>
          live.once("disconnect", resolve),
        );
        await call(admin, "/doctors/" + idleId, "PATCH", {
          name: "Idle Doctor",
          specialty: "General",
          active: false,
        });
        await revoked;
        await call(idle, "/auth/me", "GET", undefined, 401);
        await call(idle, "/auth/login", "POST", credentials, 401);
        await call(admin, "/doctors/" + idleId, "PATCH", {
          name: "Idle Doctor",
          specialty: "General",
          active: true,
        });
        await call(idle, "/auth/login", "POST", credentials);
        await call(
          p1,
          "/doctors/" + idleId + "/account",
          "PATCH",
          { enabled: false },
          403,
        );
        await call(admin, "/doctors/" + idleId + "/account", "PATCH", {
          enabled: false,
        });
        await call(idle, "/auth/me", "GET", undefined, 401);
        await call(idle, "/auth/login", "POST", credentials, 401);
        await call(admin, "/doctors/" + idleId + "/account", "PATCH", {
          enabled: true,
        });
        await call(idle, "/auth/login", "POST", credentials);
        await call(admin, "/doctors/" + idleId + "/account", "PATCH", {
          newPassword: "Reset-password-123!",
        });
        await call(idle, "/auth/me", "GET", undefined, 401);
        await call(idle, "/auth/login", "POST", credentials, 401);
        const resetCredentials = {
          ...credentials,
          password: "Reset-password-123!",
        };
        // Successful logins do not consume the failed-login budget, even from one IP.
        for (let i = 0; i < 22; i++)
          await call(idle, "/auth/login", "POST", resetCredentials);
        const attacker = new Client(server.base);
        for (let i = 0; i < 10; i++)
          await call(
            attacker,
            "/auth/login",
            "POST",
            { email: "unknown@example.test", password: "wrong" },
            401,
          );
        await call(
          attacker,
          "/auth/login",
          "POST",
          { email: "unknown@example.test", password: "wrong" },
          429,
        );
        await call(admin, "/auth/login", "POST", {
          email: adminEmail,
          password: adminPassword,
        });
        await call(admin, "/doctors/" + idleId + "/hours", "PUT", {
          hours: Array.from({ length: 7 }, (_, i) => ({
            weekday: i + 1,
            start_minute: 0,
            end_minute: 1440,
          })),
        });
        const tomorrow = DateTime.now()
          .setZone(testTimezone)
          .plus({ days: 1 })
          .startOf("day")
          .plus({ hours: 12 });
        const pending = (
          await call(
            p1,
            "/appointments",
            "POST",
            {
              doctorId: idleId,
              scheduleAt: tomorrow.toUTC().toISO(),
              reason: "Expiry test",
            },
            201,
          )
        ).appointment;
        const scheduled = (
          await call(
            p1,
            "/appointments",
            "POST",
            {
              doctorId: idleId,
              scheduleAt: tomorrow.plus({ hours: 1 }).toUTC().toISO(),
              reason: "Late cancellation test",
            },
            201,
          )
        ).appointment;
        await call(
          admin,
          "/appointments/" + scheduled.id + "/status",
          "PATCH",
          { status: "scheduled" },
        );
        // Simulate elapsed appointments in a disposable database, not a user database.
        await server.stop();
        const db = process.env.TEST_DATABASE_URL
          ? new PgClient({ connectionString: process.env.TEST_DATABASE_URL })
          : new PGlite(path.join(dir, "db"));
        if (process.env.TEST_DATABASE_URL) await db.connect();
        else await db.waitReady;
        try {
          await db.query(
            "UPDATE appointments SET schedule_at=now()-interval '2 days' WHERE id=$1",
            [pending.id],
          );
          await db.query(
            "UPDATE appointments SET schedule_at=now()-interval '1 day' WHERE id=$1",
            [scheduled.id],
          );
        } finally {
          if (process.env.TEST_DATABASE_URL) await db.end();
          else await db.close();
        }
        server = await startServer(dir);
        for (const client of [p1, admin, idle]) client.base = server.base;
        assert.equal(
          (await call(p1, "/appointments/" + pending.id)).appointment.status,
          "expired",
        );
        assert.equal((await call(p1, "/appointments/stats")).stats.expired, 1);
        assert.equal((await call(p1, "/appointments?status=expired")).total, 1);
        assert.equal(
          (await call(p1, "/notifications")).notifications.filter((n) =>
            n.message.includes("expired before confirmation"),
          ).length,
          1,
        );
        await call(
          p1,
          "/appointments/" + scheduled.id + "/status",
          "PATCH",
          { status: "cancelled", cancellationReason: "Late" },
          409,
        );
        assert.equal(
          (await call(p1, "/appointments/" + scheduled.id)).appointment.status,
          "scheduled",
        );
        await call(
          admin,
          "/appointments/" + scheduled.id + "/status",
          "PATCH",
          { status: "no_show" },
        );
        assert.equal(
          (await call(p1, "/appointments/" + scheduled.id)).appointment.status,
          "no_show",
        );
      },
    );

    if (process.env.TEST_DATABASE_URL)
      await t.test(
        "PostgreSQL idle connection loss recovers without process crash",
        async () => {
          const db = new PgClient({
            connectionString: process.env.TEST_DATABASE_URL,
          });
          await db.connect();
          try {
            const probe = new Client(server.base);
            await call(probe, "/health");
            const { rows } = await db.query(
              "SELECT pg_terminate_backend(pid) AS terminated FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND state='idle'",
            );
            assert(rows.some((row) => row.terminated));
            await new Promise((resolve) => setTimeout(resolve, 500));
            assert.match(server.logs(), /Database connection lost/);
            await call(probe, "/health");
            await call(p1, "/auth/me");
          } finally {
            await db.end();
          }
        },
      );
  },
);

test("DST wall-clock slot generation skips missing times and distinguishes repeated times", () => {
  const hours = { start_minute: 60, end_minute: 240 };
  const spring = wallSlots(
    DateTime.fromISO("2027-03-14", { zone: "America/New_York" }),
    hours,
  );
  assert.deepEqual(
    spring.map((t) => t.toFormat("HH:mm")),
    ["01:00", "01:30", "03:00", "03:30"],
  );
  const fall = wallSlots(
    DateTime.fromISO("2027-11-07", { zone: "America/New_York" }),
    hours,
  );
  assert.deepEqual(
    fall.map((t) => t.toFormat("HH:mm")),
    ["01:00", "01:30", "01:00", "01:30", "02:00", "02:30", "03:00", "03:30"],
  );
  assert.equal(new Set(fall.map((t) => t.toMillis())).size, 8);
  assert.notEqual(fall[0].offset, fall[2].offset);
});
