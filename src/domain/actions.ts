import { nextDueDayForAttempts, stageForAttempt } from "./cadence.ts";
import { todayInDesk } from "./dates.ts";
import {
  ATTEMPT_CAP,
  isManualStage,
  isOutreachStage,
  type Activity,
  type Lead,
  type Stage,
} from "./types.ts";

export type ActionFailure =
  | "opted_out"
  | "attempt_cap"
  | "not_in_cadence"
  | "note_empty"
  | "bad_stage"
  | "same_stage"
  | "missing_lead";

export type ActionResult<T> = { ok: true; value: T } | { ok: false; reason: ActionFailure };

export type IdFactory = () => string;

export function sanitizeLead(lead: Lead): Lead {
  const attemptCount = Number.isFinite(lead.attemptCount)
    ? Math.max(0, Math.trunc(lead.attemptCount))
    : 0;
  if (lead.optedOut || lead.stage === "Opted Out") {
    return {
      ...lead,
      attemptCount,
      optedOut: true,
      stage: "Opted Out",
      nextDueDay: null,
    };
  }
  return { ...lead, attemptCount };
}

function withActivity(lead: Lead, activity: Activity): Lead {
  return { ...lead, activity: [...lead.activity, activity] };
}

export function logAttempt(lead: Lead, now: Date, ids: IdFactory): ActionResult<Lead> {
  const current = sanitizeLead(lead);
  if (current.optedOut) return { ok: false, reason: "opted_out" };
  if (current.attemptCount >= ATTEMPT_CAP) return { ok: false, reason: "attempt_cap" };
  if (!isOutreachStage(current.stage)) return { ok: false, reason: "not_in_cadence" };

  const today = todayInDesk(now);
  const attemptCount = current.attemptCount + 1;
  const firstTouchDay = current.firstTouchDay ?? today;
  const at = now.toISOString();
  const summary =
    attemptCount === 1
      ? "Intro sent. Attempt 1 of 3."
      : attemptCount === 2
        ? "Follow-up sent. Attempt 2 of 3."
        : "Final note sent. Attempt 3 of 3. Cadence is closed.";

  return {
    ok: true,
    value: withActivity(
      {
        ...current,
        attemptCount,
        firstTouchDay,
        lastTouchAt: at,
        stage: stageForAttempt(attemptCount),
        nextDueDay: nextDueDayForAttempts(firstTouchDay, attemptCount),
      },
      { id: ids(), at, kind: "attempt", summary, detail: "" },
    ),
  };
}

export function logReply(lead: Lead, now: Date, ids: IdFactory, detail = ""): ActionResult<Lead> {
  const current = sanitizeLead(lead);
  const at = now.toISOString();
  const note = detail.trim();
  if (current.optedOut) {
    return {
      ok: true,
      value: withActivity(
        { ...current, repliedAt: current.repliedAt ?? at },
        {
          id: ids(),
          at,
          kind: "reply",
          summary: "Reply logged. Opt-out stays locked.",
          detail: note,
        },
      ),
    };
  }
  return {
    ok: true,
    value: withActivity(
      {
        ...current,
        stage: "Replied",
        repliedAt: current.repliedAt ?? at,
        nextDueDay: null,
        lastTouchAt: at,
      },
      { id: ids(), at, kind: "reply", summary: "Reply logged. Cadence stopped.", detail: note },
    ),
  };
}

export function addNote(lead: Lead, text: string, now: Date, ids: IdFactory): ActionResult<Lead> {
  const current = sanitizeLead(lead);
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, reason: "note_empty" };
  const at = now.toISOString();
  return {
    ok: true,
    value: withActivity(
      { ...current, notes: current.notes ? `${current.notes}\n${trimmed}` : trimmed },
      { id: ids(), at, kind: "note", summary: "Note added.", detail: trimmed },
    ),
  };
}

/** Opt-out is permanent. A second call keeps the original lock and does not add another event. */
export function lockOptOut(lead: Lead, now: Date, ids: IdFactory): ActionResult<Lead> {
  const current = sanitizeLead(lead);
  if (current.optedOut) return { ok: true, value: current };
  const at = now.toISOString();
  return {
    ok: true,
    value: withActivity(
      {
        ...current,
        optedOut: true,
        optedOutAt: at,
        stage: "Opted Out",
        nextDueDay: null,
      },
      {
        id: ids(),
        at,
        kind: "opt_out",
        summary: "Opt-out locked. Do not contact.",
        detail: "",
      },
    ),
  };
}

