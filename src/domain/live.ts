import { nextDueDayForAttempts } from "./cadence.ts";
import { addDays, isDay, parseCivilDay, parseInstant } from "./dates.ts";
import {
  DEFAULT_OWNER_HOUR_USD,
  type Activity,
  type ActivityKind,
  type Lead,
  type Stage,
} from "./types.ts";

/** Columns of outreach_contacts, in the live outreach.csv order. */
export const CONTACT_COLUMNS = [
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
] as const;

export const LIVE_STATUSES = [
  "contacted",
  "skipped",
  "replied",
  "opted_out",
  "client",
  "pending_draft",
] as const;

export type LiveStatus = (typeof LIVE_STATUSES)[number];

export const LIVE_EVENT_TYPES = [
  "attempt",
  "skip",
  "reply",
  "opt_out",
  "note",
  "pending_draft",
] as const;

export type LiveEventType = (typeof LIVE_EVENT_TYPES)[number];

export type LiveEvent = {
  id: string;
  email: string;
  eventType: LiveEventType;
  eventDate: string;
  subject: string;
  toneStage: number;
  fromAccount: string;
  details: string;
  createdAt: string;
};

export type LiveContact = {
  email: string;
  businessName: string;
  contactName: string;
  city: string;
  trade: string;
  website: string;
  batch: string;
  status: LiveStatus;
  attempts: number;
  lastAttemptDate: string | null;
  salesToneStage: number;
  replies: number;
  lastReplyDate: string | null;
  replySummary: string;
  optOutRequested: boolean;
  optOutDate: string | null;
  skipReason: string;
  notes: string;
  updatedAt: string;
  events: LiveEvent[];
};

export function isLiveStatus(value: string): value is LiveStatus {
  return (LIVE_STATUSES as readonly string[]).includes(value);
}

const DESK_MARK = "[desk] ";

function markerFor(stage: Stage): string | null {
  if (stage === "Ongoing Care") return `${DESK_MARK}Ongoing Care`;
  if (stage === "Paid Setup") return `${DESK_MARK}Paid Setup`;
  if (stage === "Sample Sent") return `${DESK_MARK}Sample Sent`;
  if (stage === "30-Day Tuning") return `${DESK_MARK}30-Day Tuning`;
  return null;
}

function splitMarker(notes: string): { notes: string; marker: string } {
  const kept: string[] = [];
  let marker = "";
  for (const line of notes.split("\n")) {
    if (line.startsWith(DESK_MARK)) {
      marker = line.slice(DESK_MARK.length).trim().toLowerCase();
      continue;
    }
    kept.push(line);
  }
  return { notes: kept.join("\n").trim(), marker };
}

function withMarker(notes: string, stage: Stage): string {
  const { notes: clean } = splitMarker(notes);
  const marker = markerFor(stage);
  if (!marker) return clean;
  return clean ? `${clean}\n${marker}` : marker;
}

export function statusForStage(stage: Stage, optedOut: boolean): LiveStatus {
  if (optedOut || stage === "Opted Out") return "opted_out";
  if (stage === "Skipped") return "skipped";
  if (stage === "New Lead") return "pending_draft";
  if (stage === "Replied" || stage === "Sample Sent") return "replied";
  if (stage === "Stage 1 Intro" || stage === "Stage 2 Follow Up" || stage === "Stage 3 Final Note") {
    return "contacted";
  }
  return "client";
}

export function toneForStage(stage: Stage): number {
  if (stage === "Stage 1 Intro") return 1;
  if (stage === "Stage 2 Follow Up") return 2;
  if (stage === "Stage 3 Final Note") return 3;
  return 0;
}

function hintFromText(text: string): Stage | null {
  const blob = text.toLowerCase();
  if (blob.includes("ongoing care")) return "Ongoing Care";
  if (blob.includes("sample sent")) return "Sample Sent";
  if (blob.includes("30-day tuning") || blob.includes("30 day tuning")) return "30-Day Tuning";
  if (blob.includes("setup marked paid") || blob.includes("paid setup")) return "Paid Setup";
  return null;
}

function contactText(contact: LiveContact, marker: string): string {
  return [
    marker,
    contact.replySummary,
    contact.notes,
    ...contact.events.map((event) => `${event.subject}\n${event.details}`),
  ].join("\n");
}

