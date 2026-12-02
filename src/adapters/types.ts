import type { Appointment, Bot, Lead } from "../domain/types.ts";
import type { Receivables } from "../domain/money.ts";

/** Today's remote calls. Bot assignments are stored with the appointment, not in the feed. */
export interface CalendarProvider {
  listToday(today: string, now: Date): Promise<readonly Appointment[]>;
  assignBot(appointmentId: string, botId: string | null): Promise<readonly Appointment[]>;
}

/** Shops, attempts, replies, and the permanent opt-out. Cadence rules stay in src/domain. */
export interface OutreachProvider {
  list(): Promise<{ leads: readonly Lead[]; warnings: readonly string[] }>;
  save(leads: readonly Lead[]): Promise<{ ok: boolean; warnings: readonly string[]; message: string }>;
}

/** Fleet heartbeats. Webhook URLs are never accepted from the browser by the bridge. */
export interface BotFleetProvider {
  list(): Promise<readonly Bot[]>;
  dispatch(bot: Bot, action: "ping"): Promise<{ ok: boolean; message: string }>;
}

/** Collected, pending, and overdue totals for one month. */
export interface ReceivablesProvider {
  report(month: string): Promise<Receivables>;
}

export type DeskProviders = {
  calendar: CalendarProvider;
  outreach: OutreachProvider;
  bots: BotFleetProvider;
  receivables: ReceivablesProvider;
};
