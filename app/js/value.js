// What a miss is worth: the gap in units, times the dollar value a person typed for that measure.
// Pure: no DOM, no storage. The app ships no values; a missing input means no result, never $0.
//
//   A day's gap    the distance between the number and its goal; for a percent measure, that distance
//                  times the day's parts produced (parts over goal).
//   A week's gap   by the weekly result's own rule: a total, a stock or a weekly value is the distance
//                  to its goal; an average is that distance times the days in it (person-days); a
//                  weighted percent is the parts over goal.
//   No month cost  the month column shows different measures from the daily one.

import { compareToGoal, OFF } from './status.js?v=20261215-140707';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const VALUE_MAX = 1_000_000_000;

/** The words beside a measure's dollar box: what one unit of its gap is. */
export function valueLabel(kpi) {
  const unit = kpi?.unit;
  const lower = kpi?.better === 'lower';
  if (unit === 'parts' && !lower) return 'per part short';
  if (unit === 'hours' && !lower) return 'per hour short';
  if (unit === 'people') return 'per person-day short';
  if (unit === 'fraction' && lower) return 'per scrapped part over goal';
  if (unit === 'count') return lower ? 'per event over goal' : 'per unit short';
  return 'per unit off goal';
}

/** A typed dollar value: above 0, at most a billion, kept to 2 decimals. Anything else -> null. */
export function cleanValue(input) {
  const text = String(input ?? '').trim().replace(/^\$\s*/, '').replace(/,/g, '');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(text)) return null;
  const n = Number(text);
  if (!isNum(n) || n <= 0 || n > VALUE_MAX) return null;
  const kept = Math.round(n * 100) / 100;
  return kept > 0 ? kept : null;
}

/** Why a typed value was refused, in plain words ('' when it's fine or empty). */
export function valueProblem(input) {
  const text = String(input ?? '').trim();
  if (!text || cleanValue(text) !== null) return '';
  const n = Number(text.replace(/^\$\s*/, '').replace(/,/g, ''));
  return isNum(n) && n > VALUE_MAX ? 'Use a dollar amount of $1,000,000,000 or less.' : 'Use a dollar amount above 0.';
}

/** One day's gap for a KPI row, in units. null unless the day is off goal against a numeric goal. */
export function dayGap(row, day, weightRow = null) {
  const r = row?.daily?.plant?.find((x) => x.day === day);
  if (!r || !isNum(r.actual) || !isNum(r.goal)) return null;
  const kpi = row.kpiDaily ?? {};
  if (compareToGoal(r.actual, r.goal, kpi.better) !== OFF) return null;
  const distance = Math.abs(r.actual - r.goal);
  if (kpi.unit !== 'fraction') return distance;
  const parts = weightRow?.daily?.plant?.find((x) => x.day === day)?.actual;
  return isNum(parts) && parts > 0 ? distance * parts : null;
}

/** A week's gap from its weekly result (weekly.js weeklyResult), in units. null unless it is off goal. */
export function weekGap(result) {
  if (!result || result.status !== OFF || result.goalVaries) return null;
  if (!isNum(result.effective) || !isNum(result.goal)) return null;
  const distance = Math.abs(result.effective - result.goal);
  if (result.rule === 'mean') return result.received > 0 ? distance * result.received : null;
  if (result.rule === 'weighted') {
    if (!isNum(result.den) || !(result.den > 0)) return null;
    return result.overridden || !isNum(result.num) ? distance * result.den : Math.abs(result.num - result.goal * result.den);
  }
  return distance;
}

/** gap × value, unrounded. null when either is missing. */
export const costOf = (gap, value) => (isNum(gap) && gap > 0 && isNum(value) && value > 0 ? gap * value : null);

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
/** "$53,410" (whole dollars; a cost under a dollar reads "under $1", never "$0"). */
export const money = (n) => (Math.round(n) < 1 ? 'under $1' : `$${whole.format(Math.round(n))}`);
/** "About $53,410": every cost is an estimate. */
export const moneyWords = (n) => (Math.round(n) < 1 ? 'Under $1' : `About ${money(n)}`);
/** "about $53,410", inside a sentence. */
export const moneyInline = (n) => (Math.round(n) < 1 ? 'under $1' : `about ${money(n)}`);

const totalOf = (rows) => {
  const costs = rows.map((r) => r.cost).filter(isNum);
  return costs.length ? costs.reduce((a, b) => a + b, 0) : null;
};
const rowsOfFn = (fn) => [{ ...fn, primary: true }, ...(fn.extraKpis ?? [])];
/** The row whose parts produced weight a percent measure (Operations). */
export const weightOf = (month) => month.functions.find((f) => f.id === 'operations') ?? month.hiddenFunctions?.find((f) => f.id === 'operations') ?? null;

/**
 * A day's costs at the values given ({ [KPI row id]: dollars }).
 * -> { rows: [{ key, fnId, gap, cost }], total }   (cost and total are null when there is none)
 */
export function dayCosts(month, day, values = {}) {
  const weight = weightOf(month);
  const rows = month.functions.flatMap((fn) => rowsOfFn(fn).map((row) => {
    const gap = dayGap(row, day, weight);
    return { key: row.id, fnId: fn.id, gap, cost: costOf(gap, values[row.id]) };
  }));
  return { rows, total: totalOf(rows) };
}

/** A week's costs from the Weekly review's model (wor.js weekModel). Same shape as dayCosts. */
export function weekCosts(m, values = {}) {
  const rows = (m?.fns ?? []).flatMap((f) => f.rows.map((r) => {
    const gap = weekGap(r.result);
    return { key: r.key, fnId: f.fn.id, gap, cost: costOf(gap, values[r.key]) };
  }));
  return { rows, total: totalOf(rows) };
}

/** One row's cost from a dayCosts or weekCosts result, or null. */
export const costFor = (costs, key) => costs?.rows.find((r) => r.key === key)?.cost ?? null;
/** Is any value set? */
export const hasValues = (values) => Object.values(values ?? {}).some((v) => isNum(v) && v > 0);
