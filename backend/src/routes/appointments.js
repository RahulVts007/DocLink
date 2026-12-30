import { Router } from "express";
import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { config } from "../config.js";
import { one, query, transaction } from "../db.js";
import { requireAuth, role, audit } from "../auth.js";
import { route, uuid, text, requireValue, likePattern } from "../errors.js";
import { requestedSlot, verifySlot } from "../scheduling.js";

export const appointmentsRouter = Router();
appointmentsRouter.use(requireAuth);
appointmentsRouter.use(
  route(async (req, res, next) => {
    await expirePending(req.app.get("notifyChange"));
    next();
  }),
);

const statuses = [
  "pending",
  "scheduled",
  "checked_in",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
  "expired",
];
const baseColumns =
  "a.id,a.patient_id,a.patient_name,a.doctor_id,a.doctor_name,a.schedule_at,a.reason,a.note,a.status,a.cancellation_reason,a.checked_in_at,a.created_at,a.updated_at";
const staffColumns = ",a.patient_email,a.patient_phone";
const clinicalColumns = ",a.consultation_note,a.prescription";
const columnsFor = (user) =>
  baseColumns +
  (user.role === "patient" ? "" : staffColumns) +
  (user.role === "admin" ? "" : clinicalColumns);

function scope(user) {
  if (user.role === "patient")
    return { clause: "a.patient_id=$1", values: [user.patient_id] };
  if (user.role === "doctor")
    return { clause: "a.doctor_id=$1", values: [user.doctor_id] };
  return { clause: "true", values: [] };
}
function canAccess(user, a) {
  return (
    user.role === "admin" ||
    (user.role === "doctor" && user.doctor_id === a.doctor_id) ||
    (user.role === "patient" && user.patient_id === a.patient_id)
  );
}
async function notifyAppointment(client, a, patientMessage, staffMessage) {
  const { rows } = await client.query(
    "SELECT id,role FROM users WHERE patient_id=$1 OR role='admin' OR (doctor_id=$2 AND role='doctor')",
    [a.patient_id, a.doctor_id],
  );
  for (const user of rows)
    await client.query(
      "INSERT INTO notifications(id,user_id,message) VALUES($1,$2,$3)",
      [
        randomUUID(),
        user.id,
        user.role === "patient" ? patientMessage : staffMessage,
      ],
    );
}

// A request that was never confirmed is expired, not a patient no-show.
export async function expirePending(notifyChange, now = new Date()) {
  const expired = await transaction(async (client) => {
    const { rows } = await client.query(
      "UPDATE appointments SET status='expired',updated_at=now() WHERE status='pending' AND schedule_at<=$1 RETURNING id,patient_id,doctor_id",
      [now.toISOString()],
    );
    for (const a of rows) {
      await notifyAppointment(
        client,
        a,
        "Your appointment request expired before confirmation.",
        "An appointment request expired before confirmation.",
      );
      await audit(null, "appointment.expired", a.id, client);
    }
    return rows;
  });
  for (const a of expired)
    notifyChange({ patientId: a.patient_id, doctorId: a.doctor_id });
}

function changed(req, a) {
  req.app.get("notifyChange")({
    patientId: a.patient_id,
    doctorId: a.doctor_id,
  });
}

appointmentsRouter.get(
  "/",
  route(async (req, res) => {
    const { clause, values } = scope(req.user);
    const conditions = [clause];
    if (req.query.status) {
      requireValue(statuses.includes(req.query.status), "Unknown status");
      values.push(req.query.status);
      conditions.push("a.status=$" + values.length);
    }
    const search = text(req.query.search, "Search", 100);
    if (search) {
      values.push(likePattern(search));
      const parameter = "$" + values.length;
      conditions.push(
        "(a.patient_name ILIKE " +
          parameter +
          " OR a.doctor_name ILIKE " +
          parameter +
          ")",
      );
    }
    const page = Number(req.query.page || 1);
    requireValue(
      Number.isInteger(page) && page >= 1 && page <= 10000,
      "Invalid page",
    );
    const where = conditions.join(" AND ");
    const count = await one(
      "SELECT count(*)::int AS total FROM appointments a WHERE " + where,
      values,
    );
    values.push(20, (page - 1) * 20);
    const { rows } = await query(
      "SELECT " +
        columnsFor(req.user) +
        " FROM appointments a WHERE " +
        where +
        " ORDER BY a.schedule_at DESC,a.id LIMIT $" +
        (values.length - 1) +
        " OFFSET $" +
        values.length,
      values,
    );
    res.json({ appointments: rows, total: count.total, page, pageSize: 20 });
  }),
);

