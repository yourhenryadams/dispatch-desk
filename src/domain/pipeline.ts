import { advanceStage, lockOptOut, logAttempt, logReply, type ActionResult, type IdFactory } from "./actions.ts";
import { daysBetween, formatUsd } from "./dates.ts";
import {
  CARE_FEE_USD,
  isOutreachStage,
  PIPELINE_STAGES,
  SETUP_FEE_USD,
  type Lead,
  type PipelineStage,
} from "./types.ts";

const WEIGHT: Record<PipelineStage, number> = {
  Queued: 0.1,
  Contacted: 0.2,
  Replied: 0.4,
  "Call booked": 0.55,
  "Proposal sent": 0.7,
  Won: 1,
  Lost: 0,
  "Opt-out": 0,
};

const RANK: Record<PipelineStage, number> = {
  Queued: 0,
  Contacted: 1,
  Replied: 2,
  "Call booked": 3,
  "Proposal sent": 4,
  Won: 5,
  Lost: 6,
  "Opt-out": 7,
};

export function viewStage(lead: Lead): PipelineStage {
  if (lead.optedOut || lead.stage === "Opted Out") return "Opt-out";
  if (lead.salesStage) return lead.salesStage;
  return derivedStage(lead.stage);
}

export function derivedStage(stage: Lead["stage"]): PipelineStage {
  if (stage === "New Lead") return "Queued";
  if (stage === "Stage 1 Intro" || stage === "Stage 2 Follow Up" || stage === "Stage 3 Final Note") return "Contacted";
  if (stage === "Replied") return "Replied";
  if (stage === "Sample Sent") return "Proposal sent";
  if (stage === "Paid Setup" || stage === "30-Day Tuning" || stage === "Ongoing Care") return "Won";
  if (stage === "Skipped") return "Lost";
  return "Opt-out";
}

export function dealAmounts(lead: Lead): { setup: number; monthly: number } {
  const stage = viewStage(lead);
  const setup = lead.setupQuoteUsd ?? SETUP_FEE_USD;
  const monthlyDefault = stage === "Won" || stage === "Proposal sent" || lead.stage === "Ongoing Care" ? CARE_FEE_USD : 0;
  return { setup, monthly: lead.careQuoteUsd ?? monthlyDefault };
}

export function dealLabel(lead: Lead): string {
  const { setup, monthly } = dealAmounts(lead);
  if (monthly > 0) return `${formatUsd(setup)} + ${formatUsd(monthly)}/mo`;
  return formatUsd(setup);
}

export function isOpenDeal(lead: Lead): boolean {
  const stage = viewStage(lead);
  return stage !== "Won" && stage !== "Lost" && stage !== "Opt-out";
}

export type PipelineHealth = {
  openValue: number;
  weighted: number;
  stageValues: { stage: PipelineStage; value: number }[];
  replyRate: number | null;
  bookedRate: number | null;
  needsAction: number;
  cadence: number;
  attempts: { one: number; two: number; three: number };
};

export function pipelineHealth(leads: readonly Lead[], today: string): PipelineHealth {
  const open = leads.filter(isOpenDeal);
  const stageValues = PIPELINE_STAGES.filter((stage) => WEIGHT[stage] > 0 && stage !== "Won").map((stage) => ({
    stage,
    value: open.filter((lead) => viewStage(lead) === stage).reduce((sum, lead) => sum + dealAmounts(lead).setup, 0),
  }));
  const openValue = stageValues.reduce((sum, band) => sum + band.value, 0);
  const weighted = open.reduce((sum, lead) => sum + Math.round(dealAmounts(lead).setup * WEIGHT[viewStage(lead)]), 0);
  const reached = leads.filter((lead) => viewStage(lead) !== "Queued");
  const replyRate = reached.length === 0 ? null : reached.filter((lead) => RANK[viewStage(lead)] >= RANK.Replied && viewStage(lead) !== "Lost" && viewStage(lead) !== "Opt-out").length / reached.length;
  const bookedRate = reached.length === 0 ? null : reached.filter((lead) => {
    const stage = viewStage(lead);
    return RANK[stage] >= RANK["Call booked"] && stage !== "Lost" && stage !== "Opt-out";
  }).length / reached.length;
  const active = leads.filter((lead) => inCadence(lead, today));
  return {
    openValue,
    weighted,
    stageValues,
    replyRate,
    bookedRate,
    needsAction: leads.filter((lead) => needsAction(lead, today)).length,
    cadence: active.length,
    attempts: {
      one: active.filter((lead) => lead.attemptCount === 1).length,
      two: active.filter((lead) => lead.attemptCount === 2).length,
      three: active.filter((lead) => lead.attemptCount >= 3).length,
    },
  };
}

export function inCadence(lead: Lead, today: string): boolean {
  if (lead.optedOut || !isOutreachStage(lead.stage)) return false;
  if (lead.attemptCount < 1) return false;
  if (!lead.firstTouchDay) return true;
  return daysBetween(lead.firstTouchDay, today) <= 14;
}

