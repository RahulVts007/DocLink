const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const toast = document.querySelector("#toast");

// Keep the DOM templating small. Every untrusted string goes through escape().
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const state = {
  user: null,
  view: "overview",
  timezone: "Asia/Kolkata",
  page: 1,
  search: "",
  status: "",
  doctor: null,
  date: "",
  slot: "",
  doctorSearch: "",
  bookingDraft: { reason: "", note: "" },
  socket: null,
  changingPassword: false,
};
const statusNames = {
  pending: "Pending",
  scheduled: "Confirmed",
  checked_in: "Checked in",
  in_progress: "In consultation",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No show",
  expired: "Expired",
};
const statusColors = {
  pending: "bg-amber-50 text-amber-800",
  scheduled: "bg-blue-50 text-blue-700",
  checked_in: "bg-violet-50 text-violet-700",
  in_progress: "bg-cyan-50 text-cyan-700",
  completed: "bg-brand-50 text-brand-700",
  cancelled: "bg-rose-50 text-rose-700",
  no_show: "bg-slate-100 text-slate-600",
  expired: "bg-slate-100 text-slate-600",
};
const nav = {
  patient: [
    ["overview", "Overview"],
    ["book", "Book appointment"],
    ["appointments", "My appointments"],
    ["profile", "Medical profile"],
    ["documents", "Documents"],
    ["notifications", "Notifications"],
    ["account", "Account settings"],
  ],
  doctor: [
    ["overview", "Overview"],
    ["appointments", "My appointments"],
    ["hours", "Working hours"],
    ["notifications", "Notifications"],
    ["account", "Account settings"],
  ],
  admin: [
    ["overview", "Overview"],
    ["appointments", "Appointments"],
    ["doctors", "Doctors"],
    ["patients", "Patients"],
    ["audit", "Activity log"],
    ["notifications", "Notifications"],
    ["account", "Account settings"],
  ],
};
const iconPaths = {
  overview:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  book: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M12 13v5M9.5 15.5h5"/>',
  appointments:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 15h8"/>',
  profile:
    '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  documents:
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8"/>',
  notifications:
    '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  hours: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
  doctors:
    '<path d="M5 3v7a5 5 0 0 0 10 0V3M3 3h4M13 3h4M10 15v2a4 4 0 0 0 8 0v-2"/><circle cx="18" cy="12" r="3"/>',
  patients:
    '<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2M17 5a3 3 0 0 1 0 6M19 14a5 5 0 0 1 3 5v1"/>',
  audit:
    '<path d="M9 3H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-3"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M8 11h8M8 15h8M8 19h5"/>',
  account:
    '<circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  logout:
    '<path d="M10 17l5-5-5-5M15 12H3M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
const icon = (name, cls = "size-5") =>
  '<svg aria-hidden="true" class="' +
  cls +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
  (iconPaths[name] || iconPaths.overview) +
  "</svg>";
const brand = () =>
  '<div class="flex items-center gap-2.5"><img src="/assets/icons/logo-icon.svg" alt="" class="size-9"><div class="text-xl font-bold tracking-tight text-slate-900">Doc<span class="text-brand-600">Link</span></div></div>';
const heading = (title, subtitle, action = "") =>
  '<div class="mb-6 flex flex-wrap items-start justify-between gap-4"><div><h1 class="text-2xl font-bold tracking-tight sm:text-3xl">' +
  title +
  '</h1><p class="mt-1 text-sm text-slate-500">' +
  subtitle +
  "</p></div>" +
  action +
  "</div>";
const badge = (status) =>
  '<span class="pill ' +
  (statusColors[status] || "bg-slate-100 text-slate-600") +
  '">' +
  escape(statusNames[status] || status) +
  "</span>";
const empty = (title, copy, action = "") =>
  '<div class="grid justify-items-center gap-3 px-5 py-14 text-center"><div class="grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600">' +
  icon("appointments", "size-6") +
  '</div><h3 class="font-semibold">' +
  title +
  '</h3><p class="max-w-sm text-sm text-slate-500">' +
  copy +
  "</p>" +
  action +
  "</div>";
const button = (label, action, attrs = "", cls = "btn-outline") =>
  '<button type="button" class="' +
  cls +
  '" data-action="' +
  action +
  '" ' +
  attrs +
  ">" +
  label +
  "</button>";
const field = (
  name,
  label,
  value = "",
  type = "text",
  required = false,
  extra = "",
) =>
  '<label class="block"><span class="label">' +
  label +
  '</span><input class="field" name="' +
  name +
  '" type="' +
  type +
  '" value="' +
  escape(value) +
  '" ' +
  (required ? "required " : "") +
  extra +
  "></label>";
const textarea = (name, label, value = "", required = false) =>
  '<label class="block"><span class="label">' +
  label +
  '</span><textarea class="field min-h-24 resize-y" name="' +
  name +
  '" ' +
  (required ? "required" : "") +
  ">" +
  escape(value) +
  "</textarea></label>";
const dateTime = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: state.timezone,
      }).format(new Date(value))
    : "—";
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: state.timezone,
  }).format(new Date());
const latestBookingDate = () => {
  const date = new Date(today() + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + 90);
  return date.toISOString().slice(0, 10);
};
const validBookingDate = (date) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  date >= today() &&
  date <= latestBookingDate();
