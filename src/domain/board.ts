import { readCadence } from "./cadence.ts";
import { hoursSaved } from "./money.ts";
import type { Bot, Lead, Stage } from "./types.ts";

export const PIPELINE_BANDS = [
  { label: "Leads", stages: ["New Lead"] },
  { label: "Outreach", stages: ["Stage 1 Intro", "Stage 2 Follow Up", "Stage 3 Final Note"] },
  { label: "Replied", stages: ["Replied", "Sample Sent"] },
  { label: "Paid", stages: ["Paid Setup", "30-Day Tuning"] },
  { label: "Ongoing Care", stages: ["Ongoing Care"] },
] as const satisfies readonly { label: string; stages: readonly Stage[] }[];

export function pipelineBands(leads: readonly Lead[]): { label: string; count: number }[] {
  return PIPELINE_BANDS.map((band) => ({
    label: band.label,
    count: leads.filter((lead) => (band.stages as readonly Stage[]).includes(lead.stage)).length,
  }));
}

export function heldCounts(leads: readonly Lead[]): { optedOut: number; skipped: number } {
  return {
    optedOut: leads.filter((lead) => lead.stage === "Opted Out" || lead.optedOut).length,
    skipped: leads.filter((lead) => lead.stage === "Skipped").length,
  };
}

export function dueBreakdown(leads: readonly Lead[], today: string): { intro: number; follow: number; final: number } {
  const counts = { intro: 0, follow: 0, final: 0 };
  for (const lead of leads) {
    const read = readCadence(lead, today);
    if (!read.needsTouch || !read.touch) continue;
    if (read.touch === "Intro") counts.intro += 1;
    else if (read.touch === "Follow-up") counts.follow += 1;
    else counts.final += 1;
  }
  return counts;
}

export function dueMark(lead: Lead, today: string): string {
  const read = readCadence(lead, today);
  if (read.inFinalWindow && read.elapsedDay !== null) return `Day ${read.elapsedDay}`;
  if (read.state === "past") return "Past due";
  return "Due today";
}

export function fleetWeeks(bots: readonly Bot[]): number[] {
  const weeks = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const bot of bots) {
    const series = bot.weeklyHours?.length === 8 ? bot.weeklyHours : spreadHours(bot.hoursSavedThisMonth ?? 0);
    series.forEach((value, index) => {
      weeks[index] = (weeks[index] ?? 0) + value;
    });
  }
  return weeks.map((value) => Math.round(value * 10) / 10);
}

export function spreadHours(total: number): number[] {
  const weights = [0.06, 0.08, 0.1, 0.12, 0.13, 0.15, 0.17, 0.19];
  const series = weights.map((weight) => Math.round(total * weight * 10) / 10);
  const drift = Math.round((total - series.reduce((sum, item) => sum + item, 0)) * 10) / 10;
  const last = series[7] ?? 0;
  series[7] = Math.round((last + drift) * 10) / 10;
  return series;
}

export function monthHours(bots: readonly Bot[]): number {
  return hoursSaved(bots);
}
