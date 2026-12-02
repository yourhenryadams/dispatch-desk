import { formatHours, formatUsd } from "./dates.ts";
import { CARE_FEE_USD, SETUP_FEE_USD, type Bot, type Lead } from "./types.ts";

export function roiLines(lead: Lead, bot: Bot | null): readonly [string, string, string] {
  const hours = bot?.hoursSavedThisMonth ?? 0;
  const value = Math.round(hours * lead.ownerHourlyRate);
  const line1 = bot
    ? `${lead.businessName} got ${formatHours(hours)} of desk time back this month from draft replies and the morning list.`
    : `${lead.businessName} does not have a bot on the desk yet, so there are no saved hours to count.`;
  const line2 = `At ${formatUsd(lead.ownerHourlyRate)} an hour, that time is worth about ${formatUsd(value)}.`;
  return [line1, line2, roiFeeLine(lead, value)];
}

function roiFeeLine(lead: Lead, value: number): string {
  if (lead.stage === "Ongoing Care" && !lead.optedOut) {
    const delta = value - CARE_FEE_USD;
    if (delta > 0) {
      return `Ongoing Care is ${formatUsd(CARE_FEE_USD)} a month, so the shop is ahead by about ${formatUsd(delta)}.`;
    }
    if (delta < 0) {
      return `Ongoing Care is ${formatUsd(CARE_FEE_USD)} a month, so the fee is ahead of the time saved by about ${formatUsd(Math.abs(delta))}.`;
    }
    return `Ongoing Care is ${formatUsd(CARE_FEE_USD)} a month, which matches the time saved.`;
  }
  if (lead.stage === "30-Day Tuning" || lead.stage === "Paid Setup") {
    return `The 30 days of tuning are included with the ${formatUsd(SETUP_FEE_USD)} setup, so there is no monthly fee against that time.`;
  }
  return "No monthly fee is running for this shop yet.";
}

export function roiPlainText(lead: Lead, bot: Bot | null): string {
  return roiLines(lead, bot).join("\n");
}
