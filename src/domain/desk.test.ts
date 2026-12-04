import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addNote,
  advanceStage,
  applyCsvLeads,
  lockOptOut,
  logAttempt,
  logReply,
  mergeImportedLead,
} from "./actions.ts";
import { finalWindow, needsTouch, readCadence } from "./cadence.ts";
import { dueSentence } from "./copy.ts";
import { exportOutreachCsv, importOutreachCsv, OUTREACH_COLUMNS } from "./csv.ts";
import { appointmentsForDay, assignAppointmentBot } from "./appointments.ts";
import { addDays, calendarDay, formatClock, todayInDesk, zonedInstant } from "./dates.ts";
import { countLights, drawerStatusAlert, healthFromSignals, lightNote } from "./health.ts";
import { hoursSaved, monthMoney, owedLines, receivables } from "./money.ts";
import { supportRows } from "./support.ts";
import { roiLines } from "./roi.ts";
import { parseSnapshot } from "./snapshot.ts";
import { ATTEMPT_CAP, type Lead } from "./types.ts";
import { createDemoSnapshot } from "../data/seed.ts";

const NOW = new Date("2026-12-02T20:00:00.000Z");
const TODAY = "2026-12-02";

function ids() {
  let n = 0;
  return () => {
    n += 1;
    return `id_${n}`;
  };
}

function lead(overrides: Partial<Lead> = {}): Lead {
  return {
    id: "lead_test",
    businessName: "Test Shop",
    contactName: "Ada Quinn",
    email: "ada@testshop.example",
    phone: "(360) 555-0100",
    trade: "HVAC",
    city: "Camas",
    website: "https://testshop.example",
    stage: "New Lead",
    attemptCount: 0,
    firstTouchDay: null,
    lastTouchAt: null,
    nextDueDay: TODAY,
    optedOut: false,
    optedOutAt: null,
    repliedAt: null,
    sampleSentAt: null,
    paidSetupDay: null,
    tuningStartDay: null,
    careStartDay: null,
    skippedReason: "",
    assignedBotId: null,
    ownerHourlyRate: 95,
    source: "Clark County list",
    notes: "",
    activity: [],
    arStanding: null,
    setupStanding: null,
    salesStage: null,
    setupQuoteUsd: null,
    careQuoteUsd: null,
    ...overrides,
  };
}

