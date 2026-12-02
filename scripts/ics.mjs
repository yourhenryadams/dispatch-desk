/**
 * Dependency-free iCalendar reader for the local bridge.
 * The feed URL never enters this module's return values.
 */
import { createHash } from "node:crypto";

export const DESK_TIME_ZONE = "America/Los_Angeles";
export const FEED_TIMEOUT_MS = 8_000;
export const FEED_MAX_BYTES = 512_000;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const IN_PERSON = /\b(in person|in-person|on site|onsite|shop visit)\b/i;
const VIDEO = /\b(video|zoom|google meet|meet\.google|teams|facetime)\b/i;
const TOKEN = /^[A-Za-z0-9_-]{1,80}$/;

export function unfoldIcs(text) {
  const lines = String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const out = [];
  for (const line of lines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

export function parseIcs(text) {
  if (!text || !String(text).trim()) return [];
  const lines = unfoldIcs(text);
  const events = [];
  let current = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (current?.start) events.push(current);
      current = null;
      continue;
    }
    if (!current) continue;
    const prop = parseProperty(line);
    if (!prop) continue;
    const name = prop.name.toUpperCase();
    if (name === "SUMMARY") current.summary = unescapeText(prop.value);
    else if (name === "DESCRIPTION") current.description = unescapeText(prop.value);
    else if (name === "LOCATION") current.location = unescapeText(prop.value);
    else if (name === "UID") current.uid = unescapeText(prop.value);
    else if (name === "DTSTART") current.start = parseWhen(prop);
    else if (name === "DTEND") current.end = parseWhen(prop);
  }
  return events;
}

/** Events whose start falls on `day`, or whose timed span covers that desk day. */
export function eventsOnDay(events, day, timeZone = DESK_TIME_ZONE) {
  return events.filter((event) => coversDay(event, day, timeZone));
}

export function toAppointments(events) {
  const appointments = [];
  for (const event of events) {
    const appointment = toAppointment(event);
    if (appointment) appointments.push(appointment);
  }
  return appointments;
}

export function inspectFeedUrl(raw) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    return { ok: false, warning: "Calendar feed URL is not usable." };
  }
  if (url.protocol !== "https:") return { ok: false, warning: "Calendar feed must use https." };
  if (url.username || url.password) return { ok: false, warning: "Calendar feed URL must not include credentials." };
  if (isBlockedHost(url.hostname)) return { ok: false, warning: "Calendar feed host is not allowed." };
  return { ok: true, url };
}

export async function loadCalendarAppointments({
  feedUrl,
  today,
  assignments = {},
  fetchImpl = globalThis.fetch,
  timeZone = DESK_TIME_ZONE,
}) {
  if (!feedUrl || !String(feedUrl).trim()) return { appointments: [], warnings: [] };
  const inspected = inspectFeedUrl(feedUrl);
  if (!inspected.ok) return { appointments: [], warnings: [inspected.warning] };
  try {
    const text = await fetchFeed(inspected.url, fetchImpl);
    const events = eventsOnDay(parseIcs(text), today, timeZone);
    const appointments = toAppointments(events).map((item) => ({
      ...item,
      botId: assignmentFor(assignments, item.id),
    }));
    return { appointments, warnings: [] };
  } catch {
    return { appointments: [], warnings: ["Calendar feed could not be read."] };
  }
}

export function isAssignmentToken(value) {
  return typeof value === "string" && TOKEN.test(value);
}

function toAppointment(event) {
  const blob = `${event.summary ?? ""}\n${event.description ?? ""}\n${event.location ?? ""}`;
  if (IN_PERSON.test(blob)) return null;
  const channel = VIDEO.test(blob) ? "Video" : "Phone";
  const summary = (event.summary ?? "").trim();
  let purpose = "Check-in";
  if (/\bdemo\b/i.test(summary)) purpose = "Demo";
  else if (/\bsetup\b/i.test(summary)) purpose = "Setup";
  const found = blob.match(EMAIL);
  const id = eventId(event);
  const at = event.start.kind === "date" ? `${event.start.day}T20:00:00.000Z` : event.start.iso;
  return {
    id,
    leadId: found ? found[0].toLowerCase() : id,
    at,
    channel,
    purpose,
    botId: null,
    summary: summary || "Appointment",
    guest: guestFrom(event.description ?? ""),
  };
}

