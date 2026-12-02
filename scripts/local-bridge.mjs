/**
 * Local bridge for Ben's outreach.db.
 *
 * Tables: outreach_contacts and outreach_events. See scripts/schema.sql.
 * The browser remains the rule engine. This process still refuses to clear an
 * opt-out, lower attempts, or drop an opted-out row. PUT requires --write.
 *
 *   node scripts/local-bridge.mjs --db /path/to/outreach.db --init
 *   node scripts/local-bridge.mjs --db /path/to/outreach.db --port 8787
 *   node scripts/local-bridge.mjs --db /path/to/outreach.db --write
 */
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isAssignmentToken, loadCalendarAppointments } from "./ics.mjs";

const SCHEMA_URL = new URL("./schema.sql", import.meta.url);
const CONTACT_COLUMNS = [
  "email",
  "business_name",
  "contact_name",
  "city",
  "trade",
  "website",
  "batch",
  "status",
  "attempts",
  "last_attempt_date",
  "sales_tone_stage",
  "replies",
  "last_reply_date",
  "reply_summary",
  "opt_out_requested",
  "opt_out_date",
  "skip_reason",
  "notes",
  "updated_at",
];
const EVENT_COLUMNS = [
  "email",
  "event_type",
  "event_date",
  "subject",
  "tone_stage",
  "from_account",
  "details",
  "created_at",
];
const STATUSES = new Set(["contacted", "skipped", "replied", "opted_out", "client", "pending_draft"]);
const EVENT_TYPES = new Set(["attempt", "skip", "reply", "opt_out", "note", "pending_draft"]);

export function openDesk(dbPath, { init = false } = {}) {
  if (!dbPath) throw new Error("Pass --db with the path to outreach.db.");
  if (!existsSync(dbPath) && !init) {
    throw new Error("Database file does not exist. Pass --init to create the tables in scripts/schema.sql.");
  }
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON");
  if (init) db.exec(readFileSync(SCHEMA_URL, "utf8"));
  if (!tableExists(db, "outreach_contacts")) {
    db.close();
    throw new Error("No outreach_contacts table. Pass --init to create scripts/schema.sql. Existing tables are not altered.");
  }
  const missing = missingColumns(db, "outreach_contacts", CONTACT_COLUMNS);
  if (missing.length > 0) {
    db.close();
    throw new Error(`outreach_contacts is missing columns: ${missing.join(", ")}. See scripts/schema.sql.`);
  }
  if (tableExists(db, "outreach_events")) {
    const missingEvents = missingColumns(db, "outreach_events", ["id", ...EVENT_COLUMNS]);
    if (missingEvents.length > 0) {
      db.close();
      throw new Error(`outreach_events is missing columns: ${missingEvents.join(", ")}. See scripts/schema.sql.`);
    }
  }
  return db;
}

export function readSnapshot(db) {
  const warnings = [];
  const events = readEvents(db, warnings);
  const leads = db
    .prepare("select * from outreach_contacts order by business_name")
    .all()
    .map((row) => leadFromRow(row, events.get(row.email) ?? []));
  return { leads, bots: [], warnings };
}

