import { appointmentsForDay, type AppointmentRow } from "../domain/appointments.ts";
import { needsTouch, readCadence } from "../domain/cadence.ts";
import { dueMark, heldCounts, pipelineBands } from "../domain/board.ts";
import { formatClock } from "../domain/dates.ts";
import { countLights, lightNote } from "../domain/health.ts";
import { supportRows } from "../domain/support.ts";
import { ATTEMPT_CAP, type Bot, type BotLight, type Lead } from "../domain/types.ts";
import type { DeskController } from "../desk/useDesk.ts";
import { HealthStrip } from "./HealthStrip.tsx";

type Props = { desk: DeskController };

const LIGHT_ORDER: BotLight[] = ["Critical", "Warning", "Active", "Ready"];

export function TodayView({ desk }: Props) {
  const { leads, bots, appointments } = desk.snapshot;
  const calls = appointmentsForDay(appointments, leads, desk.today, desk.now);
  const due = leads.filter((lead) => needsTouch(lead, desk.today)).sort((a, b) => a.businessName.localeCompare(b.businessName));
  const bands = pipelineBands(leads);
  const held = heldCounts(leads);
  const maxBand = Math.max(...bands.map((band) => band.count), 1);
  const clients = supportRows(leads, bots);
  const lamps = [...bots].sort((a, b) => LIGHT_ORDER.indexOf(a.health) - LIGHT_ORDER.indexOf(b.health) || a.shopName.localeCompare(b.shopName));

  return (
    <>
      <h1 className="today-title">Today</h1>
      <HealthStrip leads={leads} bots={bots} today={desk.today} month={desk.month} />
      <LightPanel lamps={lamps} onOpen={(id) => desk.setSelectedId(id)} />
      <div className="today-grid">
        <section className="panel" aria-labelledby="pipe-title">
          <div className="panel-head">
            <h2 id="pipe-title">Pipeline</h2>
          </div>
          <ul className="bands">
            {bands.map((band) => (
              <li key={band.label}>
                <span className="band-label">{band.label}</span>
                <span className="band-track" aria-hidden="true">
                  <span style={{ width: `${(band.count / maxBand) * 100}%` }} />
                </span>
                <span className="num band-count">{band.count}</span>
              </li>
            ))}
          </ul>
          <dl className="held">
            <div>
              <dt>Opted out</dt>
              <dd className="num">{held.optedOut}</dd>
            </div>
            <div>
              <dt>Skipped</dt>
              <dd className="num">{held.skipped}</dd>
            </div>
          </dl>
        </section>
        <section className="panel" aria-labelledby="due-title">
          <div className="panel-head">
            <h2 id="due-title">Follow-Up Queue</h2>
            <p className="num">{due.length}</p>
          </div>
          <ul className="due-list">
            {due.map((lead) => (
              <li key={lead.id}>
                <DueRow lead={lead} today={desk.today} onOpen={() => desk.setSelectedId(lead.id)} />
              </li>
            ))}
          </ul>
        </section>
        <section className="panel appt-panel" aria-labelledby="appt-title">
          <div className="panel-head">
            <h2 id="appt-title">Appointments</h2>
            <p className="num">{calls.length}</p>
          </div>
          {calls.length === 0 ? (
            <p className="empty">No appointments today</p>
          ) : (
            <ul className="appt-list">
              {calls.map((call) => (
                <li key={call.id}>
                  <AppointmentRowView
                    call={call}
                    bots={bots}
                    onOpen={() => desk.setSelectedId(call.leadId)}
                    onAssign={(botId) => desk.assignAppointment(call.id, botId)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <section className="panel ops-panel" aria-labelledby="ops-title">
        <div className="panel-head">
          <h2 id="ops-title">Operations snapshot</h2>
          <p className="num">{clients.length}</p>
        </div>
        <table className="ops-table">
          <thead>
            <tr>
              <th scope="col">Business</th>
              <th scope="col">Plan</th>
              <th scope="col">Active support</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((row) => (
              <tr
                key={row.leadId}
                className="click-row"
                tabIndex={0}
                onClick={() => desk.setSelectedId(row.leadId)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    desk.setSelectedId(row.leadId);
                  }
                }}
              >
                <td>
                  <span className="biz">
                    <i className="dot" data-light={row.light ?? "Ready"} aria-hidden="true" />
                    {row.light ? <span className="visually-hidden">{row.light}. </span> : null}
                    {row.businessName}
                  </span>
                </td>
                <td>{row.plan}</td>
                <td>
                  <span className="support-tags">
                    {row.support.map((item) => (
                      <span key={item} className="support-tag">
                        {item}
                      </span>
                    ))}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function LightPanel({ lamps, onOpen }: { lamps: readonly Bot[]; onOpen: (id: string) => void }) {
  const counts = countLights(lamps);
  return (
    <section className="panel light-panel" aria-labelledby="lights-title">
      <div className="panel-head">
        <h2 id="lights-title">Bot status</h2>
        <p className="num">{lamps.length}</p>
      </div>
      <ul className="lamps">
        {lamps.map((bot) => {
          const note = lightNote(bot);
          return (
            <li key={bot.id}>
              <button
                type="button"
                className="lamp"
                data-light={bot.health}
                aria-label={`${bot.shopName}. ${bot.health}. ${note}`}
                onClick={() => {
                  if (bot.leadId) onOpen(bot.leadId);
                }}
              >
                <span className="bulb" aria-hidden="true" />
                <span className="lamp-name">{bot.shopName}</span>
                <span className="tip" role="tooltip">
                  {note}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <dl className="light-key">
        <div>
          <dt data-light="Ready">Ready</dt>
          <dd className="num">{counts.Ready}</dd>
        </div>
        <div>
          <dt data-light="Active">Active</dt>
          <dd className="num">{counts.Active}</dd>
        </div>
        <div>
          <dt data-light="Warning">Warning</dt>
          <dd className="num">{counts.Warning}</dd>
        </div>
        <div>
          <dt data-light="Critical">Critical</dt>
          <dd className="num">{counts.Critical}</dd>
        </div>
      </dl>
    </section>
  );
}

function AppointmentRowView({
  call,
  bots,
  onOpen,
  onAssign,
}: {
  call: AppointmentRow;
  bots: readonly Bot[];
  onOpen: () => void;
  onAssign: (botId: string | null) => void;
}) {
  const time = formatClock(call.at);
  const fleet = [...bots].sort((a, b) => a.name.localeCompare(b.name));
  const assigned = fleet.find((bot) => bot.id === call.botId) ?? null;
  return (
    <div className="appt-row">
      <button
        type="button"
        className="appt-open"
        onClick={onOpen}
        aria-label={`${time}, ${call.businessName}, ${call.contactName}, ${call.label}, ${call.status}, ${assigned ? assigned.name : "unassigned"}`}
      >
        <span className="appt-time num">{time}</span>
        <span className="appt-biz">
          <span className="shop-name">{call.businessName}</span>
          <span className="appt-contact">{call.contactName}</span>
        </span>
        <span className="pill kind">{call.label}</span>
        <span className="pill" data-status={call.status}>
          {call.status}
        </span>
      </button>
      <label className="bot-pick">
        <span className="visually-hidden">Bot for {call.businessName}</span>
        {assigned ? <i className="dot" data-light={assigned.health} aria-hidden="true" /> : null}
        <select
          value={assigned?.id ?? ""}
          onChange={(event) => onAssign(event.target.value === "" ? null : event.target.value)}
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <option value="">Unassigned</option>
          {fleet.map((bot) => (
            <option key={bot.id} value={bot.id}>
              {bot.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function DueRow({ lead, today, onOpen }: { lead: Lead; today: string; onOpen: () => void }) {
  const mark = dueMark(lead, today);
  const filled = Math.min(lead.attemptCount, ATTEMPT_CAP);
  const read = readCadence(lead, today);
  return (
    <button
      type="button"
      className="due-row"
      onClick={onOpen}
      aria-label={`${lead.businessName}, ${lead.trade}, ${lead.city}, ${filled} of ${ATTEMPT_CAP}, ${mark}`}
    >
      <span className="shop-name">{lead.businessName}</span>
      <span className="tag">
        {lead.trade} · {lead.city}
      </span>
      <span className="meter" aria-hidden="true">
        {Array.from({ length: ATTEMPT_CAP }, (_, index) => (
          <i key={index} className={index < filled ? "on" : "off"} />
        ))}
      </span>
      <span className={`day-pill${read.inFinalWindow ? " window" : ""}`}>{mark}</span>
    </button>
  );
}

