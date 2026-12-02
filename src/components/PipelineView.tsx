import { useEffect, useMemo, useRef, useState } from "react";
import { daysSinceTouch, dealLabel, needsAction, nextStep, percentLabel, pipelineHealth, urgency, viewStage } from "../domain/pipeline.ts";
import { formatUsd } from "../domain/dates.ts";
import { ATTEMPT_CAP, PIPELINE_STAGES, TRADES, type Lead, type PipelineStage, type Trade } from "../domain/types.ts";
import type { DeskController } from "../desk/useDesk.ts";

type Props = { desk: DeskController };

export function PipelineView({ desk }: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [stage, setStage] = useState<PipelineStage | "all">("all");
  const [trade, setTrade] = useState<Trade | "all">("all");
  const [owner, setOwner] = useState("all");
  const [actionOnly, setActionOnly] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
      event.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const leads = desk.snapshot.leads;
  const health = useMemo(() => pipelineHealth(leads, desk.today), [leads, desk.today]);
  const owners = useMemo(() => {
    const names = new Set<string>();
    for (const lead of leads) {
      const bot = desk.snapshot.bots.find((item) => item.id === lead.assignedBotId);
      if (bot) names.add(bot.shopName);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [leads, desk.snapshot.bots]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return leads
      .filter((lead) => {
        if (stage !== "all" && viewStage(lead) !== stage) return false;
        if (trade !== "all" && lead.trade !== trade) return false;
        if (owner === "none" && lead.assignedBotId) return false;
        if (owner !== "all" && owner !== "none") {
          const bot = desk.snapshot.bots.find((item) => item.id === lead.assignedBotId);
          if (bot?.shopName !== owner) return false;
        }
        if (actionOnly && !needsAction(lead, desk.today)) return false;
        if (!needle) return true;
        return [lead.businessName, lead.contactName, lead.city, lead.trade, lead.email, lead.source].join(" ").toLowerCase().includes(needle);
      })
      .sort((a, b) => Number(needsAction(b, desk.today)) - Number(needsAction(a, desk.today)) || a.businessName.localeCompare(b.businessName));
  }, [leads, desk.snapshot.bots, desk.today, search, stage, trade, owner, actionOnly]);

  return (
    <>
      <header className="page-head">
        <h1>Pipeline</h1>
      </header>
      <section className="pipe-strip" aria-label="Pipeline health">
        <article className="stat">
          <h2>Open pipeline</h2>
          <p className="stat-value num">{formatUsd(health.openValue)}</p>
          <p className="pipe-sub num">Weighted {formatUsd(health.weighted)}</p>
          <span className="micro" aria-hidden="true">
            {health.stageValues.map((band) => (
              <i key={band.stage} data-pipe={band.stage} style={{ flexGrow: Math.max(band.value, 0.2) }} />
            ))}
          </span>
        </article>
        <article className="stat">
          <h2>Reply and booked</h2>
          <dl className="rate-pair">
            <div>
              <dt>Reply</dt>
              <dd className="num">{percentLabel(health.replyRate)}</dd>
              <span className="rate-track" aria-hidden="true">
                <i style={{ width: `${Math.round((health.replyRate ?? 0) * 100)}%` }} />
              </span>
            </div>
            <div>
              <dt>Booked</dt>
              <dd className="num">{percentLabel(health.bookedRate)}</dd>
              <span className="rate-track" aria-hidden="true">
                <i data-pipe="Call booked" style={{ width: `${Math.round((health.bookedRate ?? 0) * 100)}%` }} />
              </span>
            </div>
          </dl>
        </article>
        <button
          type="button"
          className={`stat stat-button${health.needsAction > 0 ? " hot" : ""}`}
          aria-pressed={actionOnly}
          onClick={() => setActionOnly((value) => !value)}
        >
          <h2>Needs action</h2>
          <p className="stat-value num">{health.needsAction}</p>
          <p className="pipe-sub">{actionOnly ? "Showing that list" : "Overdue or waiting"}</p>
        </button>
        <article className="stat">
          <h2>Active cadence</h2>
          <p className="stat-value num">{health.cadence}</p>
          <span className="micro micro-due" aria-hidden="true">
            <i data-part="intro" style={{ flexGrow: Math.max(health.attempts.one, 0.2) }} />
            <i data-part="follow" style={{ flexGrow: Math.max(health.attempts.two, 0.2) }} />
            <i data-part="final" style={{ flexGrow: Math.max(health.attempts.three, 0.2) }} />
          </span>
          <dl className="micro-key">
            <div>
              <dt>1</dt>
              <dd className="num">{health.attempts.one}</dd>
            </div>
            <div>
              <dt>2</dt>
              <dd className="num">{health.attempts.two}</dd>
            </div>
            <div>
              <dt>3</dt>
              <dd className="num">{health.attempts.three}</dd>
            </div>
          </dl>
        </article>
      </section>

      <div className="stage-pills" role="toolbar" aria-label="Stage filters">
        <button type="button" className="pill-filter" data-on={stage === "all" && !actionOnly} onClick={() => { setStage("all"); setActionOnly(false); }}>
          All <span className="num">{leads.length}</span>
        </button>
        {PIPELINE_STAGES.map((item) => {
          const count = leads.filter((lead) => viewStage(lead) === item).length;
          return (
            <button
              key={item}
              type="button"
              className="pill-filter"
              data-pipe={item}
              data-on={stage === item}
              onClick={() => { setStage(item); setActionOnly(false); }}
            >
              {item} <span className="num">{count}</span>
            </button>
          );
        })}
        <button type="button" className="pill-filter action" data-on={actionOnly} onClick={() => setActionOnly((value) => !value)}>
          Needs action <span className="num">{health.needsAction}</span>
        </button>
      </div>

      <section className="pipe-tools" aria-label="Search and filters">
        <label className="field grow" htmlFor="shop-search">
          Search
          <input
            ref={searchRef}
            id="shop-search"
            type="search"
            value={search}
            placeholder="Shop, trade, city, or email"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="field" htmlFor="trade-filter">
          Trade
          <select id="trade-filter" value={trade} onChange={(event) => setTrade(event.target.value as Trade | "all")}>
            <option value="all">All trades</option>
            {TRADES.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </label>
        <label className="field" htmlFor="owner-filter">
          Owner
          <select id="owner-filter" value={owner} onChange={(event) => setOwner(event.target.value)}>
            <option value="all">All owners</option>
            <option value="none">Unassigned</option>
            {owners.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>
        <p className="result-count num">{filtered.length === 1 ? "1 shop" : `${filtered.length} shops`}</p>
      </section>

      {filtered.length === 0 ? (
        <p className="empty panel">Nothing in this cut. Clear the search or pick another stage.</p>
      ) : (
        <div className="pipe-table">
          <div className="pipe-head" aria-hidden="true">
            <span>Shop</span>
            <span>Stage</span>
            <span>Deal</span>
            <span>Cadence</span>
            <span>Next step</span>
            <span>Owner</span>
            <span>Source</span>
          </div>
          <ul className="pipe-list">
            {filtered.map((lead) => (
              <PipeRow key={lead.id} lead={lead} desk={desk} />
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function PipeRow({ lead, desk }: { lead: Lead; desk: DeskController }) {
  const stage = viewStage(lead);
  const badge = urgency(lead, desk.today);
  const age = daysSinceTouch(lead, desk.today);
  const bot = desk.snapshot.bots.find((item) => item.id === lead.assignedBotId) ?? null;
  const filled = Math.min(lead.attemptCount, ATTEMPT_CAP);
  const late = age !== null && age >= 12;
  return (
    <li className="pipe-row">
      <button type="button" className="pipe-shop" onClick={() => desk.setSelectedId(lead.id)}>
        <span className="shop-name">{lead.businessName}</span>
        <span className="meta">
          {lead.trade} · {lead.city}
        </span>
        <span className="meta">{lead.email}</span>
      </button>
      <label className="stage-pick">
        <span className="visually-hidden">Stage for {lead.businessName}</span>
        <select
          className="stage-select"
          data-pipe={stage}
          value={stage}
          aria-label={`Stage for ${lead.businessName}`}
          onChange={(event) => desk.moveSalesStage(lead.id, event.target.value as PipelineStage, lead.skippedReason)}
        >
          {PIPELINE_STAGES.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </label>
      <span className="deal num">{dealLabel(lead)}</span>
      <span className={`cadence${late ? " late" : ""}${age !== null && age >= 14 ? " cap" : ""}`}>
        <span className="meter" aria-hidden="true">
          {Array.from({ length: ATTEMPT_CAP }, (_, index) => (
            <i key={index} className={index < filled ? "on" : "off"} />
          ))}
        </span>
        <span className="num">{filled}/3</span>
        {age !== null ? <span className="meta">{age}d</span> : null}
      </span>
      <span className="next-step">
        <span>{nextStep(lead)}</span>
        <span className="urgency" data-urgency={badge.tone}>{badge.label}</span>
      </span>
      <button type="button" className="owner-cell" onClick={() => desk.setSelectedId(lead.id)}>
        {bot ? (
          <>
            <i className="dot" data-light={bot.health} aria-hidden="true" />
            <span>{bot.shopName}</span>
          </>
        ) : (
          <span className="meta">Unassigned</span>
        )}
      </button>
      <span className="meta source-cell">
        {lead.source || "Unknown"}
        {stage === "Lost" || stage === "Opt-out" ? (
          <span className="reason">{lead.skippedReason || (stage === "Opt-out" ? "Opt-out" : "No reason yet")}</span>
        ) : null}
      </span>
    </li>
  );
}
