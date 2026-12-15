// The goal reality check: is a goal never met, or always beaten? It is about the goal, not the people,
// so it is drawn in the navy information style and never in the off-goal red.
// Pure, apart from realityMarkup's string.
//
//   Never met      the last 10 or more counted days all missed.
//   Always beaten  the last 15 or more counted days each beat the goal by 5% or more
//                  (higher-is-better measures with goals above 0 only: zero incidents is not a low goal).
// A counted day is a production day, up to the day on screen, with both a number and a goal.

import { compareToGoal, isProductionDay, ON, OFF } from './status.js?v=20261215-140707';

export const NEVER_MET_DAYS = 10;
export const ALWAYS_BEATEN_DAYS = 15;
export const BEATEN_MARGIN = 0.05;
/** The most days a streak is counted back over (about three months). */
const LOOK_BACK_DAYS = 66;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * The check for a run of counted days, oldest first: [{ actual, goal }].
 * -> null | { kind: 'never-met' | 'always-beaten', days, attainment, short, long }
 */
export function realityOfSeries(days, kpi) {
  const higher = kpi?.better !== 'lower';
  let missed = 0;
  for (let i = days.length - 1; i >= 0 && compareToGoal(days[i].actual, days[i].goal, kpi?.better) === OFF; i -= 1) missed += 1;
  if (missed >= NEVER_MET_DAYS) {
    const run = days.slice(days.length - missed);
    const goals = run.reduce((s, d) => s + d.goal, 0);
    const attainment = higher && goals > 0 ? run.reduce((s, d) => s + d.actual, 0) / goals : null;
    const short = `Goal not met in ${missed} production days`;
    const middle = attainment === null ? '' : ` Results ran about ${Math.round(attainment * 100)}% of goal.`;
    return { kind: 'never-met', days: missed, attainment, short, long: `${short}.${middle} Review the goal or the capacity.` };
  }
  if (!higher) return null;
  let beaten = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    const d = days[i];
    if (!(d.goal > 0) || compareToGoal(d.actual, d.goal, kpi?.better) !== ON || d.actual < d.goal * (1 + BEATEN_MARGIN) - 1e-9) break;
    beaten += 1;
  }
  if (beaten >= ALWAYS_BEATEN_DAYS) {
    const short = `Goal beaten by ${Math.round(BEATEN_MARGIN * 100)}% or more for ${beaten} production days`;
    return { kind: 'always-beaten', days: beaten, attainment: null, short, long: `${short}. It may be set too low.` };
  }
  return null;
}

/** A KPI row's counted days in a month, through a day, oldest first. */
function countedDays(month, row, through) {
  const out = [];
  for (const r of row?.daily?.plant ?? []) {
    if (r.day > through || r.beforeStart) continue;
    if (isProductionDay(month, r.day) === false) continue;
    if (isNum(r.actual) && isNum(r.goal)) out.push({ actual: r.actual, goal: r.goal });
  }
  return out;
}

/**
 * The check for one KPI row as of a day.
 * earlier(n) gives the month n months before this one (or null): a streak that fills this month's
 * counted days carries on into the months before it, so the check holds on the 2nd of a month too.
 */
export function realityCheck(month, row, day, earlier = null) {
  let days = countedDays(month, row, day);
  if (typeof earlier === 'function') {
    for (let n = 1; n <= 3 && days.length < LOOK_BACK_DAYS; n += 1) {
      const before = earlier(n);
      if (!before) break;
      const fn = [...(before.functions ?? []), ...(before.hiddenFunctions ?? [])].flatMap((f) => [f, ...(f.extraKpis ?? [])]).find((r) => r.id === row.id);
      if (!fn) break;
      days = [...countedDays(before, fn, Infinity), ...days];
    }
  }
  return realityOfSeries(days.slice(-LOOK_BACK_DAYS), row?.kpiDaily);
}

/** Every measure on the board that has a check on this day: [{ fn, row, check }]. */
export function realityChecks(month, day, earlier = null) {
  const out = [];
  for (const fn of month.functions) {
    for (const row of [{ ...fn, primary: true }, ...(fn.extraKpis ?? [])]) {
      const check = realityCheck(month, row, day, earlier);
      if (check) out.push({ fn, row, check });
    }
  }
  return out;
}

const escText = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * The check as it's drawn everywhere: the info glyph, "Goal reality check", then the words.
 * fnName puts the function first ("Operations: goal not met…"); brief keeps the first sentence only.
 */
export function realityMarkup(check, { fnName = '', brief = false, tag = 'p' } = {}) {
  if (!check) return '';
  const words = brief ? `${check.short}.` : check.long;
  const said = fnName ? `${fnName}: ${words.charAt(0).toLowerCase()}${words.slice(1)}` : words;
  return `<${tag} class="reality" data-reality="${check.kind}"><svg class="reality-glyph" aria-hidden="true" focusable="false"><use href="#g-info"/></svg>`
    + `<span><strong class="reality-label">Goal reality check</strong> <span class="reality-words">${escText(said)}</span></span></${tag}>`;
}