export function advanceStage(
  lead: Lead,
  next: Stage,
  now: Date,
  ids: IdFactory,
  skippedReason = "",
): ActionResult<Lead> {
  const current = sanitizeLead(lead);
  if (current.optedOut) return { ok: false, reason: "opted_out" };
  if (!isManualStage(next)) return { ok: false, reason: "bad_stage" };
  if (next === current.stage) return { ok: false, reason: "same_stage" };

  const today = todayInDesk(now);
  const at = now.toISOString();
  const reason = skippedReason.trim();
  let value: Lead = {
    ...current,
    stage: next,
    nextDueDay: null,
    lastTouchAt: at,
    skippedReason: next === "Skipped" ? reason : "",
  };

  if (next === "Replied") value = { ...value, repliedAt: value.repliedAt ?? at };
  if (next === "Sample Sent") value = { ...value, sampleSentAt: value.sampleSentAt ?? at };
  if (next === "Paid Setup") value = { ...value, paidSetupDay: value.paidSetupDay ?? today };
  if (next === "30-Day Tuning") {
    value = {
      ...value,
      paidSetupDay: value.paidSetupDay ?? today,
      tuningStartDay: value.tuningStartDay ?? today,
    };
  }
  if (next === "Ongoing Care") {
    value = {
      ...value,
      paidSetupDay: value.paidSetupDay ?? today,
      tuningStartDay: value.tuningStartDay ?? today,
      careStartDay: value.careStartDay ?? today,
    };
  }

  const summary =
    next === "Paid Setup"
      ? "Setup marked paid at $500."
      : next === "30-Day Tuning"
        ? "30-day tuning started."
        : next === "Ongoing Care"
          ? "Ongoing Care started at $300 a month."
          : next === "Skipped"
            ? "Shop skipped."
            : `Stage set to ${next}.`;

  return {
    ok: true,
    value: withActivity(value, { id: ids(), at, kind: "stage", summary, detail: reason }),
  };
}

/**
 * A CSV reload cannot walk back an opt-out or a higher attempt count already stored for the same id.
 * Opted-out shops missing from the file are kept.
 */
export function mergeImportedLead(existing: Lead | undefined, imported: Lead): Lead {
  const incoming = sanitizeLead(imported);
  if (!existing) return incoming;
  const prior = sanitizeLead(existing);
  const attemptCount = Math.max(prior.attemptCount, incoming.attemptCount);
  const optedOut = prior.optedOut || incoming.optedOut;
  const base = prior.attemptCount > incoming.attemptCount ? prior : incoming;
  let next: Lead = {
    ...base,
    attemptCount,
    firstTouchDay: prior.firstTouchDay ?? incoming.firstTouchDay,
    optedOut,
    optedOutAt: optedOut ? (prior.optedOutAt ?? incoming.optedOutAt) : null,
    notes: incoming.notes || prior.notes,
    activity: incoming.activity.length > 0 ? incoming.activity : prior.activity,
    assignedBotId: incoming.assignedBotId ?? prior.assignedBotId,
  };

  if (optedOut) {
    return sanitizeLead({ ...next, stage: "Opted Out", nextDueDay: null, optedOut: true });
  }

  if (isOutreachStage(prior.stage) && isOutreachStage(incoming.stage)) {
    const firstTouchDay = next.firstTouchDay;
    next = {
      ...next,
      stage: stageForAttempt(attemptCount),
      nextDueDay: firstTouchDay ? nextDueDayForAttempts(firstTouchDay, attemptCount) : next.nextDueDay,
    };
  } else if (attemptCount >= ATTEMPT_CAP) {
    next = { ...next, nextDueDay: null };
  }

  return sanitizeLead(next);
}

export function applyCsvLeads(existing: readonly Lead[], imported: readonly Lead[]): Lead[] {
  const byId = new Map(existing.map((lead) => [lead.id, lead]));
  const seen = new Set<string>();
  const merged: Lead[] = [];
  for (const lead of imported) {
    seen.add(lead.id);
    merged.push(mergeImportedLead(byId.get(lead.id), lead));
  }
  for (const lead of existing) {
    if (lead.optedOut && !seen.has(lead.id)) merged.push(sanitizeLead(lead));
  }
  return merged.sort((a, b) => a.businessName.localeCompare(b.businessName));
}

export function updateLeadInList(leads: readonly Lead[], leadId: string, next: Lead): Lead[] {
  return leads.map((lead) => (lead.id === leadId ? next : lead));
}
