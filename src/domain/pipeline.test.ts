import { describe, expect, it } from "vitest";
import { createDemoSnapshot } from "../data/seed.ts";
import { dealLabel, movePipeline, needsAction, pipelineHealth, viewStage } from "./pipeline.ts";
import type { Lead } from "./types.ts";

const NOW = new Date("2026-12-02T20:00:00.000Z");
const TODAY = "2026-12-02";

function ids() {
  let n = 0;
  return () => `id_${n++}`;
}

describe("pipeline board", () => {
  const snapshot = createDemoSnapshot(NOW);

  it("maps outreach stages onto the sales board", () => {
    const stageOf = (name: string) => viewStage(snapshot.leads.find((lead) => lead.businessName === name) as Lead);
    expect(stageOf("Prairie Home Plumbing")).toBe("Queued");
    expect(stageOf("Northbank Plumbing")).toBe("Contacted");
    expect(stageOf("Rainshadow Roofing")).toBe("Call booked");
    expect(stageOf("Orchard Street Plumbing")).toBe("Proposal sent");
    expect(stageOf("Cedar and Pine Roofing")).toBe("Won");
    expect(stageOf("Columbia Gorge Painting")).toBe("Lost");
    expect(stageOf("Mill Plain Painting")).toBe("Opt-out");
  });

  it("prices setup and care without a long dash", () => {
    const rain = snapshot.leads.find((lead) => lead.businessName === "Rainshadow Roofing") as Lead;
    expect(dealLabel(rain)).toBe("$900 + $300/mo");
    expect(dealLabel(rain)).not.toMatch(/[\u2013\u2014]/);
    const health = pipelineHealth(snapshot.leads, TODAY);
    expect(health.openValue).toBeGreaterThan(0);
    expect(health.weighted).toBeGreaterThan(0);
    expect(health.weighted).toBeLessThan(health.openValue);
    expect(health.replyRate).not.toBeNull();
    expect(health.bookedRate).not.toBeNull();
    expect(health.needsAction).toBeGreaterThan(0);
    expect(health.cadence).toBeGreaterThan(0);
  });

  it("flags an overdue cadence touch", () => {
    const fern = snapshot.leads.find((lead) => lead.businessName === "Fern and Field Landscapes") as Lead;
    expect(needsAction(fern, TODAY)).toBe(true);
  });

  it("marks a deal lost with a reason and refuses to reopen an opt-out", () => {
    const prairie = snapshot.leads.find((lead) => lead.businessName === "Prairie Home Plumbing") as Lead;
    const lost = movePipeline(prairie, "Lost", NOW, ids(), "Budget");
    expect(lost.ok).toBe(true);
    if (!lost.ok) return;
    expect(lost.value.stage).toBe("Skipped");
    expect(lost.value.salesStage).toBe("Lost");
    expect(lost.value.skippedReason).toBe("Budget");
    const opted = snapshot.leads.find((lead) => lead.businessName === "Mill Plain Painting") as Lead;
    const reopened = movePipeline(opted, "Contacted", NOW, ids());
    expect(reopened.ok).toBe(false);
  });
});
