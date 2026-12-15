// App shell: routing, history, and the wiring between screens.
// URL = ?date=YYYY-MM-DD (production day) + hash for the open view:
//   (none) board · #safety detail · #enter[/fn] enter numbers · #meeting[/n] meeting

import * as store from './store.js?v=20261215-140707';
import * as cloud from './cloud.js?v=20261215-140707';
import { getIdentity } from './identity.js?v=20261215-140707';
import { initUnlock } from './unlock.js?v=20261215-140707';
import { initHistory } from './history.js?v=20261215-140707';
import { initFeedback } from './feedback.js?v=20261215-140707';
import { renderSetupCheck } from './setupcheck.js?v=20261215-140707';
import { renderBoard, revealRow, setUndoable, getOffOnly, setOffOnly, shownFunctions, offOnlyLabel } from './board.js?v=20261215-140707';
import { initDetail, openDetail, closeDetail, isDetailOpen, refreshDetail } from './detail.js?v=20261215-140707';
import { initEnter, openEnter, closeEnter, isEnterOpen, isDirty, showLeave } from './enter.js?v=20261215-140707';
import { initMeeting, openMeeting, closeMeeting, isMeetingOpen, requestFullscreen, refreshMeeting, leaveFullscreen } from './meeting.js?v=20261215-140707';
import { initToast, toast, dismissAll } from './toast.js?v=20261215-140707';
import { formatDayMedium, formatMonthShort, formatMonthName, termName, useBoardToday } from './format.js?v=20261215-140707';
import { monthKey, clampIso, addDays, isoTime, monthDate, shiftMonth } from './calendar.js?v=20261215-140707';
import { renderHome, revealHomeRow, AREA_OPTIONS, fitSide } from './home.js?v=20261215-140707';
import { renderNav, wireShell, setNavState, toggleMenu, showPopoverFrom, renderScope, PAGES, pageHref } from './shell.js?v=20261215-140707';
import { initOrg, renderOrg, openPerson, closePerson, isPersonOpen, refreshPerson } from './org.js?v=20261215-140707';
import { initWor, renderWor, openWorSheet, closeWorSheet, isWorSheetOpen, refreshWorSheet, worDay, attachMeetingSession, syncWorTab, sayWorNote, weekOfDay, worWeeks, weekNear } from './wor.js?v=20261215-140707';
import { downloadCsv, printDay, boardCsv, saveCsv } from './export.js?v=20261215-140707';
import { esc, statusMarkup } from './ui.js?v=20261215-140707';
import { initCustomize, openCustomize, closeCustomize, isCustomizeOpen } from './customize.js?v=20261215-140707';
import { startTour, endTour, isTourOpen, tourSeen, ARRIVAL_KEY } from './tour.js?v=20261215-140707';
import { ON, OFF, NOT_ENTERED, NO_GOAL, NO_PRODUCTION, NOT_TRACKED } from './status.js?v=20261215-140707';
import { initActions, openActions, addAction, listActions, refreshActions } from './actions.js?v=20261215-140707';
import { initRecorder, openMinutes } from './recorder.js?v=20261215-140707';
import { initSetup, openSetup } from './setup.js?v=20261215-140707';
import { initWorth } from './worth.js?v=20261215-140707';
import { initSummary, refreshSummary, openClosing } from './summary.js?v=20261215-140707';
import { initStory, refreshStory } from './story.js?v=20261215-140707';
import { isDemo } from './demo.js?v=20261215-140707';

// We decide where the page scrolls after views close (the saved row).
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

/* ---------- A double click is one click ---------- */

/**
 * Most buttons here open, close or remove something, so a double click's second click lands on
 * whatever the first one put under the pointer: a sheet's dimmed area (it closes again), the
 * meeting's Exit, the next row's Delete. The second click of a double click (the browser's own
 * count, or a click on the same spot within 350ms) is dropped on buttons, links,
 * summaries and a dialog's dimmed area. Text boxes aren't touched, so a double click still selects
 * a word. Stepping controls are left alone: the day arrows (‹ ›), the meeting's Previous and Next and the
 * Weekly review's week arrows; clicking them quickly steps several (meeting.js keeps End meeting safe).
 * A click on a sheet's dimmed area in the first 400ms after it opened is dropped too.
 */
// Rows and cells that open something on a click count too: the home's grid rows, a board row's
// charts and its owner cell (the second click would land on whatever the first one drew there).
const ACTIVATORS = 'button, a, summary, [role="button"], input[type="submit"], input[type="button"], [data-home-row], .kpirow .mini, .v2cell--owner';
// Stepping controls: each press is a step (the day, the meeting's slides, the Weekly review's weeks).
const REPEAT_OK = '[data-prev], [data-next], [data-home-prev], [data-home-next], [data-org-prev], [data-org-next], [data-prev-slide], [data-next-slide], [data-wk-step]';
// The second click of a double click comes 100 to 250ms after the first; a person reading a card
// and pressing its Next again takes longer, so a same-spot click counts as a double click within 350ms.
const DOUBLE_MS = 350;
const DOUBLE_PX = 16;
const BACKDROP_GRACE_MS = 400;
/** When each modal dialog was last opened (keepBoardPlace's showModal records it). */
const dialogOpenedAt = new WeakMap();
let lastPointerClick = { t: -Infinity, x: 0, y: 0 };
document.addEventListener('click', (e) => {
  if (!e.isTrusted || e.detail === 0) return; // keyboard and script clicks
  const now = performance.now();
  const sameSpot = now - lastPointerClick.t < DOUBLE_MS
    && Math.hypot(e.clientX - lastPointerClick.x, e.clientY - lastPointerClick.y) <= DOUBLE_PX;
  lastPointerClick = { t: now, x: e.clientX, y: e.clientY };
  const t = e.target;
  const backdrop = t instanceof HTMLDialogElement && t.open;
  const tooSoon = backdrop && now - (dialogOpenedAt.get(t) ?? -Infinity) < BACKDROP_GRACE_MS;
  const second = e.detail > 1 || sameSpot;
  const control = !backdrop && t instanceof Element && t.closest(ACTIVATORS) && !t.closest(REPEAT_OK);
  if (tooSoon || (second && (backdrop || control))) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}, true);

/**
 * The second press of that double click mustn't move focus either. The first click opened something
 * (the Action register with focus in its Action box, a tour card); the second press lands on whatever
 * is under the pointer now (the sheet, the tour's dimmed page) and would pull focus there, so typing
 * went nowhere and Esc and the arrows did nothing. A second press (the browser's count, or the same
 * spot within 350ms) after a press on a button, link, summary or a dialog's dimmed area keeps focus
 * where the first click put it, also when it lands in a text box: Board setup's "Add a function" puts
 * focus in the new name box and scrolls it to the middle, so the second press would land in another
 * box and the typing would go there. A double click inside a text box still selects a word (its first
 * press wasn't on a control), and so does one on plain text. The day arrows (‹ ›) are left alone.
 */
// control: this press started on a control; after: the press before it did (read by mousedown).
let lastPress = { t: -Infinity, x: 0, y: 0, control: false, after: false };
/** Did this press start on something a click acts on? */
const pressedControl = (t) => (t instanceof HTMLDialogElement && t.open)
  || (t instanceof Element && Boolean(t.closest(ACTIVATORS)) && !t.closest(REPEAT_OK));
document.addEventListener('pointerdown', (e) => {
  if (!e.isTrusted || e.button !== 0) return;
  const now = performance.now();
  const sameSpot = now - lastPress.t < DOUBLE_MS
    && Math.hypot(e.clientX - lastPress.x, e.clientY - lastPress.y) <= DOUBLE_PX;
  const after = lastPress.control;
  lastPress = { t: now, x: e.clientX, y: e.clientY, control: pressedControl(e.target), after };
  // A prevented pointerdown sends no mousedown, so focus stays put (and no text selection starts).
  // `after`: the first press was on a control, so this can't be a double click selecting a word,
  // even when it lands in a text box. Without it (the first press was in the box), nothing is stopped.
  if ((e.detail > 1 || sameSpot) && after) e.preventDefault();
}, true);
document.addEventListener('mousedown', (e) => {
  // The browser's own count, for a press whose pointerdown let it through (a slower double click).
  // Text boxes included: a press after a press on a control isn't a word select.
  if (!e.isTrusted || e.button !== 0 || e.detail < 2 || !lastPress.after) return;
  e.preventDefault();
}, true);

let month;
let day;
let view = 'home'; // the page: 'home' (dashboard), 'dor' (DOR board), 'wor' (Weekly review), 'org' (Organization)
let area = 'all';
let enterHash = 'enter';
const narrow = () => matchMedia('(max-width: 599px)').matches;
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- URL ---------- */

function parseRoute() {
  const params = new URLSearchParams(location.search);
  let raw = params.get('date');
  let outside = false;
  if (store.boardToday()) {
    // A pilot board: any day from its first day through today, in whichever month it falls.
    // No date means today; a date outside the board is shown as the nearest day it has.
    const { min, max } = store.dateBounds(month);
    const t = isoTime(raw);
    const real = !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === raw;
    const iso = real ? clampIso(raw, min, max) : max;
    outside = raw !== null && iso !== raw;
    // A form with unsaved numbers keeps its month: applyRoute's Leave check runs on it first.
    let at = iso;
    if (!(isEnterOpen() && isDirty())) {
      showMonthOf(at);
      // A month whose days so far hold no production week (Sunday the 1st): its Weekly review
      // shows the month before, where the week holding today begins.
      if (params.get('view') === 'wor' && !worWeeks(month).length && month.month > monthKey(min)) {
        at = addDays(monthDate(month.month, 1), -1);
        showMonthOf(at);
      }
    }
    raw = raw === null && at === iso ? null : at;
  }
  const parsed = store.dayFromIso(month, raw);
  const d = parsed ?? store.boardDay(month);
  const badDate = outside || (raw !== null && parsed === null);
  const page = PAGES.includes(params.get('view')) ? params.get('view') : 'home';
  const a = params.get('area');
  const pickedArea = AREA_OPTIONS.some((o) => o.id === a) ? a : 'all';
  // The Weekly review looks from a day inside its week (?week=), so the scope line, the sidebar's
  // links and "open this day on the DOR board" agree with the week on screen.
  let wd = { day: d, badWeek: false };
  if (page === 'wor') wd = worDay(month, params.get('week'), d);
  const weekFix = page === 'wor' && (wd.day !== d || wd.badWeek || Boolean(wd.snappedFrom));
  const base = { day: wd.day, badDate, page, area: pickedArea, weekFix, badWeek: wd.badWeek, snappedFrom: wd.snappedFrom ?? null, snappedWeek: wd.weekKey ?? null };
  // A hash that isn't valid percent-encoding ("#people%") is read as typed, so the board still draws.
  let hash = location.hash.slice(1);
  try { hash = decodeURIComponent(hash); } catch { /* malformed: keep the raw hash */ }
  const [v, arg, extra] = hash.split('/');
  if (v === 'enter') {
    return {
      ...base,
      view: 'enter',
      fnId: store.functionById(month, arg) ? arg : null,
      mode: arg === 'switch' ? 'switch' : 'enter',
      focus: ['status', 'issue', 'numbers'].includes(extra) || String(extra ?? '').startsWith('kpi:') ? extra : null,
    };
  }
  if (v === 'meeting') return { ...base, view: 'meeting', mode: 'dor', slide: Math.max(0, Math.min(month.functions.length, Number(arg) || 0)) };
  // The weekly meeting (the Weekly review's agenda): #wmeeting/<n> on the Weekly review page.
  if (v === 'wmeeting' && page === 'wor') return { ...base, view: 'meeting', mode: 'wor', slide: Math.max(0, Number(arg) || 0) };
  if (v === 'customize' && page === 'dor') return { ...base, view: 'customize' };
  // A person's sheet on the Organization page: #person/<id>.
  if (v === 'person' && page === 'org' && arg) return { ...base, view: 'person', personId: arg };
  // The Weekly review's sheet: a weekly value's calculation (#calc/<key>) or a review record (#record/<id>).
  if ((v === 'calc' || v === 'record') && page === 'wor' && arg) return { ...base, view: 'wor-sheet', sheetKind: v, sheetId: arg };
  // Finish review (the week on screen).
  if (v === 'finish' && page === 'wor') return { ...base, view: 'wor-sheet', sheetKind: 'finish', sheetId: 'week' };
  // Add action for one KPI and the week on screen (#add/<fnId>[/<kpiId>]).
  if (v === 'add' && page === 'wor' && arg) return { ...base, view: 'wor-sheet', sheetKind: 'add', sheetId: `${arg}|${extra ?? ''}` };
  if (store.kpiRowById(month, v)) return { ...base, view: 'detail', fnId: v };
  return { ...base, view: 'board' };
}

