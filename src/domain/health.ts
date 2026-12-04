import { calendarDay, daysBetween } from "./dates.ts";
import type { Bot, BotLight } from "./types.ts";

const STALE_MS = 36 * 60 * 60 * 1000;
const ACTIVE_MS = 3 * 60 * 60 * 1000;
const AUTH_WINDOW_DAYS = 7;

export type HealthSignals = {
  lastSuccessAt: string | null;
  lastError: string;
  authExpiresDay: string | null;
  now: Date;
};

export function healthFromSignals(signals: HealthSignals): BotLight {
  const today = calendarDay(signals.now.toISOString());
  if (signals.authExpiresDay) {
    const daysLeft = daysBetween(today, signals.authExpiresDay);
    if (daysLeft <= AUTH_WINDOW_DAYS) return "Warning";
  }
  if (signals.lastError.trim()) return "Critical";
  if (!signals.lastSuccessAt) return "Critical";
  const age = signals.now.getTime() - new Date(signals.lastSuccessAt).getTime();
  if (Number.isNaN(age) || age > STALE_MS) return "Critical";
  if (age <= ACTIVE_MS) return "Active";
  return "Ready";
}

export function countLights(bots: readonly Bot[]): Record<BotLight, number> {
  const counts: Record<BotLight, number> = { Ready: 0, Active: 0, Warning: 0, Critical: 0 };
  for (const bot of bots) counts[bot.health] += 1;
  return counts;
}

export type DrawerStatusAlert = {
  health: "Warning" | "Critical";
  reason: string;
};

function alertReason(bot: Pick<Bot, "statusNote" | "lastError">): string {
  return bot.statusNote.trim() || bot.lastError.trim();
}

export function lightNote(bot: Pick<Bot, "health" | "statusNote" | "lastError">): string {
  if (bot.health === "Warning" || bot.health === "Critical") {
    return alertReason(bot) || bot.health;
  }
  return bot.health;
}

export function drawerStatusAlert(
  bot: Pick<Bot, "health" | "statusNote" | "lastError"> | null,
): DrawerStatusAlert | null {
  if (!bot || (bot.health !== "Warning" && bot.health !== "Critical")) return null;
  const reason = alertReason(bot);
  if (!reason) return null;
  return { health: bot.health, reason };
}