export function stageFromLive(contact: LiveContact): Stage {
  if (contact.optOutRequested || contact.status === "opted_out") return "Opted Out";
  if (contact.status === "skipped") return "Skipped";
  if (contact.status === "pending_draft") return "New Lead";
  const { marker } = splitMarker(contact.notes);
  const hinted = hintFromText(contactText(contact, marker));
  if (contact.status === "contacted") {
    if (contact.salesToneStage === 2 || (contact.salesToneStage === 0 && contact.attempts === 2)) {
      return "Stage 2 Follow Up";
    }
    if (contact.salesToneStage >= 3 || (contact.salesToneStage === 0 && contact.attempts >= 3)) {
      return "Stage 3 Final Note";
    }
    return "Stage 1 Intro";
  }
  if (contact.status === "replied") return hinted === "Sample Sent" ? "Sample Sent" : "Replied";
  if (hinted === "Ongoing Care" || hinted === "Paid Setup" || hinted === "30-Day Tuning") return hinted;
  return "30-Day Tuning";
}

function dayOf(value: string | null): string | null {
  if (!value) return null;
  if (isDay(value.trim())) return value.trim();
  return parseCivilDay(value);
}

function eventSort(a: LiveEvent, b: LiveEvent): number {
  const byDate = a.eventDate.localeCompare(b.eventDate);
  if (byDate !== 0) return byDate;
  return a.createdAt.localeCompare(b.createdAt);
}

function kindForEvent(eventType: LiveEventType): ActivityKind {
  if (eventType === "attempt") return "attempt";
  if (eventType === "reply") return "reply";
  if (eventType === "opt_out") return "opt_out";
  if (eventType === "note") return "note";
  if (eventType === "skip") return "stage";
  return "system";
}

function summaryForEvent(event: LiveEvent): string {
  if (event.subject.trim()) return event.subject.trim();
  if (event.eventType === "attempt") return "Attempt logged.";
  if (event.eventType === "reply") return "Reply logged.";
  if (event.eventType === "opt_out") return "Opt-out locked. Do not contact.";
  if (event.eventType === "skip") return "Shop skipped.";
  if (event.eventType === "pending_draft") return "Draft waiting.";
  return "Note added.";
}

function activityFromEvents(events: readonly LiveEvent[]): Activity[] {
  return [...events].sort(eventSort).map((event) => {
    const at = parseInstant(event.createdAt) ?? parseInstant(event.eventDate) ?? new Date(0).toISOString();
    return {
      id: `evt_${event.id}`,
      at,
      kind: kindForEvent(event.eventType),
      summary: summaryForEvent(event),
      detail: event.details,
    };
  });
}

function findEventDay(contact: LiveContact, needles: readonly string[]): string | null {
  for (const event of [...contact.events].sort(eventSort)) {
    const blob = `${event.subject}\n${event.details}`.toLowerCase();
    if (needles.some((needle) => blob.includes(needle))) return dayOf(event.eventDate) ?? dayOf(event.createdAt);
  }
  return null;
}

function firstTouchDay(contact: LiveContact, stage: Stage): string | null {
  const attempts = contact.events.filter((event) => event.eventType === "attempt").sort(eventSort);
  const earliest = attempts[0];
  if (earliest) return dayOf(earliest.eventDate) ?? dayOf(earliest.createdAt);
  const last = dayOf(contact.lastAttemptDate);
  if (!last || contact.attempts <= 0) return null;
  if (stage === "Stage 3 Final Note" || contact.salesToneStage >= 3 || contact.attempts >= 3) return addDays(last, -12);
  if (stage === "Stage 2 Follow Up" || contact.salesToneStage === 2 || contact.attempts === 2) return addDays(last, -5);
  return last;
}

export function contactToLead(contact: LiveContact): Lead {
  const stage = stageFromLive(contact);
  const { notes } = splitMarker(contact.notes);
  const optedOut = stage === "Opted Out";
  const firstTouch = firstTouchDay(contact, stage);
  const attemptCount = Math.max(0, contact.attempts);
  const outreach = stage === "New Lead" || stage === "Stage 1 Intro" || stage === "Stage 2 Follow Up" || stage === "Stage 3 Final Note";
  const nextDue =
    optedOut || !outreach || attemptCount >= 3 || !firstTouch ? null : nextDueDayForAttempts(firstTouch, attemptCount);
  const activity = contact.events.length > 0 ? activityFromEvents(contact.events) : syntheticActivity(contact, stage);
  return {
    id: contact.email,
    businessName: contact.businessName,
    contactName: contact.contactName,
    email: contact.email,
    phone: "",
    trade: contact.trade,
    city: contact.city,
    website: contact.website,
    stage,
    attemptCount,
    firstTouchDay: firstTouch,
    lastTouchAt: parseInstant(contact.lastAttemptDate ?? "") ,
    nextDueDay: nextDue,
    optedOut,
    optedOutAt: parseInstant(contact.optOutDate ?? ""),
    repliedAt: parseInstant(contact.lastReplyDate ?? ""),
    sampleSentAt: stage === "Sample Sent" ? parseInstant(contact.updatedAt) : null,
    paidSetupDay: findEventDay(contact, ["setup marked paid", "paid setup"]),
    tuningStartDay: findEventDay(contact, ["30-day tuning", "30 day tuning"]),
    careStartDay: findEventDay(contact, ["ongoing care"]),
    skippedReason: contact.skipReason,
    assignedBotId: null,
    ownerHourlyRate: DEFAULT_OWNER_HOUR_USD,
    source: contact.batch,
    notes,
    activity,
    arStanding: null,
    setupStanding: null,
    salesStage: null,
    setupQuoteUsd: null,
    careQuoteUsd: null,
  };
}

