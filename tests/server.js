import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { Client as PgClient } from "pg";

// The native regression suite writes data and deliberately terminates idle connections.
if (process.env.TEST_DATABASE_URL) {
  const { database } = new PgClient({
    connectionString: process.env.TEST_DATABASE_URL,
  });
  if (!database?.endsWith("_test"))
    throw new Error(
      "TEST_DATABASE_URL must point to a dedicated disposable database ending in _test",
    );
}

export const adminEmail = "admin@example.test";
export const adminPassword = "Test-admin-password-123!";
const offset = 11 - new Date().getUTCHours();
export const testTimezone =
  offset === 0
    ? "UTC"
    : "Etc/GMT" + (offset > 0 ? "-" : "+") + Math.abs(offset);
export const patientPassword = "Test-patient-password-123!";

export async function tempDir() {
  return mkdtemp(path.join(os.tmpdir(), "doclink-test-"));
}
export async function startServer(dir) {
  const child = spawn(process.execPath, ["backend/src/index.js"], {
    env: {
      ...process.env,
      NODE_ENV: "development",
      TZ: process.env.TEST_SERVER_TZ || "Asia/Kolkata",
      DATABASE_URL: process.env.TEST_DATABASE_URL || "",
      CLINIC_TIMEZONE: testTimezone,
      PORT: "0",
      DATA_DIR: path.join(dir, "db"),
      UPLOADS_DIR: path.join(dir, "files"),
      ADMIN_EMAIL: adminEmail,
      ADMIN_PASSWORD: adminPassword,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stderr.on("data", (chunk) => {
    logs += chunk;
  });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Server timed out: " + logs));
    }, 60000);
    child.stdout.on("data", (chunk) => {
      logs += chunk;
      const match = logs.match(/DocLink running at http:\/\/localhost:(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("Server exited " + code + ": " + logs));
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  const base = "http://127.0.0.1:" + port;
  return {
    base,
    logs: () => logs,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, "exit");
        child.kill("SIGTERM");
        const timeout = setTimeout(() => child.kill("SIGKILL"), 10000);
        await exit;
        clearTimeout(timeout);
      }
    },
  };
}
export async function clean(dir) {
  await rm(dir, { recursive: true, force: true });
}
export class Client {
  constructor(base) {
    this.base = base;
    this.cookie = "";
  }
  async call(url, method = "GET", body, headers = {}) {
    const options = { method, headers: { ...headers } };
    if (this.cookie) options.headers.Cookie = this.cookie;
    if (body !== undefined) {
      if (body instanceof FormData) options.body = body;
      else {
        options.body = JSON.stringify(body);
        options.headers["Content-Type"] = "application/json";
      }
    }
    const response = await fetch(this.base + url, options);
    const cookie = response.headers.get("set-cookie");
    if (cookie) this.cookie = cookie.split(";")[0];
    const content = await response.text();
    let data;
    try {
      data = JSON.parse(content);
    } catch {
      data = content;
    }
    return { status: response.status, data, headers: response.headers };
  }
}