/**
 * A pilot board shows one month at a time: a day in another month (or a new today) builds that
 * month (store.useMonth). Returns true when the month changed.
 */
function showMonthOf(iso) {
  if (!store.boardToday()) return false;
  const today = store.boardToday();
  const want = monthKey(iso);
  const stale = want === monthKey(today) && month.boardDate !== today;
  if (want === month.month && !stale) return false;
  month = store.useMonth(want);
  return true;
}

function urlFor(d, hash = '') {
  const params = new URLSearchParams(location.search);
  params.set('date', store.isoForDay(month, d));
  if (cloud.BOARD) params.set('b', cloud.BOARD);
  return `${location.pathname}?${params}${hash ? `#${hash}` : ''}`;
}

const depth = () => history.state?.depth ?? 0;

function navigate(hash, { replace = false, toDay = day } = {}) {
  const url = urlFor(toDay, hash);
  if (replace) history.replaceState({ depth: depth() }, '', url);
  else history.pushState({ depth: depth() + 1 }, '', url);
  applyRoute();
}

/**
 * One step back, once: a second close before the first has landed (Save then Cancel, a double
 * click, two quick Esc) would step back twice and leave the app.
 */
let backPending = false;
let backTimer = 0;
function goBack() {
  if (backPending) return;
  backPending = true;
  // If the step back never lands (no page to go back to), closing works again after a second.
  clearTimeout(backTimer);
  backTimer = setTimeout(() => { backPending = false; }, 1000);
  history.back();
}

/** Close the open view: step back if we pushed it, otherwise replace. */
function closeView() {
  if (backPending || afterPop) return; // already on its way back
  if (depth() > 0) goBack();
  else navigate('', { replace: true });
}

let afterPop = null;
/** Back to the plain board on a given day, then run `after` once it has settled. */
function returnToBoard(toDay, after) {
  const n = depth();
  const finish = () => {
    history.replaceState({ depth: 0 }, '', urlFor(toDay));
    applyRoute();
    requestAnimationFrame(() => after?.());
  };
  if (n > 0) { afterPop = finish; history.go(-n); } else finish();
}

/* ---------- Route -> screens ---------- */

function showDateNote(text) {
  document.querySelectorAll('[data-date-note]').forEach((note) => {
    delete note.dataset.edge; // a month-edge note (sayDayEdge) gives way
    note.textContent = text ?? '';
    note.hidden = !text;
  });
}

/** Render whichever page is showing: the dashboard or the DOR board. */
/**
 * The tighter board (data-tv-dense) on a 1920-wide screen, so every function fits without
 * scrolling. A window shorter than 1000px always gets it. On a 1080p TV it's measured: the
 * board is drawn at the TV size, and drawn again dense only when its strip (and the 8px under it)
 * would end past the bottom of the screen (actions added, a weekend, a KPI from Board setup). A
 * resize measures again from the TV size; rows that change size on their own (fonts arriving) can
 * only tighten it. After that decision the space left under the board goes back to the rows
 * (fillTv), so the board fills the TV instead of leaving an empty band. The source line under the
 * board is hidden on a TV (Start the demo over is in its Menu), so the page never scrolls.
 */
const TV = matchMedia('(min-width: 1800px) and (max-height: 1200px)');
const TV_SHORT = matchMedia('(min-width: 1800px) and (max-height: 1000px)');
/** The DOR board on a TV-sized window. */
const onTvBoard = () => TV.matches && view === 'dor' && document.documentElement.dataset.layout === 'v2';
/** The one place the dense fit is measured (a short window is always dense). */
const fitByMeasure = () => onTvBoard() && !TV_SHORT.matches;
/**
 * Where the board page ends. On a TV the source line under the board is hidden (css/board-v2.css),
 * so this is the navy strip plus the page's 8px under it: past the window's bottom, the page scrolls.
 */
function boardPageBottom() {
  const page = document.getElementById('board');
  return page ? page.getBoundingClientRect().bottom + window.scrollY : 0;
}
/** Does the board (its strip and the 8px under it) end past the bottom of the window? */
function boardSpills() {
  return Boolean(document.querySelector('.board2-foot')) && boardPageBottom() > window.innerHeight;
}
/** Back to the rows' own heights (before any measuring). */
function clearFill() {
  document.querySelector('.board2')?.style.removeProperty('--tv-fill');
  document.querySelectorAll('[data-rows2] .kpirow--fill').forEach((r) => {
    r.classList.remove('kpirow--fill');
    r.style.removeProperty('--row-h');
  });
}
/**
 * After the dense decision: the space left under the board (the page keeps 8px under its strip) is
 * shared out over the KPI rows, each over its own measured height (css/board-v2.css), so the strip
 * ends 8px above the screen's edge and the page is exactly the screen's height. Half a pixel is kept
 * back so rounding never makes the page a pixel taller than the screen. It changes no decision, so
 * it can't loop.
 */
function fillTv() {
  clearFill();
  if (!onTvBoard()) return;
  const board = document.querySelector('.board2');
  const rows = [...document.querySelectorAll('[data-rows2] .kpirow')];
  if (!board || !document.querySelector('.board2-foot') || !rows.length) return;
  const slack = window.innerHeight - boardPageBottom() - 0.5;
  if (slack > 0) {
    const heights = rows.map((r) => r.getBoundingClientRect().height); // all reads, then all writes
    rows.forEach((r, i) => {
      r.style.setProperty('--row-h', `${heights[i]}px`);
      r.classList.add('kpirow--fill');
    });
    board.style.setProperty('--tv-fill', `${Math.max(0, slack / rows.length)}px`);
  }
}
/** Before a render: dense only where it's always wanted (a short window), and no fill yet. */
function syncDensity() {
  document.documentElement.toggleAttribute('data-tv-dense', TV_SHORT.matches);
  clearFill();
}
let fittedSize = '';
/** After a render: a TV board that spills is drawn once more, dense; then the slack goes back to the rows. */
function fitDensity() {
  fittedSize = `${window.innerWidth}x${window.innerHeight}`;
  watchRows();
  clearFill();
  if (fitByMeasure() && !document.documentElement.hasAttribute('data-tv-dense') && boardSpills()) {
    document.documentElement.setAttribute('data-tv-dense', '');
    renderBoard(month, day, area);
  }
  fillTv();
}
/** The whole fit again, from the TV size (a resize, the fonts arriving). */
function refitDensity() {
  if (!month || !onTvBoard()) return;
  syncDensity();
  renderBoard(month, day, area);
  fitDensity();
}
let rowsWatch = null;
let rowsTimer = 0;
/**
 * Rows that change size without a render (fonts, a photo loading): tighten if the footer now
 * spills, then share out the slack again. It never loosens, and the fill it writes measures the
 * same the next time, so its own changes can't start a loop.
 */
function watchRows() {
  const rows = document.querySelector('[data-rows2]');
  if (rowsWatch || !rows || typeof ResizeObserver === 'undefined') return;
  rowsWatch = new ResizeObserver(() => {
    clearTimeout(rowsTimer);
    rowsTimer = setTimeout(() => {
      if (!month || !onTvBoard()) return;
      clearFill();
      if (fitByMeasure() && !document.documentElement.hasAttribute('data-tv-dense') && boardSpills()) {
        document.documentElement.setAttribute('data-tv-dense', '');
        renderBoard(month, day, area);
      }
      fillTv();
    }, 150);
  });
  rowsWatch.observe(rows);
}
let fitResizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(fitResizeTimer);
  fitResizeTimer = setTimeout(() => {
    // Crossing into or out of the TV sizes re-renders through the media listeners below.
    if (`${window.innerWidth}x${window.innerHeight}` !== fittedSize) refitDensity();
  }, 150);
});
// Fonts that arrive after the first render change every line: measure again from the TV size.
document.fonts?.addEventListener?.('loadingdone', () => {
  clearTimeout(fitResizeTimer);
  fitResizeTimer = setTimeout(refitDensity, 150);
});

/**
 * Each page's name in the tab (the same words as its header) and its skip link's words. One naming scheme:
 * the header and the tab say "Daily Operating Review (DOR)", the sidebar says it short, "Daily review (DOR)".
 */
const PAGE_NAME = { home: 'Home', dor: 'Daily Operating Review (DOR)', wor: 'Weekly Operating Review (WOR)', org: 'Organization' };
// Short page names for feedback notes and error reports (PILOT-SPEC.md Part 4).
const PAGE_SHORT = { home: 'Home', dor: 'Daily review', wor: 'Weekly review', org: 'Organization' };

/** "Add days off" lands here (?view=org#days-off): the Days off box, then the hash goes. */
function focusDaysOff() {
  history.replaceState(history.state, '', `${location.pathname}${location.search}`);
  requestAnimationFrame(() => {
    const box = document.getElementById('org-daysOff-new');
    if (!box) return;
    box.scrollIntoView({ block: 'center' });
    box.focus({ preventScroll: true });
  });
}
const SKIP = { home: ['#home', 'Skip to Home'], dor: ['#board', 'Skip to the board'], wor: ['#wor', 'Skip to the weekly review'], org: ['#org', 'Skip to the organization'] };

function renderView() {
  document.documentElement.dataset.view = view;
  syncDensity();
  // The tab and bookmarks: the page's header name, the plant, the brand ("Weekly Operating Review (WOR), <plant> · LinkedXL OS").
  const plant = month.pilot ? String(month.plant ?? '') : String(month.plant ?? '').replace(/\s+plant$/i, '');
  if (month.pilot) document.querySelectorAll('[data-plant-name]').forEach((n) => { n.textContent = plant; n.title = plant; });
  document.title = `${PAGE_NAME[view] ?? PAGE_NAME.home}, ${plant} · LinkedXL OS`;
  const skip = document.querySelector('[data-skip]');
  if (skip) { [skip.href, skip.textContent] = [SKIP[view][0], SKIP[view][1]]; }
  setNavState({ area, view }); // every link built below keeps the day and area
  if (view === 'home') renderHome(month, day, area);
  else if (view === 'dor') renderBoard(month, day, area);
  else if (view === 'org') renderOrg(month, day);
  else renderWor(month, day);
  renderScope(month, day, { area, offOnly: getOffOnly() });
  if (month.pilot) renderSetupCheck(month, day);
  if (month.pilot && view === 'org' && location.hash === '#days-off') focusDaysOff();
  document.querySelectorAll('[data-off-only-menu]').forEach((b) => {
    b.setAttribute('aria-checked', String(getOffOnly()));
    b.textContent = offOnlyLabel(month, day);
  });
  renderNav(month, day, view);
  fitSide(); // the sidebar, on every page, drops its extras before it would scroll
  fitDensity();
  syncDayButtons();
  refreshStory(); // the 5-minute demo's words are read from the board as it stands
}

