// A sample board keeps itself current.
//
// A board whose name starts with "Sample" is a made-up plant for showing people the product
// (the admin page's "Showing a CEO?" board). What was really saved on it stays as it is. Every
// production day after that, through today in the board's time zone, is filled in here each
// time a month is read, so the board never opens empty. Nothing made here is saved: store.js
// adds it to what the screens read and leaves what it writes alone.
//
// The same day always gets the same numbers (they come from the board's id and the date), so a
// reload, another device and tomorrow's visit all agree. Only two things follow the clock:
// today is partly in (three functions haven't entered yet, and one miss still needs its
// action), and a problem's status moves from Open to In progress to Closed as days pass.
//
// Pure: no DOM, no storage.

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Is this board a sample board? By its name on the admin page: "Sample Plant", "Sample foundry". */
export const isSampleName = (name) => /^sample(\s|$)/i.test(String(name ?? '').trim());

/* ---------- The same answer for the same words ---------- */

/** A number from 0 up to (not including) 1, fixed by the words given. */
export function fixed01(...parts) {
  const s = parts.join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15; h = Math.imul(h, 2246822507);
  h ^= h >>> 13; h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/* ---------- How each function behaves ----------
   miss: how often its daily number misses goal. pick: one of these misses each day, in turn, and
   on today that miss is the one still waiting for its action. late: not entered yet today.
   lo/hi: where a miss lands, as a share of the goal, and onLo/onHi: where a good day lands
   (higher-is-better measures). The turn-takers miss by a little, so their month still holds. */

const PROFILE = {
  safety: { miss: 0.015 },
  people: { pick: true, lo: 0.94, hi: 0.985 },
  quality: { pick: true },
  materials: { pick: true, lo: 0.9, hi: 0.975, onLo: 1.03, onHi: 1.12 },
  engineering: { miss: 0.24, late: true },
  // Never meets its goal, at about 93% of it: the goal reality check's example.
  operations: { miss: 1, lo: 0.9, hi: 0.96 },
  maintenance: { miss: 0.05, late: true },
  // Earned hours follow the parts: short more days than not, by a little.
  plant: { miss: 0.55, lo: 0.93, hi: 0.985, late: true },
};
const ANY = { miss: 0.2 };

/** [what happened, the next 24 hours] for a miss, a few for each function so days read differently. */
const NOTES = {
  safety: [
    ['Near miss at the dock: a pallet shifted on the lift.', 'Re-train the dock crew on load checks before first break.'],
    ['First-aid cut at the trim press.', 'Add a guard check to the start-up sheet and review it at shift start.'],
  ],
  people: [
    ['Six call-offs on second shift.', 'Move two trained operators from line 4 to cover.'],
    ['Two operators out for training on line 2.', 'Bring in the float operator and finish the training by Friday.'],
    ['Four open positions on third shift.', 'Run overtime on first shift and close the two offers that are out.'],
  ],
  quality: [
    ['Customer return on the 4-cavity line.', 'Hold the lot and re-check gauges before restart.'],
    ['Two lots held for flash at final inspection.', 'Sort the lots and clean the tool vents before the next run.'],
    ['Label mix-up caught at the dock audit.', 'Add a scan check at pack-out on line 4.'],
  ],
  engineering: [
    ['Scrap up on the trim press after the die change.', 'Re-set the die height and check first pieces.'],
    ['Short shots on the new resin lot.', 'Raise the melt temperature 10 degrees and re-qualify the lot.'],
    ['Scrap up at start-up on line 2.', 'Lengthen the warm-up to 20 minutes and confirm first pieces.'],
  ],
  operations: [
    ['Line 2 down 90 minutes waiting on material.', 'Stage material a shift ahead for line 2.'],
    ['Changeover on line 4 ran 50 minutes long.', 'Pre-stage the next tool and time the changeover tomorrow.'],
    ['Line 2 ran at a reduced rate with a worn feeder.', 'Replace the feeder at the next break and confirm the rate.'],
    ['Late start on second shift with two stations unstaffed.', 'Cover the stations from line 4 for the first hour.'],
  ],
  maintenance: [
    ['Compressor 2 tripped on high temperature.', 'Clean the cooler and add it to the weekly PM.'],
    ['Hydraulic leak on press 6.', 'Replace the hose and check the other presses of that age.'],
  ],
  materials: [
    ['Buffer short on the 410 bracket.', 'Expedite the 410 order and raise the buffer to 45.'],
    ['Resin delivery a day late.', 'Pull from the safety stock and confirm the next truck.'],
  ],
  plant: [
    ['Earned hours short with line 2 down.', 'Recover with a Saturday half shift on line 2.'],
    ['Earned hours short: parts ran under plan.', 'Review the top two losses line-side at shift start.'],
  ],
};
const ANY_NOTES = [['Off goal. The cause is being confirmed.', 'The owner brings the cause and a fix to the next daily review.']];

/** A good day in a month that is still behind: what the owner writes then. */
const MONTH_NOTES = {
  safety: ['An incident earlier this month.', 'Keep the hazard walk on every shift through month end.'],
  people: ['Attendance is behind goal for the month.', 'Review call-offs and open positions with HR on Monday.'],
  quality: ['Quality incidents are over the limit for the month.', 'Keep the gauge check at every start-up through month end.'],
  engineering: ['Scrap is over goal for the month.', 'Review the top scrap cause at each shift start through month end.'],
  maintenance: ['A critical breakdown earlier this month.', 'Keep the daily PM walk on the presses through month end.'],
  materials: ['Buffer stock is behind goal for the month.', 'Review the three lowest buffers with purchasing each morning.'],
  plant: ['Earned hours are behind plan for the month.', 'Keep the Saturday half shift on line 2 until the month is back on plan.'],
};
const ANY_MONTH_NOTE = ['Off goal for the month so far.', "The owner reviews the month's gap at the weekly review."];

/** store.js meetsGoal's rule (repeated here so this module stays free of imports). */
const meets = (actual, goal, better) => {
  const eps = 1e-9 * Math.max(1, Math.abs(goal));
  return better === 'lower' ? actual <= goal + eps : actual >= goal - eps;
};

/**
 * Month to date for one measure, kept as the days go by, by store.js finishKpiRow's rules: a total is
 * judged against the goals of the days that have a number, an average against the latest goal.
 */
function runningMonth(rollup, better) {
  let sum = 0; let n = 0; let goalSum = 0; let goalN = 0; let lastGoal = null;
  return {
    add(actual, goal) {
      if (isNum(goal)) lastGoal = goal;
      if (!isNum(actual)) return;
      sum += actual; n += 1;
      if (isNum(goal)) { goalSum += goal; goalN += 1; }
    },
    /** Is the month so far off goal? false when there's nothing to judge. */
    off() {
      if (!n) return false;
      const actual = rollup === 'total' ? sum : sum / n;
      const goal = rollup === 'total' ? (goalN ? goalSum : null) : lastGoal;
      return isNum(goal) ? !meets(actual, goal, better) : false;
    },
  };
}

const pickFrom = (list, u) => list[Math.min(list.length - 1, Math.floor(u * list.length))];

/* ---------- One number ---------- */

const WHOLE_UNITS = new Set(['count', 'people', 'parts', 'hours']);
const round = (v, places) => Number(v.toFixed(places));

/**
 * A day's number for a measure: on the right side of its goal, or (miss) on the wrong side.
 * u is 0..1. null when the measure has no goal that day, or when a miss isn't possible
 * (a higher-is-better goal of 0 can't be missed).
 */
export function sampleValue({ unit, better }, goal, miss, u, { lo = 0.85, hi = 0.975, onLo = 1.003, onHi = 1.078 } = {}) {
  if (!isNum(goal)) return null;
  const whole = WHOLE_UNITS.has(unit);
  if (better === 'lower') {
    if (whole) {
      const g = Math.max(0, Math.floor(goal));
      // A good day leans low (most days have none): u squared.
      return miss ? g + 1 + (u > 0.85 ? 1 : 0) : Math.floor(u * u * (g + 1));
    }
    const places = unit === 'fraction' ? 4 : 1;
    const step = 1 / 10 ** places;
    if (goal <= 0) return miss ? round(step * (2 + Math.floor(u * 6)), places) : 0;
    if (miss) return Math.max(round(goal * (1.06 + 0.3 * u), places), round(goal + step, places));
    return Math.min(round(goal * (0.62 + 0.34 * u), places), goal);
  }
  if (goal <= 0) return miss ? null : 0;
  if (whole) {
    if (miss) return Math.max(0, Math.min(Math.ceil(goal) - 1, Math.round(goal * (lo + (hi - lo) * u))));
    return Math.max(Math.ceil(goal), Math.round(goal * (onLo + (onHi - onLo) * u)));
  }
  const places = unit === 'fraction' ? 4 : 1;
  const step = 1 / 10 ** places;
  if (miss) return Math.max(0, Math.min(round(goal - step, places), round(goal * (lo + (hi - lo) * u), places)));
  const top = unit === 'fraction' ? Math.max(goal, 1) : Infinity;
  return Math.min(top, Math.max(goal, round(goal * (onLo + (Math.min(onHi, 1.043) - onLo) * u), places)));
}

/* ---------- When it was "entered" ---------- */

const FMT = new Map();
function partsIn(timeZone, ms) {
  if (!FMT.has(timeZone)) {
    FMT.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }));
  }
  return Object.fromEntries(FMT.get(timeZone).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
}

