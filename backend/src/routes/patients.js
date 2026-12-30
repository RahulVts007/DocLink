import { Router } from "express";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { DateTime } from "luxon";
import { config } from "../config.js";
import { one, query, transaction } from "../db.js";
import { requireAuth, role, audit } from "../auth.js";
import { route, text, requireValue, uuid } from "../errors.js";

export const patientsRouter = Router();
patientsRouter.use(requireAuth);

const fields = {
  address: 500,
  occupation: 100,
  emergency_contact_name: 100,
  emergency_contact_number: 25,
  primary_physician: 100,
  insurance_provider: 100,
  insurance_policy_number: 100,
  allergies: 2000,
  current_medication: 2000,
  family_medical_history: 2000,
  past_medical_history: 2000,
};

const profileColumns =
  "id,name,email,phone,birth_date::text AS birth_date,gender,address,occupation,emergency_contact_name,emergency_contact_number,primary_physician,insurance_provider,insurance_policy_number,allergies,current_medication,family_medical_history,past_medical_history,treatment_consent,disclosure_consent,privacy_consent,stage";

patientsRouter.get(
  "/me",
  role("patient"),
  route(async (req, res) => {
    const profile = await one(
      "SELECT " + profileColumns + " FROM patients WHERE id=$1",
      [req.user.patient_id],
    );
    res.json({ profile });
  }),
);

patientsRouter.put(
  "/me",
  role("patient"),
  route(async (req, res) => {
    const body = req.body;
    const date = text(body.birth_date, "Birth date", 10);
    if (date) {
      const parsed = DateTime.fromISO(date, { zone: config.timezone });
      requireValue(
        /^\d{4}-\d\d-\d\d$/.test(date) &&
          parsed.isValid &&
          parsed <= DateTime.now() &&
          parsed.year >= 1900,
        "Enter a valid birth date",
      );
    }
    const gender = text(body.gender, "Gender", 50);
    requireValue(
      ["", "Male", "Female", "Other", "Prefer not to say"].includes(gender),
      "Invalid gender",
    );
    const phone = text(body.phone, "Phone", 20, true);
    requireValue(
      /^\+?[0-9 ()-]{7,20}$/.test(phone) &&
        phone.replace(/\D/g, "").length >= 7,
      "Enter a valid phone number",
    );
    requireValue(
      body.treatment_consent === true && body.privacy_consent === true,
      "Treatment and privacy consent are required",
    );
    const values = Object.entries(fields).map(([key, max]) =>
      text(body[key], key.replaceAll("_", " "), max),
    );
    const name = text(body.name, "Name", 100, true);
    const updates = Object.keys(fields)
      .map((field, i) => field + "=$" + (i + 9))
      .join(",");
    await transaction(async (client) => {
      await client.query(
        "UPDATE patients SET name=$2,phone=$3,birth_date=$4,gender=$5,treatment_consent=$6,privacy_consent=$7,disclosure_consent=$8," +
          updates +
          ",stage='registered',updated_at=now() WHERE id=$1",
        [
          req.user.patient_id,
          name,
          phone,
          date || null,
          gender,
          true,
          true,
          body.disclosure_consent === true,
          ...values,
        ],
      );
      await client.query("UPDATE users SET name=$2 WHERE id=$1", [
        req.user.id,
        name,
      ]);
      await client.query(
        "UPDATE appointments SET patient_name=$2,patient_phone=$3 WHERE patient_id=$1",
        [req.user.patient_id, name, phone],
      );
      await audit(
        req.user.id,
        "patient.profile.updated",
        req.user.patient_id,
        client,
      );
    });
    req.app.get("notifyChange")();
    res.json({ message: "Profile saved" });
  }),
);

// Patient records are only available to staff who need the record.
async function canReadPatient(user, patientId) {
  if (user.role === "patient") return user.patient_id === patientId;
  if (user.role === "admin") return true;
  return !!(await one(
    "SELECT id FROM appointments WHERE patient_id=$1 AND doctor_id=$2 AND status IN ('scheduled','checked_in','in_progress','completed') LIMIT 1",
    [patientId, user.doctor_id],
  ));
}