/**
 * ‹ › at the month's first and last day: they look off and do nothing, but stay
 * focusable (aria-disabled, like Meeting's Previous), so focus never jumps to the
 * other arrow, where a second Enter would go back a day. The board draws them
 * disabled; this turns that into aria-disabled after every draw, including the
 * redraws that happen on their own (a resize, fonts arriving).
 */
const DAY_BUTTONS = [['[data-prev]', -1], ['[data-home-prev]', -1], ['[data-org-prev]', -1], ['[data-next]', 1], ['[data-home-next]', 1], ['[data-org-next]', 1]];
/** Why an arrow does nothing: "Feb 28 is the last day of February's data." (read with the button). */
function dayEdgeNote(dir) {
  const id = dir < 0 ? 'day-edge-first' : 'day-edge-last';
  let note = document.getElementById(id);
  if (!note) {
    note = document.createElement('span');
    note.id = id;
    note.hidden = true;
    document.body.append(note);
  }
  if (store.boardToday()) {
    const { min, max } = store.dateBounds(month);
    const iso = dir < 0 ? min : max;
    const words = formatDayMedium({ month: iso.slice(0, 7) }, Number(iso.slice(8, 10)));
    note.textContent = dir < 0 ? `${words} is the board's first day.` : `${words} is today. Later days can't be picked.`;
    return note;
  }
  const edge = dir < 0 ? 1 : month.daysInMonth;
  note.textContent = `${formatMonthShort(month)} ${edge} is the ${dir < 0 ? 'first' : 'last'} day of ${formatMonthName(month)}'s data.`;
  return note;
}
/**
 * A press on a dimmed arrow at the month's edge isn't silent: the date note under the summary says
 * "Feb 28 is the last day of February's data." for a few seconds, and a screen reader hears it
 * (the note is a polite status; it's shown empty first and filled a moment later, so it's read
 * every time, also when pressed again).
 */
let edgeTimer = 0;
let edgeFill = 0;
function sayDayEdge(dir) {
  const words = dayEdgeNote(dir).textContent;
  // The TV board is exactly the screen's height: a note line would push its footer off the screen,
  // so there the words come as a message (toasts never move the TV board), unless an Undo is showing.
  if (onTvBoard() && !document.querySelector('[data-toasts] .toast .toast-action')) {
    toast(words, { duration: 6000 });
    return;
  }
  const notes = [...document.querySelectorAll('[data-date-note]')].filter((n) => n.closest(view === 'home' ? '.home-app' : '.app'));
  clearTimeout(edgeTimer);
  clearTimeout(edgeFill);
  notes.forEach((note) => { note.textContent = ''; note.hidden = false; note.dataset.edge = ''; });
  edgeFill = setTimeout(() => notes.forEach((note) => { if ('edge' in note.dataset) note.textContent = words; }), 60);
  edgeTimer = setTimeout(() => notes.forEach((note) => {
    if (!('edge' in note.dataset)) return; // another note has taken its place
    delete note.dataset.edge;
    note.textContent = '';
    note.hidden = true;
  }), 6000);
}

function syncDayButtons() {
  if (!month) return;
  for (const [sel, dir] of DAY_BUTTONS) {
    const btn = document.querySelector(sel);
    if (!btn) continue;
    const { min, max } = store.dateBounds(month);
    const off = dir < 0 ? store.isoForDay(month, day) <= min : store.isoForDay(month, day) >= max;
    if (btn.disabled) btn.disabled = false;
    if (off) {
      btn.setAttribute('aria-disabled', 'true');
      const note = dayEdgeNote(dir);
      btn.setAttribute('aria-describedby', note.id);
      btn.title = note.textContent;
    } else {
      btn.removeAttribute('aria-disabled');
      btn.removeAttribute('aria-describedby');
      btn.removeAttribute('title');
    }
  }
}
if ('MutationObserver' in window) {
  const dayButtonsWatch = new MutationObserver(syncDayButtons);
  queueMicrotask(() => DAY_BUTTONS.forEach(([sel]) => {
    const btn = document.querySelector(sel);
    if (btn) dayButtonsWatch.observe(btn, { attributes: true, attributeFilter: ['disabled'] });
  }));
}

[TV, TV_SHORT].forEach((m) => m.addEventListener('change', () => { if (view === 'dor') renderView(); }));
// The sidebar became the icon rail or full again: the page's column changed width, so its charts redraw.
window.addEventListener('dor:side', () => { if (month) renderView(); });

/**
 * Bring a department into view after a save, an undo or the meeting. The DOR board fitted to
 * a TV already shows every row: a row in full view stays put (the header and logo with it).
 */
function revealFunction(fnId, opts = {}) {
  if (view === 'home') { revealHomeRow(fnId, { target: opts.notesChanged ? 'issue' : 'matrix' }); return; }
  if (view !== 'dor') return; // the Organization and the Weekly review have no function rows
  const y = window.scrollY;
  const r = onTvBoard() ? document.getElementById(`fn-${fnId}`)?.getBoundingClientRect() : null;
  const inView = Boolean(r) && r.top >= 0 && r.bottom <= window.innerHeight;
  revealRow(fnId, opts);
  if (inView && window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' });
}

/**
 * The row a save's toast reports on, which the toast keeps clear of: on the DOR
 * board the function's whole group (every KPI row, so a KPI added in Board setup
 * isn't under the toast); when the group is taller than the room above the toast
 * (a phone), the KPI row that was saved. The department's row on the dashboard.
 */
function savedRow(fnId, { notesChanged = false, kpiRowId = null } = {}) {
  if (view !== 'home' && view !== 'dor') return null;
  if (view === 'home') {
    return document.querySelector(notesChanged
      ? `.home-app tr.iss-row.is-first[data-fn="${CSS.escape(fnId)}"]`
      : `.home-app tr[data-home-row="${CSS.escape(fnId)}"]`);
  }
  const group = document.getElementById(`fn-${fnId}`);
  if (!group) return null;
  const toastEl = document.querySelector('[data-toasts] .toast');
  const room = (toastEl ? toastEl.getBoundingClientRect().top : window.innerHeight) - 12;
  if (group.getBoundingClientRect().height <= room) return group;
  const rowSel = kpiRowId ? `.kpirow[data-kpi="${CSS.escape(kpiRowId)}"]` : '.kpirow';
  return group.querySelector(rowSel) ?? group.querySelector('.kpirow') ?? group;
}

/** The hash Enter numbers was opened with: "enter", "enter/switch", "enter/people", "enter/people/status". */
const enterHashFor = (r) => (r.mode === 'switch' ? 'enter/switch' : r.fnId ? `enter/${r.fnId}${r.focus ? `/${r.focus}` : ''}` : 'enter');
/** Which form a hash asks for (the function, or the person picker), whatever box it lands on. */
const formOf = (hash) => hash.split('/').slice(0, 2).join('/');

function applyRoute() {
  const r = parseRoute();

  if (isEnterOpen() && r.view !== 'enter' && isDirty()) {
    // Back button with unsaved numbers: stay on the form, and say why.
    history.pushState({ depth: depth() + 1 }, '', urlFor(day, enterHash));
    showLeave();
    return;
  }

  if (isEnterOpen() && r.view === 'enter' && formOf(enterHashFor(r)) !== formOf(enterHash) && isDirty()) {
    // The URL asks for another function's form while this one has unsaved numbers: the URL
    // goes back to this form, and the form asks. Leave without saving goes on to the other one.
    const to = urlFor(r.day, location.hash.slice(1));
    history.replaceState(history.state, '', urlFor(day, enterHash));
    showLeave('goto', () => { history.replaceState(history.state, '', to); applyRoute(); });
    return;
  }

  if (r.badDate) {
    // A date outside this month's data: say so quietly and fix the URL.
    showDateNote(cloud.BOARD
      ? `That date isn't on this board. Showing ${formatDayMedium(month, r.day)}.`
      : `That date isn't in this month's data. Showing ${formatDayMedium(month, r.day)}.`);
    history.replaceState(history.state, '', urlFor(r.day, location.hash.slice(1)));
  }
  let weekNote = null;
  if (r.weekFix) {
    // The Weekly review's date follows its week; a week that isn't in this month's data is dropped.
    const params = new URLSearchParams(location.search);
    if (r.badWeek) {
      params.delete('week');
      // Named by its Monday, as the week picker names it ("the week of Feb 23"), never by the day it shows.
      const wk = weekOfDay(month, r.day);
      weekNote = `That week isn't in this month's data. Showing the week of ${wk ? new Date(`${wk.start}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : formatDayMedium(month, r.day)}.`;
    } else if (r.snappedFrom) {
      // A day in the middle of a week: that week, from its Monday, and the note names both.
      params.set('week', r.snappedWeek);
      const held = store.dayFromIso(month, r.snappedFrom);
      const monday = store.dayFromIso(month, r.snappedWeek);
      const short = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      weekNote = `Showing the week of ${monday !== null ? formatDayMedium(month, monday).replace(/^\w+, /, '') : short(r.snappedWeek)}, which holds ${held !== null ? formatDayMedium(month, held) : short(r.snappedFrom)}.`;
    }
    params.set('date', store.isoForDay(month, r.day));
    history.replaceState(history.state, '', `${location.pathname}?${params}${location.hash}`);
  }

  // Anything opening on top of the board (Detail, Enter, Meeting, Customize: by a
  // link, the URL or Forward) ends the tour without counting it as seen.
  if (isTourOpen() && r.view !== 'board') endTour('interrupted');

  if (r.day !== day || r.page !== view || r.area !== area) {
    day = r.day;
    view = r.page;
    area = r.area;
    renderView();
  }

  if (r.view === 'person') openPerson(month, r.personId, r.day);
  else if (isPersonOpen()) closePerson({ restoreFocus: r.view === 'board' });

  if (view === 'wor') {
    syncWorTab(); // Back or Forward between tabs
    if (weekNote) sayWorNote(weekNote);
  }
  if (r.view === 'wor-sheet') openWorSheet(month, r.sheetKind, r.sheetId, r.day);
  else if (isWorSheetOpen()) closeWorSheet({ restoreFocus: r.view === 'board' });

  if (r.view === 'enter') {
    const hash = enterHashFor(r);
    // Already open on another function's form (the URL changed): that form takes its place.
    const switching = isEnterOpen() && formOf(hash) !== formOf(enterHash);
    enterHash = hash;
    // A function's form with nobody chosen on this device opens as that function's owner,
    // for this one form only (enter.js), wherever it was opened from.
    if (!isEnterOpen() || switching) openEnter(month, { fnId: r.fnId, day: r.day, mode: r.mode, focus: r.focus });
  } else if (isEnterOpen()) closeEnter();

  if (r.view === 'detail') openDetail(month, r.fnId, r.day, area);
  else if (isDetailOpen()) closeDetail({ restoreFocus: r.view === 'board' });

  if (r.view === 'meeting') {
    if (!isMeetingOpen()) scrollBeforeMeeting = window.scrollY; // End meeting puts the board back here
    openMeeting(month, r.day, r.slide, { mode: r.mode });
  } else if (isMeetingOpen()) closeMeeting();

  if (r.view === 'customize') openCustomize();
  else if (isCustomizeOpen()) closeCustomize();
}

function onPop() {
  backPending = false;
  clearTimeout(backTimer);
  if (afterPop) { const f = afterPop; afterPop = null; f(); return; }
  applyRoute();
}

function refreshAll() {
  month = store.getMonth();
  renderView();
  refreshDetail(month);
  refreshActions(); // an open register redraws after an Undo
  refreshPerson(month);
  refreshWorSheet(month);
}

/* ---------- Sheets over the board keep its place ---------- */

let scrollBeforeMeeting = 0;
// The Action register and the meeting minutes: closing them puts the board back
// where it was when the first one opened (a row's focus or a redraw while it was
// open must not leave the headline cut off at the top).
const PLACE_KEEPING_SHEETS = ['action-register', 'minutes'];
let boardScroll = null;
function keepBoardPlace() {
  const showModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function showModalKeepingPlace(...args) {
    // A double click's second click, landing on the sheet's dimmed area, doesn't close it again.
    dialogOpenedAt.set(this, performance.now());
    if (PLACE_KEEPING_SHEETS.includes(this.id) && boardScroll === null && !document.querySelector('dialog[open]') && !isMeetingOpen()) {
      boardScroll = window.scrollY;
    }
    return showModal.apply(this, args);
  };
  document.addEventListener('close', (e) => {
    if (!PLACE_KEEPING_SHEETS.includes(e.target?.id) || boardScroll === null) return;
    const y = boardScroll;
    // After the sheet's own focus return, which can scroll its row to the middle.
    requestAnimationFrame(() => {
      const open = [...document.querySelectorAll('dialog[open]')];
      if (open.some((d) => PLACE_KEEPING_SHEETS.includes(d.id))) return; // the other one is on top now: it puts the board back
      boardScroll = null;
      if (open.length || isMeetingOpen()) return; // went on to another screen, which places the board itself
      window.scrollTo({ top: y, behavior: 'instant' });
    });
  }, true);
}

/* ---------- Saving and Undo ---------- */

let lastSave = null; // { fnId, fnName, day, previous, dayLabel, inMonth }

/** "Fri, Feb 27" with a no-break space between the month and the day, so a toast never splits it. */
const keepDayTogether = (label) => String(label ?? '').replace(/ (\d{1,2})$/, '\u00a0$1');

function undoSave() {
  if (!lastSave) return;
  const { fnId, fnName, day: savedDay, previous, dayLabel, inMonth } = lastSave;
  // The month the save went into: a pilot board may have moved to another month since.
  store.restoreEntry(fnId, savedDay, previous, inMonth);
  lastSave = null;
  setUndoable(null);
  refreshAll();
  revealFunction(fnId);
  toast(`Undone. ${fnName} is back to how it was for ${keepDayTogether(dayLabel)}.`, { near: () => savedRow(fnId) });
}

function onSaved(info) {
  lastSave = { ...info, inMonth: month.month };
  setUndoable({ fnId: info.fnId, day: info.day });
  month = store.getMonth();
  returnToBoard(info.day, () => {
    renderView();
    revealFunction(info.fnId, { notesChanged: info.notesChanged });
    // Storage blocked (private window): the numbers show for this visit, and the toast says how long.
    // The saved figure is repeated, so a slip (an extra digit) is seen once more, with the question its
    // box asked: "Saved 147,360 for Operations, Fri, Feb 27. That's 9 times the goal." A KPI added in
    // Board setup is named: "Saved 96.5% for Quality, First pass yield, Fri, Feb 27."
    const figure = info.figure ? ` ${info.figure}` : '';
    // The date never breaks between its month and day ("Fri, Feb\u00a027").
    const dayWords = keepDayTogether(info.dayLabel);
    const what = info.figureKpi ? `${info.fnName}, ${info.figureKpi}` : info.fnName;
    const check = info.figureCheck ? ` ${info.figureCheck}` : '';
    const message = info.persisted === false
      ? `Saved${figure} for this visit.${check} This browser isn't saving, so it will clear when the page reloads.`
      : `Saved${figure} for ${what}, ${dayWords}.${check}`;
    // The toast keeps clear of the saved row (on a phone it would cover its Action).
    toast(message, { actionLabel: 'Undo', onAction: undoSave, near: () => savedRow(info.fnId, info) });
  });
}

