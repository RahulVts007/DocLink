import { randomBytes, createHash, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { one, query, transaction } from "./db.js";
import { config } from "./config.js";
import {
  email,
  password,
  text,
  requireValue,
  route,
  HttpError,
} from "./errors.js";

const COOKIE = "doclink_session";
const hash = (token) => createHash("sha256").update(token).digest("hex");
const cookieOptions = {
  httpOnly: true,
  sameSite: "strict",
  secure: config.production,
  path: "/",
};
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many attempts. Try again in 15 minutes." },
});

export function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    patientId: user.patient_id,
    doctorId: user.doctor_id,
  };
}

export async function getSession(token) {
  if (!token || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
    return null;
  return one(
    "SELECT u.*, s.expires_at AS session_expires_at,s.token_hash AS session_hash FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now()",
    [hash(token)],
  );
}

export const requireAuth = route(async (req, res, next) => {
  req.user = await getSession(req.cookies[COOKIE]);
  requireValue(req.user, "Sign in to continue", 401);
  next();
});

export function role(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role))
      return next(new HttpError(403, "You do not have permission"));
    next();
  };
}

export async function audit(
  actor,
  action,
  resourceId = null,
  client = { query },
) {
  await client.query(
    "INSERT INTO audit_logs(id,actor_id,action,resource_id) VALUES($1,$2,$3,$4)",
    [randomUUID(), actor, action, resourceId],
  );
}

async function startSession(req, res, user) {
  if (typeof req.cookies[COOKIE] === "string")
    await query("DELETE FROM sessions WHERE token_hash=$1", [
      hash(req.cookies[COOKIE]),
    ]);
  const token = randomBytes(32).toString("hex");
  await query("INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')", [
    hash(token),
    user.id,
  ]);
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 });
  res.json({ user: publicUser(user) });
}

export const authRouter = Router();
authRouter.post(
  "/signup",
  loginLimit,
  route(async (req, res) => {
    const name = text(req.body.name, "Name", 100, true);
    const userEmail = email(req.body.email);
    const phone = text(req.body.phone, "Phone", 20, true);
    requireValue(
      /^\+?[0-9 ()-]{7,20}$/.test(phone) &&
        phone.replace(/\D/g, "").length >= 7,
      "Enter a valid phone number",
    );
    const passwordHash = await bcrypt.hash(password(req.body.password), 12);
    const patientId = randomUUID();
    const userId = randomUUID();
    const user = await transaction(async (client) => {
      await client.query(
        "INSERT INTO patients(id,name,email,phone) VALUES($1,$2,$3,$4)",
        [patientId, name, userEmail, phone],
      );
      const result = await client.query(
        "INSERT INTO users(id,email,password_hash,name,role,patient_id) VALUES($1,$2,$3,$4,'patient',$5) RETURNING *",
        [userId, userEmail, passwordHash, name, patientId],
      );
      await audit(userId, "patient.signup", patientId, client);
      return result.rows[0];
    });
    await startSession(req, res, user);
  }),
);

authRouter.post(
  "/login",
  loginLimit,
  route(async (req, res) => {
    const userEmail = email(req.body.email);
    const pass = req.body.password;
    requireValue(
      typeof pass === "string" && Buffer.byteLength(pass) <= 72,
      "Invalid email or password",
      401,
    );
    const user = await one("SELECT * FROM users WHERE email=$1", [userEmail]);
    // Compare with a fixed valid hash even when the email is unknown.
    const valid = await bcrypt.compare(
      pass,
      user?.password_hash ||
        "$2b$12$8lJfK8JoNdQTRW9z9sK1MO.HGv4zGzDrHvFEMc4nhN8E7Q5/l7qL6",
    );
    requireValue(user && valid, "Invalid email or password", 401);
    await audit(user.id, "auth.login");
    await startSession(req, res, user);
  }),
);

authRouter.get("/me", requireAuth, (req, res) =>
  res.json({ user: publicUser(req.user) }),
);
authRouter.post(
  "/logout",
  requireAuth,
  route(async (req, res) => {
    await query("DELETE FROM sessions WHERE token_hash=$1", [
      hash(req.cookies[COOKIE]),
    ]);
    req.app.get("disconnectSession")(hash(req.cookies[COOKIE]));
    res.clearCookie(COOKIE, cookieOptions);
    res.json({ ok: true });
  }),
);

authRouter.post(
  "/password",
  requireAuth,
  loginLimit,
  route(async (req, res) => {
    const current = req.body.currentPassword;
    requireValue(
      typeof current === "string" &&
        Buffer.byteLength(current) <= 72 &&
        (await bcrypt.compare(current, req.user.password_hash)),
      "Current password is incorrect",
      403,
    );
    const nextPassword = password(req.body.newPassword);
    requireValue(nextPassword !== current, "Choose a different password");
    const passwordHash = await bcrypt.hash(nextPassword, 12);
    await transaction(async (client) => {
      await client.query("UPDATE users SET password_hash=$2 WHERE id=$1", [
        req.user.id,
        passwordHash,
      ]);
      await client.query("DELETE FROM sessions WHERE user_id=$1", [
        req.user.id,
      ]);
      await audit(req.user.id, "auth.password.changed", null, client);
    });
    req.app.get("disconnectUser")(req.user.id);
    await startSession(req, res, req.user);
  }),
);