describe("3-attempt cadence", () => {
  it("schedules day 0, day 5, and the day 12 window, then closes", () => {
    const makeId = ids();
    const first = logAttempt(lead(), NOW, makeId);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.attemptCount).toBe(1);
    expect(first.value.stage).toBe("Stage 1 Intro");
    expect(first.value.firstTouchDay).toBe(TODAY);
    expect(first.value.nextDueDay).toBe("2026-12-07");

    const second = logAttempt(first.value, NOW, makeId);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.stage).toBe("Stage 2 Follow Up");
    expect(second.value.nextDueDay).toBe("2026-12-14");

    const third = logAttempt(second.value, NOW, makeId);
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    expect(third.value.attemptCount).toBe(ATTEMPT_CAP);
    expect(third.value.stage).toBe("Stage 3 Final Note");
    expect(third.value.nextDueDay).toBeNull();
    expect(needsTouch(third.value, TODAY)).toBe(false);

    const fourth = logAttempt(third.value, NOW, makeId);
    expect(fourth).toEqual({ ok: false, reason: "attempt_cap" });
  });

  it("refuses a cold attempt after the shop has replied", () => {
    const replied = logReply(lead({ stage: "Stage 1 Intro", attemptCount: 1, firstTouchDay: "2026-11-27" }), NOW, ids());
    expect(replied.ok).toBe(true);
    if (!replied.ok) return;
    expect(replied.value.stage).toBe("Replied");
    expect(replied.value.nextDueDay).toBeNull();
    expect(logAttempt(replied.value, NOW, ids())).toEqual({ ok: false, reason: "not_in_cadence" });
  });

  it("marks day 0 and day 5 as due, and only opens the final note on day 12", () => {
    const introDue = lead({ stage: "New Lead", attemptCount: 0, nextDueDay: TODAY });
    expect(needsTouch(introDue, TODAY)).toBe(true);
    expect(needsTouch(introDue, "2026-12-01")).toBe(false);

    const followUp = lead({
      stage: "Stage 1 Intro",
      attemptCount: 1,
      firstTouchDay: "2026-11-27",
      nextDueDay: "2026-12-02",
    });
    expect(readCadence(followUp, TODAY).state).toBe("due");
    expect(needsTouch(followUp, "2026-12-01")).toBe(false);

    const beforeWindow = lead({
      stage: "Stage 2 Follow Up",
      attemptCount: 2,
      firstTouchDay: "2026-11-21",
      nextDueDay: addDays("2026-11-21", 12),
    });
    expect(daysLabel(beforeWindow)).toBe(11);
    expect(needsTouch(beforeWindow, TODAY)).toBe(false);
    expect(readCadence(beforeWindow, TODAY).inFinalWindow).toBe(false);

    for (const offset of [12, 13, 14]) {
      const firstTouch = addDays(TODAY, -offset);
      const current = lead({
        stage: "Stage 2 Follow Up",
        attemptCount: 2,
        firstTouchDay: firstTouch,
        nextDueDay: addDays(firstTouch, 12),
      });
      expect(needsTouch(current, TODAY)).toBe(true);
      expect(readCadence(current, TODAY).inFinalWindow).toBe(true);
      const window = finalWindow(firstTouch);
      expect(TODAY >= window.start && TODAY <= window.end).toBe(true);
    }

    const pastWindow = lead({
      stage: "Stage 2 Follow Up",
      attemptCount: 2,
      firstTouchDay: addDays(TODAY, -15),
      nextDueDay: addDays(addDays(TODAY, -15), 12),
    });
    expect(needsTouch(pastWindow, TODAY)).toBe(true);
    expect(readCadence(pastWindow, TODAY).inFinalWindow).toBe(false);
    expect(dueSentence(pastWindow, TODAY)).toBe("Final note is past the day 12 to 14 window and still unsent.");
  });
});

function daysLabel(current: Lead): number {
  return readCadence(current, TODAY).elapsedDay ?? -1;
}

describe("permanent opt-out", () => {
  it("locks the shop, clears the next touch, and refuses every later attempt", () => {
    const makeId = ids();
    const locked = lockOptOut(
      lead({ stage: "Stage 1 Intro", attemptCount: 1, firstTouchDay: "2026-11-27", nextDueDay: TODAY }),
      NOW,
      makeId,
    );
    expect(locked.ok).toBe(true);
    if (!locked.ok) return;
    expect(locked.value.optedOut).toBe(true);
    expect(locked.value.stage).toBe("Opted Out");
    expect(locked.value.nextDueDay).toBeNull();
    expect(locked.value.activity.at(-1)?.kind).toBe("opt_out");

    const again = lockOptOut(locked.value, NOW, makeId);
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.value.activity).toHaveLength(locked.value.activity.length);
    expect(logAttempt(again.value, NOW, makeId)).toEqual({ ok: false, reason: "opted_out" });
    expect(advanceStage(again.value, "Replied", NOW, makeId)).toEqual({ ok: false, reason: "opted_out" });
    expect(needsTouch(again.value, TODAY)).toBe(false);
  });

  it("keeps the lock when a reply arrives and when a CSV tries to clear it", () => {
    const locked = lockOptOut(lead(), NOW, ids());
    expect(locked.ok).toBe(true);
    if (!locked.ok) return;
    const reply = logReply(locked.value, NOW, ids(), "They wrote back anyway.");
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    expect(reply.value.stage).toBe("Opted Out");
    expect(reply.value.optedOut).toBe(true);
    expect(reply.value.activity.at(-1)?.summary).toBe("Reply logged. Opt-out stays locked.");

    const imported = mergeImportedLead(locked.value, lead({ stage: "New Lead", attemptCount: 0, optedOut: false }));
    expect(imported.optedOut).toBe(true);
    expect(imported.stage).toBe("Opted Out");
    expect(imported.nextDueDay).toBeNull();
  });

  it("keeps an opted-out shop that a later file drops, and will not lower the attempt count", () => {
    const opted = lead({ id: "lead_keep", businessName: "Kept Painting", stage: "Opted Out", optedOut: true, attemptCount: 2 });
    const stale = lead({ id: "lead_keep", businessName: "Kept Painting", stage: "Stage 1 Intro", attemptCount: 1, optedOut: false });
    const merged = applyCsvLeads([opted], [stale, lead({ id: "lead_new", businessName: "New Electric" })]);
    const kept = merged.find((item) => item.id === "lead_keep");
    expect(kept?.optedOut).toBe(true);
    expect(kept?.attemptCount).toBe(2);
    expect(merged.some((item) => item.id === "lead_new")).toBe(true);

    const dropped = applyCsvLeads([opted], [lead({ id: "lead_other", businessName: "Other HVAC" })]);
    expect(dropped.some((item) => item.id === "lead_keep" && item.optedOut)).toBe(true);
  });

  it("does not treat opt-out as a normal stage change", () => {
    expect(advanceStage(lead(), "Opted Out", NOW, ids())).toEqual({ ok: false, reason: "bad_stage" });
  });
});