function syntheticActivity(contact: LiveContact, stage: Stage): Activity[] {
  const activity: Activity[] = [];
  const attemptAt = parseInstant(contact.lastAttemptDate ?? "");
  if (contact.attempts > 0 && attemptAt) {
    activity.push({
      id: `syn_${contact.email}_attempt`,
      at: attemptAt,
      kind: "attempt",
      summary: "Attempt logged.",
      detail: "",
    });
  }
  const replyAt = parseInstant(contact.lastReplyDate ?? "");
  if (contact.replies > 0 && replyAt) {
    activity.push({
      id: `syn_${contact.email}_reply`,
      at: replyAt,
      kind: "reply",
      summary: "Reply logged.",
      detail: contact.replySummary,
    });
  }
  if (stage === "Opted Out") {
    activity.push({
      id: `syn_${contact.email}_opt`,
      at: parseInstant(contact.optOutDate ?? "") ?? attemptAt ?? new Date(0).toISOString(),
      kind: "opt_out",
      summary: "Opt-out locked. Do not contact.",
      detail: "",
    });
  }
  return activity;
}

function eventTypeFor(item: Activity, stage: Stage): LiveEventType {
  if (item.kind === "attempt") return "attempt";
  if (item.kind === "reply") return "reply";
  if (item.kind === "opt_out") return "opt_out";
  if (item.kind === "stage" && (stage === "Skipped" || item.summary.toLowerCase().includes("skip"))) return "skip";
  if (item.kind === "system" && stage === "New Lead") return "pending_draft";
  return "note";
}

export function eventsFromLead(lead: Lead): LiveEvent[] {
  const tone = toneForStage(lead.stage);
  return lead.activity.map((item, index) => ({
    id: String(index + 1),
    email: lead.email,
    eventType: eventTypeFor(item, lead.stage),
    eventDate: dayOf(item.at) ?? item.at.slice(0, 10),
    subject: item.summary,
    toneStage: tone,
    fromAccount: "",
    details: item.detail,
    createdAt: parseInstant(item.at) ?? item.at,
  }));
}

export function leadToContact(lead: Lead, now: Date = new Date()): LiveContact {
  const status = statusForStage(lead.stage, lead.optedOut);
  const lastAttempt = lead.lastTouchAt ?? (lead.firstTouchDay ? `${lead.firstTouchDay}T20:00:00.000Z` : null);
  const replyDetail = [...lead.activity].reverse().find((item) => item.kind === "reply")?.detail ?? "";
  return {
    email: lead.email,
    businessName: lead.businessName,
    contactName: lead.contactName,
    city: lead.city,
    trade: lead.trade,
    website: lead.website,
    batch: lead.source,
    status,
    attempts: Math.max(0, lead.attemptCount),
    lastAttemptDate: lead.attemptCount > 0 ? dayOf(lastAttempt) : null,
    salesToneStage: toneForStage(lead.stage),
    replies: lead.activity.filter((item) => item.kind === "reply").length || (lead.repliedAt ? 1 : 0),
    lastReplyDate: dayOf(lead.repliedAt),
    replySummary: replyDetail,
    optOutRequested: lead.optedOut || lead.stage === "Opted Out",
    optOutDate: lead.optedOutAt,
    skipReason: lead.skippedReason,
    notes: withMarker(lead.notes, lead.stage),
    updatedAt: lead.lastTouchAt ?? now.toISOString(),
    events: eventsFromLead(lead),
  };
}

export function contactRow(contact: LiveContact): string[] {
  return [
    contact.email,
    contact.businessName,
    contact.contactName,
    contact.city,
    contact.trade,
    contact.website,
    contact.batch,
    contact.status,
    String(contact.attempts),
    contact.lastAttemptDate ?? "",
    String(contact.salesToneStage),
    String(contact.replies),
    contact.lastReplyDate ?? "",
    contact.replySummary,
    contact.optOutRequested ? "1" : "0",
    contact.optOutDate ?? "",
    contact.skipReason,
    contact.notes,
    contact.updatedAt,
  ];
}
