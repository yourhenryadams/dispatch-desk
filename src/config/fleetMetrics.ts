export const MIN_VISIBLE_METRICS = 2;
export const MAX_VISIBLE_METRICS = 4;

export type MetricFormat = "count" | "duration" | "currency" | "percentage";

export type FleetTelemetry = Record<string, number>;

export type FleetMetricDefinition = {
  id: string;
  label: string;
  format: MetricFormat;
  defaultVisible: boolean;
  /** Key on the raw telemetry bag returned by a data adapter. */
  adapterField?: string;
  extractor?: (telemetry: FleetTelemetry) => number | null;
  description: string;
};

export type CustomFleetMetric = {
  id: string;
  label: string;
};

export type FleetPrefs = {
  visibleIds: string[];
  custom: CustomFleetMetric[];
};

const fromField =
  (field: string) =>
  (telemetry: FleetTelemetry): number | null => {
    const value = telemetry[field];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };

export const FLEET_METRICS: readonly FleetMetricDefinition[] = [
  {
    id: "leads_emailed",
    label: "Leads emailed",
    format: "count",
    defaultVisible: true,
    adapterField: "leads_emailed",
    extractor: fromField("leads_emailed"),
    description: "New shop inquiries the bot emailed this month.",
  },
  {
    id: "estimates_sent",
    label: "Estimates sent",
    format: "count",
    defaultVisible: true,
    adapterField: "estimates_sent",
    extractor: fromField("estimates_sent"),
    description: "Estimates the shop sent after a lead came in.",
  },
  {
    id: "overnight_replies",
    label: "Overnight replies",
    format: "count",
    defaultVisible: true,
    adapterField: "overnight_replies",
    extractor: fromField("overnight_replies"),
    description: "Replies drafted between 7pm and 7am.",
  },
  {
    id: "follow_ups_sent",
    label: "Follow-ups sent",
    format: "count",
    defaultVisible: false,
    adapterField: "follow_ups_sent",
    extractor: fromField("follow_ups_sent"),
    description: "Second and later notes sent to open leads.",
  },
  {
    id: "calls_booked",
    label: "Calls booked",
    format: "count",
    defaultVisible: false,
    adapterField: "calls_booked",
    extractor: fromField("calls_booked"),
    description: "Video or phone calls put on the calendar.",
  },
  {
    id: "reviews_requested",
    label: "Reviews requested",
    format: "count",
    defaultVisible: false,
    adapterField: "reviews_requested",
    extractor: fromField("reviews_requested"),
    description: "Review asks sent after a finished job.",
  },
  {
    id: "avg_reply_time",
    label: "Avg reply time",
    format: "duration",
    defaultVisible: false,
    adapterField: "avg_reply_time",
    extractor: fromField("avg_reply_time"),
    description: "Typical minutes from a new email to the first reply.",
  },
];

export type VisibleMetric = {
  id: string;
  label: string;
  format: MetricFormat;
  adapterField?: string;
  extractor?: (telemetry: FleetTelemetry) => number | null;
};

export function defaultVisibleIds(): string[] {
  return FLEET_METRICS.filter((metric) => metric.defaultVisible).map((metric) => metric.id);
}

export function defaultFleetPrefs(): FleetPrefs {
  return { visibleIds: defaultVisibleIds(), custom: [] };
}