const formData = (form) => Object.fromEntries(new FormData(form));
let toastTimer;
function message(text, error = false) {
  const modalError = dialog.querySelector("#dialog-error");
  if (error && dialog.open && modalError) {
    modalError.textContent = text;
    modalError.classList.remove("hidden");
    modalError.scrollIntoView({ block: "nearest" });
    return;
  }
  toast.textContent = text;
  toast.className =
    "fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-5 py-4 text-sm shadow-lg " +
    (error
      ? "border-rose-200 bg-rose-50 text-rose-800"
      : "border-brand-200 bg-brand-50 text-brand-900");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 5000);
}
async function api(url, opts = {}) {
  const options = { ...opts, headers: { ...opts.headers } };
  if (options.body && !(options.body instanceof FormData)) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.body);
  }
  const response = await fetch("/api" + url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && state.user) {
      state.user = null;
      state.socket?.disconnect();
      if (dialog.open) dialog.close();
      renderAuth();
      message("Your session expired. Sign in again.", true);
    }
    throw new Error(data.message || "Request failed. Try again.");
  }
  return data;
}
function renderAuth(signup = false) {
  app.innerHTML =
    '<main class="mx-auto grid min-h-screen max-w-[1440px] lg:grid-cols-2"><section class="flex flex-col px-6 py-8 sm:px-14 lg:px-24">' +
    brand() +
    '<div class="my-auto py-12"><div class="mx-auto max-w-md"><span class="mb-4 inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">Patient care, simplified</span><h1 class="text-4xl font-bold tracking-tight">' +
    (signup ? "Create your account" : "Welcome back") +
    '</h1><p class="mt-3 text-slate-500">' +
    (signup
      ? "Book consultations and manage your care in one place."
      : "Sign in to manage appointments and healthcare records.") +
    '</p><form id="auth-form" data-type="' +
    (signup ? "signup" : "login") +
    '" class="mt-8 grid gap-4">' +
    (signup
      ? field(
          "name",
          "Full name",
          "",
          "text",
          true,
          'autocomplete="name" maxlength="100"',
        )
      : "") +
    field("email", "Email address", "", "email", true, 'autocomplete="email"') +
    (signup
      ? field("phone", "Phone number", "", "tel", true, 'autocomplete="tel"')
      : "") +
    field(
      "password",
      "Password",
      "",
      "password",
      true,
      'autocomplete="' +
        (signup ? "new-password" : "current-password") +
        '" ' +
        (signup ? 'minlength="12"' : ""),
    ) +
    (signup
      ? '<p class="text-xs text-slate-500">Use at least 12 characters.</p>'
      : "") +
    '<p id="form-error" class="hidden rounded-lg bg-rose-50 p-3 text-sm text-rose-700" role="alert"></p><button type="submit" class="btn mt-2 w-full">' +
    (signup ? "Create account" : "Sign in") +
    '</button></form><p class="mt-6 text-center text-sm text-slate-500">' +
    (signup ? "Already have an account? " : "New to DocLink? ") +
    '<button class="font-semibold text-brand-600" data-action="' +
    (signup ? "login-view" : "signup-view") +
    '">' +
    (signup ? "Sign in" : "Create a patient account") +
    '</button></p></div></div><p class="text-xs text-slate-400">DocLink · Clinic management</p></section><section class="relative hidden min-h-screen overflow-hidden bg-brand-900 lg:flex lg:flex-col lg:justify-end"><img src="/assets/images/onboarding-img.png" alt="Healthcare professional" class="absolute inset-0 h-full w-full object-cover opacity-65"><div class="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent"></div><div class="relative p-12 text-white"><h2 class="max-w-lg text-4xl font-bold leading-tight">Care starts with a simple connection.</h2><p class="mt-4 max-w-md text-white/80">Book appointments, stay informed and connect with your clinic.</p></div></section></main>';
}
function shell() {
  const selected = nav[state.user.role];
  app.innerHTML =
    '<div class="min-h-screen lg:grid lg:grid-cols-[248px_1fr]"><aside class="border-b border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-r lg:border-b-0"><div class="flex items-center justify-between px-5 py-5 lg:px-6">' +
    brand() +
    '<button aria-label="Sign out" data-action="logout" class="lg:hidden text-slate-500">' +
    icon("logout") +
    '</button></div><nav aria-label="Main navigation" class="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:px-4 lg:pt-6">' +
    selected
      .map(
        ([key, label]) =>
          '<button class="nav-link shrink-0 ' +
          (state.view === key ? "nav-active" : "") +
          '" data-action="navigate" data-view="' +
          key +
          '">' +
          icon(key) +
          "<span>" +
          label +
          "</span></button>",
      )
      .join("") +
    '</nav><div class="mt-auto hidden border-t border-slate-100 p-4 lg:block"><div class="mb-3 flex items-center gap-3"><div class="grid size-10 shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700">' +
    escape(state.user.name.slice(0, 1).toUpperCase()) +
    '</div><div class="min-w-0"><p class="truncate text-sm font-semibold">' +
    escape(state.user.name) +
    '</p><p class="text-xs capitalize text-slate-500">' +
    state.user.role +
    ' account</p></div></div><button class="nav-link w-full" data-action="logout">' +
    icon("logout") +
    ' Sign out</button></div></aside><main class="min-w-0"><header class="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-7"><span class="text-sm font-semibold text-slate-600">' +
    escape(selected.find(([key]) => key === state.view)?.[1] || "Overview") +
    '</span><button class="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100" data-action="navigate" data-view="notifications">' +
    icon("notifications", "size-5") +
    '<span class="hidden sm:inline">Notifications</span></button></header><section id="content" class="mx-auto max-w-[1350px] p-4 sm:p-7 lg:p-9"><p class="text-sm text-slate-500">Loading…</p></section></main></div>';
}
function setContent(html) {
  const node = document.querySelector("#content");
  if (node) node.innerHTML = html;
}
let viewSequence = 0;
const render = async () => {
  if (!state.user) return;
  const sequence = ++viewSequence;
  shell();
  const view = state.view;
  try {
    const html = await {
      overview,
      appointments,
      book,
      profile,
      documents,
      doctors,
      patients,
      hours,
      audit,
      notifications,
      account,
    }[view]();
    if (sequence === viewSequence && state.user) setContent(html);
  } catch (error) {
    if (sequence === viewSequence && state.user)
      setContent(
        '<div class="panel text-rose-700">' +
          escape(error.message) +
          " " +
          button("Retry", "refresh") +
          "</div>",
      );
  }
};
function navigate(view) {
  if (!nav[state.user.role].some(([v]) => v === view)) return;
  window.scrollTo(0, 0);
  state.view = view;
  state.page = 1;
  state.search = "";
  state.status = "";
  if (view === "book") {
    state.doctor = null;
    state.date = today();
    state.slot = "";
    state.doctorSearch = "";
    state.bookingDraft = { reason: "", note: "" };
  }
  render();
}
function connectSocket() {
  state.socket?.disconnect();
  if (!window.io) return;
  state.socket = window.io();
  state.socket.on("disconnect", (reason) => {
    if (
      reason === "io server disconnect" &&
      state.user &&
      !state.changingPassword
    )
      api("/auth/me").catch(() => {});
  });
  let timer;
  state.socket.on("clinic:changed", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // Never wipe a form while it is being edited.
      if (
        !dialog.open &&
        ["overview", "appointments", "notifications"].includes(state.view) &&
        !document.querySelector("#filter-search:focus")
      )
        render();
      else if (state.view === "book")
        message("Availability has changed. Refresh slots before booking.");
    }, 350);
  });
}
async function signIn(user) {
  state.user = user;
  state.view = "overview";
  state.page = 1;
  state.search = "";
  state.status = "";
  connectSocket();
  await render();
}

