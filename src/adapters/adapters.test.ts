import { describe, expect, it } from "vitest";
import { createDemoSnapshot } from "../data/seed.ts";
import { appointmentsForDay } from "../domain/appointments.ts";
import { receivables } from "../domain/money.ts";
import { createBridgeProviders } from "./bridge.ts";
import { createDemoProviders, demoTodayRows } from "./demo.ts";

const NOW = new Date("2026-12-02T20:00:00.000Z");
const TODAY = "2026-12-02";

describe("adapter contract", () => {
  const snapshot = createDemoSnapshot(NOW);

  it("keeps demo appointments identical to the Today rows", async () => {
    const providers = createDemoProviders(snapshot);
    const listed = await providers.calendar.listToday(TODAY, NOW);
    expect(listed.map((item) => item.id)).toEqual(snapshot.appointments.map((item) => item.id));
    expect(demoTodayRows(snapshot, TODAY, NOW)).toEqual(appointmentsForDay(snapshot.appointments, snapshot.leads, TODAY, NOW));
    expect(await providers.receivables.report("2026-12")).toEqual(receivables(snapshot.leads, "2026-12"));
    expect((await providers.outreach.list()).leads).toHaveLength(snapshot.leads.length);
    expect(await providers.bots.list()).toHaveLength(snapshot.bots.length);
  });

  it("assigns and clears a bot through the demo calendar provider", async () => {
    const providers = createDemoProviders(snapshot);
    const call = snapshot.appointments.find((item) => item.botId === null);
    const bot = snapshot.bots[0];
    if (!call || !bot) throw new Error("demo is missing an open call");
    const assigned = await providers.calendar.assignBot(call.id, bot.id);
    expect(assigned.find((item) => item.id === call.id)?.botId).toBe(bot.id);
    const cleared = await createDemoProviders({ ...snapshot, appointments: [...assigned] }).calendar.assignBot(call.id, null);
    expect(cleared.find((item) => item.id === call.id)?.botId).toBeNull();
    const rejected = await providers.calendar.assignBot(call.id, "not-a-bot");
    expect(rejected).toBe(snapshot.appointments);
  });

  it("records a demo ping without leaving the browser when no webhook is set", async () => {
    const bot = snapshot.bots[0];
    if (!bot) throw new Error("demo is missing a bot");
    const result = await createDemoProviders(snapshot).bots.dispatch({ ...bot, webhookUrl: "" }, "ping");
    expect(result.ok).toBe(true);
    expect(result.message).toContain("nothing left this browser");
  });

  it("reads bridge receivables and refuses a browser-supplied webhook", async () => {
    const providers = createBridgeProviders("http://127.0.0.1:8787", async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/receivables?month=2026-12")) {
        return new Response(JSON.stringify({ collected: 800, pending: 800, overdue: 300 }), { status: 200 });
      }
      if (url.endsWith("/api/bots/dispatch")) {
        const body = JSON.parse(String(init?.body));
        expect(body.webhookUrl).toBeUndefined();
        expect(body.url).toBeUndefined();
        return new Response(JSON.stringify({ ok: false, message: "Webhook dispatch is not configured on this bridge." }), {
          status: 200,
        });
      }
      return new Response("no", { status: 404 });
    });
    expect(await providers.receivables.report("2026-12")).toEqual({ collected: 800, pending: 800, overdue: 300 });
    const bot = snapshot.bots[0];
    if (!bot) throw new Error("demo is missing a bot");
    const dispatched = await providers.bots.dispatch(bot, "ping");
    expect(dispatched).toEqual({ ok: false, message: "Webhook dispatch is not configured on this bridge." });
  });
});
