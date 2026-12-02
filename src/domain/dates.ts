export const DESK_TIME_ZONE = "America/Los_Angeles";

const DAY_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDay(value: string): boolean {
  const match = DAY_TEXT.exec(value);
  if (!match) return false;
  const yearText = match[1];
  const monthText = match[2];
  const dayText = match[3];
  if (yearText === undefined || monthText === undefined || dayText === undefined) return false;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

export function calendarDay(instantIso: string, timeZone = DESK_TIME_ZONE): string {
  const date = new Date(instantIso);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid instant: ${instantIso}`);
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  if (!isDay(formatted)) throw new Error(`Could not format ${instantIso}`);
  return formatted;
}

export function todayInDesk(now: Date = new Date(), timeZone = DESK_TIME_ZONE): string {
  return calendarDay(now.toISOString(), timeZone);
}

export function monthKey(day: string): string {
  if (!isDay(day)) throw new Error(`Invalid day: ${day}`);
  return day.slice(0, 7);
}

/** 20:00 UTC is still the same civil day in Pacific time, both standard and daylight. */
export function dayToInstant(day: string): string {
  if (!isDay(day)) throw new Error(`Invalid day: ${day}`);
  return `${day}T20:00:00.000Z`;
}

export function addDays(day: string, amount: number): string {
  if (!isDay(day) || !Number.isInteger(amount)) {
    throw new Error(`Invalid day math: ${day} ${amount}`);
  }
  const utc = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + amount));
  return utc.toISOString().slice(0, 10);
}

export function daysBetween(start: string, end: string): number {
  if (!isDay(start) || !isDay(end)) throw new Error(`Invalid day span: ${start} ${end}`);
  const startUtc = Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1, Number(start.slice(8, 10)));
  const endUtc = Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 1, Number(end.slice(8, 10)));
  return Math.round((endUtc - startUtc) / 86_400_000);
}

export function parseCivilDay(value: string, timeZone = DESK_TIME_ZONE): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (isDay(trimmed)) return trimmed;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return calendarDay(new Date(parsed).toISOString(), timeZone);
}

export function parseInstant(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (isDay(trimmed)) return dayToInstant(trimmed);
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function formatDay(day: string, timeZone = DESK_TIME_ZONE): string {
  if (!isDay(day)) return day;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
  }).format(new Date(dayToInstant(day)));
}

/** Wall-clock time in the desk zone, such as 10:30 AM. */
export function formatClock(iso: string, timeZone = DESK_TIME_ZONE): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  })
    .format(date)
    .replace(/[\u202f\u00a0]/g, " ");
}

/** Instant for a civil time in the desk zone. */
export function zonedInstant(day: string, hour: number, minute: number, timeZone = DESK_TIME_ZONE): string {
  if (!isDay(day) || !Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error(`Invalid zoned time: ${day} ${hour}:${minute}`);
  }
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  let utc = Date.UTC(year, month - 1, date, hour, minute, 0);
  for (let pass = 0; pass < 3; pass += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(utc)).map((part) => [part.type, part.value]));
    const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    const wanted = Date.UTC(year, month - 1, date, hour, minute);
    const delta = wanted - asUtc;
    if (delta === 0) break;
    utc += delta;
  }
  return new Date(utc).toISOString();
}

export function formatInstant(iso: string, timeZone = DESK_TIME_ZONE): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return rounded === 1 ? "1 hour" : `${text} hours`;
}

export function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}