/* ---------- Board interactions ---------- */

function wireBoard() {
  // At the month's first or last day the arrow is aria-disabled: it keeps focus, and a press says why.
  const step = (b, delta) => () => {
    if (b.getAttribute('aria-disabled') === 'true') sayDayEdge(delta);
    else stepDay(delta, b);
  };
  document.querySelectorAll('[data-prev], [data-home-prev], [data-org-prev]').forEach((b) => b.addEventListener('click', step(b, -1)));
  document.querySelectorAll('[data-next], [data-home-next], [data-org-next]').forEach((b) => b.addEventListener('click', step(b, 1)));

  // Matrix rows open Detail from anywhere in the row (the name is the keyboard target).
  document.addEventListener('click', (e) => {
    const tr = e.target.closest('.home-app tr[data-home-row]');
    if (tr && !e.target.closest('a, button')) navigate(tr.dataset.homeRow);
  });

  document.addEventListener('click', (e) => {
    if (e.target.closest('.term-btn')) return; // definitions never open the row
    // A person on the Organization page: their sheet (one sheet at a time: a person's link inside it swaps it).
    const person = e.target.closest('[data-open-person]');
    if (person && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
      e.preventDefault();
      navigate(`person/${person.dataset.openPerson}`, { replace: isPersonOpen() });
      return;
    }
    const open = e.target.closest('[data-open-detail]');
    if (open && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
      e.preventDefault();
      navigate(open.dataset.openDetail);
      return;
    }
    // The needs line ("…no action yet: Operations"): straight to that KPI's Add action.
    const needs = e.target.closest('[data-needs-kpi]');
    if (needs && goToAddAction(needs.dataset.needsKpi)) { e.preventDefault(); return; }
    const jump = e.target.closest('[data-jump]');
    if (jump) {
      e.preventDefault();
      // A function Off goal only has left out (one with no goal set, say): show them all, then go there.
      if (!document.getElementById(`fn-${jump.dataset.jump}`) && getOffOnly()) { setOffOnly(false); renderView(); }
      const row = document.getElementById(`fn-${jump.dataset.jump}`);
      row?.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
      row?.querySelector('.fn-link')?.focus({ preventScroll: true });
      // A mouse click shows no focus ring: the row it landed on gets the saved row's mint wash.
      if (row) washRow(row);
      return;
    }
    if (e.target.closest('[data-undo-save]')) { e.preventDefault(); undoSave(); return; }
    // Off goal only: the Menu's item (the TV's way to it), and Show all under the board.
    if (e.target.closest('[data-off-only-menu]')) {
      e.preventDefault();
      document.getElementById('dor-menu')?.hidePopover?.();
      toggleOffOnly(!getOffOnly());
      document.querySelector('[data-topbar-more]')?.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('[data-off-only-clear]')) {
      e.preventDefault();
      toggleOffOnly(false);
      document.querySelector('.board-page [data-off-only]')?.focus({ preventScroll: true });
      return;
    }
    const setStatus = e.target.closest('[data-set-status]');
    if (setStatus) { e.preventDefault(); navigate(`enter/${setStatus.dataset.setStatus}/status`); return; }
    if (e.target.closest('[data-enter]')) { e.preventDefault(); navigate('enter'); return; }
    if (e.target.closest('[data-run-meeting]')) {
      e.preventDefault();
      document.getElementById('dor-menu')?.hidePopover?.(); // the phone's Menu has it too
      requestFullscreen(); // needs the click's user activation
      // The Weekly review's Run weekly meeting runs the weekly agenda; every other Run meeting, the daily board.
      navigate(e.target.closest('[data-weekly-meeting]') && view === 'wor' ? 'wmeeting/0' : 'meeting/0');
      return;
    }
    const reset = e.target.closest('[data-reset]');
    if (reset) resetDemo(reset);
    // The board's Action cell: add an action for that KPI in the Action register.
    const addAct = e.target.closest('[data-add-action]');
    // Detail and the meeting handle their own Add action buttons.
    if (addAct && addAct.dataset.addAction && !addAct.closest('#detail, #meeting')) { e.preventDefault(); openActions({ addFor: addAct.dataset.addAction, kpiId: addAct.dataset.addKpi || null }); return; }
    // A new KPI's "Enter the first one": Enter numbers, on that KPI's box.
    const first = e.target.closest('[data-enter-kpi]');
    if (first) {
      e.preventDefault();
      // Nobody chosen on this device yet: the form opens as that function's owner (Not you? is one
      // tap away). Nothing is remembered, so the board's "Your row" stays as it was.
      // A function's main KPI lands on its main box (numbers); an added KPI on its own box.
      navigate(`enter/${first.dataset.enterKpi}/${first.dataset.enterKpiId ? `kpi:${first.dataset.enterKpiId}` : 'numbers'}`);
      return;
    }
    // The owner cell opens the function's detail, like the function cell beside it.
    const ownerCell = e.target.closest('.fgroup .v2cell--owner');
    if (ownerCell) { e.preventDefault(); navigate(ownerCell.closest('.fgroup').dataset.fn); return; }
    const goDay = e.target.closest('[data-go-day]');
    if (goDay && !e.metaKey && !e.ctrlKey) { e.preventDefault(); goToDay(Number(goDay.dataset.goDay)); return; }
    // A board row's charts open that KPI's detail too (they sit above the row's link so hover still works).
    const chartRow = e.target.closest('.kpirow .mini');
    if (chartRow) { e.preventDefault(); navigate(chartRow.closest('.kpirow').dataset.kpi); return; }
    if (e.target.closest('[data-open-actions]')) { e.preventDefault(); document.getElementById('dor-menu')?.hidePopover?.(); openActions(); return; }
    if (e.target.closest('[data-open-minutes]')) { e.preventDefault(); document.getElementById('dor-menu')?.hidePopover?.(); openMinutes(); return; }
    const setupBtn = e.target.closest('[data-open-setup]');
    if (setupBtn) {
      e.preventDefault();
      document.getElementById('dor-menu')?.hidePopover?.();
      openSetup({ section: setupBtn.dataset.setupSection, focus: setupBtn.dataset.setupFocus });
      return;
    }
    if (e.target.closest('[data-customize]')) {
      e.preventDefault();
      document.getElementById('dor-menu')?.hidePopover?.();
      navigate('customize');
      return;
    }
    const more = e.target.closest('[data-topbar-more]');
    // The Menu button opens the menu, and closes it when it's open (a double click leaves it open).
    if (more) {
      e.preventDefault(); // opened and closed here, never by the browser as the menu's invoker
      if (toggleMenu(document.getElementById('dor-menu'), more, 240)) document.querySelector('#dor-menu .menu-item')?.focus();
      return;
    }
    if (e.target.closest('[data-start-tour]')) {
      e.preventDefault();
      document.getElementById('dor-menu')?.hidePopover?.();
      const drawer = document.getElementById('drawer');
      if (drawer?.open) drawer.close();
      runTour();
    }
  });
}

const shownEl = (el) => Boolean(el) && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);

/**
 * The saved row's mint wash (board.js revealRow), on a row a summary link brought into view:
 * a color-only Web Animation, so it plays under reduced motion too (a little longer there).
 * The solid status blocks keep their color; the wash is on the cells around them.
 */
function washRow(row) {
  const wash = getComputedStyle(document.documentElement).getPropertyValue('--saved-wash').trim() || '#dff3ed';
  row.querySelectorAll('.cell, .v2cell:not(.v2cell--block)').forEach((cell) => {
    const from = getComputedStyle(cell).backgroundColor;
    cell.animate(
      [{ backgroundColor: wash }, { backgroundColor: wash, offset: 0.45 }, { backgroundColor: from }],
      { duration: reduceMotion() ? 2400 : 1800, easing: 'ease-out' },
    );
  });
}

