import { addDays, dayToInstant, todayInDesk, zonedInstant } from "../domain/dates.ts";
import {
  TOOL_AFTER_HOURS,
  TOOL_MORNING_LIST,
  type Activity,
  type ActivityKind,
  type Appointment,
  type Bot,
  type DeskSnapshot,
  type Lead,
  type Trade,
} from "../domain/types.ts";

function onDay(day: string, id: string, kind: ActivityKind, summary: string, detail = ""): Activity {
  return { id, at: dayToInstant(day), kind, summary, detail };
}

function shop(input: {
  id: string;
  businessName: string;
  contactName: string;
  trade: Trade;
  city: string;
  stage: Lead["stage"];
  attemptCount: number;
  today: string;
  firstTouchOffset: number | null;
  nextDueOffset: number | null;
  optedOut?: boolean;
  optedOutOffset?: number;
  repliedOffset?: number;
  sampleOffset?: number;
  paidOffset?: number | null;
  tuningOffset?: number | null;
  careOffset?: number | null;
  skippedReason?: string;
  botId?: string | null;
  rate: number;
  source: string;
  notes?: string;
  activity: Activity[];
  phone: string;
  arStanding?: Lead["arStanding"];
  setupStanding?: Lead["setupStanding"];
  salesStage?: Lead["salesStage"];
  setupQuoteUsd?: number | null;
  careQuoteUsd?: number | null;
  email?: string;
  website?: string;
}): Lead {
  const slug = input.id.replace(/^lead_/, "");
  const firstName = input.contactName.split(" ")[0]?.toLowerCase() || "owner";
  return {
    id: input.id,
    businessName: input.businessName,
    contactName: input.contactName,
    email: input.email ?? `${firstName}@${slug}.example`,
    phone: input.phone,
    trade: input.trade,
    city: input.city,
    website: input.website ?? `https://${slug}.example`,
    stage: input.stage,
    attemptCount: input.attemptCount,
    firstTouchDay: input.firstTouchOffset === null ? null : addDays(input.today, input.firstTouchOffset),
    lastTouchAt: input.activity.at(-1)?.at ?? null,
    nextDueDay: input.nextDueOffset === null ? null : addDays(input.today, input.nextDueOffset),
    optedOut: input.optedOut ?? false,
    optedOutAt: input.optedOutOffset === undefined ? null : dayToInstant(addDays(input.today, input.optedOutOffset)),
    repliedAt: input.repliedOffset === undefined ? null : dayToInstant(addDays(input.today, input.repliedOffset)),
    sampleSentAt: input.sampleOffset === undefined ? null : dayToInstant(addDays(input.today, input.sampleOffset)),
    paidSetupDay: input.paidOffset == null ? null : addDays(input.today, input.paidOffset),
    tuningStartDay: input.tuningOffset == null ? null : addDays(input.today, input.tuningOffset),
    careStartDay: input.careOffset == null ? null : addDays(input.today, input.careOffset),
    skippedReason: input.skippedReason ?? "",
    assignedBotId: input.botId ?? null,
    ownerHourlyRate: input.rate,
    source: input.source,
    notes: input.notes ?? "",
    activity: input.activity,
    arStanding: input.arStanding ?? null,
    setupStanding: input.setupStanding ?? null,
    salesStage: input.salesStage ?? null,
    setupQuoteUsd: input.setupQuoteUsd ?? null,
    careQuoteUsd: input.careQuoteUsd ?? null,
  };
}

function weeksFor(total: number): number[] {
  const weights = [0.06, 0.08, 0.1, 0.12, 0.13, 0.15, 0.17, 0.19];
  const series = weights.map((weight) => Math.round(total * weight * 10) / 10);
  const drift = Math.round((total - series.reduce((sum, item) => sum + item, 0)) * 10) / 10;
  const last = series[7] ?? 0;
  series[7] = Math.round((last + drift) * 10) / 10;
  return series;
}

function shopMetrics(
  leads: number,
  estimates: number,
  overnight: number,
  followUps: number,
  calls: number,
  reviews: number,
  replyMinutes: number,
): Record<string, number> {
  return {
    leads_emailed: leads,
    estimates_sent: estimates,
    overnight_replies: overnight,
    follow_ups_sent: followUps,
    calls_booked: calls,
    reviews_requested: reviews,
    avg_reply_time: replyMinutes,
  };
}

