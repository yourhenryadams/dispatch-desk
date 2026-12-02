import { useEffect, useId, useRef, useState } from "react";
import {
  addCustomMetric,
  defaultFleetPrefs,
  FLEET_METRICS,
  formatMetric,
  loadFleetPrefs,
  MAX_VISIBLE_METRICS,
  MIN_VISIBLE_METRICS,
  readMetric,
  saveFleetPrefs,
  toggleMetric,
  visibleMetrics,
  type FleetPrefs,
} from "../config/fleetMetrics.ts";
import type { Bot } from "../domain/types.ts";
import type { DeskController } from "../desk/useDesk.ts";

type Props = { desk: DeskController };

export function FleetView({ desk }: Props) {
  const bots = [...desk.snapshot.bots].sort((a, b) => a.shopName.localeCompare(b.shopName));
  const [prefs, setPrefs] = useState<FleetPrefs>(() => loadFleetPrefs(window.localStorage));
  useEffect(() => {
    saveFleetPrefs(prefs, window.localStorage);
  }, [prefs]);
  const shown = visibleMetrics(prefs);

  return (
    <>
      <header className="page-head fleet-head">
        <h1>Bot fleet</h1>
        <MetricPicker prefs={prefs} onChange={setPrefs} />
      </header>
      {bots.length === 0 ? (
        <p className="empty panel">
          No bots on this desk. Demo data includes a fleet. A CSV import brings shops only. The local bridge can read a
          bots table too.
        </p>
      ) : (
        <ul className="fleet">
          {bots.map((bot) => (
            <li key={bot.id}>
              <BotCard bot={bot} desk={desk} metrics={shown} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function MetricPicker({ prefs, onChange }: { prefs: FleetPrefs; onChange: (prefs: FleetPrefs) => void }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choices = [
    ...FLEET_METRICS.map((metric) => ({ id: metric.id, label: metric.label })),
    ...prefs.custom.map((metric) => ({ id: metric.id, label: metric.label })),
  ];

  return (
    <div className="metric-picker" ref={rootRef}>
      <button
        type="button"
        className="btn btn-ghost metric-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        Tracked metrics
      </button>
      {open ? (
        <div className="metric-pop" id={panelId} role="dialog" aria-label="Tracked metrics">
          <p className="metric-note">
            Show {MIN_VISIBLE_METRICS} to {MAX_VISIBLE_METRICS}. Cards stay in two columns.
          </p>
          <ul className="metric-choices">
            {choices.map((choice) => {
              const checked = prefs.visibleIds.includes(choice.id);
              const blocked = checked ? prefs.visibleIds.length <= MIN_VISIBLE_METRICS : prefs.visibleIds.length >= MAX_VISIBLE_METRICS;
              return (
                <li key={choice.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={blocked}
                      onChange={() => onChange({ ...prefs, visibleIds: toggleMetric(prefs.visibleIds, choice.id, !checked) })}
                    />
                    <span>{choice.label}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <form
            className="metric-add"
            onSubmit={(event) => {
              event.preventDefault();
              const result = addCustomMetric(prefs, label);
              if (!result.ok) {
                setNote(result.message);
                return;
              }
              onChange(result.prefs);
              setLabel("");
              setNote(result.prefs.visibleIds.includes(result.prefs.custom.at(-1)?.id ?? "") ? "" : "Uncheck one metric to show this one.");
            }}
          >
            <label className="field" htmlFor="custom-metric">
              Custom metric
              <input
                id="custom-metric"
                value={label}
                maxLength={32}
                placeholder="Jobs won"
                onChange={(event) => setLabel(event.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-amber">
              Add
            </button>
          </form>
          {note ? <p className="metric-note">{note}</p> : null}
          <button
            type="button"
            className="text-link metric-reset"
            onClick={() => {
              onChange(defaultFleetPrefs());
              setLabel("");
              setNote("");
            }}
          >
            Reset to defaults
          </button>
        </div>
      ) : null}
    </div>
  );
}

function BotCard({
  bot,
  desk,
  metrics,
}: {
  bot: Bot;
  desk: DeskController;
  metrics: ReturnType<typeof visibleMetrics>;
}) {
  const [ping, setPing] = useState("");
  const [pending, setPending] = useState(false);
  const tone = bot.health === "Critical" ? "stop" : bot.health === "Warning" ? "hold" : bot.health === "Active" ? "care" : "open";
  const issue = bot.lastError.trim() || bot.statusNote.trim();

  async function pingBot() {
    setPending(true);
    setPing("Pinging...");
    const webhook = bot.webhookUrl.trim();
    if (!webhook) {
      await wait(350);
      setPing(`Demo ping recorded for ${bot.shopName}. No webhook is set, so nothing left this browser.`);
      setPending(false);
      return;
    }
    try {
      const response = await fetch(webhook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ botId: bot.id, action: "ping", at: new Date().toISOString() }),
      });
      setPing(
        response.ok
          ? `Ping sent for ${bot.shopName}.`
          : `The webhook for ${bot.shopName} answered ${response.status}.`,
      );
    } catch {
      setPing(`The webhook for ${bot.shopName} could not be reached.`);
    } finally {
      setPending(false);
    }
  }

  return (
    <article className="bot-card" data-health={bot.health}>
      <header className="bot-head">
        <h2>{bot.shopName}</h2>
        <p className="stage health-badge" data-tone={tone}>
          <i className="dot" data-light={bot.health} aria-hidden="true" />
          {bot.health}
        </p>
      </header>
      {bot.health === "Critical" ? <p className="issue-strip">{issue || "Down"}</p> : null}
      <p className="meta">{bot.name}</p>
      <dl className="bot-facts">
        {metrics.map((metric) => (
          <div key={metric.id}>
            <dt>{metric.label}</dt>
            <dd className="num">{formatMetric(metric.format, readMetric(metric, bot.metrics))}</dd>
          </div>
        ))}
      </dl>
      {bot.health !== "Critical" && bot.lastError ? <p className="error-line">{bot.lastError}</p> : null}
      <p className="meta">
        {bot.toolsDelivered ? `${bot.toolOne}. ${bot.toolTwo}.` : "Both tools are still being built."}
      </p>
      <div className="button-row">
        <a className="btn btn-ghost" href={`grokbot://app/v1/agent?id=${encodeURIComponent(bot.id)}`}>
          Open in Grok Bot
        </a>
        <button type="button" className="btn btn-amber" disabled={pending} onClick={() => void pingBot()}>
          Ping bot
        </button>
      </div>
      <p className="ping" role="status">
        {ping}
      </p>
      <label className="field" htmlFor={`hook-${bot.id}`}>
        Webhook URL
        <input
          id={`hook-${bot.id}`}
          type="url"
          inputMode="url"
          placeholder="Leave empty for a demo ping"
          value={bot.webhookUrl}
          onChange={(event) => desk.setWebhook(bot.id, event.target.value)}
          onBlur={() => void desk.flushBridge()}
        />
      </label>
      {bot.leadId ? (
        <button type="button" className="text-link" onClick={() => desk.setSelectedId(bot.leadId)}>
          Open shop
        </button>
      ) : null}
    </article>
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}
