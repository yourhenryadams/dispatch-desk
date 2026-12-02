import { appointmentsForDay, assignAppointmentBot } from "../domain/appointments.ts";
import { calendarDay } from "../domain/dates.ts";
import { receivables } from "../domain/money.ts";
import type { Appointment, Bot, DeskSnapshot, Lead } from "../domain/types.ts";
import type { DeskProviders } from "./types.ts";

/** The fictional snapshot. Today keeps reading this same data. */
export function createDemoProviders(snapshot: DeskSnapshot): DeskProviders {
  return {
    calendar: {
      async listToday(today) {
        return snapshot.appointments.filter((item) => calendarDay(item.at) === today);
      },
      async assignBot(appointmentId, botId) {
        return assignAppointmentBot(snapshot.appointments, appointmentId, botId, snapshot.bots);
      },
    },
    outreach: {
      async list() {
        return { leads: snapshot.leads, warnings: [] };
      },
      async save(leads) {
        return { ok: true, warnings: [], message: `Saved ${leads.length} shops in the browser.` };
      },
    },
    bots: {
      async list() {
        return snapshot.bots;
      },
      async dispatch(bot) {
        if (!bot.webhookUrl.trim()) {
          return {
            ok: true,
            message: `Demo ping recorded for ${bot.shopName}. No webhook is set, so nothing left this browser.`,
          };
        }
        return {
          ok: true,
          message: `Demo ping recorded for ${bot.shopName}. The webhook stays on this browser.`,
        };
      },
    },
    receivables: {
      async report(month) {
        return receivables(snapshot.leads, month);
      },
    },
  };
}

export function demoTodayRows(snapshot: DeskSnapshot, today: string, now: Date) {
  return appointmentsForDay(snapshot.appointments, snapshot.leads, today, now);
}

export type { Appointment, Bot, Lead };