function statsCard(label, value, sub, key, color) {
  return (
    '<div class="panel"><div class="flex items-center justify-between"><span class="text-sm font-medium text-slate-500">' +
    label +
    '</span><div class="grid size-10 place-items-center rounded-xl ' +
    color +
    '">' +
    icon(key) +
    '</div></div><div class="mt-4 text-3xl font-bold tracking-tight">' +
    value +
    '</div><p class="mt-1 text-xs text-slate-500">' +
    sub +
    "</p></div>"
  );
}
async function overview() {
  const [{ stats, total }, { appointments: rows }] = await Promise.all([
    api("/appointments/stats"),
    api("/appointments"),
  ]);
  const patient = state.user.role === "patient";
  const profileData = patient ? await api("/patients/me") : null;
  const hero = patient
    ? '<div class="mb-6 flex min-h-44 flex-wrap items-center gap-4 overflow-hidden rounded-2xl bg-brand-900 p-6 text-white sm:p-8"><div class="flex-1"><p class="text-sm font-medium text-brand-200">Your patient dashboard</p><h2 class="mt-2 text-2xl font-bold sm:text-3xl">Good to see you, ' +
      escape(state.user.name.split(" ")[0]) +
      '.</h2><p class="mt-2 text-sm text-brand-100">Manage your visits and keep your medical information up to date.</p><button class="mt-5 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-brand-900" data-action="navigate" data-view="book">Book appointment ' +
      icon("arrow", "size-4") +
      '</button></div><img src="/assets/images/appointment-img.png" alt="" class="hidden h-36 w-48 rounded-xl object-cover sm:block"></div>'
    : "";
  const statusWarning =
    patient && profileData.profile.stage !== "registered"
      ? '<div class="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><div><strong>Complete your medical profile</strong><p>Save your details and consent before requesting an appointment.</p></div><button class="btn-outline" data-action="navigate" data-view="profile">Complete profile</button></div>'
      : "";
  return (
    heading(
      "Overview",
      patient
        ? "Your health appointments at a glance."
        : "Track clinic activity and manage upcoming visits.",
    ) +
    hero +
    statusWarning +
    '<div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">' +
    statsCard(
      "Total appointments",
      total,
      "All recorded visits",
      "appointments",
      "bg-blue-50 text-blue-600",
    ) +
    statsCard(
      "Pending",
      stats.pending,
      "Awaiting confirmation",
      "hours",
      "bg-amber-50 text-amber-700",
    ) +
    statsCard(
      "Confirmed",
      stats.scheduled,
      "Scheduled visits",
      "book",
      "bg-brand-50 text-brand-600",
    ) +
    statsCard(
      "Completed",
      stats.completed,
      "Finished consultations",
      "check",
      "bg-violet-50 text-violet-600",
    ) +
    '</div><div class="panel mt-6 p-0 overflow-hidden"><div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5"><div><h2 class="font-semibold">Recent appointments</h2><p class="mt-1 text-xs text-slate-500">Latest scheduled dates</p></div>' +
    button("View all", "navigate", 'data-view="appointments"') +
    "</div>" +
    appointmentTable(rows.slice(0, 6)) +
    "</div>"
  );
}
function appointmentTable(rows) {
  if (!rows.length)
    return empty(
      "No appointments yet",
      "Appointments will appear here once they are created.",
      state.user.role === "patient"
        ? button("Book an appointment", "navigate", 'data-view="book"', "btn")
        : "",
    );
  return (
    '<div class="overflow-x-auto"><table class="w-full min-w-[570px]"><thead><tr>' +
    [
      state.user.role === "patient" ? "Doctor" : "Patient",
      "Appointment",
      "Status",
      "Action",
    ]
      .map((t) => '<th class="table-head">' + t + "</th>")
      .join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (a) =>
          '<tr><td class="table-cell"><p class="font-semibold text-slate-900">' +
          escape(
            state.user.role === "patient" ? a.doctor_name : a.patient_name,
          ) +
          '</p><p class="mt-1 max-w-44 truncate text-xs text-slate-500">' +
          escape(state.user.role === "patient" ? a.reason : a.doctor_name) +
          '</p></td><td class="table-cell whitespace-nowrap">' +
          escape(dateTime(a.schedule_at)) +
          '</td><td class="table-cell">' +
          badge(a.status) +
          '</td><td class="table-cell">' +
          button(
            "View details",
            "appointment-detail",
            'data-id="' + escape(a.id) + '"',
          ) +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
function paginator(total, size) {
  return (
    '<div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 p-4"><p class="text-xs text-slate-500">' +
    total +
    " records · Page " +
    state.page +
    " of " +
    Math.max(1, Math.ceil(total / size)) +
    '</p><div class="flex gap-2">' +
    button(
      "Previous",
      "page",
      'data-step="-1" ' + (state.page === 1 ? "disabled" : ""),
    ) +
    button(
      "Next",
      "page",
      'data-step="1" ' + (state.page * size >= total ? "disabled" : ""),
    ) +
    "</div></div>"
  );
}
async function appointments() {
  const params = new URLSearchParams({
    page: state.page,
    search: state.search,
    status: state.status,
  });
  const data = await api("/appointments?" + params);
  const action =
    state.user.role === "patient"
      ? button("New appointment", "navigate", 'data-view="book"', "btn")
      : state.user.role === "admin"
        ? '<a class="btn-outline" href="/api/admin/appointments.csv" download>Export CSV</a>'
        : "";
  return (
    heading(
      "Appointments",
      "Track requests, consultations and past visits.",
      action,
    ) +
    '<div class="panel overflow-hidden p-0"><form id="filter-form" class="flex flex-wrap gap-3 border-b border-slate-100 p-4"><input id="filter-search" name="search" class="field max-w-xs" aria-label="Search appointments" value="' +
    escape(state.search) +
    '" placeholder="Search by doctor or patient"><select name="status" class="field w-auto" aria-label="Filter by status"><option value="">All statuses</option>' +
    Object.entries(statusNames)
      .map(
        ([key, label]) =>
          '<option value="' +
          key +
          '" ' +
          (state.status === key ? "selected" : "") +
          ">" +
          label +
          "</option>",
      )
      .join("") +
    '</select><button class="btn-outline" type="submit">' +
    icon("search", "size-4") +
    " Search</button></form>" +
    appointmentTable(data.appointments) +
    paginator(data.total, data.pageSize) +
    "</div>"
  );
}
function doctorPhoto(d) {
  return d.image && /^\/assets\/images\/[a-z0-9-]+\.png$/.test(d.image)
    ? '<img alt="" class="size-14 rounded-xl bg-brand-50 object-cover" src="' +
        escape(d.image) +
        '">'
    : '<div class="grid size-14 place-items-center rounded-xl bg-brand-50 text-brand-700">' +
        icon("doctors", "size-7") +
        "</div>";
}
async function book() {
  const [{ doctors: list }, { profile: p }] = await Promise.all([
    api("/doctors"),
    api("/patients/me"),
  ]);
  if (p.stage !== "registered")
    return (
      heading("Book appointment", "Choose a doctor and an available time.") +
      '<div class="panel">' +
      empty(
        "Complete your profile first",
        "Your clinic needs your details and consent before accepting a booking.",
        button("Go to profile", "navigate", 'data-view="profile"', "btn"),
      ) +
      "</div>"
    );
  const selected = list.find((d) => d.id === state.doctor);
  let slots = { slots: [] };
  let slotError = "";
  if (selected) {
    if (!validBookingDate(state.date)) state.date = today();
    try {
      slots = await api(
        "/doctors/" +
          selected.id +
          "/slots?date=" +
          encodeURIComponent(state.date),
      );
    } catch (error) {
      slotError = error.message;
    }
  }
  return (
    heading(
      "Book appointment",
      "Select a doctor and an available time in " +
        escape(state.timezone) +
        ".",
    ) +
    '<div class="grid gap-5 xl:grid-cols-[1fr_340px]"><div><div class="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 class="font-semibold">Choose your doctor</h2><input id="doctor-search" class="field max-w-xs" aria-label="Search doctors" value="' +
    escape(state.doctorSearch) +
    '" placeholder="Search name or specialty"></div><div id="doctor-grid" class="grid gap-3 sm:grid-cols-2">' +
    list
      .map(
        (d) =>
          '<button class="panel flex items-center gap-3 text-left transition hover:border-brand-500 ' +
          (d.id === state.doctor
            ? "border-brand-500 ring-2 ring-brand-100"
            : "") +
          (!(d.name + " " + d.specialty)
            .toLowerCase()
            .includes(state.doctorSearch.toLowerCase())
            ? " hidden"
            : "") +
          '" data-action="select-doctor" data-id="' +
          d.id +
          '" data-search="' +
          escape((d.name + " " + d.specialty).toLowerCase()) +
          '">' +
          doctorPhoto(d) +
          '<span class="min-w-0 flex-1"><span class="block truncate font-semibold">Dr. ' +
          escape(d.name) +
          '</span><span class="mt-1 block text-xs text-slate-500">' +
          escape(d.specialty) +
          "</span></span>" +
          icon(
            d.id === state.doctor ? "check" : "arrow",
            "size-4 shrink-0 text-brand-600",
          ) +
          "</button>",
      )
      .join("") +
    '</div></div><section class="panel h-fit"><h2 class="font-semibold">Appointment details</h2><p class="mt-1 text-xs text-slate-500">' +
    (selected
      ? "Dr. " + escape(selected.name)
      : "Select a doctor to continue.") +
    "</p>" +
    (selected
      ? '<label class="mt-5 block"><span class="label">Preferred date</span><input type="date" id="booking-date" class="field" min="' +
        today() +
        '" max="' +
        latestBookingDate() +
        '" value="' +
        escape(state.date) +
        '"></label><div class="mt-4 flex items-center justify-between"><span class="label">Available times</span>' +
        button("Refresh", "refresh") +
        "</div>" +
        (slotError
          ? '<p role="alert" class="my-2 text-sm text-rose-700">' +
            escape(slotError) +
            "</p>"
          : "") +
        '<div class="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pr-1">' +
        slots.slots
          .map((s) =>
            button(
              escape(s.label),
              "select-slot",
              'data-at="' + escape(s.at) + '"',
              state.slot === s.at ? "btn" : "btn-outline",
            ),
          )
          .join("") +
        (slots.slots.length
          ? ""
          : '<p class="col-span-2 text-sm text-slate-500">No available slots on this date.</p>') +
        '</div><form id="booking-form" class="mt-5 grid gap-4">' +
        textarea(
          "reason",
          "Reason for visit",
          state.bookingDraft.reason,
          true,
        ) +
        textarea(
          "note",
          "Additional information (optional)",
          state.bookingDraft.note,
        ) +
        '<button type="submit" class="btn" ' +
        (!slots.slots.some((s) => s.at === state.slot) ? "disabled" : "") +
        ">Request appointment</button></form>"
      : "") +
    "</section></div>"
  );
}
const checkField = (name, label, checked) =>
  '<label class="flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm text-slate-700"><input type="checkbox" name="' +
  name +
  '" class="mt-0.5 size-4 accent-brand-600" ' +
  (checked ? "checked" : "") +
  "><span>" +
  label +
  "</span></label>";
async function profile() {
  const { profile: p } = await api("/patients/me");
  return (
    heading(
      "Medical profile",
      "Manage the information your clinic uses for your care.",
    ) +
    '<form id="profile-form" class="grid gap-5"><section class="panel"><h2 class="mb-4 font-semibold">Personal details</h2><div class="grid gap-4 sm:grid-cols-2">' +
    field("name", "Full name", p.name, "text", true) +
    field("email", "Email", p.email, "email", false, "disabled") +
    field("phone", "Phone", p.phone, "tel", true) +
    field(
      "birth_date",
      "Date of birth",
      p.birth_date ? String(p.birth_date).slice(0, 10) : "",
      "date",
      false,
      'max="' + today() + '"',
    ) +
    '<label><span class="label">Gender</span><select class="field" name="gender">' +
    ["", "Male", "Female", "Other", "Prefer not to say"]
      .map(
        (g) =>
          '<option value="' +
          g +
          '" ' +
          (p.gender === g ? "selected" : "") +
          ">" +
          (g || "Select (optional)") +
          "</option>",
      )
      .join("") +
    "</select></label>" +
    field("occupation", "Occupation", p.occupation) +
    field("address", "Address", p.address) +
    field(
      "emergency_contact_name",
      "Emergency contact name",
      p.emergency_contact_name,
    ) +
    field(
      "emergency_contact_number",
      "Emergency contact phone",
      p.emergency_contact_number,
      "tel",
    ) +
    '</div></section><section class="panel"><h2 class="mb-4 font-semibold">Medical and insurance details</h2><div class="grid gap-4 sm:grid-cols-2">' +
    field("primary_physician", "Primary physician", p.primary_physician) +
    field("insurance_provider", "Insurance provider", p.insurance_provider) +
    field(
      "insurance_policy_number",
      "Policy number",
      p.insurance_policy_number,
    ) +
    textarea("allergies", "Allergies", p.allergies) +
    textarea(
      "current_medication",
      "Current medications",
      p.current_medication,
    ) +
    textarea(
      "family_medical_history",
      "Family medical history",
      p.family_medical_history,
    ) +
    textarea(
      "past_medical_history",
      "Past medical history",
      p.past_medical_history,
    ) +
    '</div></section><section class="panel"><h2 class="font-semibold">Consent</h2><p class="mb-4 mt-1 text-sm text-slate-500">Only enter information you are comfortable sharing with your clinic. This demo is not a substitute for a clinic’s formal consent process.</p><div class="grid gap-3">' +
    checkField(
      "treatment_consent",
      "I consent to treatment by the clinic.",
      p.treatment_consent,
    ) +
    checkField(
      "privacy_consent",
      "I consent to the clinic storing my information for appointment management.",
      p.privacy_consent,
    ) +
    checkField(
      "disclosure_consent",
      "I consent to additional disclosure when separately arranged with my clinic (optional).",
      p.disclosure_consent,
    ) +
    '</div></section><div class="flex justify-end"><button type="submit" class="btn">Save profile</button></div></form>'
  );
}
function docsList(list, canDelete = false) {
  if (!list.length)
    return '<p class="p-4 text-sm text-slate-500">No documents uploaded.</p>';
  return (
    '<div class="divide-y divide-slate-100">' +
    list
      .map(
        (d) =>
          '<div class="flex flex-wrap items-center justify-between gap-3 p-4"><div class="flex min-w-0 items-center gap-3"><div class="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">' +
          icon("documents") +
          '</div><div class="min-w-0"><p class="max-w-56 truncate text-sm font-semibold">' +
          escape(d.original_name) +
          '</p><p class="text-xs text-slate-500">' +
          Math.ceil(d.size_bytes / 1024) +
          " KB · " +
          escape(dateTime(d.created_at)) +
          '</p></div></div><div class="flex gap-2"><a class="btn-outline" href="/api/patients/documents/' +
          escape(d.id) +
          '/download">Download</a>' +
          (canDelete
            ? button(
                "Remove",
                "remove-document",
                'data-id="' + escape(d.id) + '"',
                "btn-danger",
              )
            : "") +
          "</div></div>",
      )
      .join("") +
    "</div>"
  );
}
async function documents() {
  const data = await api("/patients/" + state.user.patientId + "/documents");
  return (
    heading(
      "Documents",
      "Securely upload and manage documents for your clinic.",
    ) +
    '<div class="panel mb-5"><form id="upload-form" class="flex flex-wrap items-end gap-4"><label class="flex-1"><span class="label">Choose a PDF, PNG or JPEG (max 5 MB)</span><input class="field" type="file" name="document" accept=".pdf,.png,.jpg,.jpeg" required></label><button class="btn" type="submit">' +
    icon("plus", "size-4") +
    ' Upload</button></form></div><section class="panel p-0 overflow-hidden"><h2 class="border-b border-slate-100 p-5 font-semibold">Uploaded files</h2>' +
    docsList(data.documents, true) +
    "</section>"
  );
}
async function doctors() {
  const { doctors: list } = await api("/doctors");
  return (
    heading(
      "Doctors",
      "Manage your clinic’s doctors, logins and schedules.",
      button("Add doctor", "add-doctor", "", "btn"),
    ) +
    '<div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">' +
    list
      .map(
        (d) =>
          '<article class="panel"><div class="flex items-center gap-3">' +
          doctorPhoto(d) +
          '<div class="min-w-0 flex-1"><p class="font-semibold">Dr. ' +
          escape(d.name) +
          '</p><p class="text-xs text-slate-500">' +
          escape(d.specialty) +
          '</p><span class="pill mt-2 ' +
          (d.active
            ? "bg-brand-50 text-brand-700"
            : "bg-slate-100 text-slate-600") +
          '">' +
          (d.active ? "Active" : "Inactive") +
          '</span></div></div><div class="mt-5 flex flex-wrap gap-2">' +
          button("Edit", "edit-doctor", 'data-id="' + d.id + '"') +
          button("Hours", "edit-hours", 'data-id="' + d.id + '"') +
          (!d.has_account
            ? button(
                "Create login",
                "doctor-account",
                'data-id="' + d.id + '"',
                "btn",
              )
            : '<span class="self-center text-xs text-brand-700">Login created</span>' +
              button(
                "Manage login",
                "manage-doctor-account",
                'data-id="' + d.id + '"',
              ) +
              '<span class="self-center text-xs text-slate-500">' +
              (!d.active || !d.login_enabled
                ? "Login disabled"
                : "Login enabled") +
              "</span>") +
          "</div></article>",
      )
      .join("") +
    "</div>"
  );
}
async function patients() {
  const data = await api(
    "/admin/patients?" +
      new URLSearchParams({ page: state.page, search: state.search }),
  );
  return (
    heading(
      "Patients",
      "Find registered patient accounts and review their profiles.",
    ) +
    '<div class="panel p-0 overflow-hidden"><form id="filter-form" class="flex items-center gap-3 border-b border-slate-100 p-4"><input id="filter-search" class="field max-w-xs" name="search" aria-label="Search patients" placeholder="Search name or email" value="' +
    escape(state.search) +
    '"><button class="btn-outline" type="submit">Search</button></form>' +
    (data.patients.length
      ? '<div class="overflow-x-auto"><table class="w-full min-w-[550px]"><thead><tr>' +
        ["Patient", "Contact", "Profile", "Action"]
          .map((h) => '<th class="table-head">' + h + "</th>")
          .join("") +
        "</tr></thead><tbody>" +
        data.patients
          .map(
            (p) =>
              '<tr><td class="table-cell font-semibold">' +
              escape(p.name) +
              '</td><td class="table-cell">' +
              escape(p.email) +
              '<p class="text-xs text-slate-500">' +
              escape(p.phone) +
              '</p></td><td class="table-cell">' +
              escape(p.stage) +
              '</td><td class="table-cell">' +
              button("View profile", "view-patient", 'data-id="' + p.id + '"') +
              "</td></tr>",
          )
          .join("") +
        "</tbody></table></div>"
      : empty("No matching patients", "Try another search.")) +
    paginator(data.total, data.pageSize) +
    "</div>"
  );
}
const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const minuteLabel = (m) =>
  String(Math.floor(m / 60)).padStart(2, "0") +
  ":" +
  String(m % 60).padStart(2, "0");
function timeOptions(selected, end = false) {
  return Array.from({ length: 48 }, (_, i) => (i + (end ? 1 : 0)) * 30)
    .map(
      (m) =>
        '<option value="' +
        m +
        '" ' +
        (m === selected ? "selected" : "") +
        ">" +
        minuteLabel(m) +
        "</option>",
    )
    .join("");
}
function hoursForm(id, rows) {
  return (
    '<form id="hours-form" data-id="' +
    id +
    '" class="grid gap-3"><p class="mb-2 text-sm text-slate-500">Set weekly availability in ' +
    escape(state.timezone) +
    ". Consultations use 30-minute slots.</p>" +
    days
      .map((day, i) => {
        const h = rows.find((row) => row.weekday === i + 1);
        return (
          '<div class="grid grid-cols-[1fr_1fr_1fr] items-center gap-2 rounded-lg border border-slate-200 p-3"><label class="flex items-center gap-2 text-sm"><input name="enabled-' +
          i +
          '" type="checkbox" class="size-4 accent-brand-600" ' +
          (h ? "checked" : "") +
          ">" +
          day +
          '</label><select aria-label="' +
          day +
          ' start" class="field" name="start-' +
          i +
          '">' +
          timeOptions(h?.start_minute ?? 540) +
          '</select><select aria-label="' +
          day +
          ' end" class="field" name="end-' +
          i +
          '">' +
          timeOptions(h?.end_minute ?? 1020, true) +
          "</select></div>"
        );
      })
      .join("") +
    '<button class="btn mt-2" type="submit">Save working hours</button></form>'
  );
}
async function hours() {
  const id = state.user.doctorId;
  const data = await api("/doctors/" + id + "/hours");
  return (
    heading(
      "Working hours",
      "Control which appointment slots are available to patients.",
    ) +
    '<div class="panel max-w-2xl">' +
    hoursForm(id, data.hours) +
    "</div>"
  );
}
async function audit() {
  const { logs } = await api("/admin/audit");
  return (
    heading(
      "Activity log",
      "Review recent access and administrative changes.",
    ) +
    '<div class="panel p-0 overflow-hidden">' +
    (logs.length
      ? '<div class="overflow-x-auto"><table class="w-full min-w-[520px]"><thead><tr>' +
        ["Actor", "Action", "Date"]
          .map((h) => '<th class="table-head">' + h + "</th>")
          .join("") +
        "</tr></thead><tbody>" +
        logs
          .map(
            (l) =>
              '<tr><td class="table-cell font-medium">' +
              escape(l.actor || "System") +
              '</td><td class="table-cell">' +
              escape(l.action.replaceAll(".", " ")) +
              '</td><td class="table-cell">' +
              escape(dateTime(l.created_at)) +
              "</td></tr>",
          )
          .join("") +
        "</tbody></table></div>"
      : empty("Nothing to show", "Recent activity will appear here.")) +
    "</div>"
  );
}
async function account() {
  return (
    heading("Account settings", "Keep your account secure.") +
    '<div class="panel max-w-xl"><h2 class="mb-4 font-semibold">Change password</h2><form id="password-form" class="grid gap-4">' +
    field(
      "currentPassword",
      "Current password",
      "",
      "password",
      true,
      'autocomplete="current-password"',
    ) +
    field(
      "newPassword",
      "New password",
      "",
      "password",
      true,
      'minlength="12" autocomplete="new-password"',
    ) +
    '<p class="text-xs text-slate-500">Changing your password signs out other sessions.</p><button class="btn" type="submit">Update password</button></form></div>'
  );
}
async function notifications() {
  const { notifications: list } = await api("/notifications");
  return (
    heading(
      "Notifications",
      "Stay up to date with your appointment activity.",
      button("Mark all as read", "read-all"),
    ) +
    '<div class="panel p-0 overflow-hidden">' +
    (list.length
      ? '<div class="divide-y divide-slate-100">' +
        list
          .map(
            (n) =>
              '<div class="flex flex-wrap items-center justify-between gap-3 p-5 ' +
              (!n.read_at ? "bg-brand-50/50" : "") +
              '"><div class="flex items-start gap-3"><div class="mt-1 text-brand-600">' +
              icon("notifications") +
              '</div><div><p class="text-sm font-medium">' +
              escape(n.message) +
              '</p><p class="mt-1 text-xs text-slate-500">' +
              escape(dateTime(n.created_at)) +
              "</p></div></div>" +
              (!n.read_at
                ? button(
                    "Mark read",
                    "read-notification",
                    'data-id="' + n.id + '"',
                  )
                : "") +
              "</div>",
          )
          .join("") +
        "</div>"
      : empty(
          "You're all caught up",
          "New appointment updates will appear here.",
        )) +
    "</div>"
  );
}
function openDialog(title, content) {
  dialog.innerHTML =
    '<div class="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4"><h2 class="text-lg font-semibold">' +
    escape(title) +
    '</h2><button type="button" aria-label="Close dialog" class="rounded-lg px-3 py-1.5 text-xl text-slate-500 hover:bg-slate-100" data-action="close-dialog">×</button></div><div id="dialog-error" role="alert" class="hidden mx-5 mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800"></div><div class="max-h-[75vh] overflow-y-auto p-5">' +
    content +
    "</div>";
  if (!dialog.open) dialog.showModal();
}
const detail = (label, value) =>
  '<div><dt class="text-xs font-medium text-slate-500">' +
  label +
  '</dt><dd class="mt-1 whitespace-pre-wrap break-words text-sm font-medium">' +
  escape(value || "—") +
  "</dd></div>";
const statusButton = (title, status, a, cls = "btn-outline") =>
  button(
    title,
    "status-change",
    'data-id="' + a.id + '" data-status="' + status + '"',
    cls,
  );
async function appointmentDetail(id) {
  const { appointment: a, queue } = await api("/appointments/" + id);
  const patient = state.user.role === "patient",
    doctor = state.user.role === "doctor";
  let actions = "";
  if (patient) {
    if (
      ["pending", "scheduled"].includes(a.status) &&
      new Date(a.schedule_at) > new Date()
    ) {
      actions += statusButton(
        "Cancel appointment",
        "cancelled",
        a,
        "btn-danger",
      );
      if (new Date(a.schedule_at) > new Date() && a.doctor_id)
        actions += button(
          "Reschedule",
          "reschedule",
          'data-id="' + a.id + '" data-doctor="' + a.doctor_id + '"',
        );
    }
  } else {
    if (a.status === "pending")
      actions +=
        statusButton("Confirm", "scheduled", a, "btn") +
        statusButton("Cancel", "cancelled", a, "btn-danger");
    if (a.status === "scheduled")
      actions +=
        statusButton("Check in", "checked_in", a, "btn") +
        statusButton("No show", "no_show", a) +
        statusButton("Cancel", "cancelled", a, "btn-danger");
    if (a.status === "checked_in") {
      if (doctor)
        actions += statusButton("Start consultation", "in_progress", a, "btn");
      actions += statusButton("Cancel", "cancelled", a, "btn-danger");
    }
    if (a.status === "in_progress" && doctor)
      actions += statusButton("Complete consultation", "completed", a, "btn");
    if (
      state.user.role === "admin" ||
      ["scheduled", "checked_in", "in_progress", "completed"].includes(a.status)
    )
      actions += button(
        "Patient profile",
        "view-patient",
        'data-id="' + a.patient_id + '"',
      );
  }
  openDialog(
    "Appointment details",
    '<div class="mb-5">' +
      badge(a.status) +
      "</div>" +
      (queue
        ? '<div class="mb-4 rounded-lg bg-brand-50 p-4 text-brand-700"><strong>Queue position ' +
          queue +
          '</strong><p class="text-sm">This position updates when other patients are seen.</p></div>'
        : "") +
      '<dl class="grid grid-cols-2 gap-4">' +
      detail("Patient", a.patient_name) +
      (!patient
        ? detail("Phone", a.patient_phone) + detail("Email", a.patient_email)
        : "") +
      detail("Doctor", "Dr. " + a.doctor_name) +
      detail("Scheduled", dateTime(a.schedule_at)) +
      detail("Reason", a.reason) +
      detail("Additional information", a.note) +
      (a.cancellation_reason
        ? detail("Cancellation reason", a.cancellation_reason)
        : "") +
      (a.consultation_note
        ? detail("Consultation note", a.consultation_note)
        : "") +
      (a.prescription ? detail("Prescription / advice", a.prescription) : "") +
      '</dl><div class="mt-6 flex flex-wrap gap-2">' +
      actions +
      "</div>",
  );
}
async function showPatient(id) {
  const [{ profile: p }, { documents: list }] = await Promise.all([
    api("/patients/" + id + "/profile"),
    api("/patients/" + id + "/documents"),
  ]);
  openDialog(
    "Patient profile",
    '<dl class="grid grid-cols-2 gap-4">' +
      detail("Name", p.name) +
      detail("Email", p.email) +
      detail("Phone", p.phone) +
      detail(
        "Birth date",
        p.birth_date ? String(p.birth_date).slice(0, 10) : "",
      ) +
      detail("Gender", p.gender) +
      detail("Address", p.address) +
      detail("Emergency contact", p.emergency_contact_name) +
      detail("Emergency phone", p.emergency_contact_number) +
      detail("Allergies", p.allergies) +
      detail("Medications", p.current_medication) +
      detail("Family history", p.family_medical_history) +
      detail("Past medical history", p.past_medical_history) +
      '</dl><h3 class="mt-6 font-semibold">Documents</h3>' +
      docsList(list),
  );
}
async function showReschedule(id, doctor, date = today(), previousForm = null) {
  const { slots } = await api(
    "/doctors/" + doctor + "/slots?date=" + encodeURIComponent(date),
  );
  if (
    previousForm &&
    (!dialog.open ||
      !previousForm.isConnected ||
      previousForm.querySelector("#reschedule-date").value !== date)
  )
    return;
  openDialog(
    "Reschedule appointment",
    '<form id="reschedule-form" data-id="' +
      id +
      '" data-doctor="' +
      doctor +
      '" data-date="' +
      escape(date) +
      '" class="grid gap-4"><label><span class="label">New date</span><input class="field" id="reschedule-date" min="' +
      today() +
      '" max="' +
      latestBookingDate() +
      '" type="date" value="' +
      escape(date) +
      '" required></label><label><span class="label">Available time</span><select class="field" name="scheduleAt" required><option value="">Choose a time</option>' +
      slots
        .map(
          (s) =>
            '<option value="' +
            escape(s.at) +
            '">' +
            escape(s.label) +
            "</option>",
        )
        .join("") +
      "</select></label>" +
      (slots.length
        ? ""
        : '<p class="text-sm text-slate-500">No available times. Choose another date.</p>') +
      '<button type="submit" class="btn" ' +
      (!slots.length ? "disabled" : "") +
      ">Request new time</button></form>",
  );
}
async function performAction(btn) {
  const a = btn.dataset.action,
    id = btn.dataset.id;
  switch (a) {
    case "signup-view":
      return renderAuth(true);
    case "login-view":
      return renderAuth();
    case "navigate":
      return navigate(btn.dataset.view);
    case "refresh":
      return render();
    case "close-dialog":
      return dialog.close();
    case "logout":
      await api("/auth/logout", { method: "POST" });
      state.socket?.disconnect();
      state.user = null;
      dialog.close();
      return renderAuth();
    case "page":
      state.page += Number(btn.dataset.step);
      return render();
    case "select-doctor":
      state.doctor = id;
      state.slot = "";
      return render();
    case "select-slot":
      state.slot = btn.dataset.at;
      document
        .querySelectorAll('[data-action="select-slot"]')
        .forEach((b) => (b.className = b === btn ? "btn" : "btn-outline"));
      document.querySelector("#booking-form button").disabled = false;
      return;
    case "appointment-detail":
      return appointmentDetail(id);
    case "reschedule":
      return showReschedule(id, btn.dataset.doctor);
    case "view-patient":
      return showPatient(id);
    case "status-change": {
      const status = btn.dataset.status;
      if (status === "cancelled" || status === "completed") {
        openDialog(
          status === "cancelled"
            ? "Cancel appointment"
            : "Complete consultation",
          '<form id="status-form" data-id="' +
            id +
            '" data-status="' +
            status +
            '" class="grid gap-4">' +
            (status === "cancelled"
              ? textarea(
                  "cancellationReason",
                  "Reason for cancellation",
                  "",
                  true,
                )
              : textarea("consultationNote", "Consultation notes", "", true) +
                textarea("prescription", "Prescription / advice (optional)")) +
            '<button class="' +
            (status === "cancelled" ? "btn-danger" : "btn") +
            '" type="submit">Confirm</button></form>',
        );
        return;
      }
      await api("/appointments/" + id + "/status", {
        method: "PATCH",
        body: { status },
      });
      message("Appointment updated");
      await render();
      return appointmentDetail(id);
    }
    case "remove-document":
      openDialog(
        "Remove document",
        '<p class="mb-4 text-sm text-slate-600">This will permanently remove the document.</p>' +
          button(
            "Remove document",
            "confirm-remove",
            'data-id="' + id + '"',
            "btn-danger",
          ),
      );
      return;
    case "confirm-remove":
      await api("/patients/documents/" + id, { method: "DELETE" });
      dialog.close();
      message("Document removed");
      return render();
    case "add-doctor":
      openDialog(
        "Add doctor",
        '<form id="doctor-form" class="grid gap-4">' +
          field("name", "Doctor name", "", "text", true) +
          field("specialty", "Specialization", "", "text", true) +
          '<button class="btn" type="submit">Add doctor</button></form>',
      );
      return;
    case "edit-doctor": {
      const { doctors: list } = await api("/doctors");
      const d = list.find((d) => d.id === id);
      openDialog(
        "Edit doctor",
        '<form id="doctor-form" data-id="' +
          id +
          '" class="grid gap-4">' +
          field("name", "Doctor name", d.name, "text", true) +
          field("specialty", "Specialization", d.specialty, "text", true) +
          checkField("active", "Active and accepting appointments", d.active) +
          '<button class="btn" type="submit">Save changes</button></form>',
      );
      return;
    }
    case "doctor-account":
      openDialog(
        "Create doctor login",
        '<form id="doctor-account-form" data-id="' +
          id +
          '" class="grid gap-4">' +
          field("email", "Email", "", "email", true) +
          field(
            "password",
            "Temporary password",
            "",
            "password",
            true,
            'minlength="12"',
          ) +
          '<p class="text-xs text-slate-500">Use a unique password and share it privately with the doctor.</p><button class="btn" type="submit">Create login</button></form>',
      );
      return;
    case "manage-doctor-account": {
      const { doctors: list } = await api("/doctors");
      const d = list.find((doctor) => doctor.id === id);
      openDialog(
        "Manage doctor login",
        '<form id="manage-doctor-account-form" data-id="' +
          id +
          '" class="grid gap-4">' +
          checkField("enabled", "Allow doctor to sign in", d.login_enabled) +
          field(
            "newPassword",
            "New password (optional)",
            "",
            "password",
            false,
            'minlength="12" autocomplete="new-password"',
          ) +
          '<p class="text-xs text-slate-500">Disabling login or resetting a password signs the doctor out of all devices. Inactive doctors cannot sign in.</p><button class="btn" type="submit">Save login settings</button></form>',
      );
      return;
    }
    case "edit-hours": {
      const { hours: rows } = await api("/doctors/" + id + "/hours");
      openDialog("Working hours", hoursForm(id, rows));
      return;
    }
    case "read-all":
      await api("/notifications/read-all", { method: "POST" });
      return render();
    case "read-notification":
      await api("/notifications/" + id, { method: "PATCH" });
      return render();
  }
}
document.addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-action]");
  if (!btn || btn.disabled) return;
  try {
    btn.disabled = true;
    await performAction(btn);
  } catch (error) {
    message(error.message, true);
  } finally {
    btn.disabled = false;
  }
});
document.addEventListener("change", async (event) => {
  try {
    if (event.target.id === "booking-date") {
      if (!validBookingDate(event.target.value)) {
        event.target.value = validBookingDate(state.date)
          ? state.date
          : today();
        message("Choose a date within the next 90 days", true);
        return;
      }
      state.date = event.target.value;
      state.slot = "";
      await render();
    }
    if (event.target.id === "reschedule-date") {
      const form = event.target.closest("form");
      if (!validBookingDate(event.target.value)) {
        event.target.value = form.dataset.date;
        message("Choose a date within the next 90 days", true);
        return;
      }
      await showReschedule(
        form.dataset.id,
        form.dataset.doctor,
        event.target.value,
        form,
      );
    }
  } catch (error) {
    message(error.message, true);
  }
});
document.addEventListener("input", (event) => {
  if (
    event.target.closest("#booking-form") &&
    ["reason", "note"].includes(event.target.name)
  )
    state.bookingDraft[event.target.name] = event.target.value;
  if (event.target.id === "doctor-search") {
    state.doctorSearch = event.target.value;
    const value = event.target.value.toLowerCase();
    document
      .querySelectorAll("#doctor-grid [data-search]")
      .forEach((el) =>
        el.classList.toggle("hidden", !el.dataset.search.includes(value)),
      );
  }
});
document.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector('button[type="submit"]');
  if (submit?.disabled) return;
  if (submit) submit.disabled = true;
  try {
    const values = formData(form);
    switch (form.id) {
      case "auth-form": {
        const { user } = await api("/auth/" + form.dataset.type, {
          method: "POST",
          body: values,
        });
        await signIn(user);
        return;
      }
      case "password-form":
        state.changingPassword = true;
        try {
          await api("/auth/password", { method: "POST", body: values });
        } finally {
          state.changingPassword = false;
        }
        connectSocket();
        message("Password updated");
        await render();
        return;
      case "filter-form":
        state.search = values.search;
        state.status = values.status || "";
        state.page = 1;
        await render();
        return;
      case "profile-form":
        for (const name of [
          "treatment_consent",
          "privacy_consent",
          "disclosure_consent",
        ])
          values[name] = values[name] === "on";
        await api("/patients/me", { method: "PUT", body: values });
        state.user.name = values.name;
        message("Profile saved");
        await render();
        return;
      case "booking-form":
        await api("/appointments", {
          method: "POST",
          body: { ...values, doctorId: state.doctor, scheduleAt: state.slot },
        });
        message("Appointment requested");
        navigate("appointments");
        return;
      case "upload-form":
        await api("/patients/me/documents", {
          method: "POST",
          body: new FormData(form),
        });
        message("Document uploaded");
        await render();
        return;
      case "status-form":
        await api("/appointments/" + form.dataset.id + "/status", {
          method: "PATCH",
          body: { ...values, status: form.dataset.status },
        });
        break;
      case "reschedule-form":
        await api("/appointments/" + form.dataset.id + "/reschedule", {
          method: "PATCH",
          body: values,
        });
        break;
      case "doctor-form":
        if (form.dataset.id)
          await api("/doctors/" + form.dataset.id, {
            method: "PATCH",
            body: { ...values, active: values.active === "on" },
          });
        else await api("/doctors", { method: "POST", body: values });
        break;
      case "doctor-account-form":
        await api("/doctors/" + form.dataset.id + "/account", {
          method: "POST",
          body: values,
        });
        break;
      case "manage-doctor-account-form":
        await api("/doctors/" + form.dataset.id + "/account", {
          method: "PATCH",
          body: {
            enabled: values.enabled === "on",
            ...(values.newPassword ? { newPassword: values.newPassword } : {}),
          },
        });
        break;
      case "hours-form": {
        const hours = days.flatMap((_, i) =>
          values["enabled-" + i] === "on"
            ? [
                {
                  weekday: i + 1,
                  start_minute: Number(values["start-" + i]),
                  end_minute: Number(values["end-" + i]),
                },
              ]
            : [],
        );
        await api("/doctors/" + form.dataset.id + "/hours", {
          method: "PUT",
          body: { hours },
        });
        break;
      }
      default:
        return;
    }
    dialog.close();
    message("Changes saved");
    await render();
  } catch (error) {
    if (form.id === "auth-form") {
      const el = form.querySelector("#form-error");
      el.textContent = error.message;
      el.classList.remove("hidden");
    } else message(error.message, true);
  } finally {
    if (submit) submit.disabled = false;
  }
});

try {
  const settings = await api("/config");
  state.timezone = settings.timezone;
  const { user } = await api("/auth/me");
  await signIn(user);
} catch {
  renderAuth();
}