describe("notes, replies, and paid stages", () => {
  it("rejects an empty note and keeps notes on an opted-out shop", () => {
    expect(addNote(lead(), "   ", NOW, ids())).toEqual({ ok: false, reason: "note_empty" });
    const locked = lockOptOut(lead(), NOW, ids());
    if (!locked.ok) return;
    const noted = addNote(locked.value, "Left the list on request.", NOW, ids());
    expect(noted.ok).toBe(true);
    if (!noted.ok) return;
    expect(noted.value.notes).toBe("Left the list on request.");
    expect(noted.value.optedOut).toBe(true);
  });

  it("starts the tuning clock and the care fee on the matching stages", () => {
    const paid = advanceStage(lead({ stage: "Sample Sent", attemptCount: 1 }), "Paid Setup", NOW, ids());
    expect(paid.ok).toBe(true);
    if (!paid.ok) return;
    expect(paid.value.paidSetupDay).toBe(TODAY);
    expect(paid.value.tuningStartDay).toBeNull();

    const tuning = advanceStage(paid.value, "30-Day Tuning", NOW, ids());
    expect(tuning.ok).toBe(true);
    if (!tuning.ok) return;
    expect(tuning.value.tuningStartDay).toBe(TODAY);

    const care = advanceStage(tuning.value, "Ongoing Care", NOW, ids());
    expect(care.ok).toBe(true);
    if (!care.ok) return;
    expect(care.value.careStartDay).toBe(TODAY);
    expect(care.value.activity.at(-1)?.summary).toBe("Ongoing Care started at $300 a month.");
  });
});