export function needsAction(lead: Lead, today: string): boolean {
  const stage = viewStage(lead);
  if (stage === "Won" || stage === "Lost" || stage === "Opt-out") return false;
  if (lead.nextDueDay && lead.nextDueDay < today && isOutreachStage(lead.stage)) return true;
  if (stage === "Replied" || stage === "Call booked" || stage === "Proposal sent") {
    const age = daysSinceTouch(lead, today);
    if (age !== null && age >= 3) return true;
  }
  return false;
}

export function daysSinceTouch(lead: Lead, today: string): number | null {
  const stamp = lead.lastTouchAt ?? (lead.firstTouchDay ? `${lead.firstTouchDay}T20:00:00.000Z` : null);
  if (!stamp) return null;
  const day = stamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return Math.max(0, daysBetween(day, today));
}

export type Urgency = "overdue" | "today" | "waiting" | "soon" | "quiet";

export function urgency(lead: Lead, today: string): { tone: Urgency; label: string } {
  const stage = viewStage(lead);
  if (stage === "Opt-out") return { tone: "quiet", label: "Do not contact" };
  if (stage === "Lost") return { tone: "quiet", label: lead.skippedReason || "Closed" };
  if (stage === "Won") return { tone: "quiet", label: "Customer" };
  if (lead.nextDueDay && lead.nextDueDay < today && isOutreachStage(lead.stage)) {
    const late = daysBetween(lead.nextDueDay, today);
    return { tone: "overdue", label: late === 1 ? "Overdue 1d" : `Overdue ${late}d` };
  }
  if (lead.nextDueDay === today && isOutreachStage(lead.stage)) return { tone: "today", label: "Due today" };
  if (stage === "Replied" || stage === "Call booked" || stage === "Proposal sent") {
    const age = daysSinceTouch(lead, today);
    if (age !== null && age >= 3) return { tone: "waiting", label: age === 1 ? "Waiting 1d" : `Waiting ${age}d` };
  }
  if (lead.nextDueDay) return { tone: "soon", label: lead.nextDueDay.slice(5) };
  return { tone: "quiet", label: "No date" };
}

export function nextStep(lead: Lead): string {
  const stage = viewStage(lead);
  if (stage === "Queued") return "Send intro";
  if (stage === "Contacted") {
    if (lead.attemptCount <= 1) return "Send follow-up";
    return "Send final note";
  }
  if (stage === "Replied") return "Book a call";
  if (stage === "Call booked") return "Send proposal";
  if (stage === "Proposal sent") return "Ask for the setup";
  if (stage === "Won") return "Keep the monthly check-in";
  if (stage === "Lost") return lead.skippedReason || "Closed";
  return "Do not contact";
}

export function movePipeline(
  lead: Lead,
  target: PipelineStage,
  now: Date,
  ids: IdFactory,
  reason = "",
): ActionResult<Lead> {
  if (target === "Opt-out") {
    const locked = lockOptOut(lead, now, ids);
    if (!locked.ok) return locked;
    const why = reason.trim() || lead.skippedReason.trim() || "Opt-out";
    return { ok: true, value: { ...locked.value, salesStage: "Opt-out", skippedReason: why } };
  }
  if (lead.optedOut) return { ok: false, reason: "opted_out" };

  if (target === "Lost") {
    const why = reason.trim() || lead.skippedReason.trim() || (lead.attemptCount >= 3 ? "No reply after 3 touches" : "Timing");
    if (lead.stage !== "Skipped") {
      const moved = advanceStage(lead, "Skipped", now, ids, why);
      if (!moved.ok) return moved;
      return { ok: true, value: { ...moved.value, salesStage: "Lost", skippedReason: why } };
    }
    return { ok: true, value: { ...lead, salesStage: "Lost", skippedReason: why } };
  }

  let current = lead;
  if (target === "Queued" && current.attemptCount === 0) {
    current = { ...current, stage: "New Lead", nextDueDay: null };
  }
  if (target === "Contacted" && current.stage === "New Lead") {
    const logged = logAttempt(current, now, ids);
    if (!logged.ok) return logged;
    current = logged.value;
  }
  if (target === "Replied" || target === "Call booked") {
    if (current.stage !== "Replied" && current.stage !== "Sample Sent" && !["Paid Setup", "30-Day Tuning", "Ongoing Care"].includes(current.stage)) {
      const replied = logReply(current, now, ids, "");
      if (!replied.ok) return replied;
      current = replied.value;
    }
  }
  if (target === "Proposal sent" && current.stage !== "Sample Sent") {
    const moved = advanceStage(current, "Sample Sent", now, ids, "");
    if (moved.ok) current = moved.value;
    else if (moved.reason !== "same_stage") return moved;
  }
  if (target === "Won" && current.stage !== "Paid Setup" && current.stage !== "30-Day Tuning" && current.stage !== "Ongoing Care") {
    const moved = advanceStage(current, "Paid Setup", now, ids, "");
    if (moved.ok) current = moved.value;
    else if (moved.reason !== "same_stage") return moved;
  }
  return { ok: true, value: { ...current, salesStage: target } };
}

export function percentLabel(rate: number | null): string {
  if (rate === null) return "0%";
  return `${Math.round(rate * 100)}%`;
}
