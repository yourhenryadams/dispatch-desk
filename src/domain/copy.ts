import { readCadence } from "./cadence.ts";
import { formatDay, formatHours, formatUsd } from "./dates.ts";
import {
  CARE_DELIVERY_HOURS,
  monthMoney,
  OPERATOR_HOUR_USD,
  SETUP_DELIVERY_HOURS,
} from "./money.ts";
import type { ActionFailure } from "./actions.ts";
import {
  ATTEMPT_CAP,
  CARE_FEE_USD,
  isOutreachStage,
  SETUP_FEE_USD,
  type DataMode,
  type Lead,
  type Stage,
} from "./types.ts";

export function failureCopy(reason: ActionFailure): string {
  switch (reason) {
    case "opted_out":
      return "Opt-out is locked. This shop is not to be contacted.";
    case "attempt_cap":
      return "3 attempts are already logged. The cap is closed.";
    case "not_in_cadence":
      return "This stage is past the cold cadence. Log a reply or advance the stage instead.";
    case "note_empty":
      return "Write a note before adding it.";
    case "bad_stage":
      return "That stage cannot be set from here. Use Lock opt-out for a do-not-contact.";
    case "same_stage":
      return "The shop is already in that stage.";
    case "missing_lead":
      return "That shop is no longer on the desk.";
  }
}

export function modeLabel(mode: DataMode): string {
  if (mode === "demo") return "Demo data";
  if (mode === "csv") return "Local CSV";
  return "Local bridge";
}

export function modeNote(mode: DataMode): string {
  if (mode === "demo") {
    return "Fictional Clark County shops. Reset demo data any time. Nothing here is a real customer.";
  }
  if (mode === "csv") return "Loaded from a CSV on this machine. The file is not part of the repo.";
  return "Loaded from the local bridge. The database stays on this machine.";
}

export function dueSentence(lead: Lead, today: string): string {
  if (lead.optedOut) return "Opt-out is locked. Do not contact.";
  if (lead.attemptCount >= ATTEMPT_CAP && isOutreachStage(lead.stage)) {
    return "3 attempts are logged. The cap is closed.";
  }
  const read = readCadence(lead, today);
  if (read.state === "stopped") return "Cadence is closed for this stage.";
  const touch = read.touch ?? "Next touch";
  if (read.finalWindow && read.elapsedDay !== null) {
    if (today < read.finalWindow.start) {
      return `Final note opens ${formatDay(read.finalWindow.start)}. The window is day 12 to day 14.`;
    }
    if (read.inFinalWindow) {
      return `Final note window is open. This is day ${read.elapsedDay}, inside day 12 to day 14.`;
    }
    return "Final note is past the day 12 to 14 window and still unsent.";
  }
  if (read.state === "due") return `${touch} is due today.`;
  if (read.state === "past" && lead.nextDueDay) {
    return `${touch} was due ${formatDay(lead.nextDueDay)} and is still open.`;
  }
  if (lead.nextDueDay) return `${touch} is scheduled for ${formatDay(lead.nextDueDay)}.`;
  return `${touch} is due.`;
}

export function attemptLabel(count: number): string {
  return `${Math.min(count, ATTEMPT_CAP)} of ${ATTEMPT_CAP}`;
}

export function attemptButtonLabel(lead: Lead): string {
  if (lead.optedOut || lead.attemptCount >= ATTEMPT_CAP || !isOutreachStage(lead.stage)) return "Log attempt";
  return `Log attempt ${lead.attemptCount + 1} of ${ATTEMPT_CAP}`;
}

export function attemptBlock(lead: Lead): string | null {
  if (lead.optedOut) return "Opt-out is locked. This shop is not to be contacted.";
  if (lead.attemptCount >= ATTEMPT_CAP) return "3 attempts are already logged. The cap is closed.";
  if (!isOutreachStage(lead.stage)) return "This stage is past the cold cadence.";
  return null;
}

function hourPhrase(hours: number): string {
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

export function marginExplanation(): string {
  const setupHours = hourPhrase(SETUP_DELIVERY_HOURS);
  const careHours = hourPhrase(CARE_DELIVERY_HOURS);
  return `Setup is ${formatUsd(SETUP_FEE_USD)}. Ongoing Care is ${formatUsd(CARE_FEE_USD)} a month. Delivery time is counted at ${setupHours} for each setup and ${careHours} a month for each care client, at ${formatUsd(OPERATOR_HOUR_USD)} an hour. Shops pay their own software, so that bill is not in this margin.`;
}

export function marginRateLabel(leads: readonly Lead[], month: string): string | null {
  const money = monthMoney(leads, month);
  if (money.marginRate === null) return null;
  return `${Math.round(money.marginRate * 100)}% after delivery time`;
}

export function stageTone(stage: Stage): "open" | "hold" | "care" | "stop" | "quiet" {
  if (stage === "Opted Out") return "stop";
  if (stage === "Skipped") return "quiet";
  if (stage === "Paid Setup" || stage === "30-Day Tuning" || stage === "Ongoing Care") return "care";
  if (stage === "Replied" || stage === "Sample Sent") return "hold";
  return "open";
}

export function hoursLabel(hours: number): string {
  return formatHours(hours);
}
