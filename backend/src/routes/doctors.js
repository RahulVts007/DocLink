import { Router } from "express";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { one, query, transaction } from "../db.js";
import { requireAuth, role, audit } from "../auth.js";
import { route, uuid, requireValue, text, email, password } from "../errors.js";
import { availableSlots } from "../scheduling.js";

export const doctorsRouter = Router();
doctorsRouter.use(requireAuth);

doctorsRouter.get(
  "/",
  route(async (req, res) => {
    const { rows } = await query(
      "SELECT d.*, EXISTS(SELECT 1 FROM users u WHERE u.doctor_id=d.id) AS has_account, CASE WHEN $1=true THEN (SELECT login_enabled FROM users u WHERE u.doctor_id=d.id) END AS login_enabled FROM doctors d WHERE ($1=true OR active=true) ORDER BY name",
      [req.user.role === "admin"],
    );
    res.json({ doctors: rows });
  }),
);

doctorsRouter.get(
  "/:id/slots",
  route(async (req, res) => {
    res.json({
      slots: await availableSlots(uuid(req.params.id), req.query.date),
    });
  }),
);

doctorsRouter.post(
  "/",
  role("admin"),
  route(async (req, res) => {
    const id = randomUUID();
    const name = text(req.body.name, "Doctor name", 100, true);
    const specialty = text(req.body.specialty, "Specialty", 100, true);
    await transaction(async (client) => {
      await client.query(
        "INSERT INTO doctors(id,name,specialty) VALUES($1,$2,$3)",
        [id, name, specialty],
      );
      for (let day = 1; day <= 5; day++)
        await client.query("INSERT INTO doctor_hours VALUES($1,$2,540,1020)", [
          id,
          day,
        ]);
      await audit(req.user.id, "doctor.created", id, client);
    });
    req.app.get("notifyChange")();
    res.status(201).json({ id, message: "Doctor created" });
  }),
);

doctorsRouter.patch(
  "/:id",
  role("admin"),
  route(async (req, res) => {
    const id = uuid(req.params.id);
    const name = text(req.body.name, "Name", 100, true);
    const specialty = text(req.body.specialty, "Specialty", 100, true);
    requireValue(typeof req.body.active === "boolean", "Invalid active state");
    const revoked = await transaction(async (client) => {
      const {
        rows: [doctor],
      } = await client.query("SELECT id FROM doctors WHERE id=$1 FOR UPDATE", [
        id,
      ]);
      requireValue(doctor, "Doctor not found", 404);
      if (!req.body.active) {
        const { rows } = await client.query(
          "SELECT id FROM appointments WHERE doctor_id=$1 AND (status IN ('checked_in','in_progress') OR (schedule_at>now() AND status IN ('pending','scheduled'))) LIMIT 1",
          [id],
        );
        requireValue(
          !rows.length,
          "Cancel or finish upcoming bookings before deactivating this doctor",
          409,
        );
      }
      await client.query(
        "UPDATE doctors SET name=$2,specialty=$3,active=$4 WHERE id=$1",
        [id, name, specialty, req.body.active],
      );
      const {
        rows: [account],
      } = await client.query(
        "UPDATE users SET name=$2 WHERE doctor_id=$1 RETURNING id",
        [id, name],
      );
      if (!req.body.active && account)
        await client.query("DELETE FROM sessions WHERE user_id=$1", [
          account.id,
        ]);
      await audit(req.user.id, "doctor.updated", id, client);
      return !req.body.active && account?.id;
    });
    if (revoked) req.app.get("disconnectUser")(revoked);
    req.app.get("notifyChange")();
    res.json({ message: "Doctor updated" });
  }),
);

doctorsRouter.post(
  "/:id/account",
  role("admin"),
  route(async (req, res) => {
    const id = uuid(req.params.id);
    const doctor = await one("SELECT * FROM doctors WHERE id=$1", [id]);
    requireValue(doctor, "Doctor not found", 404);
    const userEmail = email(req.body.email);
    const passwordHash = await bcrypt.hash(password(req.body.password), 12);
    await transaction(async (client) => {
      await client.query(
        "INSERT INTO users(id,email,password_hash,name,role,doctor_id) VALUES($1,$2,$3,$4,'doctor',$5)",
        [randomUUID(), userEmail, passwordHash, doctor.name, id],
      );
      await audit(req.user.id, "doctor.account.created", id, client);
    });
    res.status(201).json({ message: "Doctor login created" });
  }),
);

