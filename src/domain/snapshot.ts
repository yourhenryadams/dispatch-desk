import { parseTelemetry } from "../config/fleetMetrics.ts";
import {
  isActivityKind,
  isArStanding,
  isCallChannel,
  isCallPurpose,
  lightFromLegacy,
  isPipelineStage,
  isStage,
  type Activity,
  type Appointment,
  type Bot,
  type DataMode,
  type DeskSnapshot,
  type Lead,
} from "./types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function strOrNull(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value === "string") return value;
  return undefined;
}

function parseActivity(value: unknown): Activity[] | null {
  if (!Array.isArray(value)) return null;
  const activity: Activity[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const id = str(item.id);
    const at = str(item.at);
    const kind = str(item.kind);
    const summary = str(item.summary);
    const detail = str(item.detail);
    if (!id || !at || !kind || !isActivityKind(kind) || summary === null || detail === null) return null;
    activity.push({ id, at, kind, summary, detail });
  }
  return activity;
}

export function parseLead(value: unknown): Lead | null {
  if (!isRecord(value)) return null;
  const id = str(value.id);
  const businessName = str(value.businessName);
  const contactName = str(value.contactName);
  const email = str(value.email);
  const phone = str(value.phone);
  const trade = str(value.trade);
  const city = str(value.city);
  const website = str(value.website);
  const stage = str(value.stage);
  const firstTouchDay = strOrNull(value.firstTouchDay);
  const lastTouchAt = strOrNull(value.lastTouchAt);
  const nextDueDay = strOrNull(value.nextDueDay);
  const optedOutAt = strOrNull(value.optedOutAt);
  const repliedAt = strOrNull(value.repliedAt);
  const sampleSentAt = strOrNull(value.sampleSentAt);
  const paidSetupDay = strOrNull(value.paidSetupDay);
  const tuningStartDay = strOrNull(value.tuningStartDay);
  const careStartDay = strOrNull(value.careStartDay);
  const skippedReason = str(value.skippedReason);
  const assignedBotId = strOrNull(value.assignedBotId);
  const source = str(value.source);
  const notes = str(value.notes);
  const activity = parseActivity(value.activity);
  if (
    !id ||
    !businessName ||
    contactName === null ||
    email === null ||
    phone === null ||
    trade === null ||
    city === null ||
    website === null ||
    !stage ||
    !isStage(stage) ||
    typeof value.attemptCount !== "number" ||
    !Number.isInteger(value.attemptCount) ||
    value.attemptCount < 0 ||
    firstTouchDay === undefined ||
    lastTouchAt === undefined ||
    nextDueDay === undefined ||
    typeof value.optedOut !== "boolean" ||
    optedOutAt === undefined ||
    repliedAt === undefined ||
    sampleSentAt === undefined ||
    paidSetupDay === undefined ||
    tuningStartDay === undefined ||
    careStartDay === undefined ||
    skippedReason === null ||
    assignedBotId === undefined ||
    typeof value.ownerHourlyRate !== "number" ||
    !Number.isFinite(value.ownerHourlyRate) ||
    source === null ||
    notes === null ||
    !activity
  ) {
    return null;
  }
  return {
    id,
    businessName,
    contactName,
    email,
    phone,
    trade,
    city,
    website,
    stage,
    attemptCount: value.attemptCount,
    firstTouchDay,
    lastTouchAt,
    nextDueDay,
    optedOut: value.optedOut,
    optedOutAt,
    repliedAt,
    sampleSentAt,
    paidSetupDay,
    tuningStartDay,
    careStartDay,
    skippedReason,
    assignedBotId,
    ownerHourlyRate: value.ownerHourlyRate,
    source,
    notes,
    activity,
    arStanding: typeof value.arStanding === "string" && isArStanding(value.arStanding) ? value.arStanding : null,
    setupStanding: value.setupStanding === "pending" || value.setupStanding === "overdue" ? value.setupStanding : null,
    salesStage: typeof value.salesStage === "string" && isPipelineStage(value.salesStage) ? value.salesStage : null,
    setupQuoteUsd: moneyOrNull(value.setupQuoteUsd),
    careQuoteUsd: moneyOrNull(value.careQuoteUsd),
  };
}

function moneyOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

