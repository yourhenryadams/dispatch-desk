import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { openDesk, readSnapshot, startBridge, writeSnapshot } from "./local-bridge.mjs";

const dir = mkdtempSync(join(tmpdir(), "ctd-bridge-"));
const dbPath = join(dir, "outreach.db");

function lead(overrides = {}) {
  return {
    id: "lead_shop",
    businessName: "Northbank Plumbing",
    contactName: "Ellen Voss",
    email: "ellen@northbank.example",
    phone: "(360) 555-0114",
    trade: "Plumbing",
    city: "Washougal",
    website: "https://northbank.example",
    stage: "Stage 1 Intro",
    attemptCount: 2,
    firstTouchDay: "2026-11-27",
    lastTouchAt: null,
    nextDueDay: "2026-12-02",
    optedOut: false,
    optedOutAt: null,
    repliedAt: null,
    sampleSentAt: null,
    paidSetupDay: null,
    tuningStartDay: null,
    careStartDay: null,
    skippedReason: "",
    assignedBotId: null,
    ownerHourlyRate: 95,
    source: "Referral",
    notes: "",
    activity: [
      {
        id: "act_1",
        at: "2026-11-27T20:00:00.000Z",
        kind: "attempt",
        summary: "Intro sent. Attempt 1 of 3.",
        detail: "",
      },
    ],
    ...overrides,
  };
}