describe("outreach.csv", () => {
  const header = OUTREACH_COLUMNS.join(",");

  it("maps the live status and tone columns, including opt-out and row errors", () => {
    const csv = [
      `\uFEFF${header}`,
      `"ellen@northbank.example","Northbank Plumbing, LLC",Ellen,Washougal,Plumbing,https://northbank.example,Referral,contacted,1,2026-11-27,1,0,,,0,,,"Said ""call after lunch""${"\n"}Second line",2026-11-27T20:00:00.000Z`,
      `robin@mill.example,Mill Plain Painting,Robin,Vancouver,Painting,https://mill.example,List,contacted,1,2026-11-24,1,0,,,1,2026-11-26,,Stop,2026-11-26T20:00:00.000Z`,
      `ada@stage.example,Bad Stage,Ada,Camas,HVAC,https://stage.example,List,warm,0,,,,0,,,0,,,Note,2026-11-01T20:00:00.000Z`,
      `ada@count.example,Bad Count,Ada,Camas,HVAC,https://count.example,List,pending_draft,no,,,,0,,,0,,,Note,2026-11-01T20:00:00.000Z`,
      `ellen@northbank.example,Duplicate,Ada,Camas,HVAC,https://dup.example,List,pending_draft,0,,,,0,,,0,,,Note,2026-11-01T20:00:00.000Z`,
    ].join("\r\n");

    const result = importOutreachCsv(csv);
    expect(result.leads.map((item) => item.email)).toEqual(["ellen@northbank.example", "robin@mill.example"]);
    const comma = result.leads[0];
    expect(comma?.businessName).toBe("Northbank Plumbing, LLC");
    expect(comma?.stage).toBe("Stage 1 Intro");
    expect(comma?.notes).toBe('Said "call after lunch"\nSecond line');
    expect(comma?.nextDueDay).toBe("2026-12-02");
    expect(comma?.id).toBe("ellen@northbank.example");
    const opted = result.leads[1];
    expect(opted?.optedOut).toBe(true);
    expect(opted?.stage).toBe("Opted Out");
    expect(opted?.nextDueDay).toBeNull();
    expect(result.issues.map((issue) => issue.message)).toEqual([
      'status "warm" is not one of contacted, skipped, replied, opted_out, client, pending_draft.',
      "attempts must be a whole number from 0 up.",
      "Duplicate email ellen@northbank.example.",
    ]);
  });

  it("round-trips a stage 2 shop and an ongoing care shop", () => {
    const original = lead({
      id: "ellen@northbank.example",
      email: "ellen@northbank.example",
      businessName: "Northbank Plumbing, LLC",
      notes: 'Said "later"\nThen paused',
      stage: "Stage 2 Follow Up",
      attemptCount: 2,
      firstTouchDay: "2026-11-20",
      lastTouchAt: "2026-11-25T20:00:00.000Z",
      source: "Referral",
      activity: [],
    });
    const care = lead({
      id: "dispatch@gorgemechanical.example",
      email: "dispatch@gorgemechanical.example",
      businessName: "Gorge Mechanical HVAC",
      stage: "Ongoing Care",
      attemptCount: 2,
      notes: "Ask Dean to reconnect.",
      activity: [],
    });
    const imported = importOutreachCsv(exportOutreachCsv([original, care], NOW));
    expect(imported.issues).toEqual([]);
    expect(imported.leads[0]).toMatchObject({
      id: "ellen@northbank.example",
      stage: "Stage 2 Follow Up",
      attemptCount: 2,
      firstTouchDay: "2026-11-20",
      nextDueDay: "2026-12-02",
      notes: 'Said "later"\nThen paused',
      source: "Referral",
    });
    expect(imported.leads[1]).toMatchObject({
      businessName: "Gorge Mechanical HVAC",
      stage: "Ongoing Care",
      notes: "Ask Dean to reconnect.",
    });
  });

  it("reads the checked-in sample file", () => {
    const sample = readFileSync(new URL("../../examples/sample-outreach.csv", import.meta.url), "utf8");
    const imported = importOutreachCsv(sample);
    expect(imported.issues).toEqual([]);
    expect(imported.leads).toHaveLength(2);
    expect(imported.leads[0]?.businessName).toBe("Northbank Plumbing, LLC");
    expect(imported.leads[0]?.stage).toBe("Stage 1 Intro");
    expect(imported.leads[1]?.optedOut).toBe(true);
  });

  it("rejects a file that is missing the contract columns", () => {
    const result = importOutreachCsv("email,business_name\nellen@shop.example,Shop\n");
    expect(result.leads).toEqual([]);
    expect(result.issues[0]?.message).toContain("Missing columns:");
  });
});