/**
 * A KPI row's Add action, from the needs line: the page scrolls so the Action cell sits in the
 * middle of what's in view between the sticky column header and, on a phone, the Enter numbers
 * bar, and focus goes to Add action (Enter there adds the action). False when that row has no
 * Add action showing (Customize hid Issue and action, or it has one now): the link does what it did.
 */
function goToAddAction(kpiId) {
  if (!kpiId) return false;
  const row = document.querySelector(`[data-rows2] .kpirow[data-kpi="${CSS.escape(kpiId)}"]`);
  const add = row?.querySelector('[data-add-action]');
  if (!shownEl(add)) return false;
  const head = document.querySelector('.board2-head');
  const bar = document.querySelector('.mobile-bar');
  const top = shownEl(head) && getComputedStyle(head).position === 'sticky' ? head.getBoundingClientRect().height : 0;
  const bottom = shownEl(bar) ? bar.getBoundingClientRect().top : window.innerHeight;
  const space = bottom - top;
  const cell = add.closest('.v2cell') ?? add;
  // The whole cell when it fits ("Needs an action" over the button), else the button itself.
  const box = (cell.getBoundingClientRect().height <= space - 24 ? cell : add).getBoundingClientRect();
  const y = window.scrollY + box.top - top - Math.max(12, (space - box.height) / 2);
  window.scrollTo({ top: Math.max(0, Math.round(y)), behavior: reduceMotion() ? 'auto' : 'smooth' });
  add.focus({ preventScroll: true });
  washRow(row); // where it landed, for a mouse click too
  return true;
}

/**
 * Where focus goes back to after the meeting: the Run meeting button that shows, or on a phone
 * (where it lives in the Menu or the drawer) the button that opens that menu; else the page.
 */
function runMeetingReturn() {
  const sels = view === 'dor'
    ? ['.app [data-run-meeting]', '.side [data-run-meeting]', '[data-topbar-more]', '[data-open-drawer]']
    : view === 'wor'
      ? ['.wk-pg-head [data-weekly-meeting]', '.wk-pg-head [data-run-meeting]', '.side [data-run-meeting]', '[data-open-drawer]']
      : ['.side [data-run-meeting]', '[data-open-drawer]'];
  return sels.map((sel) => [...document.querySelectorAll(sel)].find(shownEl)).find(Boolean)
    ?? document.getElementById(SKIP[view][0].slice(1));
}

/** Start this view's tour; its last card can open the form straight away. */
function runTour() {
  const onTry = view === 'org' ? () => openSetup({ section: 'org' })
    // The Weekly review's tour ends on its own page, with its meeting (the button's click allows full screen).
    : view === 'wor' ? () => { requestFullscreen(); navigate('wmeeting/0'); }
      : () => navigate('enter');
  startTour(view, { month, day, onTry });
}

/** Off goal only on or off: the board redraws, and the toast says what it shows (the summary still counts every function). */
function toggleOffOnly(on) {
  setOffOnly(on);
  renderView();
  if (on) {
    const n = shownFunctions(month, day, area).length;
    toast(n ? `${offOnlyLabel(month, day)}: ${n} of ${month.functions.length} functions shown.` : `${offOnlyLabel(month, day)}: nothing is off goal that day.`);
  } else toast(`Showing all ${month.functions.length} functions.`);
}

/** Show another day (the ‹ › buttons and the date picker). */
/** Any day the board reaches, in this month or another (kept between the first day and today). */
function goToDate(iso) {
  const { min, max } = store.dateBounds(month);
  const target = clampIso(iso, min, max);
  const moved = showMonthOf(target);
  const next = store.dayFromIso(month, target);
  if (next === null || (next === day && !moved)) return;
  history.replaceState(history.state, '', urlFor(next, location.hash.slice(1)));
  day = next;
  showDateNote(null);
  renderView();
}

function goToDay(next) {
  if (next === day) return;
  history.replaceState(history.state, '', urlFor(next, location.hash.slice(1)));
  day = next;
  showDateNote(null);
  renderView();
}

/**
 * The Weekly review's week picker: that week, looking from its last production day. A history step
 * (as a tab is), so Back returns to the week before instead of leaving the app; the state object is
 * kept, so sheets still close by one step back.
 */
function goToWeek(key) {
  // A pilot board: a week that isn't in this month's review is in the month its Monday falls in
  // (kept between the first day and today).
  let from = day;
  if (store.boardToday() && worDay(month, key, day).badWeek && !Number.isNaN(isoTime(key))) {
    const { min, max } = store.dateBounds(month);
    // A day number from the month before means nothing here: the week looks from its own days.
    if (showMonthOf(clampIso(key, min, max))) from = 0;
  }
  const params = new URLSearchParams(location.search);
  params.set('week', key);
  const next = worDay(month, key, from).day;
  params.set('date', store.isoForDay(month, next));
  const url = `${location.pathname}?${params}${location.hash}`;
  if (url !== `${location.pathname}${location.search}${location.hash}`) history.pushState(history.state, '', url);
  day = next;
  showDateNote(null);
  renderView();
}

/**
 * A pilot board's week arrows past the month's first or last week: the other half of a split week
 * first (December's part of the Nov 30 week), then the week next to it, skipping a month end with
 * no production week (a shutdown). Never before the first day or after today.
 */
function stepWeekAcross(dir, week) {
  const { min, max } = store.dateBounds(month);
  const inMonth = week.days.filter((d) => d.day !== null);
  if (!inMonth.length) return;
  let iso = dir > 0 ? addDays(inMonth[inMonth.length - 1].iso, 1) : addDays(inMonth[0].iso, -1);
  for (let tries = 0; tries < 3; tries += 1) {
    if (iso < min || iso > max) return;
    showMonthOf(iso);
    const key = weekNear(month, store.dayFromIso(month, iso), dir);
    if (key) { day = 0; goToWeek(key); return; }
    iso = dir > 0 ? monthDate(shiftMonth(month.month, 1), 1) : addDays(monthDate(month.month, 1), -1);
  }
}

/** The date text opens the browser's own date picker, limited to the month's data. */
function wireDatePicker() {
  // The dashboard's picker and the DOR board's picker work the same way.
  for (const [btnSel, inputSel] of [['[data-date-pick]', '[data-date-input]'], ['[data-board-date-pick]', '[data-board-date-input]'], ['[data-org-date-pick]', '[data-org-date-input]']]) {
    const input = document.querySelector(inputSel);
    const btn = document.querySelector(btnSel);
    if (!input || !btn) continue;
    btn.addEventListener('click', () => {
      try { input.showPicker(); } catch { input.focus(); }
    });
    input.addEventListener('change', () => {
      if (store.boardToday() && /^\d{4}-\d{2}-\d{2}$/.test(input.value)) { goToDate(input.value); return; }
      const d = store.dayFromIso(month, input.value);
      if (d !== null) goToDay(d);
      else input.value = store.isoForDay(month, day);
    });
  }
}

/** ‹ or ›: one day back or ahead, never past the month's first or last day in the data. */
function stepDay(delta, btn = null) {
  if (store.boardToday()) {
    // A pilot board: across month ends, from its first day through today.
    const { min, max } = store.dateBounds(month);
    const from = store.isoForDay(month, day);
    const to = clampIso(addDays(from, delta), min, max);
    if (to === from) return;
    goToDate(to);
  } else {
    const next = Math.min(month.daysInMonth, Math.max(1, day + delta));
    if (next === day) return;
    history.replaceState(history.state, '', urlFor(next, location.hash.slice(1)));
    day = next;
    showDateNote(null);
    renderView();
  }
  // The arrow keeps focus, even at the month's end (it's aria-disabled there, never disabled).
  if (btn?.isConnected && document.activeElement !== btn && (document.activeElement === document.body || !document.activeElement)) {
    btn.focus({ preventScroll: true });
  }
}

/**
 * Start the demo over: clear everything this demo saved on the device (numbers,
 * Board setup, actions, minutes, Customize, tours) and load a clean page. The
 * snapshot rides along in sessionStorage so the fresh page can offer Undo.
 */
let resetting = false;
/** Where "Start the demo over" was pressed, so Undo can put focus back there after its reload. */
const RESET_FROM_KEY = 'pilot.reset.from';
const RESET_FROM = {
  menu: ['[data-topbar-more]'],
  // The line under the board (a TV has it in the Menu only).
  foot: ['.board-foot [data-reset]', '[data-topbar-more]'],
  settings: ['[data-settings]', '[data-chip]', '[data-open-drawer]'],
};
function resetDemo(from = null) {
  // A double click must not run twice: the second pass would find nothing and overwrite Undo with nothing.
  if (resetting || cloud.BOARD) return;
  resetting = true;
  const where = from?.closest('#dor-menu') ? 'menu' : from?.closest('#settings-pop') ? 'settings' : from?.closest('.board-foot') ? 'foot' : null;
  const snapshot = store.resetEverything();
  const saved = Object.keys(snapshot.local).length + Object.keys(snapshot.session).length > 0;
  let undoKept = !saved; // nothing saved: nothing to undo
  if (saved) {
    const raw = JSON.stringify(snapshot);
    try {
      sessionStorage.setItem(store.RESET_UNDO_KEY, raw);
      // Checked, not assumed: a full or blocked sessionStorage drops it (a photo from Board setup can fill it).
      undoKept = sessionStorage.getItem(store.RESET_UNDO_KEY) === raw;
      if (undoKept && where) sessionStorage.setItem(RESET_FROM_KEY, where);
    } catch { undoKept = false; }
  }
  // Without its snapshot the fresh page can't offer Undo: the URL says so once (it's read and removed on load).
  // The page stays where it was: its view, and on the Weekly review its week and tab (Undo reloads this URL too).
  const params = new URLSearchParams(view !== 'home' ? `view=${view}` : '');
  const was = new URLSearchParams(location.search);
  for (const k of ['week', 'tab']) if (view === 'wor' && was.get(k)) params.set(k, was.get(k));
  if (!undoKept) params.set(RESET_NO_UNDO_PARAM, '1');
  location.replace(`${location.pathname}${params.size ? `?${params}` : ''}`);
}

/** In the URL after a reset whose Undo couldn't be kept. */
const RESET_NO_UNDO_PARAM = 'started-over';
/** Read and taken out of the URL at once, before any link on the page is built from it. */
const startedOverNoUndo = (() => {
  const params = new URLSearchParams(location.search);
  if (!params.has(RESET_NO_UNDO_PARAM)) return false;
  params.delete(RESET_NO_UNDO_PARAM);
  history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  return true;
})();
/** After a reset without Undo: say so. Returns true when shown. */
function afterResetNoUndo() {
  if (!startedOverNoUndo) return false;
  toast("Started over. Undo isn't available in this browser.");
  return true;
}

/** After a reset: say so, with Undo. Returns true when this load follows a reset. */
function afterReset() {
  let raw = null;
  let from = null;
  try {
    raw = sessionStorage.getItem(store.RESET_UNDO_KEY);
    if (!raw) return false; // (after Undo, afterRestore reads where the reset was pressed)
    from = sessionStorage.getItem(RESET_FROM_KEY);
    sessionStorage.removeItem(store.RESET_UNDO_KEY);
    sessionStorage.removeItem(RESET_FROM_KEY);
  } catch { return false; }
  let snapshot = null;
  try { snapshot = JSON.parse(raw); } catch { return false; }
  const el = toast("Demo started over. Everything is back to the plant's February workbook. Take the tour anytime.", {
    actionLabel: 'Undo',
    duration: 20000,
    onAction: () => {
      const missed = restoreAll(snapshot);
      // The fresh page says so once (read and cleared on load), and puts focus back where the reset was pressed.
      // When something couldn't be written back, it says what, never "Your changes are back."
      let told = false;
      try {
        sessionStorage.setItem(RESTORED_KEY, missed.length ? JSON.stringify({ missed }) : '1');
        told = true;
        if (from) sessionStorage.setItem(RESET_FROM_KEY, from);
      } catch { /* said through the URL instead */ }
      if (!told && missed.length) {
        const params = new URLSearchParams(location.search);
        params.set(RESTORE_MISSED_PARAM, missed.join(','));
        location.replace(`${location.pathname}?${params}${location.hash}`);
        return;
      }
      location.reload();
    },
  });
  // A fresh page has focus nowhere: start it on Undo, one key away (the toast waits while it has focus).
  el?.querySelector('.toast-action')?.focus({ preventScroll: true });
  return true;
}