export function readMetric(metric: VisibleMetric, telemetry: FleetTelemetry | undefined): number | null {
  const bag = telemetry ?? {};
  if (metric.extractor) return metric.extractor(bag);
  const key = metric.adapterField ?? metric.id;
  const value = bag[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function formatMetric(format: MetricFormat, value: number | null): string {
  if (value === null) return "Not yet";
  if (format === "count") return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.round(value));
  if (format === "percentage") return `${Math.round(value)}%`;
  if (format === "currency") {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Math.round(value));
  }
  const minutes = Math.max(0, Math.round(value));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

export function visibleMetrics(prefs: FleetPrefs): VisibleMetric[] {
  const safe = sanitizeFleetPrefs(prefs);
  const builtins = FLEET_METRICS.filter((metric) => safe.visibleIds.includes(metric.id));
  const custom = safe.custom
    .filter((metric) => safe.visibleIds.includes(metric.id))
    .map((metric) => ({ id: metric.id, label: metric.label, format: "count" as const }));
  return [...builtins, ...custom];
}

export function toggleMetric(visibleIds: readonly string[], id: string, checked: boolean): string[] {
  if (checked) {
    if (visibleIds.includes(id) || visibleIds.length >= MAX_VISIBLE_METRICS) return [...visibleIds];
    return [...visibleIds, id];
  }
  if (!visibleIds.includes(id) || visibleIds.length <= MIN_VISIBLE_METRICS) return [...visibleIds];
  return visibleIds.filter((item) => item !== id);
}

export function addCustomMetric(prefs: FleetPrefs, label: string): { ok: true; prefs: FleetPrefs } | { ok: false; message: string } {
  const clean = label.trim().replace(/\s+/g, " ");
  if (!clean) return { ok: false, message: "Enter a label." };
  if (clean.length > 32) return { ok: false, message: "Keep the label under 32 characters." };
  if (/[\u2013\u2014]/.test(clean)) return { ok: false, message: "Use a hyphen, not a long dash." };
  const names = [...FLEET_METRICS.map((metric) => metric.label), ...prefs.custom.map((metric) => metric.label)];
  if (names.some((name) => name.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, message: "That metric is already listed." };
  }
  const id = customMetricId(clean, [...FLEET_METRICS.map((metric) => metric.id), ...prefs.custom.map((metric) => metric.id)]);
  const visibleIds = prefs.visibleIds.length < MAX_VISIBLE_METRICS ? [...prefs.visibleIds, id] : [...prefs.visibleIds];
  return { ok: true, prefs: { visibleIds, custom: [...prefs.custom, { id, label: clean }] } };
}

export function sanitizeFleetPrefs(value: unknown): FleetPrefs {
  const known = new Set(FLEET_METRICS.map((metric) => metric.id));
  const record = value && typeof value === "object" ? (value as { visibleIds?: unknown; custom?: unknown }) : {};
  const custom: CustomFleetMetric[] = [];
  if (Array.isArray(record.custom)) {
    for (const item of record.custom) {
      if (!item || typeof item !== "object") continue;
      const id = "id" in item && typeof item.id === "string" ? item.id : "";
      const label = "label" in item && typeof item.label === "string" ? item.label.trim() : "";
      if (!id.startsWith("custom_") || !label || label.length > 32 || /[\u2013\u2014]/.test(label)) continue;
      if (custom.some((metric) => metric.id === id)) continue;
      custom.push({ id, label });
    }
  }
  const allowed = new Set([...known, ...custom.map((metric) => metric.id)]);
  const visibleIds: string[] = [];
  if (Array.isArray(record.visibleIds)) {
    for (const id of record.visibleIds) {
      if (typeof id === "string" && allowed.has(id) && !visibleIds.includes(id)) visibleIds.push(id);
    }
  }
  if (visibleIds.length < MIN_VISIBLE_METRICS) {
    for (const id of defaultVisibleIds()) {
      if (!visibleIds.includes(id)) visibleIds.push(id);
      if (visibleIds.length >= MIN_VISIBLE_METRICS) break;
    }
  }
  return { visibleIds: visibleIds.slice(0, MAX_VISIBLE_METRICS), custom };
}

export function parseTelemetry(value: unknown): FleetTelemetry {
  const out: FleetTelemetry = {};
  for (const metric of FLEET_METRICS) out[metric.id] = 0;
  if (!value || typeof value !== "object") return out;
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "number" && Number.isFinite(item)) out[key] = item;
  }
  return out;
}

const PREF_KEY = "ctd-fleet-metrics-v1";

export function loadFleetPrefs(storage: Pick<Storage, "getItem"> | null): FleetPrefs {
  if (!storage) return defaultFleetPrefs();
  const raw = storage.getItem(PREF_KEY);
  if (!raw) return defaultFleetPrefs();
  try {
    return sanitizeFleetPrefs(JSON.parse(raw));
  } catch {
    return defaultFleetPrefs();
  }
}

export function saveFleetPrefs(prefs: FleetPrefs, storage: Pick<Storage, "setItem"> | null): void {
  if (!storage) return;
  storage.setItem(PREF_KEY, JSON.stringify(sanitizeFleetPrefs(prefs)));
}

function customMetricId(label: string, existing: readonly string[]): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "metric";
  let id = `custom_${base}`;
  let n = 2;
  const taken = new Set(existing);
  while (taken.has(id)) {
    id = `custom_${base}_${n}`;
    n += 1;
  }
  return id;
}