describe("money, health, and ROI", () => {
  it("counts this month's setup cash, care MRR, and delivery margin", () => {
    const leads = [
      lead({ id: "a", paidSetupDay: "2026-12-01", stage: "Paid Setup" }),
      lead({ id: "b", paidSetupDay: "2026-11-02", stage: "Ongoing Care" }),
      lead({ id: "c", paidSetupDay: "2026-10-02", stage: "Ongoing Care" }),
      lead({ id: "d", stage: "Opted Out", optedOut: true, paidSetupDay: "2026-12-01" }),
    ];
    const money = monthMoney(leads, "2026-12");
    expect(money.setupCount).toBe(2);
    expect(money.setupCash).toBe(1000);
    expect(money.careCount).toBe(2);
    expect(money.mrr).toBe(600);
    expect(money.deliveryCost).toBe(2 * 3 * 80 + 2 * 80);
    expect(money.netMargin).toBe(1600 - money.deliveryCost);
  });

  it("shows a failed bot's status and reason on the shop drawer", () => {
    const ridge = {
      health: "Critical" as const,
      statusNote: "Morning run failed. Inbox auth refused.",
      lastError: "Morning run failed. Inbox auth refused.",
    };
    expect(drawerStatusAlert(ridge)).toEqual({
      health: "Critical",
      reason: lightNote(ridge),
    });
  });

  it("shows a warning reason from the note or the last error", () => {
    const fromError = {
      health: "Warning" as const,
      statusNote: "  ",
      lastError: "OAuth token expires in 36h. Re-auth before morning run.",
    };
    expect(drawerStatusAlert(fromError)).toEqual({
      health: "Warning",
      reason: "OAuth token expires in 36h. Re-auth before morning run.",
    });
    expect(drawerStatusAlert(fromError)?.reason).toBe(lightNote(fromError));
    expect(
      drawerStatusAlert({
        health: "Critical",
        statusNote: "Inbox auth refused.",
        lastError: "older error",
      })?.reason,
    ).toBe("Inbox auth refused.");
  });

  it("leaves healthy bots and blank failures off the drawer", () => {
    expect(drawerStatusAlert({ health: "Active", statusNote: "", lastError: "stale" })).toBeNull();
    expect(drawerStatusAlert({ health: "Ready", statusNote: "Fine", lastError: "" })).toBeNull();
    expect(drawerStatusAlert({ health: "Warning", statusNote: "   ", lastError: "  " })).toBeNull();
    expect(drawerStatusAlert({ health: "Critical", statusNote: "", lastError: "" })).toBeNull();
    expect(drawerStatusAlert(null)).toBeNull();
  });

  it("derives heartbeat state from auth, errors, and stale runs", () => {
    expect(
      healthFromSignals({
        now: NOW,
        lastSuccessAt: "2026-12-02T18:00:00.000Z",
        lastError: "",
        authExpiresDay: "2026-12-06",
      }),
    ).toBe("Warning");
    expect(
      healthFromSignals({
        now: NOW,
        lastSuccessAt: "2026-12-02T18:00:00.000Z",
        lastError: "Inbox refused the connection.",
        authExpiresDay: "2027-01-15",
      }),
    ).toBe("Critical");
    expect(
      healthFromSignals({
        now: NOW,
        lastSuccessAt: "2026-11-30T18:00:00.000Z",
        lastError: "",
        authExpiresDay: null,
      }),
    ).toBe("Critical");
    expect(
      healthFromSignals({
        now: NOW,
        lastSuccessAt: "2026-12-02T18:00:00.000Z",
        lastError: "",
        authExpiresDay: "2027-01-15",
      }),
    ).toBe("Active");
  });

  it("writes a three-line ROI proof without a monthly fee during tuning", () => {
    const tuning = lead({ businessName: "Harborlight HVAC", stage: "30-Day Tuning", ownerHourlyRate: 95 });
    const lines = roiLines(tuning, {
      id: "bot",
      name: "Harborlight inbox",
      shopName: "Harborlight HVAC",
      leadId: tuning.id,
      health: "Active",
      statusNote: "",
      weeklyHours: [0, 0, 0, 0, 0, 0, 0, 4],
      lastSuccessAt: NOW.toISOString(),
      lastError: "",
      draftsThisMonth: 26,
      hoursSavedThisMonth: 4,
      webhookUrl: "",
      authExpiresDay: null,
      toolOne: "After-hours draft replies",
      toolTwo: "Morning lead rundown",
      toolsDelivered: true,
      metrics: {},
    });
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain("$500");
    expect(lines.join(" ")).not.toMatch(/[\u2013\u2014]/);
    const care = roiLines(
      { ...tuning, stage: "Ongoing Care", businessName: "Ridge Electric", ownerHourlyRate: 90 },
      {
        id: "bot2",
        name: "Ridge inbox",
        shopName: "Ridge Electric",
        leadId: "lead_ridge",
        health: "Critical",
        statusNote: "Morning run failed. Inbox auth refused.",
        weeklyHours: [0, 0, 0, 0, 0, 0, 0, 0.5],
        lastSuccessAt: null,
        lastError: "down",
        draftsThisMonth: 3,
        hoursSavedThisMonth: 0.5,
        webhookUrl: "",
        authExpiresDay: null,
        toolOne: "After-hours draft replies",
        toolTwo: "Morning lead rundown",
        toolsDelivered: true,
        metrics: {},
      },
    );
    expect(care[2]).toContain("fee is ahead of the time saved");
  });
});

