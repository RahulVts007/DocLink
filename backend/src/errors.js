export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireValue(condition, message, status = 400) {
  if (!condition) throw new HttpError(status, message);
}

export const route = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export function text(value, label, max = 200, required = false) {
  if (value === null || value === undefined) value = "";
  requireValue(typeof value === "string", label + " must be text");
  value = value.trim();
  requireValue(
    value.length <= max && (!required || value.length > 0),
    required
      ? label + " is required (maximum " + max + " characters)"
      : label + " is too long",
  );
  return value;
}

export function email(value) {
  const result = text(value, "Email", 254, true).toLowerCase();
  requireValue(
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result),
    "Enter a valid email address",
  );
  return result;
}

export function password(value) {
  requireValue(
    typeof value === "string" &&
      value.length >= 12 &&
      Buffer.byteLength(value) <= 72,
    "Password must be at least 12 characters and no more than 72 bytes",
  );
  return value;
}

export function uuid(value) {
  requireValue(
    typeof value === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        value,
      ),
    "Invalid record ID",
  );
  return value;
}

// Treat user search input as literal text, not SQL LIKE wildcards.
export const likePattern = (value) =>
  "%" + value.replace(/[\\%_]/g, "\\$&") + "%";
