import http from "node:http";
import path from "node:path";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { Server as SocketServer } from "socket.io";
import multer from "multer";
import { config, root } from "./config.js";
import { initDb, closeDb, query } from "./db.js";
import { authRouter, getSession } from "./auth.js";
import { patientsRouter } from "./routes/patients.js";
import { doctorsRouter } from "./routes/doctors.js";
import { appointmentsRouter, expirePending } from "./routes/appointments.js";
import { operationsRouter } from "./routes/operations.js";
import { HttpError, route } from "./errors.js";

await initDb();
const app = express();
const server = http.createServer(app);
const io = new SocketServer(server, {
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    callback(null, !origin || sameOrigin(origin, req.headers.host));
  },
});
const staticDir = path.join(root, "frontend/static");

function sameOrigin(origin, host) {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
app.disable("x-powered-by");
if (config.production) app.set("trust proxy", 1); // Use only behind your own HTTPS reverse proxy.
app.set("timezone", config.timezone);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        upgradeInsecureRequests: config.production ? [] : null,
      },
    },
    strictTransportSecurity: config.production ? undefined : false,
  }),
);
app.use(cookieParser());
app.use(express.json({ limit: "64kb" }));
app.use(
  "/api",
  rateLimit({
    windowMs: 60 * 1000,
    limit: 240,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Too many requests. Try again shortly." },
  }),
);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  // Browser state mutations must be same-origin; custom clients can use cookies directly.
  const origin = req.get("Origin");
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    ((origin && !sameOrigin(origin, req.get("host"))) ||
      req.get("Sec-Fetch-Site") === "cross-site")
  )
    return next(new HttpError(403, "Cross-origin request rejected"));
  next();
});

io.use(async (socket, next) => {
  try {
    const token = (socket.handshake.headers.cookie || "")
      .split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith("doclink_session="))
      ?.split("=")[1];
    const user = await getSession(token);
    if (!user) return next(new Error("Authentication required"));
    socket.user = user;
    next();
  } catch {
    next(new Error("Authentication required"));
  }
});
io.on("connection", (socket) => {
  const user = socket.user;
  socket.join("user:" + user.id);
  socket.join("session:" + user.session_hash);
  if (user.role === "admin") socket.join("admin");
  if (user.patient_id) socket.join("patient:" + user.patient_id);
  if (user.doctor_id) socket.join("doctor:" + user.doctor_id);
  const timer = setTimeout(
    () => socket.disconnect(true),
    Math.max(0, new Date(user.session_expires_at).getTime() - Date.now()),
  );
  socket.once("disconnect", () => clearTimeout(timer));
});
app.set("disconnectSession", (hash) =>
  io.in("session:" + hash).disconnectSockets(true),
);
app.set("disconnectUser", (id) => io.in("user:" + id).disconnectSockets(true));
app.set("notifyChange", (appointment) => {
  if (!appointment) return io.emit("clinic:changed"); // Authenticated clients only; no patient data.
  io.to("admin")
    .to("patient:" + appointment.patientId)
    .to("doctor:" + appointment.doctorId)
    .emit("clinic:changed");
});

app.get(
  "/api/health",
  route(async (req, res) => {
    await query("SELECT 1");
    res.json({ ok: true });
  }),
);
app.get("/api/config", (req, res) =>
  res.json({ timezone: config.timezone, slotMinutes: 30 }),
);
app.use("/api/auth", authRouter);
app.use("/api/patients", patientsRouter);
app.use("/api/doctors", doctorsRouter);
app.use("/api/appointments", appointmentsRouter);
app.use("/api", operationsRouter);
app.use("/api", (req, res) =>
  res.status(404).json({ message: "API endpoint not found" }),
);
// Uploaded files are intentionally outside the public directory.
app.use(express.static(staticDir, { dotfiles: "deny" }));
app.get("/", (req, res) => res.sendFile(path.join(staticDir, "index.html")));
app.use((req, res) => res.status(404).send("Not found"));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError)
    return res.status(400).json({
      message:
        error.code === "LIMIT_FILE_SIZE"
          ? "File exceeds 5 MB"
          : "Upload one valid file",
    });
  if (error.code === "23505")
    return res.status(409).json({
      message:
        error.constraint === "appointment_doctor_slot"
          ? "This slot is already booked"
          : error.constraint === "appointment_patient_slot"
            ? "You already have an appointment at this time"
            : error.constraint === "one_active_consultation"
              ? "Finish the current consultation first"
              : "A record with these details already exists",
    });
  if (error instanceof HttpError)
    return res.status(error.status).json({ message: error.message });
  if (error.status === 400 || error.status === 413)
    return res
      .status(error.status)
      .json({ message: "Invalid or oversized request" });
  console.error("Request failed:", error.code || error.name, error.message);
  res.status(500).json({ message: "Something went wrong. Please try again." });
});

// Also expire requests when nobody is actively browsing.
const expirationTimer = setInterval(
  () =>
    expirePending(app.get("notifyChange")).catch((error) =>
      console.error("Appointment expiration failed:", error.code || error.name),
    ),
  30000,
);
expirationTimer.unref();
await expirePending(app.get("notifyChange"));
server.listen(config.port, () =>
  console.log("DocLink running at http://localhost:" + server.address().port),
);
async function shutdown() {
  clearInterval(expirationTimer);
  io.close(async () => {
    await closeDb();
    process.exit(0);
  });
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