describe("demo snapshot", () => {
  const snapshot = createDemoSnapshot(NOW);

  it("is internally consistent on 2 Dec 2026", () => {
    expect(todayInDesk(NOW)).toBe(TODAY);
    expect(snapshot.mode).toBe("demo");
    const due = snapshot.leads.filter((item) => needsTouch(item, TODAY));
    expect(due.map((item) => item.id).sort()).toEqual(["lead_fern", "lead_northbank", "lead_prairie"]);
    expect(snapshot.leads.find((item) => item.id === "lead_millplain")?.optedOut).toBe(true);
    expect(snapshot.leads.every((item) => item.attemptCount <= 3)).toBe(true);
    expect(snapshot.leads.filter((item) => item.optedOut).every((item) => item.nextDueDay === null)).toBe(true);
    for (const bot of snapshot.bots) {
      expect(snapshot.leads.some((item) => item.id === bot.leadId)).toBe(true);
    }
    expect(countLights(snapshot.bots)).toEqual({ Ready: 1, Active: 3, Warning: 1, Critical: 1 });
    expect(snapshot.bots.find((item) => item.health === "Warning")?.statusNote).toBe(
      "OAuth token expires in 36h. Re-auth before morning run.",
    );
    expect(snapshot.bots.find((item) => item.health === "Critical")?.statusNote).toBe(
      "Morning run failed. Inbox auth refused.",
    );
    expect(receivables(snapshot.leads, "2026-12")).toEqual({ collected: 800, pending: 800, overdue: 300 });
    expect(owedLines(snapshot.leads)).toEqual([
      { leadId: "lead_ridge", businessName: "Ridge Electric", service: "Ongoing Care", amount: 300, standing: "overdue" },
      { leadId: "lead_gorge_mech", businessName: "Gorge Mechanical HVAC", service: "Ongoing Care", amount: 300, standing: "pending" },
      { leadId: "lead_orchard", businessName: "Orchard Street Plumbing", service: "Setup", amount: 500, standing: "pending" },
    ]);
    expect(supportRows(snapshot.leads, snapshot.bots).map((row) => ({
      businessName: row.businessName,
      light: row.light,
      plan: row.plan,
      support: row.support,
    }))).toEqual([
      {
        businessName: "Ridge Electric",
        light: "Critical",
        plan: "Ongoing Care",
        support: ["Inbox Triage", "Quote Drafts", "Morning Rundown", "BYOK Proofread"],
      },
      {
        businessName: "Gorge Mechanical HVAC",
        light: "Warning",
        plan: "Ongoing Care",
        support: ["Inbox Triage", "Quote Drafts", "Morning Rundown", "BYOK Proofread"],
      },
      {
        businessName: "Cedar and Pine Roofing",
        light: "Active",
        plan: "Ongoing Care",
        support: ["Inbox Triage", "Quote Drafts", "Morning Rundown", "BYOK Proofread"],
      },
      { businessName: "Fircrest HVAC", light: "Active", plan: "Setup", support: [] },
      {
        businessName: "Harborlight HVAC",
        light: "Active",
        plan: "Setup",
        support: ["Inbox Triage", "Quote Drafts", "Morning Rundown"],
      },
      {
        businessName: "Lacamas Roofing",
        light: "Ready",
        plan: "Setup",
        support: ["Inbox Triage", "Quote Drafts", "Morning Rundown"],
      },
    ]);
    expect(hoursSaved(snapshot.bots)).toBe(16.5);
    const money = monthMoney(snapshot.leads, "2026-12");
    expect(money.setupCash).toBe(500);
    expect(money.mrr).toBe(900);
    expect(money.netMargin).toBe(920);
    expect(parseSnapshot(snapshot)?.leads).toHaveLength(snapshot.leads.length);
    expect(parseSnapshot(snapshot)?.appointments).toEqual(snapshot.appointments);
    expect(parseSnapshot({ ...snapshot, appointments: undefined })?.appointments).toEqual([]);
    expect(formatClock(zonedInstant("2026-12-02", 10, 30))).toBe("10:30 AM");
    expect(formatClock(zonedInstant("2026-12-02", 14, 0))).toBe("2:00 PM");
    expect(formatClock(zonedInstant("2026-12-02", 16, 15))).toBe("4:15 PM");
    expect(calendarDay(zonedInstant("2026-12-02", 16, 15))).toBe("2026-12-02");
    expect(formatClock(zonedInstant("2026-07-02", 10, 30))).toBe("10:30 AM");
    expect(appointmentsForDay(snapshot.appointments, snapshot.leads, TODAY, NOW).map((row) => ({
      businessName: row.businessName,
      contactName: row.contactName,
      label: row.label,
      status: row.status,
      time: formatClock(row.at),
    }))).toEqual([
      { businessName: "Cedar and Pine Roofing", contactName: "Mara Ellison", label: "Phone · Check-in", status: "Done", time: "9:00 AM" },
      { businessName: "Orchard Street Plumbing", contactName: "Noah Blake", label: "Video · Demo", status: "Done", time: "10:30 AM" },
      { businessName: "Fircrest HVAC", contactName: "Leslie Tran", label: "Video · Setup", status: "Next", time: "2:00 PM" },
      { businessName: "Harborlight HVAC", contactName: "Morgan Hale", label: "Phone · Check-in", status: "Scheduled", time: "4:15 PM" },
    ]);
    expect(snapshot.appointments.every((item) => item.channel === "Video" || item.channel === "Phone")).toBe(true);
    const call = snapshot.appointments[1];
    const bot = snapshot.bots[0];
    if (!call || !bot) throw new Error("demo is missing a call or a bot");
    const assigned = assignAppointmentBot(snapshot.appointments, call.id, bot.id, snapshot.bots);
    expect(assigned.find((item) => item.id === call.id)?.botId).toBe(bot.id);
    expect(assigned.find((item) => item.id === snapshot.appointments[0]?.id)?.botId).toBe(snapshot.appointments[0]?.botId);
    const cleared = assignAppointmentBot(assigned, call.id, null, snapshot.bots);
    expect(cleared.find((item) => item.id === call.id)?.botId).toBeNull();
    expect(assignAppointmentBot(snapshot.appointments, call.id, "missing-bot", snapshot.bots)).toBe(snapshot.appointments);
    expect(assignAppointmentBot(snapshot.appointments, "missing-call", bot.id, snapshot.bots)).toBe(snapshot.appointments);
    const stored = parseSnapshot({ ...snapshot, appointments: assigned });
    expect(stored?.appointments.find((item) => item.id === call.id)?.botId).toBe(bot.id);
    const legacy = parseSnapshot({
      ...snapshot,
      appointments: snapshot.appointments.map((item) => {
        const { botId, ...rest } = item;
        void botId;
        return rest;
      }),
    });
    expect(legacy?.appointments.every((item) => item.botId === null)).toBe(true);
  });

  it("uses no em dash or en dash in operator copy", () => {
    const hits: string[] = [];
    walk(snapshot, "snapshot", hits);
    expect(hits).toEqual([]);
  });
});