appointmentsRouter.get(
  "/stats",
  route(async (req, res) => {
    const { clause, values } = scope(req.user);
    const { rows } = await query(
      "SELECT status,count(*)::int AS count FROM appointments a WHERE " +
        clause +
        " GROUP BY status",
      values,
    );
    const stats = Object.fromEntries(statuses.map((s) => [s, 0]));
    let total = 0;
    for (const row of rows) {
      total += row.count;
      if (statuses.includes(row.status)) stats[row.status] = row.count;
    }
    res.json({ stats, total });
  }),
);

appointmentsRouter.post(
  "/",
  role("patient"),
  route(async (req, res) => {
    const doctorId = uuid(req.body.doctorId);
    const slot = requestedSlot(req.body.scheduleAt);
    const reason = text(req.body.reason, "Reason for visit", 1000, true);
    const note = text(req.body.note, "Additional note", 2000);
    const result = await transaction(async (client) => {
      const {
        rows: [patient],
      } = await client.query("SELECT * FROM patients WHERE id=$1 FOR UPDATE", [
        req.user.patient_id,
      ]);
      requireValue(
        patient?.stage === "registered" &&
          patient.treatment_consent &&
          patient.privacy_consent,
        "Complete your profile and consent before booking",
        409,
      );
      const doctor = await verifySlot(client, doctorId, slot);
      const {
        rows: [a],
      } = await client.query(
        "INSERT INTO appointments(id,patient_id,patient_name,patient_email,patient_phone,doctor_id,doctor_name,schedule_at,reason,note,status,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11) RETURNING *",
        [
          randomUUID(),
          patient.id,
          patient.name,
          patient.email,
          patient.phone,
          doctor.id,
          doctor.name,
          slot.toUTC().toISO(),
          reason,
          note,
          req.user.id,
        ],
      );
      await notifyAppointment(
        client,
        a,
        "Your appointment request with " + doctor.name + " was received.",
        "A new appointment request needs review.",
      );
      await audit(req.user.id, "appointment.requested", a.id, client);
      return a;
    });
    changed(req, result);
    res.status(201).json({ appointment: result });
  }),
);

appointmentsRouter.get(
  "/:id",
  route(async (req, res) => {
    const a = await one(
      "SELECT " + columnsFor(req.user) + " FROM appointments a WHERE a.id=$1",
      [uuid(req.params.id)],
    );
    requireValue(a, "Appointment not found", 404);
    requireValue(canAccess(req.user, a), "You do not have permission", 403);
    await audit(req.user.id, "appointment.viewed", a.id);
    let queue = null;
    if (a.status === "checked_in") {
      const { count } = await one(
        "SELECT count(*)::int AS count FROM appointments WHERE doctor_id=$1 AND id<>$2 AND (status='in_progress' OR (status='checked_in' AND (checked_in_at,id)<($3::timestamptz,$2::uuid)))",
        [a.doctor_id, a.id, a.checked_in_at],
      );
      queue = count + 1;
    }
    res.json({ appointment: a, queue });
  }),
);

appointmentsRouter.patch(
  "/:id/reschedule",
  role("patient"),
  route(async (req, res) => {
    const id = uuid(req.params.id);
    const slot = requestedSlot(req.body.scheduleAt);
    const result = await transaction(async (client) => {
      const {
        rows: [a],
      } = await client.query(
        "SELECT * FROM appointments WHERE id=$1 FOR UPDATE",
        [id],
      );
      requireValue(a, "Appointment not found", 404);
      requireValue(canAccess(req.user, a), "You do not have permission", 403);
      requireValue(
        ["pending", "scheduled"].includes(a.status) &&
          DateTime.fromJSDate(new Date(a.schedule_at)) > DateTime.now(),
        "Only upcoming requests can be rescheduled",
        409,
      );
      requireValue(
        new Date(a.schedule_at).getTime() !== slot.toMillis(),
        "Choose a different appointment time",
        409,
      );
      await verifySlot(client, a.doctor_id, slot, a.id);
      const {
        rows: [updated],
      } = await client.query(
        "UPDATE appointments SET schedule_at=$2,status='pending',updated_at=now() WHERE id=$1 RETURNING *",
        [id, slot.toUTC().toISO()],
      );
      await notifyAppointment(
        client,
        a,
        "Your appointment reschedule request was received.",
        "An appointment reschedule request needs review.",
      );
      await audit(req.user.id, "appointment.rescheduled", id, client);
      return updated;
    });
    changed(req, result);
    res.json({ appointment: result });
  }),
);

