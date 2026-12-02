import { monthKey } from "./dates.ts";
import {
  CARE_FEE_USD,
  SETUP_FEE_USD,
  type Bot,
  type Lead,
} from "./types.ts";

export type Receivables = {
  collected: number;
  pending: number;
  overdue: number;
};

/** Setup fees dated this month, plus each active care invoice in its standing. */
export function receivables(leads: readonly Lead[], month: string): Receivables {
  const totals: Receivables = { collected: 0, pending: 0, overdue: 0 };
  for (const lead of leads) {
    if (lead.setupStanding === "pending" || lead.setupStanding === "overdue") totals[lead.setupStanding] += SETUP_FEE_USD;
    else if (lead.paidSetupDay && monthKey(lead.paidSetupDay) === month) totals.collected += SETUP_FEE_USD;
    if (lead.stage === "Ongoing Care" && !lead.optedOut) {
      const standing = lead.arStanding ?? "collected";
      totals[standing] += CARE_FEE_USD;
    }
  }
  return totals;
}

export type OwedLine = {
  leadId: string;
  businessName: string;
  service: "Setup" | "Ongoing Care";
  amount: number;
  standing: "pending" | "overdue";
};

export function owedLines(leads: readonly Lead[]): OwedLine[] {
  const lines: OwedLine[] = [];
  for (const lead of leads) {
    if (lead.optedOut) continue;
    if (lead.setupStanding === "pending" || lead.setupStanding === "overdue") {
      lines.push({
        leadId: lead.id,
        businessName: lead.businessName,
        service: "Setup",
        amount: SETUP_FEE_USD,
        standing: lead.setupStanding,
      });
    }
    if (lead.stage === "Ongoing Care" && (lead.arStanding === "pending" || lead.arStanding === "overdue")) {
      lines.push({
        leadId: lead.id,
        businessName: lead.businessName,
        service: "Ongoing Care",
        amount: CARE_FEE_USD,
        standing: lead.arStanding,
      });
    }
  }
  const rank = { overdue: 0, pending: 1 } as const;
  return lines.sort((a, b) => rank[a.standing] - rank[b.standing] || a.businessName.localeCompare(b.businessName));
}

/** Delivery time priced into net margin. Shops pay their own software, so it is not a cost here. */
export const SETUP_DELIVERY_HOURS = 3;
export const CARE_DELIVERY_HOURS = 1;
export const OPERATOR_HOUR_USD = 80;

export type MonthMoney = {
  month: string;
  setupCount: number;
  setupCash: number;
  careCount: number;
  mrr: number;
  revenue: number;
  deliveryCost: number;
  netMargin: number;
  marginRate: number | null;
};

export function monthMoney(leads: readonly Lead[], month: string): MonthMoney {
  let setupCount = 0;
  let careCount = 0;
  for (const lead of leads) {
    if (lead.paidSetupDay && monthKey(lead.paidSetupDay) === month) setupCount += 1;
    if (lead.stage === "Ongoing Care" && !lead.optedOut) careCount += 1;
  }
  const setupCash = setupCount * SETUP_FEE_USD;
  const mrr = careCount * CARE_FEE_USD;
  const revenue = setupCash + mrr;
  const deliveryCost =
    setupCount * SETUP_DELIVERY_HOURS * OPERATOR_HOUR_USD +
    careCount * CARE_DELIVERY_HOURS * OPERATOR_HOUR_USD;
  const netMargin = revenue - deliveryCost;
  return {
    month,
    setupCount,
    setupCash,
    careCount,
    mrr,
    revenue,
    deliveryCost,
    netMargin,
    marginRate: revenue === 0 ? null : netMargin / revenue,
  };
}

export function hoursSaved(bots: readonly Bot[]): number {
  const total = bots.reduce((sum, bot) => sum + bot.hoursSavedThisMonth, 0);
  return Math.round(total * 10) / 10;
}