describe("local bridge", () => {
  /** @type {import("node:sqlite").DatabaseSync} */
  let db;

  before(() => {
    db = openDesk(dbPath, { init: true });
  });

  after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses a lower attempt count and a cleared opt-out", () => {
    const created = writeSnapshot(db, { leads: [lead()], bots: [] }, { writable: true });
    assert.equal(created.ok, true);
    const stored = readSnapshot(db).leads.find((item) => item.email === "ellen@northbank.example");
    assert.equal(stored.attemptCount, 2);
    assert.equal(stored.id, "ellen@northbank.example");
    assert.equal(stored.stage, "Stage 1 Intro");

    const lowered = writeSnapshot(
      db,
      { leads: [lead({ attemptCount: 1, stage: "Stage 1 Intro" })], bots: [] },
      { writable: true },
    );
    assert.equal(lowered.ok, true);
    assert.equal(lowered.leads[0].attemptCount, 2);
    assert.match(lowered.warnings.join(" "), /attempt count stayed at 2/);

    const locked = writeSnapshot(
      db,
      { leads: [lead({ optedOut: true, stage: "Opted Out", nextDueDay: null, attemptCount: 2 })], bots: [] },
      { writable: true },
    );
    assert.equal(locked.leads[0].optedOut, true);

    const unlocked = writeSnapshot(
      db,
      {
        leads: [
          lead({
            id: "other@shop.example",
            email: "other@shop.example",
            businessName: "Other Shop",
            attemptCount: 0,
            stage: "New Lead",
            activity: [],
          }),
        ],
        bots: [],
      },
      { writable: true },
    );
    const kept = unlocked.leads.find((item) => item.email === "ellen@northbank.example");
    assert.equal(kept.optedOut, true);
    assert.equal(kept.stage, "Opted Out");
    assert.match(unlocked.warnings.join(" "), /opted-out row was kept/);
  });

  it("maps contacted tone, client care, events, and an opt-out flag", () => {
    db.prepare(
      `insert into outreach_contacts (
        email, business_name, status, attempts, sales_tone_stage, opt_out_requested, notes, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("tone@shop.example", "Tone Shop", "contacted", 2, 2, 0, "", "2026-11-25T20:00:00.000Z");
    db.prepare(
      `insert into outreach_contacts (
        email, business_name, status, attempts, sales_tone_stage, opt_out_requested, notes, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("flag@shop.example", "Flag Shop", "contacted", 1, 1, 1, "", "2026-11-20T20:00:00.000Z");
    db.prepare(
      `insert into outreach_contacts (
        email, business_name, status, attempts, sales_tone_stage, opt_out_requested, notes, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("care@shop.example", "Care Shop", "client", 1, 0, 0, "Ready for care", "2026-11-01T20:00:00.000Z");
    db.prepare(
      `insert into outreach_events (email, event_type, event_date, subject, details, created_at)
       values (?, ?, ?, ?, ?, ?)`,
    ).run("care@shop.example", "note", "2026-11-01", "Ongoing Care started at $300 a month.", "", "2026-11-01T20:00:00.000Z");
    const snap = readSnapshot(db);
    assert.equal(snap.leads.find((item) => item.email === "tone@shop.example").stage, "Stage 2 Follow Up");
    assert.equal(snap.leads.find((item) => item.email === "flag@shop.example").stage, "Opted Out");
    const care = snap.leads.find((item) => item.email === "care@shop.example");
    assert.equal(care.stage, "Ongoing Care");
    assert.equal(care.activity[0].summary, "Ongoing Care started at $300 a month.");
    assert.equal(care.notes, "Ready for care");
  });

  it("rejects writes when the bridge is read-only", () => {
    const refused = writeSnapshot(db, { leads: [], bots: [] }, { writable: false });
    assert.equal(refused.ok, false);
    assert.equal(refused.status, 403);
  });
});

describe("local bridge http", () => {
  it("serves a snapshot on localhost and refuses a read-only save", async () => {
    const httpDir = mkdtempSync(join(tmpdir(), "ctd-bridge-http-"));
    const httpDb = join(httpDir, "outreach.db");
    const bridge = await startBridge({ dbPath: httpDb, port: 0, init: true, writable: false });
    try {
      const health = await fetch(`http://127.0.0.1:${bridge.port}/api/health`);
      assert.equal((await health.json()).writable, false);
      const saved = await fetch(`http://127.0.0.1:${bridge.port}/api/snapshot`, {
        method: "PUT",
        headers: { "content-type": "application/json", origin: "http://127.0.0.1:43123" },
        body: JSON.stringify({ leads: [lead({ id: "lead_http", businessName: "HTTP Shop" })], bots: [] }),
      });
      assert.equal(saved.status, 403);
      assert.equal(saved.headers.get("access-control-allow-origin"), "http://127.0.0.1:43123");
      const snapshot = await fetch(`http://127.0.0.1:${bridge.port}/api/snapshot`);
      const body = await snapshot.json();
      assert.deepEqual(body.leads, []);
      const appointments = await fetch(`http://127.0.0.1:${bridge.port}/api/appointments`);
      const calendar = await appointments.json();
      assert.deepEqual(calendar.appointments, []);
      assert.deepEqual(calendar.warnings, []);
    } finally {
      await bridge.close();
      rmSync(httpDir, { recursive: true, force: true });
    }
  });

  it("reads a calendar feed without echoing the feed URL", async () => {
    const httpDir = mkdtempSync(join(tmpdir(), "ctd-bridge-cal-"));
    const httpDb = join(httpDir, "outreach.db");
    const secret = "https://feeds.example/private/secret-token.ics";
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .format(new Date())
      .replaceAll("-", "");
    const ics = `BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:bridge-1\nSUMMARY:Video demo\nDTSTART;VALUE=DATE:${today}\nEND:VEVENT\nEND:VCALENDAR\n`;
    const bridge = await startBridge({
      dbPath: httpDb,
      port: 0,
      init: true,
      writable: true,
      calendarUrl: secret,
      fetchImpl: async () => new Response(ics, { status: 200 }),
    });
    try {
      const response = await fetch(`http://127.0.0.1:${bridge.port}/api/appointments`);
      const body = await response.json();
      const encoded = JSON.stringify(body);
      assert.equal(response.status, 200);
      assert.equal(body.appointments.length, 1);
      assert.equal(body.appointments[0].channel, "Video");
      assert.equal(body.appointments[0].purpose, "Demo");
      assert.equal(encoded.includes("secret-token"), false);
      assert.equal(encoded.includes("feeds.example"), false);
      const saved = await fetch(`http://127.0.0.1:${bridge.port}/api/appointments/assignment`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: body.appointments[0].id, botId: "agt_demo_cedar" }),
      });
      assert.equal(saved.status, 200);
      const again = await fetch(`http://127.0.0.1:${bridge.port}/api/appointments`);
      assert.equal((await again.json()).appointments[0].botId, "agt_demo_cedar");
    } finally {
      await bridge.close();
      rmSync(httpDir, { recursive: true, force: true });
    }
  });

  it("does not echo a rejected calendar URL", async () => {
    const httpDir = mkdtempSync(join(tmpdir(), "ctd-bridge-bad-"));
    const httpDb = join(httpDir, "outreach.db");
    const bridge = await startBridge({
      dbPath: httpDb,
      port: 0,
      init: true,
      calendarUrl: "http://feeds.example/private/secret-token.ics",
      fetchImpl: async () => {
        throw new Error("fetch should not run");
      },
    });
    try {
      const response = await fetch(`http://127.0.0.1:${bridge.port}/api/appointments`);
      const body = await response.json();
      const encoded = JSON.stringify(body);
      assert.deepEqual(body.appointments, []);
      assert.equal(body.warnings[0], "Calendar feed must use https.");
      assert.equal(encoded.includes("secret-token"), false);
      assert.equal(encoded.includes("feeds.example"), false);
      const dispatch = await fetch(`http://127.0.0.1:${bridge.port}/api/bots/dispatch`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ botId: "agt_demo_cedar", action: "ping", webhookUrl: "https://hooks.example/secret" }),
      });
      const refused = await dispatch.json();
      assert.equal(dispatch.status, 400);
      assert.equal(JSON.stringify(refused).includes("hooks.example"), false);
    } finally {
      await bridge.close();
      rmSync(httpDir, { recursive: true, force: true });
    }
  });
});