function bot(input: {
  id: string;
  shopName: string;
  leadId: string;
  health: Bot["health"];
  now: Date;
  successHoursAgo: number;
  lastError?: string;
  statusNote?: string;
  weeklyHours?: number[];
  drafts: number;
  hours: number;
  authOffset: number | null;
  today: string;
  delivered: boolean;
  metrics: Record<string, number>;
}): Bot {
  return {
    id: input.id,
    name: `${input.shopName} inbox`,
    shopName: input.shopName,
    leadId: input.leadId,
    health: input.health,
    statusNote: input.statusNote ?? "",
    weeklyHours: input.weeklyHours ?? weeksFor(input.hours),
    lastSuccessAt: new Date(input.now.getTime() - input.successHoursAgo * 3_600_000).toISOString(),
    lastError: input.lastError ?? "",
    draftsThisMonth: input.drafts,
    hoursSavedThisMonth: input.hours,
    webhookUrl: "",
    authExpiresDay: input.authOffset === null ? null : addDays(input.today, input.authOffset),
    toolOne: TOOL_AFTER_HOURS,
    toolTwo: TOOL_MORNING_LIST,
    toolsDelivered: input.delivered,
    metrics: input.metrics,
  };
}

export function createDemoSnapshot(now: Date = new Date()): DeskSnapshot {
  const today = todayInDesk(now);
  const day = (offset: number) => addDays(today, offset);

  const leads: Lead[] = [
    shop({
      id: "lead_prairie",
      businessName: "Prairie Home Plumbing",
      contactName: "June Calder",
      trade: "Plumbing",
      city: "Ridgefield",
      stage: "New Lead",
      attemptCount: 0,
      today,
      firstTouchOffset: null,
      nextDueOffset: 0,
      rate: 90,
      source: "Local Scout",
      setupQuoteUsd: 500,
      phone: "(360) 555-0148",
      notes: "Estimate requests sit overnight. Good fit for the morning list.",
      activity: [onDay(today, "act_prairie_1", "system", "Added from the Clark County list.", "")],
    }),
    shop({
      id: "lead_burnt",
      businessName: "Burnt Bridge Landscapes",
      contactName: "Sam Ortega",
      trade: "Landscaping",
      city: "Vancouver",
      stage: "Stage 1 Intro",
      attemptCount: 1,
      today,
      firstTouchOffset: -2,
      nextDueOffset: 3,
      rate: 85,
      source: "Clark County list",
      phone: "(360) 555-0172",
      activity: [onDay(day(-2), "act_burnt_1", "attempt", "Intro sent. Attempt 1 of 3.", "")],
    }),
    shop({
      id: "lead_northbank",
      businessName: "Northbank Plumbing",
      contactName: "Ellen Voss",
      trade: "Plumbing",
      city: "Washougal",
      stage: "Stage 1 Intro",
      attemptCount: 1,
      today,
      firstTouchOffset: -5,
      nextDueOffset: 0,
      rate: 95,
      source: "Referral",
      setupQuoteUsd: 650,
      phone: "(360) 555-0114",
      notes: "Referral from a roofer in Camas. Follow-up is the day 5 touch.",
      activity: [onDay(day(-5), "act_northbank_1", "attempt", "Intro sent. Attempt 1 of 3.", "")],
    }),
    shop({
      id: "lead_fern",
      businessName: "Fern and Field Landscapes",
      contactName: "Riley Cho",
      trade: "Landscaping",
      city: "Camas",
      stage: "Stage 2 Follow Up",
      attemptCount: 2,
      today,
      firstTouchOffset: -13,
      nextDueOffset: -1,
      rate: 80,
      source: "Clark County list",
      phone: "(360) 555-0190",
      activity: [
        onDay(day(-13), "act_fern_1", "attempt", "Intro sent. Attempt 1 of 3.", ""),
        onDay(day(-8), "act_fern_2", "attempt", "Follow-up sent. Attempt 2 of 3.", ""),
      ],
    }),
    shop({
      id: "lead_gorge",
      businessName: "Columbia Gorge Painting",
      contactName: "Pat Nguyen",
      trade: "Painting",
      city: "Battle Ground",
      stage: "Stage 3 Final Note",
      attemptCount: 3,
      today,
      firstTouchOffset: -18,
      nextDueOffset: null,
      rate: 75,
      source: "Local Scout",
      salesStage: "Lost",
      setupQuoteUsd: 425,
      phone: "(360) 555-0166",
      notes: "No reply after the final note. Leave the thread alone.",
      skippedReason: "No reply after 3 touches",
      activity: [
        onDay(day(-18), "act_gorge_1", "attempt", "Intro sent. Attempt 1 of 3.", ""),
        onDay(day(-13), "act_gorge_2", "attempt", "Follow-up sent. Attempt 2 of 3.", ""),
        onDay(day(-5), "act_gorge_3", "attempt", "Final note sent. Attempt 3 of 3. Cadence is closed.", ""),
      ],
    }),
    shop({
      id: "lead_rainshadow",
      businessName: "Rainshadow Roofing",
      contactName: "Andrea Ruiz",
      trade: "Roofing",
      city: "Vancouver",
      stage: "Replied",
      attemptCount: 2,
      today,
      firstTouchOffset: -9,
      nextDueOffset: null,
      repliedOffset: -1,
      rate: 120,
      source: "Inbound",
      salesStage: "Call booked",
      setupQuoteUsd: 900,
      careQuoteUsd: 300,
      phone: "(360) 555-0133",
      activity: [
        onDay(day(-9), "act_rain_1", "attempt", "Intro sent. Attempt 1 of 3.", ""),
        onDay(day(-4), "act_rain_2", "attempt", "Follow-up sent. Attempt 2 of 3.", ""),
        onDay(day(-1), "act_rain_3", "reply", "Reply logged. Cadence stopped.", "Asked for a sample in their voice."),
      ],
    }),
    shop({
      id: "lead_orchard",
      businessName: "Orchard Street Plumbing",
      contactName: "Noah Blake",
      trade: "Plumbing",
      city: "Camas",
      stage: "Sample Sent",
      attemptCount: 1,
      today,
      firstTouchOffset: -7,
      nextDueOffset: null,
      repliedOffset: -4,
      sampleOffset: -2,
      rate: 100,
      source: "Site inquiry",
      phone: "(360) 555-0181",
      setupStanding: "pending",
      activity: [
        onDay(day(-7), "act_orchard_1", "attempt", "Intro sent. Attempt 1 of 3.", ""),
        onDay(day(-4), "act_orchard_2", "reply", "Reply logged. Cadence stopped.", ""),
        onDay(day(-2), "act_orchard_3", "stage", "Stage set to Sample Sent.", "Sample was a morning list for a leak call."),
      ],
    }),
    shop({
      id: "lead_fircrest",
      businessName: "Fircrest HVAC",
      contactName: "Leslie Tran",
      trade: "HVAC",
      city: "Battle Ground",
      stage: "Paid Setup",
      attemptCount: 2,
      today,
      firstTouchOffset: -12,
      nextDueOffset: null,
      paidOffset: -1,
      botId: "agt_demo_fircrest",
      rate: 110,
      source: "Referral",
      phone: "(360) 555-0108",
      notes: "Paid yesterday. Tools are still being built. Clock has not started.",
      activity: [
        onDay(day(-12), "act_fir_1", "attempt", "Intro sent. Attempt 1 of 3.", ""),
        onDay(day(-6), "act_fir_2", "reply", "Reply logged. Cadence stopped.", ""),
        onDay(day(-1), "act_fir_3", "stage", "Setup marked paid at $500.", ""),
      ],
    }),
    shop({
      id: "lead_harborlight",
      businessName: "Harborlight HVAC",
      contactName: "Morgan Hale",
      trade: "HVAC",
      city: "Vancouver",
      stage: "30-Day Tuning",
      attemptCount: 1,
      today,
      firstTouchOffset: -24,
      nextDueOffset: null,
      paidOffset: -22,
      tuningOffset: -22,
      botId: "agt_demo_harborlight",
      rate: 95,
      source: "Referral",
      phone: "(360) 555-0127",
      notes: "Day 21 to 25. Pitch Ongoing Care on the next check-in.",
      activity: [
        onDay(day(-24), "act_harbor_1", "reply", "Reply logged. Cadence stopped.", ""),
        onDay(day(-22), "act_harbor_2", "stage", "30-day tuning started.", ""),
      ],
    }),
    shop({
      id: "lead_lacamas",
      businessName: "Lacamas Roofing",
      contactName: "Pete Alvarez",
      trade: "Roofing",
      city: "Camas",
      stage: "30-Day Tuning",
      attemptCount: 2,
      today,
      firstTouchOffset: -16,
      nextDueOffset: null,
      paidOffset: -8,
      tuningOffset: -8,
      botId: "agt_demo_lacamas",
      rate: 105,
      source: "Clark County list",
      phone: "(360) 555-0155",
      activity: [onDay(day(-8), "act_lacamas_1", "stage", "30-day tuning started.", "")],
    }),
    shop({
      id: "lead_cedar",
      businessName: "Cedar and Pine Roofing",
      contactName: "Mara Ellison",
      trade: "Roofing",
      city: "Camas",
      stage: "Ongoing Care",
      attemptCount: 1,
      today,
      firstTouchOffset: -80,
      nextDueOffset: null,
      paidOffset: -70,
      tuningOffset: -70,
      careOffset: -40,
      botId: "agt_demo_cedar",
      rate: 110,
      source: "Referral",
      phone: "(360) 555-0194",
      activity: [
        onDay(day(-70), "act_cedar_1", "stage", "30-day tuning started.", ""),
        onDay(day(-40), "act_cedar_2", "stage", "Ongoing Care started at $300 a month.", ""),
      ],
    }),
    shop({
      id: "lead_gorge_mech",
      businessName: "Gorge Mechanical HVAC",
      contactName: "Dean Porter",
      trade: "HVAC",
      city: "Washougal",
      stage: "Ongoing Care",
      attemptCount: 2,
      today,
      firstTouchOffset: -60,
      nextDueOffset: null,
      paidOffset: -50,
      tuningOffset: -50,
      careOffset: -20,
      botId: "agt_demo_gorge_mech",
      rate: 100,
      source: "Site inquiry",
      phone: "(360) 555-0119",
      email: "dispatch@gorgemechanical.example",
      website: "https://gorgemechanical.example",
      arStanding: "pending",
      notes: "Inbox connection expires this week. Ask Dean to reconnect on a short call.",
      activity: [onDay(day(-20), "act_gorge_mech_1", "stage", "Ongoing Care started at $300 a month.", "")],
    }),
    shop({
      id: "lead_ridge",
      businessName: "Ridge Electric",
      contactName: "Alicia Berg",
      trade: "Electrical",
      city: "Ridgefield",
      stage: "Ongoing Care",
      attemptCount: 1,
      today,
      firstTouchOffset: -55,
      nextDueOffset: null,
      paidOffset: -45,
      tuningOffset: -45,
      careOffset: -15,
      botId: "agt_demo_ridge",
      rate: 90,
      source: "Clark County list",
      phone: "(360) 555-0160",
      arStanding: "overdue",
      notes: "Morning run failed. The inbox connection was refused.",
      activity: [onDay(day(-15), "act_ridge_1", "stage", "Ongoing Care started at $300 a month.", "")],
    }),
    shop({
      id: "lead_millplain",
      businessName: "Mill Plain Painting",
      contactName: "Robin Shaw",
      trade: "Painting",
      city: "Vancouver",
      stage: "Opted Out",
      attemptCount: 1,
      today,
      firstTouchOffset: -8,
      nextDueOffset: null,
      optedOut: true,
      optedOutOffset: -6,
      rate: 85,
      source: "Clark County list",
      skippedReason: "Opt-out",
      phone: "(360) 555-0142",
      activity: [
        onDay(day(-8), "act_mill_1", "attempt", "Intro sent. Attempt 1 of 3.", ""),
        onDay(day(-6), "act_mill_2", "opt_out", "Opt-out locked. Do not contact.", "Asked to be left off the list."),
      ],
    }),
    shop({
      id: "lead_hearth",
      businessName: "Hearthline Landscapes",
      contactName: "Jo Keller",
      trade: "Landscaping",
      city: "Battle Ground",
      stage: "Skipped",
      attemptCount: 0,
      today,
      firstTouchOffset: null,
      nextDueOffset: null,
      skippedReason: "Timing",
      rate: 80,
      source: "Referral",
      phone: "(360) 555-0177",
      activity: [onDay(day(-3), "act_hearth_1", "stage", "Shop skipped.", "Asked to revisit in spring, after hiring.")],
    }),
  ];

  const bots: Bot[] = [
    bot({
      id: "agt_demo_cedar",
      shopName: "Cedar and Pine Roofing",
      leadId: "lead_cedar",
      health: "Active",
      now,
      successHoursAgo: 2,
      drafts: 48,
      hours: 7.5,
      authOffset: 40,
      today,
      delivered: true,
      metrics: shopMetrics(86, 34, 22, 41, 11, 8, 14),
    }),
    bot({
      id: "agt_demo_harborlight",
      shopName: "Harborlight HVAC",
      leadId: "lead_harborlight",
      health: "Active",
      now,
      successHoursAgo: 3,
      drafts: 26,
      hours: 4,
      authOffset: 28,
      today,
      delivered: true,
      metrics: shopMetrics(54, 21, 16, 28, 7, 4, 19),
    }),
    bot({
      id: "agt_demo_lacamas",
      shopName: "Lacamas Roofing",
      leadId: "lead_lacamas",
      health: "Ready",
      now,
      successHoursAgo: 20,
      drafts: 16,
      hours: 2.5,
      authOffset: 33,
      today,
      delivered: true,
      metrics: shopMetrics(31, 12, 9, 18, 4, 3, 26),
    }),
    bot({
      id: "agt_demo_fircrest",
      shopName: "Fircrest HVAC",
      leadId: "lead_fircrest",
      health: "Active",
      now,
      successHoursAgo: 1,
      drafts: 0,
      hours: 0,
      authOffset: 36,
      today,
      delivered: false,
      metrics: shopMetrics(6, 2, 1, 3, 1, 0, 28),
    }),
    bot({
      id: "agt_demo_gorge_mech",
      shopName: "Gorge Mechanical HVAC",
      leadId: "lead_gorge_mech",
      health: "Warning",
      statusNote: "OAuth token expires in 36h. Re-auth before morning run.",
      now,
      successHoursAgo: 4,
      drafts: 11,
      hours: 2,
      authOffset: 4,
      today,
      delivered: true,
      metrics: shopMetrics(47, 18, 13, 22, 6, 5, 24),
    }),
    bot({
      id: "agt_demo_ridge",
      shopName: "Ridge Electric",
      leadId: "lead_ridge",
      health: "Critical",
      statusNote: "Morning run failed. Inbox auth refused.",
      now,
      successHoursAgo: 50,
      lastError: "Morning run failed. Inbox auth refused.",
      drafts: 3,
      hours: 0.5,
      authOffset: 12,
      today,
      delivered: true,
      metrics: shopMetrics(19, 6, 2, 9, 1, 0, 47),
    }),
  ];

  const appointments: Appointment[] = [
    { id: "appt_cedar_am", leadId: "lead_cedar", at: zonedInstant(today, 9, 0), channel: "Phone", purpose: "Check-in", botId: "agt_demo_cedar" },
    { id: "appt_orchard_demo", leadId: "lead_orchard", at: zonedInstant(today, 10, 30), channel: "Video", purpose: "Demo", botId: null },
    { id: "appt_fircrest_setup", leadId: "lead_fircrest", at: zonedInstant(today, 14, 0), channel: "Video", purpose: "Setup", botId: "agt_demo_fircrest" },
    { id: "appt_harbor_check", leadId: "lead_harborlight", at: zonedInstant(today, 16, 15), channel: "Phone", purpose: "Check-in", botId: null },
  ];

  return { version: 1, mode: "demo", bridgeUrl: "", leads, bots, appointments };
}