const RESTORED_KEY = 'pilot.reset.restored';
/** In the URL after an Undo that couldn't put everything back and couldn't say so in sessionStorage. */
const RESTORE_MISSED_PARAM = 'not-restored';
/** Read and taken out of the URL at once (like started-over). */
const restoreMissedInUrl = (() => {
  const params = new URLSearchParams(location.search);
  if (!params.has(RESTORE_MISSED_PARAM)) return null;
  const missed = String(params.get(RESTORE_MISSED_PARAM) ?? '').split(',').filter(Boolean);
  params.delete(RESTORE_MISSED_PARAM);
  history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  return missed;
})();

/** What each saved part of the demo is, in the words a person would use. */
const PART_WORDS = [
  ['pilot.overlay.', 'the numbers and notes entered on this device'],
  ['pilot.setup.', 'Board setup'],
  ['pilot.actions.', 'the Action register'],
  ['pilot.meetings.', 'the meeting minutes'],
  ['pilot.customize.', 'Customize'],
  ['pilot.org.', 'the Organization'],
  ['pilot.weekly.', 'the Weekly review'],
  ['pilot.side.', 'the menu layout'],
  ['pilot.identity.', "who's entering"],
];
const partOf = (key) => PART_WORDS.find(([prefix]) => key.startsWith(prefix))?.[1] ?? 'other settings';

/**
 * Undo on "Start the demo over": write everything back (store.restoreEverything), then check each
 * key and try any that didn't land on its own, so one that won't save doesn't hold the rest back.
 * Returns the parts that still couldn't be put back ("Board setup"), each once.
 */
function restoreAll(snapshot) {
  store.restoreEverything(snapshot);
  const missed = new Set();
  let back = 0;
  for (const name of ['local', 'session']) {
    let area = null;
    try { area = name === 'local' ? localStorage : sessionStorage; } catch { /* blocked */ }
    for (const [k, v] of Object.entries(snapshot?.[name] ?? {})) {
      if (typeof v !== 'string') continue;
      let ok = false;
      try {
        if (area.getItem(k) !== v) area.setItem(k, v);
        ok = area.getItem(k) === v;
      } catch { ok = false; }
      if (ok) back += 1;
      else missed.add(partOf(k));
    }
  }
  // Nothing at all came back: one word for it, so the message never says "everything else is back".
  return missed.size && !back ? ['all'] : [...missed];
}

/** After Undo on "Start the demo over": one line saying it worked, or what it couldn't put back. Returns true when shown. */
function afterRestore() {
  let flag = null;
  let from = null;
  try {
    flag = sessionStorage.getItem(RESTORED_KEY);
    from = sessionStorage.getItem(RESET_FROM_KEY);
    sessionStorage.removeItem(RESTORED_KEY);
    sessionStorage.removeItem(RESET_FROM_KEY);
  } catch { /* the URL may still say what wasn't put back */ }
  let missed = restoreMissedInUrl;
  if (!missed && flag && flag !== '1') {
    try { missed = JSON.parse(flag).missed ?? null; } catch { missed = null; }
  }
  if (!flag && !missed) return false;
  if (missed?.includes('all')) {
    toast("Undo couldn't put your changes back. This browser isn't saving.");
  } else if (missed?.length) {
    // Said plainly, with what did come back: "Undo couldn't put back the numbers and notes entered
    // on this device. This browser isn't saving everything. The rest is back."
    const list = missed.length < 2 ? missed[0] : `${missed.slice(0, -1).join(', ')} and ${missed[missed.length - 1]}`;
    toast(`Undo couldn't put back ${list}. This browser isn't saving everything. The rest is back.`);
  } else toast('Your changes are back.');
  // Focus goes back to what started it: the Menu button (its menu is closed now), the footer's
  // "Start the demo over", or Settings. Never <body>.
  const back = (RESET_FROM[from] ?? []).map((sel) => [...document.querySelectorAll(sel)].find(shownEl)).find(Boolean);
  (back ?? document.getElementById('board'))?.focus();
  return true;
}

/* ---------- Popovers: How to read, and term definitions ---------- */

/** Put a popover just under (or above) its button, inside the viewport. */
function placeNear(pop, btn, maxWidth) {
  const r = btn.getBoundingClientRect();
  const w = Math.min(maxWidth, window.innerWidth - 32);
  pop.style.width = `${w}px`;
  const left = Math.min(Math.max(16, r.left), window.innerWidth - w - 16);
  pop.style.left = `${left}px`;
  // Taller than the window: it scrolls inside, so its last line can be reached.
  pop.style.maxHeight = 'calc(100vh - 32px)';
  pop.style.overflowY = 'auto';
  const h = pop.offsetHeight;
  const below = r.bottom + 8;
  const above = r.top - h - 8;
  // Under the button; else over it; else as low as the window allows, wholly on screen.
  const top = below + h <= window.innerHeight - 8 ? below : above >= 8 ? above : Math.max(16, window.innerHeight - h - 16);
  pop.style.top = `${top}px`;
  pop.style.transformOrigin = `${Math.max(12, r.left - left + 12)}px ${top < r.top ? 'bottom' : 'top'}`;
}

function wireHowTo() {
  const pop = document.getElementById('how-to-read');
  const btn = document.querySelector('[popovertarget="how-to-read"]');
  const gloss = month.glossary ?? {};
  // After the board's own words (KPI, KPAs, in index.html): the plant file's terms, in meeting
  // order, under the names the board shows ("DL" is "Total direct labor" on the board).
  pop.querySelector('[data-glossary]').insertAdjacentHTML('beforeend', ['TRIR', 'DL', 'Scrap %', 'Earned hours']
    .filter((k) => gloss[k])
    .map((k) => `<div><dt>${esc(k === 'DL' ? termName(k) : k)}</dt><dd>${esc(gloss[k])}</dd></div>`).join(''));
  pop.querySelector('[data-states]').innerHTML = [
    [ON, 'The number met its goal.'],
    [OFF, 'The number missed its goal: below goal when higher is better, above goal when lower is better. Talk about it in the meeting.'],
    [NOT_ENTERED, 'Nobody has entered this number yet.'],
    [NO_GOAL, 'A number was entered, but there is no goal to compare it with.'],
    [NO_PRODUCTION, "The plant wasn't scheduled to run that day."],
    [NOT_TRACKED, 'A KPI added in Board setup, on a day before it was added.'],
  ].map(([s, text]) => `<li>${statusMarkup(s, { tag: 'span' })}<span>${esc(text)}</span></li>`).join('')
    // The accountability rule, in the same list: a miss needs someone's next 24 hours.
    + `<li>${statusMarkup(OFF, { tag: 'span', word: 'Needs an action' })}<span>Off goal, and nobody has written what happens in the next 24 hours. Adding an action clears it.</span></li>`;

  /**
   * The button's line: the button and what follows it there (Take the tour, Board setup, Your row).
   * The panel never covers it, so the button and those links stay in view, focus ring and all.
   */
  const lineRect = () => {
    const rects = [btn, ...[...btn.parentElement.children].slice([...btn.parentElement.children].indexOf(btn) + 1)]
      .filter((el) => el.getClientRects().length)
      .map((el) => el.getBoundingClientRect());
    return { top: Math.min(...rects.map((r) => r.top)), bottom: Math.max(...rects.map((r) => r.bottom)) };
  };
  /**
   * Under the line, as tall as the room under it allows: it scrolls inside, with Got it in view.
   * Only a window too short for that (under 240px of room) puts it over the line instead. Phones get
   * a bottom sheet (CSS) that stops under the line.
   */
  const place = () => {
    const line = lineRect();
    if (narrow()) {
      pop.removeAttribute('style');
      const room = window.innerHeight - Math.max(0, line.bottom) - 8;
      pop.style.maxHeight = `${Math.floor(Math.min(window.innerHeight * 0.78, Math.max(room, 200)))}px`;
      return;
    }
    const r = btn.getBoundingClientRect();
    const w = Math.min(440, window.innerWidth - 32);
    const left = Math.min(Math.max(16, r.left), window.innerWidth - w - 16);
    pop.style.width = `${w}px`;
    pop.style.left = `${left}px`;
    pop.style.overflowY = 'auto';
    const below = Math.max(8, line.bottom + 8);
    const roomBelow = window.innerHeight - below - 16;
    const roomAbove = line.top - 8 - 16;
    const up = roomBelow < 240 && roomAbove > roomBelow;
    pop.style.maxHeight = `${Math.floor(Math.max(120, up ? roomAbove : roomBelow))}px`;
    const top = up ? line.top - 8 - pop.offsetHeight : below;
    pop.style.top = `${top}px`;
    pop.style.transformOrigin = `${Math.max(12, r.left - left + 12)}px ${up ? 'bottom' : 'top'}`;
  };

  /**
   * A dialog, like the ⓘ definitions: opening it (click or key) moves focus to its title, so it's
   * read at once. Tab goes on to Got it, then out to Take the tour, and leaving closes it. Esc and
   * Got it close it and put focus back on the button; a click elsewhere keeps its own focus.
   */
  const title = pop.querySelector('.popover-title');
  let closeVia = null;
  pop.addEventListener('beforetoggle', (e) => { if (e.newState === 'open') requestAnimationFrame(place); });
  pop.addEventListener('toggle', (e) => {
    if (e.newState === 'open') {
      closeVia = null;
      place();
      if (pop.matches(':popover-open')) title.focus({ preventScroll: true });
      return;
    }
    const via = closeVia;
    closeVia = null;
    const a = document.activeElement;
    if (via && btn.isConnected && (!a || a === document.body || a === btn || pop.contains(a))) btn.focus({ preventScroll: true });
  });
  pop.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    closeVia = 'esc';
    pop.hidePopover();
  });
  pop.querySelector('.popover-close')?.addEventListener('click', () => { closeVia = 'got-it'; });
  // Tab (or a click) on to something else closes it. Back to its own button (Shift+Tab) keeps it:
  // the button sits above it, in view.
  pop.addEventListener('focusout', (e) => {
    const to = e.relatedTarget;
    if (!to || pop.contains(to) || to === btn) return;
    if (pop.matches(':popover-open')) pop.hidePopover();
  });
  window.addEventListener('resize', () => { if (pop.matches(':popover-open')) place(); });
  // Scrolling never closes it; it follows its button (a phone's sheet grows as the line scrolls up).
  window.addEventListener('scroll', () => { if (pop.matches(':popover-open')) place(); }, { passive: true });
}