export function parseBot(value: unknown): Bot | null {
  if (!isRecord(value)) return null;
  const id = str(value.id);
  const name = str(value.name);
  const shopName = str(value.shopName);
  const leadId = strOrNull(value.leadId);
  const health = str(value.health);
  const light = health ? lightFromLegacy(health) : null;
  const lastSuccessAt = strOrNull(value.lastSuccessAt);
  const lastError = str(value.lastError);
  const webhookUrl = str(value.webhookUrl);
  const authExpiresDay = strOrNull(value.authExpiresDay);
  const toolOne = str(value.toolOne);
  const toolTwo = str(value.toolTwo);
  if (
    !id ||
    !name ||
    !shopName ||
    leadId === undefined ||
    !light ||
    lastSuccessAt === undefined ||
    lastError === null ||
    typeof value.draftsThisMonth !== "number" ||
    typeof value.hoursSavedThisMonth !== "number" ||
    webhookUrl === null ||
    authExpiresDay === undefined ||
    !toolOne ||
    !toolTwo ||
    typeof value.toolsDelivered !== "boolean"
  ) {
    return null;
  }
  return {
    id,
    name,
    shopName,
    leadId,
    health: light,
    statusNote: typeof value.statusNote === "string" ? value.statusNote : "",
    weeklyHours: weekSeries(value.weeklyHours, value.hoursSavedThisMonth),
    lastSuccessAt,
    lastError,
    draftsThisMonth: value.draftsThisMonth,
    hoursSavedThisMonth: value.hoursSavedThisMonth,
    webhookUrl,
    authExpiresDay,
    toolOne,
    toolTwo,
    toolsDelivered: value.toolsDelivered,
    metrics: parseTelemetry(value.metrics),
  };
}

function weekSeries(value: unknown, total: unknown): number[] {
  if (Array.isArray(value) && value.length === 8 && value.every((item) => typeof item === "number" && Number.isFinite(item))) {
    return value;
  }
  const hours = typeof total === "number" && Number.isFinite(total) ? total : 0;
  const weights = [0.06, 0.08, 0.1, 0.12, 0.13, 0.15, 0.17, 0.19];
  const series = weights.map((weight) => Math.round(hours * weight * 10) / 10);
  const drift = Math.round((hours - series.reduce((sum, item) => sum + item, 0)) * 10) / 10;
  const last = series[7] ?? 0;
  series[7] = Math.round((last + drift) * 10) / 10;
  return series;
}

export function parseAppointment(value: unknown): Appointment | null {
  if (!isRecord(value)) return null;
  const id = str(value.id);
  const leadId = str(value.leadId);
  const at = str(value.at);
  const channel = str(value.channel);
  const purpose = str(value.purpose);
  const botId = value.botId === undefined || value.botId === null || value.botId === "" ? null : str(value.botId);
  const summary = value.summary === undefined || value.summary === "" ? undefined : str(value.summary);
  const guest = value.guest === undefined || value.guest === "" ? undefined : str(value.guest);
  if (
    !id ||
    leadId === null ||
    !at ||
    Number.isNaN(Date.parse(at)) ||
    !channel ||
    !isCallChannel(channel) ||
    !purpose ||
    !isCallPurpose(purpose) ||
    botId === undefined ||
    summary === null ||
    guest === null
  ) {
    return null;
  }
  return {
    id,
    leadId,
    at: new Date(at).toISOString(),
    channel,
    purpose,
    botId,
    ...(summary ? { summary } : {}),
    ...(guest ? { guest } : {}),
  };
}

function parseMode(value: unknown): DataMode | null {
  if (value === "demo" || value === "csv" || value === "bridge") return value;
  return null;
}

export function parseSnapshot(value: unknown): DeskSnapshot | null {
  if (!isRecord(value) || value.version !== 1) return null;
  const mode = parseMode(value.mode);
  const bridgeUrl = str(value.bridgeUrl);
  if (!mode || bridgeUrl === null || !Array.isArray(value.leads) || !Array.isArray(value.bots)) return null;
  const leads: Lead[] = [];
  for (const item of value.leads) {
    const lead = parseLead(item);
    if (!lead) return null;
    leads.push(lead);
  }
  const bots: Bot[] = [];
  for (const item of value.bots) {
    const bot = parseBot(item);
    if (!bot) return null;
    bots.push(bot);
  }
  const appointments: Appointment[] = [];
  if (value.appointments !== undefined) {
    if (!Array.isArray(value.appointments)) return null;
    for (const item of value.appointments) {
      const appointment = parseAppointment(item);
      if (!appointment) return null;
      appointments.push(appointment);
    }
  }
  return { version: 1, mode, bridgeUrl, leads, bots, appointments };
}