patientsRouter.get(
  "/:id/profile",
  route(async (req, res) => {
    const id = uuid(req.params.id);
    requireValue(
      await canReadPatient(req.user, id),
      "You do not have permission",
      403,
    );
    const patient = await one(
      "SELECT " + profileColumns + " FROM patients WHERE id=$1",
      [id],
    );
    requireValue(patient, "Patient not found", 404);
    await audit(req.user.id, "patient.profile.viewed", id);
    res.json({ profile: patient });
  }),
);

const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
});

function fileType(buffer) {
  if (buffer.subarray(0, 5).toString() === "%PDF-")
    return ["application/pdf", ".pdf"];
  if (
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return ["image/png", ".png"];
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255)
    return ["image/jpeg", ".jpg"];
  return null;
}

patientsRouter.get(
  "/:id/documents",
  route(async (req, res) => {
    const id = uuid(req.params.id);
    requireValue(
      await canReadPatient(req.user, id),
      "You do not have permission",
      403,
    );
    const { rows } = await query(
      "SELECT id,original_name,mime_type,size_bytes,created_at FROM documents WHERE patient_id=$1 ORDER BY created_at DESC",
      [id],
    );
    res.json({ documents: rows });
  }),
);

patientsRouter.post(
  "/me/documents",
  role("patient"),
  upload.single("document"),
  route(async (req, res) => {
    requireValue(req.file, "Choose a document");
    const type = fileType(req.file.buffer);
    requireValue(type, "Only PDF, JPEG and PNG documents are accepted");
    const id = randomUUID();
    const storageName = id + type[1];
    const filename = path.join(config.uploadsDir, storageName);
    const originalName =
      path.basename(req.file.originalname).slice(0, 200) || "Document";
    await mkdir(config.uploadsDir, { recursive: true, mode: 0o700 });
    await writeFile(filename, req.file.buffer, { flag: "wx", mode: 0o600 });
    try {
      await transaction(async (client) => {
        await client.query("SELECT id FROM patients WHERE id=$1 FOR UPDATE", [
          req.user.patient_id,
        ]);
        const {
          rows: [count],
        } = await client.query(
          "SELECT count(*)::int AS total FROM documents WHERE patient_id=$1",
          [req.user.patient_id],
        );
        requireValue(
          count.total < 20,
          "You can store up to 20 documents. Remove an old file first.",
          409,
        );
        await client.query(
          "INSERT INTO documents(id,patient_id,original_name,storage_name,mime_type,size_bytes) VALUES($1,$2,$3,$4,$5,$6)",
          [
            id,
            req.user.patient_id,
            originalName,
            storageName,
            type[0],
            req.file.size,
          ],
        );
        await audit(req.user.id, "document.uploaded", id, client);
      });
    } catch (error) {
      await unlink(filename).catch(() => {});
      throw error;
    }
    res.status(201).json({ id, message: "Document uploaded" });
  }),
);

patientsRouter.get(
  "/documents/:id/download",
  route(async (req, res) => {
    const doc = await one("SELECT * FROM documents WHERE id=$1", [
      uuid(req.params.id),
    ]);
    requireValue(doc, "Document not found", 404);
    requireValue(
      await canReadPatient(req.user, doc.patient_id),
      "You do not have permission",
      403,
    );
    await audit(req.user.id, "document.downloaded", doc.id);
    res.set("Cache-Control", "no-store");
    res.download(
      path.join(config.uploadsDir, path.basename(doc.storage_name)),
      doc.original_name,
    );
  }),
);

patientsRouter.delete(
  "/documents/:id",
  role("patient"),
  route(async (req, res) => {
    const doc = await one(
      "SELECT * FROM documents WHERE id=$1 AND patient_id=$2",
      [uuid(req.params.id), req.user.patient_id],
    );
    requireValue(doc, "Document not found", 404);
    await transaction(async (client) => {
      await client.query("DELETE FROM documents WHERE id=$1", [doc.id]);
      await audit(req.user.id, "document.deleted", doc.id, client);
    });
    await unlink(
      path.join(config.uploadsDir, path.basename(doc.storage_name)),
    ).catch((error) => {
      if (error.code !== "ENOENT")
        console.error("Unable to remove private file:", error.code);
    });
    res.json({ message: "Document removed" });
  }),
);
