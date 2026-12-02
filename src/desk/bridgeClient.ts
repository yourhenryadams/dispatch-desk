import { parseBot, parseLead } from "../domain/snapshot.ts";
import type { Bot, DeskSnapshot, Lead } from "../domain/types.ts";

export type BridgePull =
  | { ok: true; leads: Lead[]; bots: Bot[]; warnings: string[] }
  | { ok: false; message: string };

export type BridgePush = { ok: true; warnings: string[] } | { ok: false; message: string };

export function bridgeBase(url: string): string | null {
  const trimmed = url.trim().replace(/\/$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function messageFrom(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") return body.error;
  return fallback;
}

function warningsFrom(body: unknown): string[] {
  if (!body || typeof body !== "object" || !("warnings" in body) || !Array.isArray(body.warnings)) return [];
  return body.warnings.filter((item): item is string => typeof item === "string");
}

export async function pullBridge(url: string): Promise<BridgePull> {
  const base = bridgeBase(url);
  if (!base) return { ok: false, message: "Enter a bridge URL like http://127.0.0.1:8787." };
  try {
    const response = await fetch(`${base}/api/snapshot`);
    const body = (await response.json()) as unknown;
    if (!response.ok) return { ok: false, message: messageFrom(body, `The bridge answered ${response.status}.`) };
    if (!body || typeof body !== "object" || !Array.isArray((body as { leads?: unknown }).leads)) {
      return { ok: false, message: "The bridge response did not include shops." };
    }
    const record = body as { leads: unknown[]; bots?: unknown[] };
    const leads: Lead[] = [];
    for (const item of record.leads) {
      const lead = parseLead(item);
      if (!lead) return { ok: false, message: "A shop from the bridge did not match the desk schema." };
      leads.push(lead);
    }
    const bots: Bot[] = [];
    for (const item of record.bots ?? []) {
      const bot = parseBot(item);
      if (!bot) return { ok: false, message: "A bot from the bridge did not match the desk schema." };
      bots.push(bot);
    }
    return { ok: true, leads, bots, warnings: warningsFrom(body) };
  } catch {
    return { ok: false, message: "The local bridge could not be reached. Check that it is running." };
  }
}

export async function pushBridge(url: string, snapshot: DeskSnapshot): Promise<BridgePush> {
  const base = bridgeBase(url);
  if (!base) return { ok: false, message: "The bridge URL is not usable." };
  try {
    const response = await fetch(`${base}/api/snapshot`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ leads: snapshot.leads, bots: snapshot.bots }),
    });
    const body = (await response.json()) as unknown;
    if (!response.ok) return { ok: false, message: messageFrom(body, `The bridge refused the save (${response.status}).`) };
    return { ok: true, warnings: warningsFrom(body) };
  } catch {
    return { ok: false, message: "The save did not reach the local bridge. The screen was put back." };
  }
}
