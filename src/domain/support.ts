import type { Bot, Lead } from "./types.ts";

export const SUPPORT_ITEMS = ["Inbox Triage", "Quote Drafts", "Morning Rundown", "BYOK Proofread"] as const;

export type SupportItem = (typeof SUPPORT_ITEMS)[number];

const ACTIVE_CLIENT = new Set<Lead["stage"]>(["Paid Setup", "30-Day Tuning", "Ongoing Care"]);

export function isActiveClient(lead: Lead): boolean {
  return !lead.optedOut && ACTIVE_CLIENT.has(lead.stage);
}

export function clientPlan(lead: Lead): "Setup" | "Ongoing Care" {
  return lead.stage === "Ongoing Care" ? "Ongoing Care" : "Setup";
}

/** Tools the shop is actually receiving. Undelivered setups stay empty. */
export function activeSupport(lead: Lead, bot: Bot | null): SupportItem[] {
  if (!bot?.toolsDelivered) return [];
  const items: SupportItem[] = ["Inbox Triage", "Quote Drafts", "Morning Rundown"];
  if (lead.stage === "Ongoing Care") items.push("BYOK Proofread");
  return items;
}

export type SupportRow = {
  leadId: string;
  businessName: string;
  light: Bot["health"] | null;
  plan: "Setup" | "Ongoing Care";
  support: SupportItem[];
};

const LIGHT_RANK: Record<Bot["health"], number> = { Critical: 0, Warning: 1, Active: 2, Ready: 3 };

export function supportRows(leads: readonly Lead[], bots: readonly Bot[]): SupportRow[] {
  const byLead = new Map(bots.map((bot) => [bot.leadId, bot]));
  return leads
    .filter(isActiveClient)
    .map((lead) => {
      const bot = byLead.get(lead.id) ?? null;
      return {
        leadId: lead.id,
        businessName: lead.businessName,
        light: bot?.health ?? null,
        plan: clientPlan(lead),
        support: activeSupport(lead, bot),
      };
    })
    .sort((a, b) => {
      const aRank = a.light ? LIGHT_RANK[a.light] : 4;
      const bRank = b.light ? LIGHT_RANK[b.light] : 4;
      if (aRank !== bRank) return aRank - bRank;
      return a.businessName.localeCompare(b.businessName);
    });
}
