export const TRADES = [
  "HVAC",
  "Plumbing",
  "Roofing",
  "Electrical",
  "Painting",
  "Landscaping",
] as const;

export type Trade = (typeof TRADES)[number];

export const STAGES = [
  "New Lead",
  "Stage 1 Intro",
  "Stage 2 Follow Up",
  "Stage 3 Final Note",
  "Replied",
  "Sample Sent",
  "Paid Setup",
  "30-Day Tuning",
  "Ongoing Care",
  "Opted Out",
  "Skipped",
] as const;

export type Stage = (typeof STAGES)[number];

export const OUTREACH_STAGES = [
  "New Lead",
  "Stage 1 Intro",
  "Stage 2 Follow Up",
  "Stage 3 Final Note",
] as const satisfies readonly Stage[];

export type OutreachStage = (typeof OUTREACH_STAGES)[number];

/** Stages an operator sets by hand. Cold touches only move through Log Attempt. Opt-out has its own lock. */
export const MANUAL_STAGES = [
  "Replied",
  "Sample Sent",
  "Paid Setup",
  "30-Day Tuning",
  "Ongoing Care",
  "Skipped",
] as const satisfies readonly Stage[];

export type ManualStage = (typeof MANUAL_STAGES)[number];

export const BOT_LIGHTS = ["Ready", "Active", "Warning", "Critical"] as const;

export type BotLight = (typeof BOT_LIGHTS)[number];

export const AR_STANDINGS = ["collected", "pending", "overdue"] as const;

export type ArStanding = (typeof AR_STANDINGS)[number];

export const ACTIVITY_KINDS = [
  "attempt",
  "reply",
  "stage",
  "note",
  "opt_out",
  "system",
] as const;

export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** Cold outreach stops after the third touch. */
export const ATTEMPT_CAP = 3;

export const SETUP_FEE_USD = 500;
export const CARE_FEE_USD = 300;

/** Owner time assumed when a CSV row leaves the rate blank. */
export const DEFAULT_OWNER_HOUR_USD = 95;

export const TOOL_AFTER_HOURS = "After-hours draft replies";
export const TOOL_MORNING_LIST = "Morning lead rundown";

export type Activity = {
  id: string;
  at: string;
  kind: ActivityKind;
  summary: string;
  detail: string;
};

export type Lead = {
  id: string;
  businessName: string;
  contactName: string;
  email: string;
  phone: string;
  trade: string;
  city: string;
  website: string;
  stage: Stage;
  attemptCount: number;
  firstTouchDay: string | null;
  lastTouchAt: string | null;
  nextDueDay: string | null;
  optedOut: boolean;
  optedOutAt: string | null;
  repliedAt: string | null;
  sampleSentAt: string | null;
  paidSetupDay: string | null;
  tuningStartDay: string | null;
  careStartDay: string | null;
  skippedReason: string;
  assignedBotId: string | null;
  ownerHourlyRate: number;
  source: string;
  notes: string;
  activity: Activity[];
  /** This month's care invoice. Null means collected when care is active. */
  arStanding: ArStanding | null;
  /** Open setup invoice. Null means no unpaid setup bill. */
  setupStanding: "pending" | "overdue" | null;
  /** Sales board stage. Null means derive it from the outreach stage. */
  salesStage: PipelineStage | null;
  /** Quoted setup. Null means the standard $500. */
  setupQuoteUsd: number | null;
  /** Quoted monthly care. Null means $300 once care is on the table, otherwise $0. */
  careQuoteUsd: number | null;
};

export const PIPELINE_STAGES = [
  "Queued",
  "Contacted",
  "Replied",
  "Call booked",
  "Proposal sent",
  "Won",
  "Lost",
  "Opt-out",
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const LOSS_REASONS = ["No reply after 3 touches", "Opt-out", "Timing", "Budget"] as const;

export type LossReason = (typeof LOSS_REASONS)[number];

export type Bot = {
  id: string;
  name: string;
  shopName: string;
  leadId: string | null;
  health: BotLight;
  statusNote: string;
  weeklyHours: number[];
  lastSuccessAt: string | null;
  lastError: string;
  draftsThisMonth: number;
  hoursSavedThisMonth: number;
  webhookUrl: string;
  authExpiresDay: string | null;
  toolOne: string;
  toolTwo: string;
  toolsDelivered: boolean;
  /** Shop-facing counts keyed by fleet metric id. Adapters fill this bag. */
  metrics: Record<string, number>;
};

export const CALL_CHANNELS = ["Video", "Phone"] as const;

export type CallChannel = (typeof CALL_CHANNELS)[number];

export const CALL_PURPOSES = ["Demo", "Setup", "Check-in"] as const;

export type CallPurpose = (typeof CALL_PURPOSES)[number];

/** Remote only. The desk does not schedule in-person visits. */
export type Appointment = {
  id: string;
  leadId: string;
  at: string;
  channel: CallChannel;
  purpose: CallPurpose;
  /** Fleet bot covering the call. Null means unassigned. */
  botId: string | null;
  /** Calendar title used when the call has no shop row yet. */
  summary?: string;
  /** Calendar guest used when the call has no shop row yet. */
  guest?: string;
};

export type DataMode = "demo" | "csv" | "bridge";

export type DeskSnapshot = {
  version: 1;
  mode: DataMode;
  bridgeUrl: string;
  leads: Lead[];
  bots: Bot[];
  appointments: Appointment[];
};

export function isTrade(value: string): value is Trade {
  return (TRADES as readonly string[]).includes(value);
}

export function isStage(value: string): value is Stage {
  return (STAGES as readonly string[]).includes(value);
}

export function isOutreachStage(stage: Stage): stage is OutreachStage {
  return (OUTREACH_STAGES as readonly string[]).includes(stage);
}

export function isManualStage(stage: Stage): stage is ManualStage {
  return (MANUAL_STAGES as readonly string[]).includes(stage);
}

export function isBotLight(value: string): value is BotLight {
  return (BOT_LIGHTS as readonly string[]).includes(value);
}

export function isPipelineStage(value: string): value is PipelineStage {
  return (PIPELINE_STAGES as readonly string[]).includes(value);
}

export function isArStanding(value: string): value is ArStanding {
  return (AR_STANDINGS as readonly string[]).includes(value);
}

/** Older desk snapshots used three heartbeat names. */
export function lightFromLegacy(value: string): BotLight | null {
  if (isBotLight(value)) return value;
  if (value === "Healthy") return "Active";
  if (value === "Auth Expiring") return "Warning";
  if (value === "Error") return "Critical";
  return null;
}

export function isActivityKind(value: string): value is ActivityKind {
  return (ACTIVITY_KINDS as readonly string[]).includes(value);
}

export function isCallChannel(value: string): value is CallChannel {
  return (CALL_CHANNELS as readonly string[]).includes(value);
}

export function isCallPurpose(value: string): value is CallPurpose {
  return (CALL_PURPOSES as readonly string[]).includes(value);
}
