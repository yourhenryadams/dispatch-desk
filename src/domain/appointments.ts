import { calendarDay } from "./dates.ts";
import type { Appointment, Bot, CallChannel, CallPurpose, Lead } from "./types.ts";

export type AppointmentStatus = "Done" | "Next" | "Scheduled";

export type AppointmentRow = {
  id: string;
  leadId: string;
  businessName: string;
  contactName: string;
  at: string;
  channel: CallChannel;
  purpose: CallPurpose;
  label: string;
  status: AppointmentStatus;
  botId: string | null;
};

export function callLabel(channel: CallChannel, purpose: CallPurpose): string {
  return `${channel} · ${purpose}`;
}

/** Today's remote calls, earliest first. The first call still ahead is Next. */
export function appointmentsForDay(
  appointments: readonly Appointment[],
  leads: readonly Lead[],
  today: string,
  now: Date,
): AppointmentRow[] {
  const byLead = new Map(leads.map((lead) => [lead.id, lead]));
  const rows = appointments
    .filter((item) => calendarDay(item.at) === today)
    .flatMap((item) => {
      const lead = byLead.get(item.leadId);
      const businessName = lead?.businessName ?? item.summary ?? "";
      if (!businessName) return [];
      return [
        {
          id: item.id,
          leadId: lead?.id ?? item.leadId,
          businessName,
          contactName: lead?.contactName ?? item.guest ?? "",
          at: item.at,
          channel: item.channel,
          purpose: item.purpose,
          label: callLabel(item.channel, item.purpose),
          botId: item.botId,
        },
      ];
    })
    .sort((a, b) => a.at.localeCompare(b.at));

  const nowMs = now.getTime();
  let markedNext = false;
  return rows.map((row) => {
    if (new Date(row.at).getTime() <= nowMs) return { ...row, status: "Done" };
    if (!markedNext) {
      markedNext = true;
      return { ...row, status: "Next" };
    }
    return { ...row, status: "Scheduled" };
  });
}

/** Set or clear the bot on one call. Unknown ids leave the list untouched. */
export function assignAppointmentBot(
  appointments: readonly Appointment[],
  appointmentId: string,
  botId: string | null,
  bots: readonly Bot[],
): readonly Appointment[] {
  if (botId !== null && !bots.some((bot) => bot.id === botId)) return appointments;
  const current = appointments.find((item) => item.id === appointmentId);
  if (!current || current.botId === botId) return appointments;
  return appointments.map((item) => (item.id === appointmentId ? { ...item, botId } : item));
}
