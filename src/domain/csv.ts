import { isDay, parseCivilDay, parseInstant } from "./dates.ts";
import {
  CONTACT_COLUMNS,
  contactRow,
  contactToLead,
  isLiveStatus,
  leadToContact,
  type LiveContact,
} from "./live.ts";
import type { Lead } from "./types.ts";

/** outreach.csv uses the live outreach_contacts columns. Email is the key. */
export const OUTREACH_COLUMNS = CONTACT_COLUMNS;

export type CsvIssue = { line: number; message: string };

export type CsvImport = { leads: Lead[]; issues: CsvIssue[] };

type ParsedGrid = { rows: { line: number; cells: string[] }[]; error: string | null };

export function parseCsvGrid(text: string): ParsedGrid {
  const input = text.replace(/^\uFEFF/, "");
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;
  let i = 0;

  const pushRow = () => {
    cells.push(field);
    field = "";
    const blank = cells.length === 1 && cells[0] === "";
    if (!blank) rows.push({ line: rowLine, cells });
    cells = [];
    rowLine = line;
  };

  while (i < input.length) {
    const char = input[i];
    if (char === undefined) break;
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      if (char === "\n") line += 1;
      field += char;
      i += 1;
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (char === ",") {
      cells.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      line += 1;
      pushRow();
      rowLine = line;
      i += 1;
      continue;
    }
    field += char;
    i += 1;
  }

  if (inQuotes) return { rows, error: "CSV has an unclosed quote." };
  if (field.length > 0 || cells.length > 0) pushRow();
  return { rows, error: null };
}

function csvField(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

function parseFlag(value: string): boolean | null {
  const flag = value.trim().toLowerCase();
  if (flag === "" || flag === "0" || flag === "false" || flag === "no" || flag === "n") return false;
  if (flag === "1" || flag === "true" || flag === "yes" || flag === "y") return true;
  return null;
}

function cell(row: string[], index: Map<string, number>, name: string): string {
  const at = index.get(name);
  if (at === undefined) return "";
  return row[at] ?? "";
}

function optionalDay(value: string, label: string): { ok: true; day: string | null } | { ok: false; message: string } {
  if (!value.trim()) return { ok: true, day: null };
  const day = isDay(value.trim()) ? value.trim() : parseCivilDay(value);
  if (!day) return { ok: false, message: `${label} is not a date.` };
  return { ok: true, day };
}

function readContact(row: string[], index: Map<string, number>): { contact: LiveContact } | { message: string } {
  const email = cell(row, index, "email").trim();
  const businessName = cell(row, index, "business_name").trim();
  if (!email) return { message: "email is required." };
  if (!businessName) return { message: "business_name is required." };
  const statusText = cell(row, index, "status").trim();
  if (!isLiveStatus(statusText)) {
    return { message: `status "${statusText}" is not one of ${LIVE_STATUS_LIST}.` };
  }
  const attemptText = cell(row, index, "attempts").trim();
  const attempts = attemptText === "" ? 0 : Number(attemptText);
  if (!Number.isInteger(attempts) || attempts < 0) return { message: "attempts must be a whole number from 0 up." };
  const toneText = cell(row, index, "sales_tone_stage").trim();
  const salesToneStage = toneText === "" ? 0 : Number(toneText);
  if (!Number.isInteger(salesToneStage) || salesToneStage < 0) {
    return { message: "sales_tone_stage must be a whole number from 0 up." };
  }
  const repliesText = cell(row, index, "replies").trim();
  const replies = repliesText === "" ? 0 : Number(repliesText);
  if (!Number.isInteger(replies) || replies < 0) return { message: "replies must be a whole number from 0 up." };
  const opted = parseFlag(cell(row, index, "opt_out_requested"));
  if (opted === null) return { message: "opt_out_requested must be 1, 0, true, or false." };
  const lastAttempt = optionalDay(cell(row, index, "last_attempt_date"), "last_attempt_date");
  if (!lastAttempt.ok) return { message: lastAttempt.message };
  const lastReply = optionalDay(cell(row, index, "last_reply_date"), "last_reply_date");
  if (!lastReply.ok) return { message: lastReply.message };
  const optOutDate = optionalDay(cell(row, index, "opt_out_date"), "opt_out_date");
  if (!optOutDate.ok) return { message: optOutDate.message };
  const updatedRaw = cell(row, index, "updated_at").trim();
  const updatedAt = updatedRaw ? parseInstant(updatedRaw) : new Date(0).toISOString();
  if (updatedRaw && !updatedAt) return { message: "updated_at is not a date." };
  const contact: LiveContact = {
    email,
    businessName,
    contactName: cell(row, index, "contact_name").trim(),
    city: cell(row, index, "city").trim(),
    trade: cell(row, index, "trade").trim(),
    website: cell(row, index, "website").trim(),
    batch: cell(row, index, "batch").trim(),
    status: statusText,
    attempts,
    lastAttemptDate: lastAttempt.day,
    salesToneStage,
    replies,
    lastReplyDate: lastReply.day,
    replySummary: cell(row, index, "reply_summary").trim(),
    optOutRequested: opted || statusText === "opted_out",
    optOutDate: optOutDate.day,
    skipReason: cell(row, index, "skip_reason").trim(),
    notes: cell(row, index, "notes"),
    updatedAt: updatedAt ?? new Date(0).toISOString(),
    events: [],
  };
  return { contact };
}

const LIVE_STATUS_LIST = "contacted, skipped, replied, opted_out, client, pending_draft";

export function importOutreachCsv(text: string): CsvImport {
  const grid = parseCsvGrid(text);
  if (grid.error) return { leads: [], issues: [{ line: 1, message: grid.error }] };
  const header = grid.rows[0];
  if (!header) return { leads: [], issues: [{ line: 1, message: "CSV is empty." }] };

  const names = header.cells.map((name) => name.trim());
  const index = new Map<string, number>();
  for (let i = 0; i < names.length; i += 1) {
    const name = names[i];
    if (!name) continue;
    if (index.has(name)) {
      return { leads: [], issues: [{ line: header.line, message: `Duplicate column ${name}.` }] };
    }
    index.set(name, i);
  }

  const missing = OUTREACH_COLUMNS.filter((name) => !index.has(name));
  if (missing.length > 0) {
    return {
      leads: [],
      issues: [{ line: header.line, message: `Missing columns: ${missing.join(", ")}.` }],
    };
  }

  const leads: Lead[] = [];
  const issues: CsvIssue[] = [];
  const seen = new Set<string>();

  for (const row of grid.rows.slice(1)) {
    const email = cell(row.cells, index, "email").trim();
    if (email && seen.has(email)) {
      issues.push({ line: row.line, message: `Duplicate email ${email}.` });
      continue;
    }
    const read = readContact(row.cells, index);
    if ("message" in read) {
      issues.push({ line: row.line, message: read.message });
      continue;
    }
    seen.add(read.contact.email);
    leads.push(contactToLead(read.contact));
  }

  return { leads, issues };
}

export function exportOutreachCsv(leads: readonly Lead[], now: Date = new Date()): string {
  const lines = [OUTREACH_COLUMNS.join(",")];
  for (const lead of leads) {
    if (!lead.email.trim()) continue;
    const contact = leadToContact(lead, now);
    lines.push(contactRow(contact).map(csvField).join(","));
  }
  return `${lines.join("\n")}\n`;
}