describe("repo copy", () => {
  it("keeps em dashes and en dashes out of the desk, the bridge, and the README", () => {
    const root = new URL("../..", import.meta.url);
    const hits = scanTree(root, [".git", "node_modules", "dist"]);
    expect(hits).toEqual([]);
  });
});

const BANNED = /[\u2013\u2014]/;

function walk(value: unknown, path: string, hits: string[]) {
  if (typeof value === "string") {
    if (BANNED.test(value)) hits.push(path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${path}[${index}]`, hits));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`, hits);
  }
}

function scanTree(root: URL, skip: string[]): string[] {
  const hits: string[] = [];
  const start = root.pathname;
  const visit = (path: string) => {
    const name = path.slice(start.length);
    if (skip.some((part) => name.split("/").includes(part))) return;
    const info = statSync(path);
    if (info.isDirectory()) {
      for (const entry of readdirSync(path)) visit(join(path, entry));
      return;
    }
    if (!/\.(md|ts|tsx|css|html|sql|mjs|csv|example|svg|json)$/.test(path)) return;
    if (path.endsWith(".test.ts")) return;
    if (path.endsWith("package-lock.json")) return;
    const text = readFileSync(path, "utf8");
    if (BANNED.test(text)) hits.push(name || path);
  };
  visit(start);
  return hits;
}
