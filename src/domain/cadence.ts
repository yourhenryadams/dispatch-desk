import { addDays, daysBetween } from "./dates.ts";
import { ATTEMPT_CAP, isOutreachStage, type Lead, type Stage } from "./types.ts";

/**
 * Two weeks, three touches.
 * Day 0 intro, day 5 follow-up, day 12 through day 14 final note.
 * The final touch becomes due on day 12, the first day of that window.
 */
export const CADENCE = {
  introDay: 0,
  followUpDay: 5,
  finalWindowStart: 12,
  finalWindowEnd: 14,
} as const;

export type TouchName = "Intro" | "Follow-up" | "Final note";

export type DueState = "due" | "past" | "later" | "stopped";

export type CadenceRead = {
  state: DueState;
  needsTouch: boolean;
  touch: TouchName | null;
  attemptsLeft: number;
  finalWindow: { start: string; end: string } | null;
  elapsedDay: number | null;
  inFinalWindow: boolean;
};

export function stageForAttempt(attemptCount: number): Stage {
  if (attemptCount <= 0) return "New Lead";
  if (attemptCount === 1) return "Stage 1 Intro";
  if (attemptCount === 2) return "Stage 2 Follow Up";
  return "Stage 3 Final Note";
}

export function nextTouchName(attemptCount: number): TouchName | null {
  if (attemptCount <= 0) return "Intro";
  if (attemptCount === 1) return "Follow-up";
  if (attemptCount === 2) return "Final note";
  return null;
}

export function nextDueDayForAttempts(firstTouchDay: string, attemptCount: number): string | null {
  if (attemptCount <= 0) return addDays(firstTouchDay, CADENCE.introDay);
  if (attemptCount === 1) return addDays(firstTouchDay, CADENCE.followUpDay);
  if (attemptCount === 2) return addDays(firstTouchDay, CADENCE.finalWindowStart);
  return null;
}

export function finalWindow(firstTouchDay: string): { start: string; end: string } {
  return {
    start: addDays(firstTouchDay, CADENCE.finalWindowStart),
    end: addDays(firstTouchDay, CADENCE.finalWindowEnd),
  };
}

export function readCadence(
  lead: Pick<Lead, "stage" | "attemptCount" | "optedOut" | "nextDueDay" | "firstTouchDay">,
  today: string,
): CadenceRead {
  const attemptsLeft = Math.max(0, ATTEMPT_CAP - lead.attemptCount);
  const stopped = lead.optedOut || lead.attemptCount >= ATTEMPT_CAP || !isOutreachStage(lead.stage);
  let state: DueState;
  if (stopped) state = "stopped";
  else if (!lead.nextDueDay || lead.nextDueDay === today) state = "due";
  else if (lead.nextDueDay < today) state = "past";
  else state = "later";

  const window = lead.firstTouchDay ? finalWindow(lead.firstTouchDay) : null;
  const showWindow = !stopped && lead.attemptCount === 2 && window !== null;
  const inFinalWindow = showWindow && today >= window.start && today <= window.end;

  return {
    state,
    needsTouch: state === "due" || state === "past",
    touch: stopped ? null : nextTouchName(lead.attemptCount),
    attemptsLeft,
    finalWindow: showWindow ? window : null,
    elapsedDay: lead.firstTouchDay ? daysBetween(lead.firstTouchDay, today) : null,
    inFinalWindow,
  };
}

export function needsTouch(
  lead: Pick<Lead, "stage" | "attemptCount" | "optedOut" | "nextDueDay" | "firstTouchDay">,
  today: string,
): boolean {
  return readCadence(lead, today).needsTouch;
}
