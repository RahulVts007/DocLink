import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Pool, types } from "pg";

import { PGlite } from "@electric-sql/pglite";
import bcrypt from "bcryptjs";
import { config, root } from "./config.js";
import { doctors } from "../data/doctors.js";

// SQL DATE is a calendar date, not an instant in a time zone.
types.setTypeParser(1082, (value) => value);

let db;

export async function initDb() {
  if (db) return;
  if (config.databaseUrl) {
    db = new Pool({ connectionString: config.databaseUrl });
    // pg removes failed idle clients; handle the event so Node stays alive.
    db.on("error", (error) =>
      console.error("Database connection lost:", error.code || error.name),
    );
  } else {
    await mkdir(config.dataDir, { recursive: true });
    db = new PGlite(config.dataDir);
    await db.waitReady;
  }
  const schema = await readFile(
    path.join(root, "backend/db/schema.sql"),
    "utf8",
  );
  if (config.databaseUrl) await db.query(schema);
  else await db.exec(schema);
  // Seed only an empty directory, without overwriting changes made by admins.
  const { rows } = await query("SELECT count(*)::int AS count FROM doctors");
  if (!rows[0].count) {
    for (const doctor of doctors) {
      const id = randomUUID();
      await query(
        "INSERT INTO doctors(id,name,specialty,image) VALUES($1,$2,$3,$4)",
        [id, doctor.name, doctor.specialty, doctor.image],
      );
      for (let day = 1; day <= 5; day++) {
        await query("INSERT INTO doctor_hours VALUES($1,$2,540,1020)", [
          id,
          day,
        ]);
      }
    }
  }
  const existing = await one("SELECT id FROM users WHERE role='admin' LIMIT 1");
  if (!existing) {
    const password = config.adminPassword;
    if (password.length < 12 || Buffer.byteLength(password) > 72) {
      throw new Error(
        "Set ADMIN_PASSWORD to a password of 12-72 bytes before first startup.",
      );
    }
    await query(
      "INSERT INTO users(id,email,password_hash,name,role) VALUES($1,$2,$3,$4,'admin')",
      [
        randomUUID(),
        config.adminEmail,
        await bcrypt.hash(password, 12),
        "Clinic administrator",
      ],
    );
  }
  await query("DELETE FROM sessions WHERE expires_at <= now()");
}

export function query(sql, values = []) {
  return db.query(sql, values);
}

export async function one(sql, values = []) {
  return (await query(sql, values)).rows[0] || null;
}

// Keep operations that span several tables atomic for both database modes.
export async function transaction(fn) {
  if (!config.databaseUrl) return db.transaction(fn);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function closeDb() {
  if (!db) return;
  if (config.databaseUrl) await db.end();
  else await db.close();
  db = undefined;
}