/** The instant (ms) of a wall-clock time on a date in a time zone. An unknown zone reads as UTC. */
export function zonedMs(iso, hour, minute, timeZone) {
  const [y, m, d] = iso.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, minute);
  try {
    const p = partsIn(timeZone, guess);
    const shown = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute));
    return guess - (shown - guess);
  } catch {
    return guess;
  }
}

/* ---------- A month of entries ---------- */

const pad = (n) => String(n).padStart(2, '0');
const entryKey = (fnId, day) => `${fnId}|${day}`;

/**
 * The entries a sample board shows for one month, besides what was saved.
 *   month     a built month from store.js (functions with their daily goals, productionDays, firstDay)
 *   saved     the month's saved entries: a function and day that has one is left alone
 *   today     'YYYY-MM-DD' in the board's time zone; nothing is made after it
 * -> { [functionId|day]: entry }  in the shape store.js saveEntry keeps
 */
export function sampleEntries({ boardId, month, saved = {}, today, now = new Date(), timeZone }) {
  const out = {};
  const fns = [...(month.functions ?? []), ...(month.hiddenFunctions ?? [])];
  if (!fns.length || !today) return out;
  const seed = String(boardId ?? '');
  const firstDay = month.firstDay ?? `${month.month}-01`;
  const profileOf = (fn) => PROFILE[fn.id] ?? ANY;
  // The functions that take turns missing: the named ones on this board, else its first three.
  let turn = fns.filter((fn) => PROFILE[fn.id]?.pick);
  if (!turn.length) turn = fns.filter((fn) => !PROFILE[fn.id]).slice(0, 3);
  // The last production day before today: its problems read "In progress".
  const prod = (d) => month.productionDays?.[d] === true;
  const todayDay = today.startsWith(`${month.month}-`) ? Number(today.slice(8, 10)) : null;
  let dayBefore = null;
  if (todayDay) for (let d = todayDay - 1; d >= 1 && dayBefore === null; d -= 1) if (prod(d)) dayBefore = d;

  const months = new Map(fns.map((fn) => [fn.id, runningMonth(fn.rollup === 'average' ? 'average' : 'total', fn.kpiDaily?.better)]));

  for (let day = 1; day <= month.daysInMonth; day += 1) {
    const iso = `${month.month}-${pad(day)}`;
    if (iso > today) break;
    const isToday = iso === today;
    const goalOf = (row) => {
      if (Number.isInteger(row.startDay) && day < row.startDay) return null;
      return row.daily?.plant?.find((r) => r.day === day)?.goal ?? null;
    };
    const making = iso >= firstDay && prod(day);
    const turnToday = making ? turn.filter((fn) => isNum(goalOf(fn))) : [];
    const picked = turnToday.length ? pickFrom(turnToday, fixed01(seed, 'turn', iso)) : null;

    fns.forEach((fn, index) => {
      const key = entryKey(fn.id, day);
      const running = months.get(fn.id);
      const goal = goalOf(fn);
      // A saved day counts toward the month as it stands; nothing is made over it.
      if (saved[key]) { running.add(saved[key].values?.plant, goal); return; }
      const profile = profileOf(fn);
      if (!making || (isToday && profile.late)) return;
      const missWanted = fn === picked || (!profile.pick && fixed01(seed, fn.id, iso, 'miss') < (profile.miss ?? ANY.miss));
      let value = sampleValue(fn.kpiDaily ?? {}, goal, missWanted, fixed01(seed, fn.id, iso, 'value'), profile);
      let missed = missWanted;
      if (value === null && isNum(goal)) { value = sampleValue(fn.kpiDaily ?? {}, goal, false, 0.5, profile); missed = false; }
      running.add(value, goal);

      const extra = {};
      const extraNotes = {};
      for (const k of fn.extraKpis ?? []) {
        const g = goalOf(k);
        const kMiss = fixed01(seed, k.id, iso, 'miss') < 0.15;
        let v = sampleValue(k.kpiDaily ?? {}, g, kMiss, fixed01(seed, k.id, iso, 'value'));
        let off = kMiss;
        if (v === null && isNum(g)) { v = sampleValue(k.kpiDaily ?? {}, g, false, 0.5); off = false; }
        if (v === null) continue;
        extra[k.kpiId] = v;
        if (off) {
          const [issue, action] = pickFrom(ANY_NOTES, 0);
          extraNotes[k.kpiId] = { issue, action, status: isToday ? 'open' : day === dayBefore ? 'in-progress' : 'closed' };
        }
      }
      if (value === null && !Object.keys(extra).length) return;

      // A miss says what happened and what's next. A good day in a month that's still behind says that.
      let issue = null; let action = null; let status = null;
      if (missed) {
        [issue, action] = pickFrom(NOTES[fn.id] ?? ANY_NOTES, fixed01(seed, fn.id, iso, 'note'));
        status = isToday ? 'open' : day === dayBefore ? 'in-progress' : 'closed';
        // Today, the miss whose turn it is still waits for its action: the board asks for one.
        if (isToday && fn === picked) action = null;
      } else if (value !== null && running.off()) {
        [issue, action] = MONTH_NOTES[fn.id] ?? ANY_MONTH_NOTE;
        status = 'in-progress';
      }
      // Entered first thing, a few minutes apart; today never reads as entered in the future.
      const at = Math.min(zonedMs(iso, 6, 30 + index * 3, timeZone), isToday ? now.getTime() : Infinity);
      const entry = {
        functionId: fn.id,
        day,
        values: value === null ? {} : { plant: value },
        issue,
        action,
        issueStatus: status,
        enteredBy: typeof fn.owner === 'string' ? fn.owner : null,
        enteredAt: new Date(at).toISOString(),
        sample: true,
      };
      if (Object.keys(extra).length) entry.extra = extra;
      if (Object.keys(extraNotes).length) entry.extraNotes = extraNotes;
      out[key] = entry;
    });
  }
  return out;
}
