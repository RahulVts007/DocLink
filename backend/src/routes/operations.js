import { Router } from "express";
import { query } from "../db.js";
import { requireAuth, role } from "../auth.js";
import { route, uuid, requireValue, likePattern } from "../errors.js";

export const operationsRouter = Router();
operationsRouter.use(["/notifications", "/admin"], requireAuth);

operationsRouter.get(
  "/notifications",
  route(async (req, res) => {
    const { rows } = await query(
      "SELECT id,message,read_at,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",
      [req.user.id],
    );
    res.json({ notifications: rows });
  }),
);
operationsRouter.patch(
  "/notifications/:id",
  route(async (req, res) => {
    const { rows } = await query(
      "UPDATE notifications SET read_at=now() WHERE id=$1 AND user_id=$2 RETURNING id",
      [uuid(req.params.id), req.user.id],
    );
    requireValue(rows.length, "Notification not found", 404);
    res.json({ ok: true });
  }),
);
operationsRouter.post(
  "/notifications/read-all",
  route(async (req, res) => {
    await query(
      "UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL",
      [req.user.id],
    );
    res.json({ ok: true });
  }),
);
operationsRouter.get(
  "/admin/audit",
  role("admin"),
  route(async (req, res) => {
    const { rows } = await query(
      "SELECT a.id,a.action,a.resource_id,a.created_at,u.name AS actor FROM audit_logs a LEFT JOIN users u ON a.actor_id=u.id ORDER BY a.created_at DESC LIMIT 100",
    );
    res.json({ logs: rows });
  }),
);
operationsRouter.get(
  "/admin/patients",
  role("admin"),
  route(async (req, res) => {
    const term =
      typeof req.query.search === "string"
        ? req.query.search.slice(0, 100)
        : "";
    const page = Number(req.query.page || 1);
    requireValue(
      Number.isInteger(page) && page >= 1 && page <= 10000,
      "Invalid page",
    );
    const { rows } = await query(
      "SELECT id,name,email,phone,stage,created_at FROM patients WHERE name ILIKE $1 OR email ILIKE $1 ORDER BY created_at DESC LIMIT 20 OFFSET $2",
      [likePattern(term), (page - 1) * 20],
    );
    const {
      rows: [count],
    } = await query(
      "SELECT count(*)::int AS total FROM patients WHERE name ILIKE $1 OR email ILIKE $1",
      [likePattern(term)],
    );
    res.json({ patients: rows, total: count.total, page, pageSize: 20 });
  }),
);

function csvCell(value) {
  let str = String(value ?? "");
  // Protect spreadsheet users against formulas from untrusted text.
  if (/^\s*[=+\-@]/.test(str) || /^[\t\r\n]/.test(str)) str = "'" + str;
  return '"' + str.replaceAll('"', '""') + '"';
}
operationsRouter.get(
  "/admin/appointments.csv",
  role("admin"),
  route(async (req, res) => {
    // Export only administrative scheduling fields, not medical history or notes.
    const { rows } = await query(
      "SELECT id,patient_name,doctor_name,schedule_at,status FROM appointments ORDER BY schedule_at DESC",
    );
    const keys = ["id", "patient_name", "doctor_name", "schedule_at", "status"];
    const csv = [
      keys.join(","),
      ...rows.map((row) =>
        keys
          .map((key) =>
            csvCell(
              key === "schedule_at"
                ? new Date(row[key]).toISOString()
                : row[key],
            ),
          )
          .join(","),
      ),
    ].join("\r\n");
    res.type("text/csv").attachment("appointments.csv").send(csv);
  }),
);