function wireTerms() {
  const pop = document.getElementById('term-pop');
  const title = pop.querySelector('[data-term-title]');
  const text = pop.querySelector('[data-term-text]');
  let owner = null;
  let openedVia = 'click';
  let hideTimer = null;
  let homeTimer = null;
  let focusInside = false;
  let dismissed = { at: 0, owner: null, via: 'click' };

  /**
   * The definition opens right after its button in the page, so a screen reader reaches it next
   * (and inside a modal, Detail or Enter numbers, it lives in that dialog). A click or a key moves
   * focus to its title, so it's read at once: the dialog is named by the term and described by its
   * definition. Tab moves on from there (and closes it); Esc closes it and focus goes back to the
   * button. Hover leaves focus where it is.
   */
  const show = (btn, via = 'click') => {
    clearTimeout(hideTimer);
    clearTimeout(homeTimer);
    if (pop.previousElementSibling !== btn) {
      if (pop.matches(':popover-open')) pop.hidePopover();
      btn.after(pop);
    }
    if (owner && owner !== btn) owner.setAttribute('aria-expanded', 'false');
    owner = btn;
    openedVia = via;
    title.textContent = btn.dataset.term;
    text.textContent = btn.dataset.definition;
    btn.setAttribute('aria-expanded', 'true');
    // Opened from its button: a press on that button isn't a press outside it, so a click there
    // closes it (below) and a double click's second press doesn't light-dismiss it.
    if (!pop.matches(':popover-open')) showPopoverFrom(pop, btn);
    placeNear(pop, btn, 320);
    if (via === 'click') title.focus({ preventScroll: true });
  };
  const hide = () => { if (pop.matches(':popover-open')) pop.hidePopover(); };

  pop.addEventListener('beforetoggle', (e) => {
    if (e.newState === 'closed') focusInside = pop.contains(document.activeElement);
  });
  pop.addEventListener('toggle', (e) => {
    if (e.newState === 'closed' && owner) {
      const btn = owner;
      btn.setAttribute('aria-expanded', 'false');
      dismissed = { at: Date.now(), owner: btn, via: openedVia };
      owner = null;
      // Closed with focus in it (Esc, Enter numbers' Esc): back to its button. A click elsewhere keeps its own focus.
      const a = document.activeElement;
      if (focusInside && btn.isConnected && (!a || a === document.body || pop.contains(a))) btn.focus({ preventScroll: true });
      focusInside = false;
      // Once its fade is over, it goes back to the end of the page (a redraw of its row can't take it along).
      homeTimer = setTimeout(() => { if (!pop.matches(':popover-open') && pop.parentElement !== document.body) document.body.append(pop); }, 200);
    }
  });
  // Esc in the definition: it closes, and focus goes back to its button (the dialog under it stays open).
  pop.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    focusInside = true;
    const btn = owner;
    hide();
    btn?.focus({ preventScroll: true });
  });
  // Tab (or a click) on to something else: the definition closes behind it.
  pop.addEventListener('focusout', (e) => {
    const to = e.relatedTarget;
    if (!to || pop.contains(to) || to === owner) return;
    hide();
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.term-btn');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    // Keyboard (Enter/Space): a plain toggle.
    const isOpenFor = owner === btn && pop.matches(':popover-open');
    if (e.detail === 0) {
      if (isOpenFor) hide(); else show(btn, 'click');
      return;
    }
    // Pointer: a tap on the open term's own button closes it (light dismiss
    // already did on pointerdown). If hover opened it, the tap pins it open.
    const justClosed = dismissed.owner === btn && Date.now() - dismissed.at < 350;
    if (justClosed && dismissed.via === 'click') return;
    if (isOpenFor && openedVia === 'click') hide(); else show(btn, 'click');
  }, true);
  // Hover: a short delay so passing over a button doesn't flash it open.
  document.addEventListener('pointerover', (e) => {
    const btn = e.target.closest?.('.term-btn');
    if (!btn || e.pointerType !== 'mouse') return;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (owner !== btn) show(btn, 'hover'); }, 250);
  });
  document.addEventListener('pointerout', (e) => {
    const btn = e.target.closest?.('.term-btn');
    if (!btn || e.pointerType !== 'mouse' || btn.contains(e.relatedTarget)) return;
    clearTimeout(hideTimer);
    if (owner === btn && openedVia === 'hover') hideTimer = setTimeout(() => { if (!pop.matches(':hover')) hide(); }, 200);
  });
  pop.addEventListener('pointerleave', () => { if (openedVia === 'hover') hideTimer = setTimeout(hide, 200); });
  window.addEventListener('scroll', () => { if (owner) placeNear(pop, owner, 320); }, { passive: true, capture: true });
}

/**
 * A message in the Action register keeps clear of the action it's about: the row that has
 * focus and, for an action, its echo under "From the board" (where the board's Action cell
 * now shows it). toast.js scrolls the register's list or moves the message to the top of the
 * sheet when it would cover them.
 */
function registerNear() {
  const dlg = document.getElementById('action-register');
  const a = document.activeElement;
  if (!dlg?.open || !a || !dlg.contains(a)) return null;
  const row = a.closest('[data-ar-item]') ?? a;
  const id = row.getAttribute('data-ar-item');
  const action = id ? listActions().find((x) => x.id === id) : null;
  const card = action?.fnId ? dlg.querySelector(`[data-ar-update="${CSS.escape(action.fnId)}"]`)?.closest('.ar-bcard') : null;
  const echo = card
    ? [...card.querySelectorAll('.ar-alist li')].find((li) => li.querySelector('.ar-alist-text')?.textContent.trim() === String(action.text ?? '').trim()) ?? card
    : null;
  return [row, echo].filter(Boolean);
}

/* ---------- Start ---------- */

/**
 * "Download all numbers" (a pilot board, PILOT-SPEC.md Part 4): in the Menu after Save history,
 * and in Home's Export menu after the day's CSV. One CSV of every number from the first day on.
 */
function initDownloadAll() {
  const add = (menu, before, withIcon) => {
    if (!menu || menu.querySelector('[data-download-all]')) return;
    const btn = document.createElement('button');
    btn.className = 'menu-item';
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.dataset.downloadAll = '';
    const icon = withIcon ? menu.querySelector('[data-export="csv"] svg')?.cloneNode(true) : null;
    if (icon) btn.append(icon);
    btn.append(document.createTextNode('Download all numbers'));
    if (before) before.before(btn);
    else menu.append(btn);
  };
  const dorMenu = document.getElementById('dor-menu');
  add(dorMenu, dorMenu?.querySelector('[data-customize]'), false);
  const exportMenu = document.getElementById('export-menu');
  add(exportMenu, exportMenu?.querySelector('[data-export="print"]'), true);
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-download-all]');
    if (!btn) return;
    e.preventDefault();
    btn.closest('[popover]')?.hidePopover?.();
    const today = store.boardToday();
    const text = boardCsv(store.boardMonths(), { firstDay: store.boardFirstDay(), today, timeZone: cloud.boardMeta()?.timeZone });
    const slug = String(month.plant ?? '').toLowerCase().replace(/\W+/g, '-').replace(/^-+|-+$/g, '') || 'board';
    const name = `${slug}-all-numbers-${today}.csv`;
    saveCsv(text, name);
    toast(`Downloaded ${name}.`);
  });
}

/** A pilot board's whole-page line: loading, or why it can't be shown (with Try again when it might work next time). */
function pilotGate(text, { retry = false, link = null } = {}) {
  let gate = document.querySelector('[data-pilot-gate]');
  document.documentElement.toggleAttribute('data-pilot-held', Boolean(text));
  if (!text) { gate?.remove(); return; }
  if (!gate) {
    gate = document.createElement('main');
    gate.className = 'pilot-gate';
    gate.dataset.pilotGate = '';
    document.body.prepend(gate);
  }
  const a = link ? ` <a href="${esc(link.href)}">${esc(link.text)}</a>` : '';
  gate.innerHTML = `<p role="${retry ? 'alert' : 'status'}">${esc(text)}${a}</p>${retry ? '<button class="btn btn--primary" type="button" data-pilot-retry>Try again</button>' : ''}`;
  gate.querySelector('[data-pilot-retry]')?.addEventListener('click', () => location.reload());
}

