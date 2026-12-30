import { DateTime } from "luxon";
import { config } from "./config.js";
import { requireValue } from "./errors.js";
import { query } from "./db.js";

export const SLOT_MINUTES = 30;
export const activeStatuses = [
  "pending",
  "scheduled",
  "checked_in",
  "in_progress",
];

export function clinicDate(value) {
  requireValue(
    typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value),
    "Choose a valid date",
  );
  const date = DateTime.fromISO(value, { zone: config.timezone });
  requireValue(
    date.isValid &&
      date >= DateTime.now().setZone(config.timezone).startOf("day") &&
      date <=
        DateTime.now().setZone(config.timezone).plus({ days: 90 }).endOf("day"),
    "Choose a date within the next 90 days",
  );
  return date;
}

export function requestedSlot(value) {
  requireValue(
    typeof value === "string" && /(?:Z|[+-]\d\d:\d\d)$/.test(value),
    "Choose a slot with a valid time zone",
  );
  const time = DateTime.fromISO(value, { zone: config.timezone });
  requireValue(
    time.isValid &&
      time > DateTime.now() &&
      time.minute % SLOT_MINUTES === 0 &&
      time.second === 0 &&
      time.millisecond === 0,
    "Choose an upcoming 30-minute slot",
  );
  clinicDate(time.toISODate());
  return time;
}

// Validate inside the transaction, and lock the doctor row so changing the hours
// and accepting a booking cannot interleave. The unique index is the final guard.
export async function verifySlot(client, doctorId, time, ignoreId = null) {
  const {
    rows: [doctor],
  } = await client.query("SELECT * FROM doctors WHERE id=$1 FOR UPDATE", [
    doctorId,
  ]);
  requireValue(doctor?.active, "Doctor is not available", 404);
  const {
    rows: [hours],
  } = await client.query(
    "SELECT * FROM doctor_hours WHERE doctor_id=$1 AND weekday=$2",
    [doctorId, time.weekday],
  );
  const minute = time.hour * 60 + time.minute;
  requireValue(
    hours &&
      minute >= hours.start_minute &&
      minute + SLOT_MINUTES <= hours.end_minute,
    "This slot is outside the doctor's working hours",
    409,
  );
  const { rows } = await client.query(
    "SELECT id FROM appointments WHERE doctor_id=$1 AND schedule_at=$2 AND status IN ('pending','scheduled','checked_in','in_progress') AND ($3::uuid IS NULL OR id<>$3)",
    [doctorId, time.toUTC().toISO(), ignoreId],
  );
  requireValue(!rows.length, "This slot is already booked", 409);
  return doctor;
}

export async function availableSlots(doctorId, dateString) {
  const date = clinicDate(dateString);
  const {
    rows: [doctor],
  } = await query("SELECT id,active FROM doctors WHERE id=$1", [doctorId]);
  requireValue(doctor?.active, "Doctor not found", 404);
  const {
    rows: [hours],
  } = await query(
    "SELECT * FROM doctor_hours WHERE doctor_id=$1 AND weekday=$2",
    [doctorId, date.weekday],
  );
  if (!hours) return [];
  const { rows } = await query(
    "SELECT schedule_at FROM appointments WHERE doctor_id=$1 AND schedule_at >= $2 AND schedule_at < $3 AND status IN ('pending','scheduled','checked_in','in_progress')",
    [doctorId, date.toUTC().toISO(), date.plus({ days: 1 }).toUTC().toISO()],
  );
  const occupied = new Set(
    rows.map((row) => new Date(row.schedule_at).getTime()),
  );
  const slots = [];
  for (
    let minute = hours.start_minute;
    minute + SLOT_MINUTES <= hours.end_minute;
    minute += SLOT_MINUTES
  ) {
    const time = date.set({ hour: 0, minute: 0 }).plus({ minutes: minute });
    if (time > DateTime.now() && !occupied.has(time.toMillis()))
      slots.push({ at: time.toUTC().toISO(), label: time.toFormat("h:mm a") });
  }
  return slots;
}