const transitions = {
  pending: ["scheduled", "cancelled"],
  scheduled: ["checked_in", "cancelled", "no_show"],
  checked_in: ["in_progress", "cancelled"],
  in_progress: ["completed"],
};

appointmentsRouter.patch(
  "/:id/status",
  route(async (req, res) => {
    const id = uuid(req.params.id);
    const status = req.body.status;
    requireValue(statuses.includes(status), "Invalid appointment status");
    const result = await transaction(async (client) => {
      const {
        rows: [a],
      } = await client.query(
        "SELECT * FROM appointments WHERE id=$1 FOR UPDATE",
        [id],
      );
      requireValue(a, "Appointment not found", 404);
      requireValue(canAccess(req.user, a), "You do not have permission", 403);
      requireValue(
        transitions[a.status]?.includes(status),
        "Invalid appointment status transition",
        409,
      );
      if (req.user.role === "patient")
        requireValue(
          status === "cancelled" && ["pending", "scheduled"].includes(a.status),
          "You cannot make this status change",
          403,
        );
      if (req.user.role === "admin")
        requireValue(
          !["in_progress", "completed"].includes(status),
          "Only the treating doctor can start or complete consultations",
          403,
        );
      const slot = DateTime.fromJSDate(new Date(a.schedule_at), {
        zone: config.timezone,
      });
      const today = DateTime.now().setZone(config.timezone).toISODate();
      if (req.user.role === "patient" && status === "cancelled")
        requireValue(
          slot > DateTime.now(),
          "Past appointments cannot be cancelled by patients",
          409,
        );
      if (status === "scheduled")
        requireValue(slot > DateTime.now(), "This request is in the past", 409);
      if (status === "checked_in")
        requireValue(
          slot.toISODate() === today,
          "Check-in is only available on the appointment date",
          409,
        );
      if (status === "no_show")
        requireValue(
          slot < DateTime.now(),
          "Appointment has not started yet",
          409,
        );
      if (status === "in_progress") {
        await client.query("SELECT id FROM doctors WHERE id=$1 FOR UPDATE", [
          a.doctor_id,
        ]);
        const { rows } = await client.query(
          "SELECT id FROM appointments WHERE doctor_id=$1 AND status='in_progress'",
          [a.doctor_id],
        );
        requireValue(
          !rows.length,
          "Finish the current consultation first",
          409,
        );
      }
      let cancellation = null,
        consultation = null,
        prescription = null;
      if (status === "cancelled")
        cancellation = text(
          req.body.cancellationReason,
          "Cancellation reason",
          500,
          true,
        );
      if (status === "completed") {
        consultation = text(
          req.body.consultationNote,
          "Consultation note",
          4000,
          true,
        );
        prescription = text(
          req.body.prescription,
          "Prescription / advice",
          4000,
        );
      }
      const {
        rows: [updated],
      } = await client.query(
        "UPDATE appointments SET status=$2,cancellation_reason=COALESCE($3,cancellation_reason),consultation_note=COALESCE($4,consultation_note),prescription=COALESCE($5,prescription),checked_in_at=CASE WHEN $2='checked_in' THEN now() ELSE checked_in_at END,updated_at=now() WHERE id=$1 RETURNING *",
        [id, status, cancellation, consultation, prescription],
      );
      await notifyAppointment(
        client,
        a,
        "Your appointment with " +
          a.doctor_name +
          " is now " +
          status.replaceAll("_", " ") +
          ".",
        "An appointment is now " + status.replaceAll("_", " ") + ".",
      );
      await audit(req.user.id, "appointment." + status, id, client);
      return updated;
    });
    changed(req, result);
    // Do not return clinical notes to administrative users.
    res.json({
      id: result.id,
      status: result.status,
      message: "Appointment updated",
    });
  }),
);