async function init() {
  // The admin page: boards are made and managed here, before any month loads.
  if (new URLSearchParams(location.search).has('admin') && !cloud.BOARD && (cloud.COPY === 'app' || cloud.COPY === 'dev')) {
    const { initAdmin } = await import('./admin.js?v=20261215-140707');
    initAdmin();
    return;
  }
  // Boards open only at /app/. The page's base is the copy's root (dor/ pages set <base href>):
  // /app/ sits beside the main copy's root, and one level up from /demo/'s.
  if (cloud.FOREIGN_BOARD) {
    const href = new URL((cloud.COPY === 'demo' ? '../' : './') + 'app/?b=' + cloud.FOREIGN_BOARD, document.baseURI).href;
    pilotGate('This board opens at its own link.', { link: { text: 'Open the board', href } });
    return;
  }
  if (cloud.NEEDS_BOARD) {
    pilotGate('This link needs a board. Ask the person who sent it for the full link.');
    return;
  }
  if (cloud.BOARD) {
    // Nothing on a pilot page may offer to clear the board.
    document.querySelectorAll('[data-reset]').forEach((n) => n.remove());
    // The demo's "from the plant's DOR workbook plus anything entered on this device" isn't true here.
    document.querySelectorAll('p').forEach((n) => {
      if (n.textContent.startsWith("Numbers from the plant's DOR workbook")) n.textContent = 'Numbers people entered on this board. Status is calculated from each number and its goal.';
    });
    pilotGate('Opening the board…');
    try {
      const board = await cloud.openBoard();
      month = await store.load({ board });
      useBoardToday(store.boardToday);
      pilotGate(null);
    } catch (err) {
      pilotGate(err.code === 'not_found'
        ? "We couldn't find that board. Check the link, or ask the person who sent it."
        : "Can't reach the server. Check your connection and try again.", { retry: err.code !== 'not_found' });
      return;
    }
  }
  try {
    if (cloud.BOARD) {
      cloud.whoFor(() => { try { return getIdentity(store.getMonth())?.name ?? ''; } catch { return ''; } });
      // Someone else saved: draw what's on the server now, unless someone is in the middle of
      // something (a sheet or form open, a field in use). Then it's drawn once they're done.
      let staleView = false;
      const busy = () => {
        const f = document.activeElement;
        return Boolean(document.querySelector('dialog[open]')) || isMeetingOpen()
          || Boolean(f?.matches?.('input, textarea, select, [contenteditable="true"]') && f.closest('main'));
      };
      const redraw = () => { staleView = false; month = store.getMonth(); renderView(); };
      cloud.onRemoteChange(({ clash }) => {
        if (busy()) staleView = true;
        else redraw();
        if (clash) toast('Updated with changes someone else just saved.');
      });
      const catchUp = () => requestAnimationFrame(() => { if (staleView && !busy()) redraw(); });
      watchMidnight(busy);
      document.addEventListener('close', catchUp, true);
      document.addEventListener('focusout', catchUp);
      initUnlock({
        toast: (t) => toast(t),
        onStatus: () => renderScope(month, day, { area, offOnly: getOffOnly() }),
      });
      initHistory();
      initDownloadAll();
      initFeedback({ toast: (t) => toast(t), page: () => PAGE_SHORT[view] ?? 'Home' });
      cloud.setPageLabel(() => `${PAGE_SHORT[view] ?? 'Home'}${location.hash ? ` ${location.hash}` : ''}`);
      // Finish setting up: its buttons open Board setup on the box to fill in.
      document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-setup-check] button[data-check]');
        if (!btn) return;
        e.preventDefault();
        openSetup({ focus: `${btn.dataset.check === 'owners' ? 'fn-owner' : 'fn-goal'}:${btn.dataset.checkFn}` });
      });
      // A newer build is out (PILOT-SPEC.md Part 4): reload once nothing is unsaved and nobody is in the
      // middle of something; at most once for each build, so a slow cache can't make it loop.
      let update = null;
      const tryUpdate = () => {
        if (!update || busy() || cloud.hasUnsaved()) return;
        let done = null;
        try { done = sessionStorage.getItem('pilot.reloadedFor.v1'); } catch { return; }
        if (done === update) return;
        try {
          sessionStorage.setItem('pilot.reloadedFor.v1', update);
          sessionStorage.setItem('pilot.updated.v1', '1');
        } catch { return; }
        location.reload();
      };
      cloud.onUpdate((v) => { update = v; tryUpdate(); });
      cloud.onStatus(() => requestAnimationFrame(tryUpdate));
      document.addEventListener('close', () => requestAnimationFrame(tryUpdate), true);
      document.addEventListener('focusout', () => requestAnimationFrame(tryUpdate));
      let gone = false;
      cloud.onProblem(({ code }) => {
        // Archived (or gone) while open: the board stops showing, as it would on a fresh open.
        if (code === 'not_found' && !gone) { gone = true; pilotGate("We couldn't find that board. Check the link, or ask the person who sent it."); }
        else if (code === 'near_full') toast('Meeting records are nearly full. Ask Nelson to archive older ones.');
      });
      cloud.checkNearFull();
    } else month = await store.load();
  } catch (err) {
    document.querySelector('[data-summary-lead]').textContent = `${err.message} Reload the page to try again.`;
    return;
  }
  initToast();
  keepBoardPlace();
  initDetail({
    onClose: closeView,
    // Detail's Edit: an added KPI's box, the issue box (Issue and action's Edit), or the top of the form.
    // Edit numbers lands on the Plant total box (or the added KPI's box); Issue and action's Edit on the issue box.
    onEdit: (fnId, d, kpiId, focus) => {
      const land = kpiId ? `kpi:${kpiId}${focus === 'issue' ? ':issue' : ''}` : focus === 'issue' ? 'issue' : 'numbers';
      navigate(`enter/${fnId}/${land}`, { toDay: d });
    },
  });
  initEnter({
    onCancel: closeView,
    onSaved,
    // Nobody to enter for (every function hidden): back to the board, with Board setup open over it.
    onSetup: () => returnToBoard(day, () => openSetup()),
    onSwitched: (person) => {
      closeView();
      requestAnimationFrame(() => { renderView(); toast(`Now entering as ${person.name}.`); });
    },
  });
  initMeeting({
    onSlide: (n, mode = 'dor') => history.replaceState(history.state, '', urlFor(day, `${mode === 'wor' ? 'wmeeting' : 'meeting'}/${n}`)),
    onExit: (fnId, { ended = false, finish = false } = {}) => {
      // Already on its way out (Esc then Exit, a double click): one step back, never two.
      if (afterPop || backPending) return;
      // A message from the meeting never carries into the minutes or back onto the board.
      dismissAll();
      // Leaving full screen resizes the window, so scroll once it has settled.
      const settled = leaveFullscreen();
      const scrollTo = () => settled.then(() => requestAnimationFrame(() => {
        if (finish) {
          // The weekly meeting's last Next: Finish review opens over the Weekly review.
          window.scrollTo({ top: scrollBeforeMeeting, behavior: 'instant' });
          navigate('finish');
          return;
        }
        if (ended) {
          // End meeting: the minutes open over the board, which is back where it was
          // before the meeting (its headline in view), with focus on Run meeting.
          window.scrollTo({ top: scrollBeforeMeeting, behavior: 'instant' });
          runMeetingReturn()?.focus({ preventScroll: true });
          return;
        }
        const row = !fnId ? null : view === 'home'
          ? document.querySelector(`.home-app tr[data-home-row="${fnId}"]`)
          : view === 'dor' ? document.getElementById(`fn-${fnId}`)
            : view === 'wor' ? document.getElementById(`wk-${fnId}`) : null;
        if (row) {
          row.scrollIntoView({ block: 'center' });
          (row.querySelector('.fn-link, .mx-link, [data-calc]'))?.focus({ preventScroll: true });
        } else {
          window.scrollTo(0, 0);
          runMeetingReturn()?.focus({ preventScroll: true });
        }
      }));
      if (depth() > 0) { afterPop = () => { applyRoute(); scrollTo(); }; goBack(); }
      else { navigate('', { replace: true }); scrollTo(); }
    },
  });

  const first = parseRoute();
  day = first.day;
  view = first.page;
  area = first.area;
  renderView();
  wireBoard();
  wireShell({
    getMonth: () => month,
    onArea: (a) => {
      area = a;
      const params = new URLSearchParams(location.search);
      if (a === 'all') params.delete('area'); else params.set('area', a);
      history.replaceState(history.state, '', `${location.pathname}?${params}${location.hash}`);
      renderView();
    },
    onExport: (kind) => {
      if (kind === 'csv') {
        const name = downloadCsv(month, day, area);
        toast(`Downloaded ${name}${area === 'all' ? '' : ` (area: ${AREA_OPTIONS.find((o) => o.id === area).name})`}.`);
      } else {
        printDay(month, day);
      }
    },
    onSwitchPerson: () => navigate('enter/switch'),
  });
  // The scope line's Off goal only box (the DOR board).
  document.addEventListener('change', (e) => { if (e.target.matches?.('[data-off-only]')) toggleOffOnly(e.target.checked); });
  wireHowTo();
  wireTerms();
  wireDatePicker();
  // Customize changed what the board draws (text size, which columns show): draw it again.
  // Listening before initCustomize, so its first apply redraws a board drawn without the
  // settings (a load with no paint cache yet): hidden Issue and action, Large text.
  let czTimer;
  window.addEventListener('dor:customized', () => { clearTimeout(czTimer); czTimer = setTimeout(() => { if (view === 'dor') renderView(); }, 120); });
  initCustomize({ onClose: closeView });
  // Demo features that live on this device: the Action Register, meeting minutes, and Board setup.
  initActions({
    getMonth: () => month,
    getDay: () => day,
    toast: (message, opts = {}) => toast(message, { near: registerNear, ...opts }),
    openMinutes: (id) => openMinutes(id),
    enterFor: (fnId) => navigate(`enter/${fnId}`),
    // An action was added, changed or removed: the board's Action cells follow.
    onChange: () => { month = store.getMonth(); renderView(); refreshDetail(month); refreshPerson(month); refreshWorSheet(month); },
  });
  initRecorder({
    getMonth: () => month,
    getDay: () => day,
    toast,
    addAction,
    openActions,
    // The weekly meeting ended: its times, transcript and actions go on the week's draft record.
    onWeeklyEnd: (summary, weekKey) => {
      const r = attachMeetingSession(month, day, weekKey, summary);
      const mins = Math.max(1, Math.round((summary.durationSec ?? 0) / 60));
      const n = summary.actionIds?.length ?? 0;
      toast(`Weekly meeting saved to the draft record: ${mins} min${n ? `, ${n} ${n === 1 ? 'action' : 'actions'} assigned` : ''}${summary.recorded ? ', recorded' : ''}.${r?.ok === false ? " This browser isn't saving." : ''}`);
      refreshWorSheet(month);
    },
  });
  // The Organization page's person sheet: closing it steps back like Detail.
  initOrg({
    onClose: closeView,
    getMonth: () => month,
    getDay: () => day,
    // Days off or extra days changed: production days change everywhere at once.
    onDaysChange: () => { month = store.getMonth(); renderView(); refreshPerson(month); refreshWorSheet(month); },
  });
  // The Weekly review: its week picker, tabs, saves and its sheet (View calculation, review records).
  initWor({
    onClose: closeView,
    getMonth: () => month,
    getDay: () => day,
    goToWeek,
    stepWeek: stepWeekAcross,
    navigate: (hash, opts) => navigate(hash, opts),
    toast,
    openMinutes: (id) => openMinutes(id),
    refresh: () => { month = store.getMonth(); renderView(); refreshWorSheet(month); refreshPerson(month); },
  });
  initSetup({
    getMonth: () => month,
    getDay: () => day,
    toast,
    onChange: () => { month = store.getMonth(); renderView(); refreshPerson(month); refreshWorSheet(month); },
  });
  // What a miss is worth: a value typed there changes the cost lines on every page.
  initWorth({
    getDay: () => day,
    onChange: () => { renderView(); refreshDetail(month); refreshWorSheet(month); refreshSummary(); },
  });
  // The one-page weekly summary, and (where the demo-only parts show) the closing screen.
  initSummary({ getMonth: () => month, getDay: () => day });
  // The 5-minute demo and the link maker, only where the demo-only parts show (js/demo.js).
  initStory({ getMonth: () => month, getDay: () => day, openClosing });
  window.addEventListener('popstate', onPop);
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(refreshMeeting, 150); });
  applyRoute();
  // Right after "Start the demo over", the Undo message comes first; the tour waits for Take the tour.
  if (!afterReset() && !afterResetNoUndo() && !afterRestore()) autoTour();
}

/**
 * First visit to each view: the tour starts by itself, once, and only on the
 * board itself (never over Detail, Enter numbers, Meeting or Customize).
 * ?tour=off keeps it away; ?tour=1 runs it again.
 */
/**
 * Midnight on a pilot board (the board's time zone): once a minute, a page showing today moves to
 * the new today, across months too; any other page keeps its day, with the new today in reach. It
 * waits while a sheet, dialog or form is open, a field is in use, or a change isn't saved yet, so
 * an entry form keeps the day it was opened on.
 */
function watchMidnight(busy) {
  let shown = store.boardToday();
  const tick = () => {
    const today = store.boardToday();
    if (today === shown) return;
    const state = cloud.status().state;
    if (busy() || isEnterOpen() || !['saved', 'view-only', 'too-large'].includes(state)) return;
    const wasToday = store.isoForDay(month, day) === shown;
    shown = today;
    if (wasToday) {
      // Drop the old date and week from the address and read it again: no date means today.
      const params = new URLSearchParams(location.search);
      params.delete('date');
      params.delete('week');
      history.replaceState(history.state, '', `${location.pathname}?${params}${location.hash}`);
      showDateNote(null);
      applyRoute();
      return;
    }
    month = store.useMonth(month.month);
    renderView();
  };
  setInterval(tick, 60000);
}

function autoTour() {
  const params = new URLSearchParams(location.search);
  const ask = params.get('tour');
  // Reloaded for a newer build: say so once (PILOT-SPEC.md Part 4).
  if (cloud.BOARD) {
    let updated = null;
    try { updated = sessionStorage.getItem('pilot.updated.v1'); sessionStorage.removeItem('pilot.updated.v1'); } catch { /* storage blocked */ }
    if (updated) toast('The board was updated.');
  }
  // Arrived from the other view's tour: one greeting, no second tour back to back.
  let arrived = null;
  try { arrived = sessionStorage.getItem(ARRIVAL_KEY); sessionStorage.removeItem(ARRIVAL_KEY); } catch { /* storage blocked */ }
  if (arrived === view) {
    toast(view === 'dor'
      ? 'This is the DOR board. Take its tour anytime from Take the tour.'
      : 'This is Home. Take its tour anytime from How it works.');
  }
  // Every page starts its own short tour on the first visit (the Weekly review's and the Organization's
  // are four and three steps); How it works runs it again.
  if (ask === 'off' || parseRoute().view !== 'board' || isTourOpen()) return;
  // A pilot board never starts a tour on its own; How it works and Take the tour still do.
  // A demo copy offers the 5-minute demo instead (its banner); How it works still runs each page's tour.
  if (ask === '1' || (!cloud.BOARD && !isDemo() && !tourSeen(view))) {
    runTour();
    if (ask === '1') {
      // ?tour=1 is for this visit only: a reload or a shared link won't re-run it.
      params.delete('tour');
      history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
    }
  }
}

init();