export function writeSnapshot(db, body, { writable = false } = {}) {
  if (!writable) {
    return { ok: false, status: 403, error: "Bridge is read-only. Start it with --write to save changes." };
  }
  if (!body || typeof body !== "object" || !Array.isArray(body.leads)) {
    return { ok: false, status: 400, error: "Body must be { leads, bots }." };
  }
  const seen = new Set();
  for (let index = 0; index < body.leads.length; index += 1) {
    const problem = validateLead(body.leads[index], index);
    if (problem) return { ok: false, status: 400, error: problem };
    const email = body.leads[index].email.trim();
    if (seen.has(email)) return { ok: false, status: 400, error: `Duplicate email ${email}.` };
    seen.add(email);
  }

  const previous = readSnapshot(db).leads;
  const guarded = enforcePermanence(previous, body.leads);
  const warnings = [...guarded.warnings];
  if (Array.isArray(body.bots) && body.bots.length > 0) {
    warnings.push("Bots stay in the browser. outreach.db does not store the fleet.");
  }

  db.exec("BEGIN");
  try {
    const keep = new Set(guarded.leads.map((lead) => lead.email));
    if (tableExists(db, "outreach_events")) {
      for (const row of db.prepare("select email, opt_out_requested, status from outreach_contacts").all()) {
        if (!keep.has(row.email) && !isOptedOut(row)) {
          db.prepare("delete from outreach_events where email = ?").run(row.email);
        }
      }
    }
    for (const row of db.prepare("select email, opt_out_requested, status from outreach_contacts").all()) {
      if (!keep.has(row.email) && !isOptedOut(row)) {
        db.prepare("delete from outreach_contacts where email = ?").run(row.email);
      }
    }
    const incoming = new Set(body.leads.map((lead) => lead.email.trim()));
    for (const lead of guarded.leads) {
      upsertContact(db, lead);
      if (incoming.has(lead.email) && tableExists(db, "outreach_events")) replaceEvents(db, lead);
    }
    if (!tableExists(db, "outreach_events")) warnings.push("No outreach_events table. The timeline was not saved.");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  const snapshot = readSnapshot(db);
  return { ok: true, status: 200, leads: snapshot.leads, bots: snapshot.bots, warnings: [...warnings, ...snapshot.warnings] };
}

export function startBridge({
  dbPath,
  host = "127.0.0.1",
  port = 8787,
  writable = false,
  init = false,
  calendarUrl = "",
  fetchImpl = globalThis.fetch,
  assignmentPath,
}) {
  const db = openDesk(dbPath, { init });
  const assignmentsFile = assignmentPath ?? `${dbPath}.assignments.json`;
  const server = createServer((req, res) => {
    handle(req, res, { db, writable, calendarUrl, fetchImpl, assignmentsFile }).catch((error) => {
      const message = error instanceof Error ? safeError(error.message) : "Bridge failed.";
      send(res, req, 500, { error: message });
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolve({
        port: typeof address === "object" && address ? address.port : port,
        close() {
          return new Promise((done, fail) => {
            server.close((error) => {
              db.close();
              if (error) fail(error);
              else done();
            });
          });
        },
      });
    });
  });
}

function handle(req, res, ctx) {
  const { db, writable } = ctx;
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (req.method === "OPTIONS") {
    send(res, req, 204, {});
    return Promise.resolve();
  }
  if (url.pathname === "/api/health" && req.method === "GET") {
    send(res, req, 200, { ok: true, writable });
    return Promise.resolve();
  }
  if (url.pathname === "/api/snapshot" && req.method === "GET") {
    send(res, req, 200, readSnapshot(db));
    return Promise.resolve();
  }
  if (url.pathname === "/api/outreach" && req.method === "GET") {
    const snapshot = readSnapshot(db);
    send(res, req, 200, { leads: snapshot.leads, warnings: snapshot.warnings });
    return Promise.resolve();
  }
  if (url.pathname === "/api/receivables" && req.method === "GET") {
    const month = url.searchParams.get("month") || deskToday().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      send(res, req, 400, { error: "Month must be YYYY-MM." });
      return Promise.resolve();
    }
    send(res, req, 200, { month, ...receivablesFromLeads(readSnapshot(db).leads, month) });
    return Promise.resolve();
  }
  if (url.pathname === "/api/bots" && req.method === "GET") {
    send(res, req, 200, { bots: [], warnings: ["Bots stay in the browser. outreach.db does not store the fleet."] });
    return Promise.resolve();
  }
  if (url.pathname === "/api/bots/dispatch" && req.method === "PUT") {
    return readBody(req).then((raw) => {
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        send(res, req, 400, { error: "Body is not JSON." });
        return;
      }
      if (!payload || typeof payload !== "object" || "webhookUrl" in payload || "url" in payload) {
        send(res, req, 400, { error: "Webhook URLs are not accepted from the browser." });
        return;
      }
      send(res, req, 200, { ok: false, message: "Webhook dispatch is not configured on this bridge." });
    });
  }
  if (url.pathname === "/api/appointments" && req.method === "GET") {
    return loadCalendarAppointments({
      feedUrl: ctx.calendarUrl,
      today: deskToday(),
      assignments: readAssignments(ctx.assignmentsFile),
      fetchImpl: ctx.fetchImpl,
    }).then((loaded) => {
      send(res, req, 200, { appointments: loaded.appointments, warnings: loaded.warnings });
    });
  }
  if (url.pathname === "/api/appointments/assignment" && req.method === "PUT") {
    if (!writable) {
      send(res, req, 403, { error: "Bridge is read-only. Start it with --write to save changes." });
      return Promise.resolve();
    }
    return readBody(req).then((raw) => {
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        send(res, req, 400, { error: "Body is not JSON." });
        return;
      }
      const saved = writeAssignment(ctx.assignmentsFile, payload);
      if (!saved.ok) {
        send(res, req, 400, { error: saved.error });
        return;
      }
      send(res, req, 200, { ok: true });
    });
  }
  if (url.pathname === "/api/snapshot" && req.method === "PUT") {
    return readBody(req).then((raw) => {
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        send(res, req, 400, { error: "Body is not JSON." });
        return;
      }
      const result = writeSnapshot(db, payload, { writable });
      if (!result.ok) {
        send(res, req, result.status, { error: result.error });
        return;
      }
      send(res, req, 200, { warnings: result.warnings, leads: result.leads, bots: result.bots });
    });
  }
  send(res, req, 404, { error: "Not found." });
  return Promise.resolve();
}

