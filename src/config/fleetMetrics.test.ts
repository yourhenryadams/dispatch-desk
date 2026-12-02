import { describe, expect, it } from "vitest";
import { createDemoSnapshot } from "../data/seed.ts";
import {
  addCustomMetric,
  defaultFleetPrefs,
  defaultVisibleIds,
  FLEET_METRICS,
  formatMetric,
  loadFleetPrefs,
  MAX_VISIBLE_METRICS,
  MIN_VISIBLE_METRICS,
  readMetric,
  sanitizeFleetPrefs,
  toggleMetric,
  visibleMetrics,
} from "./fleetMetrics.ts";

const NOW = new Date("2026-12-02T20:00:00.000Z");

describe("fleet metric registry", () => {
  it("shows leads, estimates, and overnight replies by default", () => {
    expect(defaultVisibleIds()).toEqual(["leads_emailed", "estimates_sent", "overnight_replies"]);
    expect(defaultVisibleIds().length).toBeGreaterThanOrEqual(MIN_VISIBLE_METRICS);
    expect(defaultVisibleIds().length).toBeLessThanOrEqual(MAX_VISIBLE_METRICS);
    expect(FLEET_METRICS.map((metric) => metric.label)).toEqual([
      "Leads emailed",
      "Estimates sent",
      "Overnight replies",
      "Follow-ups sent",
      "Calls booked",
      "Reviews requested",
      "Avg reply time",
    ]);
    expect(FLEET_METRICS.every((metric) => metric.adapterField && metric.extractor && metric.description)).toBe(true);
    expect(FLEET_METRICS.map((metric) => metric.label).join(" ")).not.toMatch(/[\u2013\u2014]/);
  });

  it("keeps a card between two and four metrics", () => {
    const defaults = defaultVisibleIds();
    expect(toggleMetric(defaults, "calls_booked", true)).toEqual([...defaults, "calls_booked"]);
    const full = [...defaults, "calls_booked"];
    expect(toggleMetric(full, "reviews_requested", true)).toEqual(full);
    expect(toggleMetric(defaults, "leads_emailed", false)).toEqual(["estimates_sent", "overnight_replies"]);
    expect(toggleMetric(["estimates_sent", "overnight_replies"], "overnight_replies", false)).toEqual([
      "estimates_sent",
      "overnight_replies",
    ]);
    expect(toggleMetric(full, "calls_booked", false)).toEqual(defaults);
  });

  it("formats counts and durations without a long dash", () => {
    expect(formatMetric("count", 1400)).toBe("1,400");
    expect(formatMetric("duration", 14)).toBe("14 min");
    expect(formatMetric("duration", 80)).toBe("1h 20m");
    expect(formatMetric("count", null)).toBe("Not yet");
    expect(formatMetric("percentage", 42)).toBe("42%");
    expect(formatMetric("currency", 300)).toBe("$300");
  });

  it("reads a metric through its adapter field", () => {
    const metric = FLEET_METRICS.find((item) => item.id === "estimates_sent");
    if (!metric) throw new Error("missing estimates");
    expect(readMetric(metric, { estimates_sent: 34 })).toBe(34);
    expect(readMetric(metric, {})).toBeNull();
  });

  it("adds a custom label, persists the choice, and resets", () => {
    const added = addCustomMetric(defaultFleetPrefs(), "Jobs won");
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.prefs.custom[0]?.label).toBe("Jobs won");
    expect(added.prefs.visibleIds).toContain(added.prefs.custom[0]?.id);
    expect(visibleMetrics(added.prefs).map((metric) => metric.label)).toEqual([
      "Leads emailed",
      "Estimates sent",
      "Overnight replies",
      "Jobs won",
    ]);
    const blocked = addCustomMetric(added.prefs, "Jobs won");
    expect(blocked.ok).toBe(false);
    const memory = new MemoryStorage();
    expect(loadFleetPrefs(memory).visibleIds).toEqual(defaultVisibleIds());
    memory.setItem("ctd-fleet-metrics-v1", JSON.stringify(added.prefs));
    expect(loadFleetPrefs(memory).custom[0]?.label).toBe("Jobs won");
    expect(sanitizeFleetPrefs({ visibleIds: ["nope"], custom: [] }).visibleIds).toEqual(defaultVisibleIds().slice(0, 2));
  });

  it("gives each demo shop its own month of work", () => {
    const snapshot = createDemoSnapshot(NOW);
    const cedar = snapshot.bots.find((bot) => bot.shopName === "Cedar and Pine Roofing");
    const ridge = snapshot.bots.find((bot) => bot.shopName === "Ridge Electric");
    const fircrest = snapshot.bots.find((bot) => bot.shopName === "Fircrest HVAC");
    expect(cedar?.metrics).toMatchObject({ leads_emailed: 86, estimates_sent: 34, overnight_replies: 22 });
    expect(ridge?.metrics).toMatchObject({ leads_emailed: 19, estimates_sent: 6, overnight_replies: 2, avg_reply_time: 47 });
    expect(fircrest?.metrics.leads_emailed).toBe(6);
    expect(snapshot.bots.every((bot) => typeof bot.metrics.estimates_sent === "number")).toBe(true);
  });
});

class MemoryStorage {
  private bag = new Map<string, string>();
  getItem(key: string) {
    return this.bag.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.bag.set(key, value);
  }
}
