import { needsTouch } from "./cadence.ts";
import type { Lead, Stage, Trade } from "./types.ts";

export type PipelineQuery = {
  search: string;
  stages: readonly Stage[];
  trades: readonly Trade[];
  dueOnly: boolean;
};

export function filterLeads(leads: readonly Lead[], query: PipelineQuery, today: string, allStages: number, allTrades: number): Lead[] {
  const needle = query.search.trim().toLowerCase();
  const stageFilter = query.stages.length > 0 && query.stages.length < allStages;
  const tradeFilter = query.trades.length > 0 && query.trades.length < allTrades;
  return leads.filter((lead) => {
    if (stageFilter && !query.stages.includes(lead.stage)) return false;
    if (tradeFilter && !query.trades.some((trade) => trade === lead.trade)) return false;
    if (query.stages.length === 0 || query.trades.length === 0) return false;
    if (query.dueOnly && !needsTouch(lead, today)) return false;
    if (!needle) return true;
    const haystack = [lead.businessName, lead.contactName, lead.city, lead.trade, lead.email, lead.source]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function sortForDesk(leads: readonly Lead[], today: string): Lead[] {
  return [...leads].sort((a, b) => {
    const aDue = needsTouch(a, today) ? 0 : 1;
    const bDue = needsTouch(b, today) ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    const byDue = (a.nextDueDay ?? "9999-99-99").localeCompare(b.nextDueDay ?? "9999-99-99");
    if (byDue !== 0) return byDue;
    return a.businessName.localeCompare(b.businessName);
  });
}