function receivablesFromLeads(leads, month) {
  const totals = { collected: 0, pending: 0, overdue: 0 };
  for (const lead of leads) {
    if (lead.setupStanding === "pending" || lead.setupStanding === "overdue") totals[lead.setupStanding] += 500;
    else if (typeof lead.paidSetupDay === "string" && lead.paidSetupDay.slice(0, 7) === month) totals.collected += 500;
    if (lead.stage === "Ongoing Care" && !lead.optedOut) {
      const standing = lead.arStanding === "pending" || lead.arStanding === "overdue" ? lead.arStanding : "collected";
      totals[standing] += 300;
    }
  }
  return totals;
}

function readAssignments(file) {
  if (!file || !existsSync(file)) return {};
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
      if (isAssignmentToken(key) && isAssignmentToken(value)) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function writeAssignment(file, payload) {
  if (!payload || typeof payload !== "object" || !isAssignmentToken(payload.id)) {
    return { ok: false, error: "Assignment needs an appointment id." };
  }
  if (payload.botId !== null && !isAssignmentToken(payload.botId)) {
    return { ok: false, error: "Bot id is not usable." };
  }
  const current = readAssignments(file);
  if (payload.botId === null) delete current[payload.id];
  else current[payload.id] = payload.botId;
  writeFileSync(file, JSON.stringify(current));
  return { ok: true };
}

function deskToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function safeError(message) {
  if (/https?:\/\//i.test(message) || message.includes("CALENDAR_ICS_URL")) return "Bridge failed.";
  return message;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1_500_000) {
        reject(new Error("Request body is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res, req, status, body) {
  const origin = allowedOrigin(req.headers.origin);
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-methods": "GET, PUT, OPTIONS",
    "access-control-allow-headers": "content-type",
    vary: "origin",
  };
  if (origin) headers["access-control-allow-origin"] = origin;
  if (status === 204) {
    res.writeHead(status, headers);
    res.end();
    return;
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

function allowedOrigin(origin) {
  if (typeof origin !== "string" || !origin) return "";
  try {
    const url = new URL(origin);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return origin;
  } catch {
    return "";
  }
  return "";
}

function enforcePermanence(previous, incoming) {
  const warnings = [];
  const priorByEmail = new Map(previous.map((lead) => [lead.email, lead]));
  const seen = new Set();
  const leads = incoming.map((lead) => {
    const email = lead.email.trim();
    seen.add(email);
    const prior = priorByEmail.get(email);
    const next = { ...lead, email };
    if (!prior) return next;
    if (prior.attemptCount > next.attemptCount) {
      next.attemptCount = prior.attemptCount;
      warnings.push(`${next.businessName}: attempt count stayed at ${prior.attemptCount}.`);
    }
    if (prior.optedOut) {
      next.optedOut = true;
      next.stage = "Opted Out";
      next.nextDueDay = null;
      next.optedOutAt = prior.optedOutAt ?? next.optedOutAt ?? null;
      if (!lead.optedOut) warnings.push(`${next.businessName}: opt-out stayed locked.`);
    }
    return next;
  });
  for (const prior of previous) {
    if (prior.optedOut && !seen.has(prior.email)) {
      leads.push(prior);
      warnings.push(`${prior.businessName}: opted-out row was kept.`);
    }
  }
  return { leads, warnings };
}

function validateLead(lead, index) {
  if (!lead || typeof lead !== "object") return `Lead ${index + 1} is not an object.`;
  if (typeof lead.email !== "string" || !lead.email.trim()) return `Lead ${index + 1} is missing an email.`;
  if (typeof lead.businessName !== "string" || !lead.businessName.trim()) return `${lead.email} is missing a business name.`;
  if (!Number.isInteger(lead.attemptCount) || lead.attemptCount < 0) {
    return `${lead.businessName} has an attempt count below 0.`;
  }
  if (typeof lead.optedOut !== "boolean") return `${lead.businessName} is missing optedOut.`;
  if (typeof lead.stage !== "string") return `${lead.businessName} is missing a stage.`;
  return "";
}

function isOptedOut(row) {
  return Boolean(row.opt_out_requested) || row.status === "opted_out";
}

function leadFromRow(row, events) {
  const stage = stageFromRow(row, events);
  const notes = stripMarker(row.notes ?? "");
  const attemptCount = row.attempts ?? 0;
  const firstTouch = firstTouchDay(row, events, stage);
  const outreach = ["New Lead", "Stage 1 Intro", "Stage 2 Follow Up", "Stage 3 Final Note"].includes(stage);
  const nextDue =
    stage === "Opted Out" || !outreach || attemptCount >= 3 || !firstTouch ? null : nextDueDay(firstTouch, attemptCount);
  return {
    id: row.email,
    businessName: row.business_name,
    contactName: row.contact_name ?? "",
    email: row.email,
    phone: "",
    trade: row.trade ?? "",
    city: row.city ?? "",
    website: row.website ?? "",
    stage,
    attemptCount,
    firstTouchDay: firstTouch,
    lastTouchAt: instant(row.last_attempt_date),
    nextDueDay: nextDue,
    optedOut: stage === "Opted Out",
    optedOutAt: instant(row.opt_out_date),
    repliedAt: instant(row.last_reply_date),
    sampleSentAt: stage === "Sample Sent" ? instant(row.updated_at) : null,
    paidSetupDay: eventDay(events, ["setup marked paid", "paid setup"]),
    tuningStartDay: eventDay(events, ["30-day tuning", "30 day tuning"]),
    careStartDay: eventDay(events, ["ongoing care"]),
    skippedReason: row.skip_reason ?? "",
    assignedBotId: null,
    ownerHourlyRate: 95,
    source: row.batch ?? "",
    notes,
    activity: events.length > 0 ? events.map(activityFromEvent) : [],
  };
}

function stageFromRow(row, events) {
  if (isOptedOut(row)) return "Opted Out";
  if (row.status === "skipped") return "Skipped";
  if (row.status === "pending_draft") return "New Lead";
  const blob = [row.notes ?? "", row.reply_summary ?? "", ...events.map((event) => `${event.subject}\n${event.details}`)]
    .join("\n")
    .toLowerCase();
  if (row.status === "contacted") {
    const tone = row.sales_tone_stage ?? 0;
    const attempts = row.attempts ?? 0;
    if (tone === 2 || (tone === 0 && attempts === 2)) return "Stage 2 Follow Up";
    if (tone >= 3 || (tone === 0 && attempts >= 3)) return "Stage 3 Final Note";
    return "Stage 1 Intro";
  }
  if (row.status === "replied") return blob.includes("sample sent") ? "Sample Sent" : "Replied";
  if (blob.includes("ongoing care")) return "Ongoing Care";
  if (blob.includes("30-day tuning") || blob.includes("30 day tuning")) return "30-Day Tuning";
  if (blob.includes("setup marked paid") || blob.includes("paid setup")) return "Paid Setup";
  return "30-Day Tuning";
}

function stripMarker(notes) {
  return notes
    .split("\n")
    .filter((line) => !line.startsWith("[desk] "))
    .join("\n")
    .trim();
}

function markerFor(stage) {
  if (stage === "Ongoing Care") return "[desk] Ongoing Care";
  if (stage === "Paid Setup") return "[desk] Paid Setup";
  if (stage === "Sample Sent") return "[desk] Sample Sent";
  if (stage === "30-Day Tuning") return "[desk] 30-Day Tuning";
  return "";
}

function statusFor(lead) {
  if (lead.optedOut || lead.stage === "Opted Out") return "opted_out";
  if (lead.stage === "Skipped") return "skipped";
  if (lead.stage === "New Lead") return "pending_draft";
  if (lead.stage === "Replied" || lead.stage === "Sample Sent") return "replied";
  if (lead.stage === "Stage 1 Intro" || lead.stage === "Stage 2 Follow Up" || lead.stage === "Stage 3 Final Note") {
    return "contacted";
  }
  return "client";
}

function toneFor(stage) {
  if (stage === "Stage 1 Intro") return 1;
  if (stage === "Stage 2 Follow Up") return 2;
  if (stage === "Stage 3 Final Note") return 3;
  return 0;
}

function notesFor(lead) {
  const clean = stripMarker(lead.notes ?? "");
  const marker = markerFor(lead.stage);
  if (!marker) return clean;
  return clean ? `${clean}\n${marker}` : marker;
}

function upsertContact(db, lead) {
  const row = {
    email: lead.email,
    business_name: lead.businessName,
    contact_name: lead.contactName ?? "",
    city: lead.city ?? "",
    trade: lead.trade ?? "",
    website: lead.website ?? "",
    batch: lead.source ?? "",
    status: statusFor(lead),
    attempts: lead.attemptCount,
    last_attempt_date: lead.attemptCount > 0 ? dayOf(lead.lastTouchAt) ?? lead.firstTouchDay ?? null : null,
    sales_tone_stage: toneFor(lead.stage),
    replies: Array.isArray(lead.activity) ? lead.activity.filter((item) => item.kind === "reply").length : 0,
    last_reply_date: dayOf(lead.repliedAt),
    reply_summary: replyDetail(lead),
    opt_out_requested: lead.optedOut || lead.stage === "Opted Out" ? 1 : 0,
    opt_out_date: lead.optedOutAt ?? null,
    skip_reason: lead.skippedReason ?? "",
    notes: notesFor(lead),
    updated_at: lead.lastTouchAt ?? new Date().toISOString(),
  };
  if (!STATUSES.has(row.status)) throw new Error(`Cannot store status ${row.status}.`);
  const updates = CONTACT_COLUMNS.filter((column) => column !== "email")
    .map((column) => `${column} = excluded.${column}`)
    .join(", ");
  const sql = `insert into outreach_contacts (${CONTACT_COLUMNS.join(", ")}) values (${CONTACT_COLUMNS.map(() => "?").join(", ")}) on conflict(email) do update set ${updates}`;
  db.prepare(sql).run(...CONTACT_COLUMNS.map((column) => (row[column] === undefined ? null : row[column])));
}

function replaceEvents(db, lead) {
  db.prepare("delete from outreach_events where email = ?").run(lead.email);
  const insert = db.prepare(
    `insert into outreach_events (${EVENT_COLUMNS.join(", ")}) values (${EVENT_COLUMNS.map(() => "?").join(", ")})`,
  );
  const tone = toneFor(lead.stage);
  for (const item of lead.activity ?? []) {
    const eventType = eventTypeFor(item, lead.stage);
    if (!EVENT_TYPES.has(eventType)) continue;
    const created = item.at || new Date().toISOString();
    insert.run(lead.email, eventType, dayOf(created) ?? created.slice(0, 10), item.summary ?? "", tone, "", item.detail ?? "", created);
  }
}

function eventTypeFor(item, stage) {
  if (item.kind === "attempt") return "attempt";
  if (item.kind === "reply") return "reply";
  if (item.kind === "opt_out") return "opt_out";
  if (item.kind === "stage" && (stage === "Skipped" || String(item.summary ?? "").toLowerCase().includes("skip"))) return "skip";
  if (item.kind === "system" && stage === "New Lead") return "pending_draft";
  return "note";
}

function replyDetail(lead) {
  const replies = (lead.activity ?? []).filter((item) => item.kind === "reply");
  return replies.at(-1)?.detail ?? "";
}

function readEvents(db, warnings) {
  const map = new Map();
  if (!tableExists(db, "outreach_events")) {
    warnings.push("No outreach_events table. Timelines are empty.");
    return map;
  }
  for (const row of db.prepare("select * from outreach_events order by event_date, id").all()) {
    const list = map.get(row.email) ?? [];
    list.push(row);
    map.set(row.email, list);
  }
  return map;
}

function activityFromEvent(row) {
  const kind =
    row.event_type === "attempt"
      ? "attempt"
      : row.event_type === "reply"
        ? "reply"
        : row.event_type === "opt_out"
          ? "opt_out"
          : row.event_type === "skip"
            ? "stage"
            : row.event_type === "pending_draft"
              ? "system"
              : "note";
  return {
    id: `evt_${row.id}`,
    at: instant(row.created_at) ?? instant(row.event_date) ?? new Date(0).toISOString(),
    kind,
    summary: row.subject || "Note added.",
    detail: row.details ?? "",
  };
}

function eventDay(events, needles) {
  for (const event of events) {
    const blob = `${event.subject ?? ""}\n${event.details ?? ""}`.toLowerCase();
    if (needles.some((needle) => blob.includes(needle))) return dayOf(event.event_date) ?? dayOf(event.created_at);
  }
  return null;
}

function firstTouchDay(row, events, stage) {
  const attempts = events.filter((event) => event.event_type === "attempt");
  if (attempts[0]) return dayOf(attempts[0].event_date) ?? dayOf(attempts[0].created_at);
  const last = dayOf(row.last_attempt_date);
  if (!last || !row.attempts) return null;
  if (stage === "Stage 3 Final Note" || row.sales_tone_stage >= 3 || row.attempts >= 3) return addDays(last, -12);
  if (stage === "Stage 2 Follow Up" || row.sales_tone_stage === 2 || row.attempts === 2) return addDays(last, -5);
  return last;
}

function nextDueDay(firstTouch, attempts) {
  if (attempts <= 0) return firstTouch;
  if (attempts === 1) return addDays(firstTouch, 5);
  if (attempts === 2) return addDays(firstTouch, 12);
  return null;
}

function dayOf(value) {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(parsed));
}

function instant(value) {
  if (!value || typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed}T20:00:00.000Z`;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function addDays(day, amount) {
  const utc = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + amount));
  return utc.toISOString().slice(0, 10);
}

function tableExists(db, name) {
  return Boolean(db.prepare("select name from sqlite_master where type = 'table' and name = ?").get(name));
}

function missingColumns(db, table, required) {
  const found = new Set(db.prepare(`pragma table_info(${table})`).all().map((row) => row.name));
  return required.filter((name) => !found.has(name));
}

function parseArgs(argv) {
  const out = { db: "", port: 8787, host: "127.0.0.1", writable: false, init: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help") out.help = true;
    else if (arg === "--write") out.writable = true;
    else if (arg === "--init") out.init = true;
    else if (arg === "--db") out.db = argv[i + 1] ?? "";
    else if (arg === "--port") out.port = Number(argv[i + 1]);
    else if (arg === "--host") out.host = argv[i + 1] ?? out.host;
    if (arg === "--db" || arg === "--port" || arg === "--host") i += 1;
  }
  return out;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.db) args.db = process.env.OUTREACH_DB_PATH ?? "";
  if (!process.argv.includes("--port") && process.env.BRIDGE_PORT) {
    const port = Number(process.env.BRIDGE_PORT);
    if (Number.isInteger(port) && port > 0) args.port = port;
  }
  if (args.help || !args.db) {
    console.log("Usage: node scripts/local-bridge.mjs --db /path/to/outreach.db [--init] [--write] [--port 8787]");
    console.log("Env: OUTREACH_DB_PATH, BRIDGE_PORT, CALENDAR_ICS_URL. The calendar URL stays on this process.");
    process.exit(args.help ? 0 : 1);
  }
  startBridge({ ...args, dbPath: args.db, calendarUrl: process.env.CALENDAR_ICS_URL ?? "" })
    .then((bridge) => {
      console.log(
        `Dispatch Desk bridge on http://${args.host}:${bridge.port} (${args.writable ? "read-write" : "read-only"})`,
      );
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
