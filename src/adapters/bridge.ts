import { bridgeBase } from "../desk/bridgeClient.ts";
import { parseAppointment, parseBot, parseLead } from "../domain/snapshot.ts";
import type { Appointment, Bot, Lead } from "../domain/types.ts";
import type { Receivables } from "../domain/money.ts";
import type { DeskProviders } from "./types.ts";

type FetchLike = typeof fetch;

function messageFrom(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") return body.error;
  return fallback;
}

function warningsFrom(body: unknown): string[] {
  if (!body || typeof body !== "object" || !("warnings" in body) || !Array.isArray(body.warnings)) return [];
  return body.warnings.filter((item): item is string => typeof item === "string");
}

async function readJson(response: Response): Promise<unknown> {
  return (await response.json()) as unknown;
}

/** Bridge providers. The calendar feed URL is read only by the local process. */
export function createBridgeProviders(bridgeUrl: string, fetchImpl: FetchLike = fetch): DeskProviders {
  const base = bridgeBase(bridgeUrl);
  return {
    calendar: {
      async listToday() {
        if (!base) return [];
        const response = await fetchImpl(`${base}/api/appointments`);
        const body = await readJson(response);
        if (!response.ok || !body || typeof body !== "object" || !Array.isArray((body as { appointments?: unknown }).appointments)) {
          return [];
        }
        const appointments: Appointment[] = [];
        for (const item of (body as { appointments: unknown[] }).appointments) {
          const parsed = parseAppointment(item);
          if (parsed) appointments.push(parsed);
        }
        return appointments;
      },
      async assignBot(appointmentId, botId) {
        if (!base) return [];
        const response = await fetchImpl(`${base}/api/appointments/assignment`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: appointmentId, botId }),
        });
        if (!response.ok) {
          const body = await readJson(response);
          throw new Error(messageFrom(body, "The bridge did not save the bot assignment."));
        }
        return this.listToday("", new Date());
      },
    },
    outreach: {
      async list() {
        if (!base) return { leads: [], warnings: ["The bridge URL is not usable."] };
        const response = await fetchImpl(`${base}/api/outreach`);
        const body = await readJson(response);
        if (!response.ok) return { leads: [], warnings: [messageFrom(body, "Outreach could not be read.")] };
        if (!body || typeof body !== "object" || !Array.isArray((body as { leads?: unknown }).leads)) {
          return { leads: [], warnings: ["Outreach could not be read."] };
        }
        const leads: Lead[] = [];
        for (const item of (body as { leads: unknown[] }).leads) {
          const lead = parseLead(item);
          if (lead) leads.push(lead);
        }
        return { leads, warnings: warningsFrom(body) };
      },
      async save(leads) {
        if (!base) return { ok: false, warnings: [], message: "The bridge URL is not usable." };
        const response = await fetchImpl(`${base}/api/snapshot`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ leads, bots: [] }),
        });
        const body = await readJson(response);
        if (!response.ok) return { ok: false, warnings: [], message: messageFrom(body, "The bridge refused the save.") };
        return { ok: true, warnings: warningsFrom(body), message: "Saved shops through the local bridge." };
      },
    },
    bots: {
      async list() {
        if (!base) return [];
        const response = await fetchImpl(`${base}/api/bots`);
        const body = await readJson(response);
        if (!response.ok || !body || typeof body !== "object" || !Array.isArray((body as { bots?: unknown }).bots)) return [];
        const bots: Bot[] = [];
        for (const item of (body as { bots: unknown[] }).bots) {
          const bot = parseBot(item);
          if (bot) bots.push(bot);
        }
        return bots;
      },
      async dispatch(bot) {
        if (!base) return { ok: false, message: "The bridge URL is not usable." };
        const response = await fetchImpl(`${base}/api/bots/dispatch`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ botId: bot.id, action: "ping" }),
        });
        const body = await readJson(response);
        const message = messageFrom(body, "Webhook dispatch is not configured on this bridge.");
        if (!response.ok) return { ok: false, message };
        if (body && typeof body === "object" && "message" in body && typeof body.message === "string") {
          const ok = "ok" in body && body.ok === true;
          return { ok, message: body.message };
        }
        return { ok: false, message };
      },
    },
    receivables: {
      async report(month) {
        const empty: Receivables = { collected: 0, pending: 0, overdue: 0 };
        if (!base) return empty;
        const response = await fetchImpl(`${base}/api/receivables?month=${encodeURIComponent(month)}`);
        const body = await readJson(response);
        if (!response.ok || !body || typeof body !== "object") return empty;
        const record = body as { collected?: unknown; pending?: unknown; overdue?: unknown };
        return {
          collected: numberOrZero(record.collected),
          pending: numberOrZero(record.pending),
          overdue: numberOrZero(record.overdue),
        };
      },
    },
  };
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
