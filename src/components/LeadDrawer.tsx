import { useEffect, useRef, useState } from "react";
import { addNote, lockOptOut, logAttempt, logReply } from "../domain/actions.ts";
import { dealLabel, viewStage } from "../domain/pipeline.ts";
import {
  attemptBlock,
  attemptButtonLabel,
  attemptLabel,
  dueSentence,
  stageTone,
} from "../domain/copy.ts";
import { formatInstant } from "../domain/dates.ts";
import { drawerStatusAlert } from "../domain/health.ts";
import { roiLines, roiPlainText } from "../domain/roi.ts";
import { LOSS_REASONS, MANUAL_STAGES, type ManualStage } from "../domain/types.ts";
import { focusable } from "../desk/focus.ts";
import type { DeskController } from "../desk/useDesk.ts";

type Props = { desk: DeskController };

export function LeadDrawer({ desk }: Props) {
  const lead = desk.selected;
  if (!lead) return null;
  return <LeadPanel key={lead.id} lead={lead} desk={desk} />;
}

function LeadPanel({ lead, desk }: { lead: NonNullable<DeskController["selected"]>; desk: DeskController }) {
  const ref = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmingRef = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  const [skippedReason, setSkippedReason] = useState("");
  const [nextStage, setNextStage] = useState<ManualStage>("Replied");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [alertHidden, setAlertHidden] = useState(false);
  const closeShop = desk.closeShop;

  useEffect(() => {
    confirmingRef.current = confirming;
  }, [confirming]);

  useEffect(() => {
    const root = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusable(root)[0]?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (confirmingRef.current) {
          setConfirming(false);
          return;
        }
        closeShop();
        return;
      }
      if (event.key !== "Tab" || !root) return;
      const items = focusable(root);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [closeShop]);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const bot = desk.snapshot.bots.find((item) => item.id === lead.assignedBotId) ?? null;
  const statusAlert = drawerStatusAlert(bot);
  const block = attemptBlock(lead);
  const choices = MANUAL_STAGES.filter((stage) => stage !== lead.stage);
  const stageValue = choices.includes(nextStage) ? nextStage : (choices[0] ?? "Replied");
  const summary = roiPlainText(lead, bot);

  return (
    <div className="drawer-root">
      <div className="scrim" onClick={desk.closeShop} />
      <div
        ref={ref}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shop-title"
        aria-describedby={statusAlert ? "shop-status-alert" : undefined}
      >
        <div className="drawer-body">
        <header className="drawer-head">
          <p className="kicker">
            {lead.trade} · {lead.city}
          </p>
          <h2 id="shop-title">{lead.businessName}</h2>
          <p className="stage" data-tone={stageTone(lead.stage)}>
            {lead.stage}
          </p>
          <button type="button" className="btn btn-ghost" onClick={desk.closeShop}>
            Close
          </button>
        </header>

        {statusAlert ? (
          <div className="status-anchor">
            <div
              id="shop-status-alert"
              className={alertHidden ? "status-alert is-dismissed" : "status-alert"}
              role="alert"
              data-health={statusAlert.health}
            >
              <div className="status-alert-bar">
                <p className="status-alert-status">
                  <i className="dot" data-light={statusAlert.health} aria-hidden="true" />
                  {statusAlert.health}
                </p>
                {alertHidden ? null : (
                  <button
                    type="button"
                    className="status-alert-hide"
                    onClick={() => {
                      setAlertHidden(true);
                      ref.current?.querySelector<HTMLElement>(".drawer-head .btn")?.focus();
                    }}
                  >
                    Hide
                  </button>
                )}
              </div>
              <p className="status-alert-reason">{statusAlert.reason}</p>
            </div>
          </div>
        ) : null}

        <p>{dueSentence(lead, desk.today)}</p>
        <p className="meta num">Attempts {attemptLabel(lead.attemptCount)}</p>

        <dl className="facts">
          <div>
            <dt>Contact</dt>
            <dd>{lead.contactName || "No name yet"}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{lead.email ? <a href={`mailto:${lead.email}`}>{lead.email}</a> : "No email yet"}</dd>
          </div>
          <div>
            <dt>Phone</dt>
            <dd>{lead.phone ? <a href={`tel:${lead.phone}`}>{lead.phone}</a> : "No phone yet"}</dd>
          </div>
          <div>
            <dt>Source</dt>
            <dd>{lead.source || "Not recorded"}</dd>
          </div>
          <div>
            <dt>Deal</dt>
            <dd className="num">{dealLabel(lead)}</dd>
          </div>
          <div>
            <dt>Board</dt>
            <dd>{viewStage(lead)}</dd>
          </div>
          {viewStage(lead) === "Lost" || viewStage(lead) === "Opt-out" ? (
            <div>
              <dt>Reason</dt>
              <dd>
                <select
                  aria-label={`Reason for ${lead.businessName}`}
                  value={lead.skippedReason || "Timing"}
                  onChange={(event) => desk.moveSalesStage(lead.id, viewStage(lead), event.target.value)}
                >
                  {lead.skippedReason && !LOSS_REASONS.includes(lead.skippedReason as (typeof LOSS_REASONS)[number]) ? (
                    <option value={lead.skippedReason}>{lead.skippedReason}</option>
                  ) : null}
                  {LOSS_REASONS.map((reason) => (
                    <option key={reason} value={reason}>{reason}</option>
                  ))}
                </select>
              </dd>
            </div>
          ) : null}
        </dl>

        {bot ? (
          <p>
            <a className="text-link" href={`grokbot://app/v1/agent?id=${encodeURIComponent(bot.id)}`}>
              Open {bot.name} in Grok Bot
            </a>
          </p>
        ) : (
          <p className="meta">No bot is assigned.</p>
        )}

        <section className="action-block" aria-label="Shop actions">
          <div>
            <button
              type="button"
              className="btn btn-amber"
              disabled={block !== null}
              onClick={() =>
                desk.runLead(lead.id, (current, ids) => logAttempt(current, new Date(), ids), "Attempt logged.")
              }
            >
              {attemptButtonLabel(lead)}
            </button>
            {block ? <p className="meta">{block}</p> : null}
          </div>
          <div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() =>
                desk.runLead(lead.id, (current, ids) => logReply(current, new Date(), ids), "Reply logged.")
              }
            >
              Log reply
            </button>
            {lead.optedOut ? <p className="meta">Logging a reply keeps the opt-out locked.</p> : null}
          </div>
          {lead.optedOut ? (
            <p className="lock-line">Opt-out is locked. This shop is not to be contacted.</p>
          ) : (
            <form
              className="stage-form"
              onSubmit={(event) => {
                event.preventDefault();
                desk.advance(lead.id, stageValue, skippedReason);
              }}
            >
              <label className="field" htmlFor="next-stage">
                Move to
                <select
                  id="next-stage"
                  value={stageValue}
                  onChange={(event) => setNextStage(event.target.value as ManualStage)}
                >
                  {choices.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </select>
              </label>
              {stageValue === "Skipped" ? (
                <label className="field" htmlFor="skip-reason">
                  Why skip
                  <input
                    id="skip-reason"
                    value={skippedReason}
                    onChange={(event) => setSkippedReason(event.target.value)}
                  />
                </label>
              ) : null}
              <button type="submit" className="btn btn-ghost">
                Advance stage
              </button>
            </form>
          )}
          <form
            className="note-form"
            onSubmit={(event) => {
              event.preventDefault();
              desk.runLead(lead.id, (current, ids) => addNote(current, note, new Date(), ids), "Note added.");
              setNote("");
            }}
          >
            <label className="field" htmlFor="shop-note">
              Note
              <textarea id="shop-note" rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <button type="submit" className="btn btn-ghost">
              Add note
            </button>
          </form>
          {lead.optedOut ? null : confirming ? (
            <div className="confirm" role="alertdialog" aria-labelledby="lock-title">
              <h3 id="lock-title">Lock opt-out for {lead.businessName}?</h3>
              <p>This cannot be undone. The desk will not schedule another touch.</p>
              <div className="button-row">
                <button ref={cancelRef} type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>
                  Leave it open
                </button>
                <button
                  type="button"
                  className="btn btn-stop"
                  onClick={() => {
                    setConfirming(false);
                    desk.runLead(
                      lead.id,
                      (current, ids) => lockOptOut(current, new Date(), ids),
                      "Opt-out locked. Do not contact.",
                    );
                  }}
                >
                  Lock opt-out
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-stop" onClick={() => setConfirming(true)}>
              Lock opt-out
            </button>
          )}
        </section>

        <section className="roi" aria-label="Monthly ROI summary">
          <h3>ROI summary</h3>
          <div className="roi-lines">
            {roiLines(lead, bot).map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              void navigator.clipboard.writeText(summary).then(
                () => {
                  setCopied(true);
                  setCopyError("");
                },
                () => setCopyError("Clipboard is blocked. Select the summary and copy it."),
              );
            }}
          >
            {copied ? "Copied" : "Copy summary"}
          </button>
          {copyError ? <p className="meta">{copyError}</p> : null}
        </section>

        <section aria-label="Activity">
          <h3>Activity</h3>
          {lead.activity.length === 0 ? (
            <p className="empty">No activity yet.</p>
          ) : (
            <ol className="timeline">
              {[...lead.activity].reverse().map((item) => (
                <li key={item.id}>
                  <p className="when num">{formatInstant(item.at)}</p>
                  <p>{item.summary}</p>
                  {item.detail ? <p className="detail">{item.detail}</p> : null}
                </li>
              ))}
            </ol>
          )}
        </section>
        {lead.notes ? (
          <section>
            <h3>Notes</h3>
            <p className="notes">{lead.notes}</p>
          </section>
        ) : null}
        </div>
      </div>
    </div>
  );
}