// A doctor can remain in the directory while access to their login is suspended.
doctorsRouter.patch(
  "/:id/account",
  role("admin"),
  route(async (req, res) => {
    const id = uuid(req.params.id);
    const { enabled, newPassword } = req.body;
    requireValue(
      enabled === undefined || typeof enabled === "boolean",
      "Invalid login status",
    );
    requireValue(
      enabled !== undefined || newPassword !== undefined,
      "Choose a login change",
    );
    const passwordHash =
      newPassword === undefined
        ? null
        : await bcrypt.hash(password(newPassword), 12);
    const accountId = await transaction(async (client) => {
      const {
        rows: [account],
      } = await client.query(
        "SELECT id FROM users WHERE doctor_id=$1 FOR UPDATE",
        [id],
      );
      requireValue(account, "Doctor login not found", 404);
      await client.query(
        "UPDATE users SET login_enabled=COALESCE($2,login_enabled),password_hash=COALESCE($3,password_hash) WHERE id=$1",
        [account.id, enabled ?? null, passwordHash],
      );
      if (enabled === false || passwordHash)
        await client.query("DELETE FROM sessions WHERE user_id=$1", [
          account.id,
        ]);
      await audit(
        req.user.id,
        passwordHash
          ? "doctor.account.password.reset"
          : enabled
            ? "doctor.account.enabled"
            : "doctor.account.disabled",
        id,
        client,
      );
      return account.id;
    });
    if (enabled === false || passwordHash)
      req.app.get("disconnectUser")(accountId);
    req.app.get("notifyChange")();
    res.json({ message: "Doctor login updated" });
  }),
);

function canEditHours(user, id) {
  return (
    user.role === "admin" || (user.role === "doctor" && user.doctor_id === id)
  );
}
doctorsRouter.get(
  "/:id/hours",
  route(async (req, res) => {
    const id = uuid(req.params.id);
    requireValue(canEditHours(req.user, id), "You do not have permission", 403);
    res.json({
      hours: (
        await query(
          "SELECT weekday,start_minute,end_minute FROM doctor_hours WHERE doctor_id=$1 ORDER BY weekday",
          [id],
        )
      ).rows,
    });
  }),
);
doctorsRouter.put(
  "/:id/hours",
  route(async (req, res) => {
    const id = uuid(req.params.id);
    requireValue(canEditHours(req.user, id), "You do not have permission", 403);
    const hours = req.body.hours;
    requireValue(
      Array.isArray(hours) && hours.length <= 7,
      "Enter valid weekly hours",
    );
    const days = new Set();
    for (const h of hours) {
      requireValue(
        h &&
          Number.isInteger(h.weekday) &&
          h.weekday >= 1 &&
          h.weekday <= 7 &&
          !days.has(h.weekday) &&
          Number.isInteger(h.start_minute) &&
          Number.isInteger(h.end_minute) &&
          h.start_minute >= 0 &&
          h.end_minute <= 1440 &&
          h.start_minute < h.end_minute &&
          h.start_minute % 30 === 0 &&
          h.end_minute % 30 === 0,
        "Hours must be unique days and 30-minute intervals",
      );
      days.add(h.weekday);
    }
    await transaction(async (client) => {
      const {
        rows: [doctor],
      } = await client.query("SELECT id FROM doctors WHERE id=$1 FOR UPDATE", [
        id,
      ]);
      requireValue(doctor, "Doctor not found", 404);
      const { rows: bookings } = await client.query(
        "SELECT extract(isodow FROM schedule_at AT TIME ZONE $2)::int AS weekday, (extract(hour FROM schedule_at AT TIME ZONE $2)*60+extract(minute FROM schedule_at AT TIME ZONE $2))::int AS minute FROM appointments WHERE doctor_id=$1 AND schedule_at>now() AND status IN ('pending','scheduled','checked_in','in_progress')",
        [id, req.app.get("timezone")],
      );
      requireValue(
        bookings.every((b) =>
          hours.some(
            (h) =>
              h.weekday === b.weekday &&
              b.minute >= h.start_minute &&
              b.minute + 30 <= h.end_minute,
          ),
        ),
        "New hours would conflict with an upcoming appointment",
        409,
      );
      await client.query("DELETE FROM doctor_hours WHERE doctor_id=$1", [id]);
      for (const h of hours)
        await client.query("INSERT INTO doctor_hours VALUES($1,$2,$3,$4)", [
          id,
          h.weekday,
          h.start_minute,
          h.end_minute,
        ]);
      await audit(req.user.id, "doctor.hours.updated", id, client);
    });
    req.app.get("notifyChange")();
    res.json({ message: "Working hours saved" });
  }),
);
