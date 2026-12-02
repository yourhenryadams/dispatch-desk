import { countLights } from "../domain/health.ts";
import { dueBreakdown, fleetWeeks } from "../domain/board.ts";
import { hoursSaved, receivables } from "../domain/money.ts";
import { needsTouch } from "../domain/cadence.ts";
import { formatUsd } from "../domain/dates.ts";
import type { Bot, BotLight, Lead } from "../domain/types.ts";

type Props = {
  leads: readonly Lead[];
  bots: readonly Bot[];
  today: string;
  month: string;
};

const LIGHTS: BotLight[] = ["Ready", "Active", "Warning", "Critical"];

export function HealthStrip({ leads, bots, today, month }: Props) {
  const lights = countLights(bots);
  const due = leads.filter((lead) => needsTouch(lead, today)).length;
  const parts = dueBreakdown(leads, today);
  const cash = receivables(leads, month);
  const weeks = fleetWeeks(bots);
  const saved = hoursSaved(bots);
  const cashTotal = cash.collected + cash.pending + cash.overdue;

  return (
    <section className="strip" aria-label="Today">
      <article className="stat">
        <h2>Active bots</h2>
        <p className="stat-value num">{lights.Active}</p>
        <span className="micro" aria-hidden="true">
          {LIGHTS.map((light) => (
            <i key={light} data-light={light} style={{ flexGrow: Math.max(lights[light], 0.35) }} />
          ))}
        </span>
      </article>
      <article className="stat">
        <h2>Follow-ups due</h2>
        <p className="stat-value num">{due}</p>
        <span className="micro micro-due" aria-hidden="true">
          <i data-part="intro" style={{ flexGrow: Math.max(parts.intro, 0.2) }} />
          <i data-part="follow" style={{ flexGrow: Math.max(parts.follow, 0.2) }} />
          <i data-part="final" style={{ flexGrow: Math.max(parts.final, 0.2) }} />
        </span>
        <dl className="micro-key">
          <div>
            <dt>Intro</dt>
            <dd className="num">{parts.intro}</dd>
          </div>
          <div>
            <dt>Follow-up</dt>
            <dd className="num">{parts.follow}</dd>
          </div>
          <div>
            <dt>Final</dt>
            <dd className="num">{parts.final}</dd>
          </div>
        </dl>
      </article>
      <article className="stat">
        <h2>Receivables</h2>
        <dl className="cash">
          <div>
            <dt>Collected</dt>
            <dd className="num">{formatUsd(cash.collected)}</dd>
          </div>
          <div>
            <dt>Pending</dt>
            <dd className="num">{formatUsd(cash.pending)}</dd>
          </div>
          <div>
            <dt>Overdue</dt>
            <dd className="num">{formatUsd(cash.overdue)}</dd>
          </div>
        </dl>
        <span className="micro" aria-hidden="true">
          <i data-part="collected" style={{ flexGrow: share(cash.collected, cashTotal) }} />
          <i data-part="pending" style={{ flexGrow: share(cash.pending, cashTotal) }} />
          <i data-part="overdue" style={{ flexGrow: share(cash.overdue, cashTotal) }} />
        </span>
      </article>
      <article className="stat">
        <h2>Hours saved</h2>
        <p className="stat-value num">{saved.toFixed(1)}</p>
        <HoursTrend weeks={weeks} />
      </article>
    </section>
  );
}

function share(part: number, total: number): number {
  if (total <= 0) return 1;
  return Math.max(part, 0);
}

function HoursTrend({ weeks }: { weeks: readonly number[] }) {
  const max = Math.max(...weeks, 1);
  const width = 160;
  const height = 36;
  const step = width / Math.max(weeks.length - 1, 1);
  const points = weeks
    .map((value, index) => {
      const x = index * step;
      const y = height - (value / max) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className="trend" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Hours saved across eight weeks">
      <polyline points={points} />
    </svg>
  );
}