function guestFrom(description) {
  const line = description.split("\n").find((item) => /^contact\s*:/i.test(item.trim()));
  if (!line) return "";
  return line.replace(/^contact\s*:/i, "").trim();
}

function eventId(event) {
  const key = `${event.uid ?? ""}|${event.start.kind === "date" ? event.start.day : event.start.iso}|${event.summary ?? ""}`;
  return `cal_${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;
}

function coversDay(event, day, timeZone) {
  if (!event.start) return false;
  if (event.start.kind === "date") return event.start.day === day;
  const startDay = calendarDay(event.start.iso, timeZone);
  if (startDay === day) return true;
  if (!event.end || event.end.kind !== "instant") return false;
  const endDay = calendarDay(event.end.iso, timeZone);
  return startDay < day && endDay >= day;
}

function assignmentFor(assignments, id) {
  const value = assignments?.[id];
  return isAssignmentToken(value) ? value : null;
}

async function fetchFeed(url, fetchImpl) {
  const response = await fetchImpl(url, {
    redirect: "error",
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    headers: { accept: "text/calendar, text/plain;q=0.9, */*;q=0.1" },
  });
  if (!response.ok) throw new Error("Calendar feed could not be read.");
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (text.length > FEED_MAX_BYTES) throw new Error("Calendar feed could not be read.");
    return text;
  }
  const chunks = [];
  let size = 0;
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    size += step.value.byteLength;
    if (size > FEED_MAX_BYTES) {
      await reader.cancel();
      throw new Error("Calendar feed could not be read.");
    }
    chunks.push(step.value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))));
}

function parseProperty(line) {
  const split = line.indexOf(":");
  if (split <= 0) return null;
  const left = line.slice(0, split);
  const value = line.slice(split + 1);
  const parts = left.split(";");
  const name = parts[0]?.trim();
  if (!name) return null;
  const params = {};
  for (const part of parts.slice(1)) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    params[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim().replace(/^"|"$/g, "");
  }
  return { name, params, value };
}

function parseWhen(prop) {
  const raw = prop.value.trim();
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(raw);
  if (!match) return null;
  const day = `${match[1]}-${match[2]}-${match[3]}`;
  const dateOnly = prop.params.VALUE?.toUpperCase() === "DATE" || match[4] === undefined;
  if (dateOnly) return { kind: "date", day };
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (match[7] === "Z") {
    return { kind: "instant", iso: new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), hour, minute, second)).toISOString() };
  }
  const zone = prop.params.TZID || DESK_TIME_ZONE;
  try {
    return { kind: "instant", iso: wallToUtc(day, hour, minute, second, zone) };
  } catch {
    return null;
  }
}

function unescapeText(value) {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function wallToUtc(day, hour, minute, second, timeZone) {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  let utc = Date.UTC(year, month - 1, date, hour, minute, second);
  for (let pass = 0; pass < 3; pass += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(utc)).map((part) => [part.type, part.value]));
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    const wanted = Date.UTC(year, month - 1, date, hour, minute, second);
    const delta = wanted - asUtc;
    if (delta === 0) break;
    utc += delta;
  }
  return new Date(utc).toISOString();
}

function calendarDay(iso, timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function isBlockedHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  if (host === "0.0.0.0" || host === "::" || host === "::1") return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if ([a, b, Number(ipv4[3]), Number(ipv4[4])].some((part) => part > 255)) return true;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  if (host.includes(":")) {
    const head = host.split(":").find(Boolean) ?? "";
    if (head.startsWith("fe80") || head.startsWith("fc") || head.startsWith("fd")) return true;
  }
  return false;
}
