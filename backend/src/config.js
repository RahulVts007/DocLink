import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const config = {
  port: Number(process.env.PORT || 4000),
  production: process.env.NODE_ENV === "production",
  databaseUrl: process.env.DATABASE_URL?.trim(),
  dataDir: process.env.DATA_DIR || path.join(root, "backend/local-db"),
  uploadsDir: process.env.UPLOADS_DIR || path.join(root, "backend/storage"),
  timezone: process.env.CLINIC_TIMEZONE || "Asia/Kolkata",
  adminEmail: (process.env.ADMIN_EMAIL || "admin@example.test")
    .trim()
    .toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || "",
};

if (config.production && !config.databaseUrl) {
  throw new Error("DATABASE_URL is required in production");
}
try {
  new Intl.DateTimeFormat("en", { timeZone: config.timezone });
} catch {
  throw new Error("Invalid CLINIC_TIMEZONE");
}
