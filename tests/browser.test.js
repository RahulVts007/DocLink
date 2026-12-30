import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { DateTime } from "luxon";
import {
  startServer,
  tempDir,
  clean,
  adminEmail,
  adminPassword,
  patientPassword,
  testTimezone,
  Client,
} from "./server.js";

test(
  "Patient, admin and doctor browser workflows",
  { timeout: 180000 },
  async (t) => {
    const dir = await tempDir();
    const server = await startServer(dir);
    let browser;
    t.after(async () => {
      await browser?.close();
      await server.stop();
      await clean(dir);
    });
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ["--no-sandbox"],
    });
    const errors = [];
    const makePage = async (viewport = { width: 1366, height: 900 }) => {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(server.base);
      return page;
    };
    const clickNav = async (page, label) =>
      page
        .getByRole("navigation")
        .getByRole("button", { name: label, exact: true })
        .click();
    const waitHeading = (page, label) =>
      page.getByRole("heading", { name: label, exact: true }).first().waitFor();
    const signIn = async (page, email, password) => {
      await page.getByLabel("Email address", { exact: true }).fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await waitHeading(page, "Overview");
    };

    const patient = await makePage();
    await waitHeading(patient, "Welcome back");
    await mkdir("test-results", { recursive: true });
    await patient.screenshot({
      path: "test-results/login.png",
      fullPage: true,
    });
    await patient
      .getByRole("button", { name: "Create a patient account" })
      .click();
    await patient.getByLabel("Full name").fill("Browser Patient");
    await patient
      .getByLabel("Email address")
      .fill("browser.patient@example.test");
    await patient.getByLabel("Phone number").fill("9876543210");
    await patient.getByLabel("Password", { exact: true }).fill(patientPassword);
    await patient
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await waitHeading(patient, "Overview");
    await patient.getByRole("button", { name: "Complete profile" }).click();
    await waitHeading(patient, "Medical profile");
    await patient.getByLabel("Date of birth").fill("2000-01-01");
    await patient.getByLabel("Allergies").fill("None");
    await patient.getByLabel("I consent to treatment by the clinic.").check();
    await patient
      .getByLabel("I consent to the clinic storing my information")
      .check();
    await patient.getByRole("button", { name: "Save profile" }).click();
    await patient.getByText("Profile saved", { exact: true }).waitFor();
    assert.equal(
      await patient.getByLabel("Date of birth").inputValue(),
      "2000-01-01",
    );
    await patient.getByRole("button", { name: "Save profile" }).click();
    await patient.getByText("Profile saved", { exact: true }).waitFor();
    assert.equal(
      await patient.getByLabel("Date of birth").inputValue(),
      "2000-01-01",
    );

    const admin = await makePage();
    await signIn(admin, adminEmail, adminPassword);
    await clickNav(admin, "Doctors");
    await waitHeading(admin, "Doctors");
    await admin
      .getByRole("button", { name: "Add doctor", exact: true })
      .click();
    await admin.getByLabel("Doctor name").fill("Browser Doctor");
    await admin.getByLabel("Specialization").fill("Family Medicine");
    await admin
      .locator("dialog")
      .getByRole("button", { name: "Add doctor", exact: true })
      .click();
    const card = admin.locator("article").filter({ hasText: "Browser Doctor" });
    await card.waitFor();
    await card.getByRole("button", { name: "Create login" }).click();
    await admin
      .getByLabel("Email", { exact: true })
      .fill("browser.doctor@example.test");
    await admin.getByLabel("Temporary password").fill(patientPassword);
    await admin
      .locator("dialog")
      .getByRole("button", { name: "Create login" })
      .click();
    await card.getByText("Login created").waitFor();
    await card.getByRole("button", { name: "Hours", exact: true }).click();
    const allDays = admin.locator("dialog input[type=checkbox]");
    for (const check of await allDays.all()) await check.check();
    await admin.getByRole("button", { name: "Save working hours" }).click();
    await admin.getByText("Changes saved", { exact: true }).waitFor();

    await clickNav(patient, "Book appointment");
    await waitHeading(patient, "Book appointment");
    await patient.getByLabel("Search doctors").fill("Browser Doctor");
    await patient.getByRole("button", { name: /Dr\. Browser Doctor/ }).click();
    const bookingDate = patient.locator("#booking-date");
    const clinicToday = DateTime.now().setZone(testTimezone);
    const lastDate = clinicToday.plus({ days: 90 }).toISODate();
    assert.equal(await bookingDate.getAttribute("max"), lastDate);
    await bookingDate.fill(clinicToday.plus({ days: 91 }).toISODate());
    await patient
      .getByText("Choose a date within the next 90 days", { exact: true })
      .waitFor();
    assert.equal(await bookingDate.inputValue(), clinicToday.toISODate());
    await bookingDate.fill(clinicToday.plus({ days: 1 }).toISODate());
    await patient.locator('[data-action="select-slot"]').first().click();
    await patient.getByLabel("Reason for visit").fill("Routine checkup");
    await patient
      .getByLabel("Additional information (optional)")
      .fill("Test only");
    await patient.screenshot({
      path: "test-results/booking.png",
      fullPage: true,
    });
    await patient.getByRole("button", { name: "Request appointment" }).click();
    await waitHeading(patient, "Appointments");
    await patient
      .getByRole("table")
      .getByText("Pending", { exact: true })
      .waitFor();

    await clickNav(admin, "Appointments");
    await waitHeading(admin, "Appointments");
    await admin.getByRole("button", { name: "View details" }).first().click();
    await admin.getByRole("button", { name: "Confirm", exact: true }).click();
    await admin
      .locator("dialog")
      .getByText("Confirmed", { exact: true })
      .waitFor();
    await admin.getByRole("button", { name: "No show", exact: true }).click();
    const modalError = admin.locator("dialog [role=alert]");
    await modalError.waitFor();
    assert.match(await modalError.textContent(), /not started yet/);
    await admin.getByRole("button", { name: "Close dialog" }).click();
    // Patient browser receives the authenticated Socket.IO invalidation.
    await patient
      .getByRole("table")
      .getByText("Confirmed", { exact: true })
      .waitFor({ timeout: 10000 });
    await admin.screenshot({ path: "test-results/admin.png", fullPage: true });
    await patient.getByRole("button", { name: "View details" }).first().click();
    await patient
      .getByRole("button", { name: "Reschedule", exact: true })
      .click();
    const rescheduleDate = patient.locator("#reschedule-date");
    assert.equal(await rescheduleDate.getAttribute("max"), lastDate);
    await rescheduleDate.fill(clinicToday.plus({ days: 91 }).toISODate());
    await patient.locator("dialog [role=alert]").waitFor();
    assert.equal(await rescheduleDate.inputValue(), clinicToday.toISODate());
    await rescheduleDate.fill(clinicToday.plus({ days: 2 }).toISODate());
    await patient.locator("#reschedule-date").waitFor();
    await patient.getByRole("button", { name: "Close dialog" }).click();

    await clickNav(patient, "Documents");
    await waitHeading(patient, "Documents");
    await patient.locator("input[type=file]").setInputFiles({
      name: "रिपोर्ट-é.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\nDemo"),
    });
    await patient.getByRole("button", { name: "Upload", exact: true }).click();
    await patient.getByText("रिपोर्ट-é.pdf", { exact: true }).waitFor();
    const download = patient.waitForEvent("download");
    await patient.getByRole("link", { name: "Download", exact: true }).click();
    assert.equal((await download).suggestedFilename(), "रिपोर्ट-é.pdf");
    await patient.getByRole("button", { name: "Remove", exact: true }).click();
    await patient
      .getByRole("button", { name: "Remove document", exact: true })
      .click();
    await patient.getByText("No documents uploaded.").waitFor();
    await clickNav(patient, "Notifications");
    await waitHeading(patient, "Notifications");
    await patient.getByRole("button", { name: "Mark all as read" }).click();
    await patient
      .getByRole("button", { name: "Mark read", exact: true })
      .first()
      .waitFor({ state: "detached" });

    const doctor = await makePage();
    await signIn(doctor, "browser.doctor@example.test", patientPassword);
    await clickNav(doctor, "My appointments");
    await waitHeading(doctor, "Appointments");
    await doctor.getByRole("button", { name: "View details" }).first().click();
    await doctor.getByRole("button", { name: "Patient profile" }).click();
    await doctor
      .locator("dialog")
      .getByText("Browser Patient", { exact: true })
      .waitFor();
    await doctor.getByRole("button", { name: "Close dialog" }).click();
    await clickNav(doctor, "Working hours");
    await waitHeading(doctor, "Working hours");
    await doctor.getByRole("button", { name: "Save working hours" }).click();
    await doctor.getByText("Changes saved", { exact: true }).waitFor();
    await doctor.screenshot({
      path: "test-results/doctor.png",
      fullPage: true,
    });

    await clickNav(admin, "Patients");
    await waitHeading(admin, "Patients");
    await admin.getByRole("button", { name: "View profile" }).first().click();
    await admin
      .locator("dialog")
      .getByText("Browser Patient", { exact: true })
      .waitFor();
    await admin.getByRole("button", { name: "Close dialog" }).click();
    await clickNav(admin, "Activity log");
    await waitHeading(admin, "Activity log");
    await admin.getByText("auth login", { exact: true }).first().waitFor();

    // Test stored untrusted values are rendered as text, not markup.
    const client = new Client(server.base);
    await client.call("/api/auth/signup", "POST", {
      name: "<b>Plain Text</b>",
      email: "markup@example.test",
      phone: "9876543210",
      password: patientPassword,
    });
    await clickNav(admin, "Patients");
    await admin.getByText("<b>Plain Text</b>", { exact: true }).waitFor();
    assert.equal(await admin.locator("td b").count(), 0);

    await patient.setViewportSize({ width: 390, height: 844 });
    await clickNav(patient, "Overview");
    await waitHeading(patient, "Overview");
    assert.equal(
      await patient.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    await patient.screenshot({
      path: "test-results/mobile.png",
      fullPage: true,
    });
    await clickNav(patient, "Account settings");
    await patient.getByLabel("Current password").fill(patientPassword);
    await patient
      .getByLabel("New password")
      .fill("Browser-changed-password-123!");
    await patient.getByRole("button", { name: "Update password" }).click();
    await patient.getByText("Password updated", { exact: true }).waitFor();
    await patient
      .getByRole("button", { name: "Sign out", exact: true })
      .filter({ visible: true })
      .click();
    await waitHeading(patient, "Welcome back");
    await signIn(
      patient,
      "browser.patient@example.test",
      "Browser-changed-password-123!",
    );
    await clickNav(doctor, "Notifications");
    await doctor
      .getByText("A new appointment request needs review.", { exact: true })
      .waitFor();
    await clickNav(admin, "Notifications");
    await admin
      .getByText("A new appointment request needs review.", { exact: true })
      .waitFor();
    await clickNav(admin, "Doctors");
    await card.getByRole("button", { name: "Manage login" }).click();
    await admin.getByLabel("Allow doctor to sign in").uncheck();
    await admin.getByRole("button", { name: "Save login settings" }).click();
    await card.getByText("Login disabled", { exact: true }).waitFor();
    await waitHeading(doctor, "Welcome back");
    await card.getByRole("button", { name: "Manage login" }).click();
    await admin.getByLabel("Allow doctor to sign in").check();
    await admin
      .getByLabel("New password (optional)")
      .fill("Browser-reset-password-123!");
    await admin.getByRole("button", { name: "Save login settings" }).click();
    await card.getByText("Login enabled", { exact: true }).waitFor();
    await signIn(
      doctor,
      "browser.doctor@example.test",
      "Browser-reset-password-123!",
    );
    assert.deepEqual(errors, []);
    console.log(
      "Browser assertions passed for patient, doctor, admin and mobile views.",
    );
  },
);
