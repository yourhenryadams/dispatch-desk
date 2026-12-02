export const DESK_TIME_ZONE: string;
export const FEED_TIMEOUT_MS: number;
export const FEED_MAX_BYTES: number;

export type IcsWhen =
  | { kind: "date"; day: string }
  | { kind: "instant"; iso: string };

export type IcsEvent = {
  summary?: string;
  description?: string;
  location?: string;
  uid?: string;
  start?: IcsWhen;
  end?: IcsWhen;
};

export type CalendarAppointment = {
  id: string;
  leadId: string;
  at: string;
  channel: "Video" | "Phone";
  purpose: "Demo" | "Setup" | "Check-in";
  botId: string | null;
  summary: string;
  guest: string;
};

export function unfoldIcs(text: string): string[];
export function parseIcs(text: string): IcsEvent[];
export function eventsOnDay(events: readonly IcsEvent[], day: string, timeZone?: string): IcsEvent[];
export function toAppointments(events: readonly IcsEvent[]): CalendarAppointment[];
export function inspectFeedUrl(raw: string): { ok: true; url: URL } | { ok: false; warning: string };
export function loadCalendarAppointments(input: {
  feedUrl?: string;
  today: string;
  assignments?: Record<string, string | null>;
  fetchImpl?: typeof fetch;
  timeZone?: string;
}): Promise<{ appointments: CalendarAppointment[]; warnings: string[] }>;
export function isAssignmentToken(value: unknown): boolean;
