// The 5-minute demo, and "Make a link for a company". Both show only where the demo-only parts do
// (js/demo.js): a sample board, the CEO copy, or this machine with ?demo=1.
//
// The demo is a bar fixed to the bottom of the page: a title, a few words, "Step 3 of 8", and Back,
// Next and End. Next goes to the step's page. Every sentence is built from the board as it stands,
// so it is right on any day. The bar steps aside while a sheet or the meeting is open.
//
// ctx = { getMonth, getDay, openClosing }

import { esc } from './ui.js?v=20261215-140707';
import * as cloud from './cloud.js?v=20261215-140707';
import { pageHref } from './shell.js?v=20261215-140707';
import { boardSummary, ON } from './status.js?v=20261215-140707';
import { needsSummary } from './board.js?v=20261215-140707';
import { weekModel, weekWorth } from './wor.js?v=20261215-140707';
import { dayCosts, moneyInline } from './value.js?v=20261215-140707';
import { readValues, earlierOf } from './store.js?v=20261215-140707';
import { realityChecks } from './reality.js?v=20261215-140707';
import { listActions } from './actions.js?v=20261215-140707';
import { isDemo, prospectLink } from './demo.js?v=20261215-140707';

let ctx = { getMonth: () => null, getDay: () => 1, openClosing: () => false };
let bar = null;
let banner = null;
let maker = null;
let makerReturn = null;

const quiet = (fn, otherwise = null) => { try { return fn(); } catch { return otherwise; } };
const canEdit = () => !cloud.BOARD || cloud.isUnlocked();
const names = (list) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** The steps. view: the page a step is on. text(month, day) is read from the board as it stands. */
export const STORY_STEPS = [
  {
    id: 'morning', view: 'dor', title: 'Every morning, one screen',
    text: (month, day) => {
      const t = boardSummary(month, day).yesterday;
      const waiting = t.missing.length ? ` ${t.missing.length} ${t.missing.length === 1 ? 'function has' : 'functions have'} not entered yet.` : '';
      return `Each function enters one number. The board works out the status: ${t[ON]} of ${t.total} on track.${waiting} Nobody types a color.`;
    },
  },
  {
    id: 'answer', view: 'dor', title: 'Every miss needs an answer',
    text: (month, day) => {
      const list = needsSummary(month, day).list;
      if (!list.length) return 'A red block needs an owner and a next step. Today every miss has both: read them in the Issue and Action columns.';
      const who = names([...new Set(list.map((x) => x.fn.name))]);
      return `A red block needs an owner and a next step. ${who} still ${list.length === 1 ? 'has' : 'have'} none. ${canEdit() ? 'Press Add action and give it one.' : 'Unlock to edit, then press Add action and give it one.'}`;
    },
  },
  {
    id: 'cost', view: 'dor', title: 'What a miss costs',
    text: (month, day) => {
      const total = dayCosts(month, day, readValues()).total;
      return total === null
        ? 'Press Put a dollar value on misses, above the board. Type what a part, an hour or an event costs you, and every red block shows its cost.'
        : `At your values, the misses on this day cost ${moneyInline(total)}. Each red block shows its own share. Change values to try another number.`;
    },
  },
  {
    id: 'week', view: 'wor', title: 'The week tells a different story',
    text: (month, day) => {
      const m = weekModel(month, day);
      const lead = m?.summary.lead ?? '';
      const check = quiet(() => realityChecks(month, day, earlierOf(month))[0]);
      const tail = check ? ` ${check.fn.name}: ${check.check.short.charAt(0).toLowerCase()}${check.check.short.slice(1)}. The board asks for a goal review.` : ' A function can meet its weekly goal and still miss days. Both show.';
      return `${lead}${tail}`;
    },
  },
  {
    id: 'math', view: 'wor', title: 'Open the math',
    text: () => 'Press View calculation on any measure. Every weekly number shows the days and the rule behind it.',
  },
  {
    id: 'room', view: 'wor', title: 'Run the room',
    text: () => 'Press Run weekly meeting. The slides walk safety, each function, the top gaps and the actions. Press Esc to come back.',
  },
  {
    id: 'prove', view: 'dor', title: 'Prove the fix',
    text: () => {
      const waiting = quiet(() => listActions().filter((a) => a.status === 'completed').length, 0);
      return waiting
        ? `Open the Action register. ${waiting === 1 ? 'One action is' : `${waiting} actions are`} Completed and waiting. It closes only when someone other than its owner verifies it.`
        : 'Open the Action register. An action moves from Open to In progress to Completed. It closes only when someone other than its owner verifies it and says what proves it worked.';
    },
  },
  {
    id: 'close', view: null, title: "That's the operating rhythm",
    text: () => 'The closing screen sums up the day, the week and what the misses cost.',
  },
];

/* ---------- State: this tab's place in the demo ---------- */

const scope = () => cloud.BOARD ?? 'local';

function readState() {
  try {
    const s = JSON.parse(sessionStorage.getItem('pilot.story.v1') ?? 'null');
    if (s && s.scope === scope() && Number.isInteger(s.step)) return { step: Math.max(0, Math.min(STORY_STEPS.length - 1, s.step)) };
  } catch { /* storage blocked: the demo lasts for this page */ }
  return memState;
}
let memState = null;
function writeState(state) {
  memState = state;
  try {
    if (state) sessionStorage.setItem('pilot.story.v1', JSON.stringify({ ...state, scope: scope() }));
    else sessionStorage.removeItem('pilot.story.v1');
  } catch { /* storage blocked */ }
}

export const isStoryOn = () => isDemo() && Boolean(readState());
export const storyStep = () => readState()?.step ?? null;

const seen = () => { try { return localStorage.getItem('pilot.story.seen.v1') === '1'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem('pilot.story.seen.v1', '1'); } catch { /* storage blocked */ } };

const currentView = () => document.documentElement.dataset.view ?? 'home';

/* ---------- The bar ---------- */

function buildBar() {
  bar = document.createElement('aside');
  bar.className = 'story-bar';
  bar.setAttribute('aria-label', '5-minute demo');
  bar.hidden = true;
  document.body.append(bar);
  bar.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-story]');
    if (!btn) return;
    const state = readState();
    if (!state) return;
    if (btn.dataset.story === 'end') { endStory(); return; }
    if (btn.dataset.story === 'go') { goToStep(state.step, { force: true }); return; }
    goToStep(state.step + (btn.dataset.story === 'back' ? -1 : 1));
  });
  // The bar steps aside while a sheet, a menu sheet or the meeting is open: those are modal.
  const watch = new MutationObserver(syncBar);
  watch.observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ['open', 'class'] });
}

function syncBar() {
  if (!bar) return;
  const state = isDemo() ? readState() : null;
  const busy = Boolean(document.querySelector('dialog[open]')) || document.documentElement.classList.contains('is-meeting');
  const show = Boolean(state) && !busy;
  if (bar.hidden === show) bar.hidden = !show;
  document.documentElement.classList.toggle('has-story', show);
  if (show) document.documentElement.style.setProperty('--story-h', `${bar.offsetHeight}px`);
}

function drawBar() {
  if (!bar) buildBar();
  const state = readState();
  if (!state || !isDemo()) { syncBar(); return; }
  const step = STORY_STEPS[state.step];
  const month = ctx.getMonth();
  const here = step.view === null || step.view === currentView();
  const text = month ? quiet(() => step.text(month, ctx.getDay()), '') : '';
  const last = state.step === STORY_STEPS.length - 1;
  bar.innerHTML = `
    <div class="story-text" role="status">
      <p class="story-count">Step ${state.step + 1} of ${STORY_STEPS.length}</p>
      <p class="story-title">${esc(step.title)}</p>
      <p class="story-words">${esc(text)}${here ? '' : ' <button class="btn--text story-go" type="button" data-story="go">Go to this step\'s page</button>'}</p>
    </div>
    <div class="story-tools">
      <button class="btn btn--outline-light" type="button" data-story="back"${state.step === 0 ? ' aria-disabled="true"' : ''}>Back</button>
      ${last ? '<button class="btn btn--mint" type="button" data-story="go">Open the closing screen</button>' : '<button class="btn btn--mint" type="button" data-story="next">Next</button>'}
      <button class="btn btn--text story-end" type="button" data-story="end">End demo</button>
    </div>`;
  syncBar();
}

/** Move to a step: its page loads when it's another one; the last step opens the closing screen. */
function goToStep(n, { force = false } = {}) {
  if (n < 0 || n >= STORY_STEPS.length) return;
  const step = STORY_STEPS[n];
  writeState({ step: n });
  if (step.view === null) {
    drawBar();
    if (force || n === STORY_STEPS.length - 1) ctx.openClosing(bar.querySelector('[data-story="go"]'));
    return;
  }
  const month = ctx.getMonth();
  if (month && step.view !== currentView()) {
    location.assign(pageHref(month, ctx.getDay(), { view: step.view }));
    return;
  }
  drawBar();
  window.scrollTo({ top: 0 });
}

export function startStory() {
  if (!isDemo()) return false;
  markSeen();
  hideBanner();
  goToStep(0);
  return true;
}

export function endStory() {
  writeState(null);
  drawBar();
}

/* ---------- The first-visit banner ---------- */

function showBanner() {
  if (banner || seen() || readState()) return;
  const host = [...document.querySelectorAll('[data-scope]')].find((n) => n.offsetParent !== null);
  if (!host) return;
  banner = document.createElement('p');
  banner.className = 'story-banner';
  banner.dataset.storyBanner = '';
  banner.innerHTML = '<span>New here? Take the 5-minute demo.</span> <button class="btn btn--primary" type="button" data-start-story>Start</button> <button class="btn btn--text" type="button" data-story-later>Not now</button>';
  host.after(banner);
}
function hideBanner() { banner?.remove(); banner = null; }

/* ---------- Make a link for a company ---------- */

function buildMaker() {
  maker = document.createElement('dialog');
  maker.className = 'sheet sheet--narrow link-maker';
  maker.id = 'link-maker';
  maker.setAttribute('aria-labelledby', 'link-maker-title');
  maker.innerHTML = `
    <div class="sheet-panel">
      <div class="sheet-head">
        <h2 class="sheet-title" id="link-maker-title" tabindex="-1">Make a link for a company</h2>
        <div class="sheet-tools"><button class="btn btn--secondary" type="button" data-maker-close>Close</button></div>
      </div>
      <form class="unlock-form" data-maker-form novalidate>
        <p class="unlock-text">The link opens this demo with the company's name on it. The numbers stay the sample plant's.</p>
        <div class="su-field">
          <label for="maker-name">Company name</label>
          <input id="maker-name" type="text" maxlength="60" autocomplete="off" spellcheck="false" data-maker-name>
        </div>
        <div class="su-field">
          <label for="maker-link">Link</label>
          <input id="maker-link" type="text" readonly data-maker-link placeholder="Type a name above">
        </div>
        <div class="unlock-actions">
          <button class="btn btn--primary" type="submit" data-maker-copy disabled>Copy link</button>
          <a class="btn btn--secondary" data-maker-open target="_blank" rel="noopener" hidden>Open it</a>
        </div>
        <p class="su-error" data-maker-msg role="status" hidden></p>
      </form>
    </div>`;
  document.body.append(maker);
  const name = maker.querySelector('[data-maker-name]');
  const link = maker.querySelector('[data-maker-link]');
  const copy = maker.querySelector('[data-maker-copy]');
  const open = maker.querySelector('[data-maker-open]');
  const msg = maker.querySelector('[data-maker-msg]');
  const sync = () => {
    const url = prospectLink(name.value);
    link.value = url;
    copy.disabled = !url;
    open.hidden = !url;
    if (url) open.href = url;
    msg.hidden = true;
  };
  name.addEventListener('input', sync);
  link.addEventListener('focus', () => link.select());
  maker.querySelector('[data-maker-close]').addEventListener('click', () => maker.close());
  maker.addEventListener('click', (e) => { if (e.target === maker) maker.close(); });
  maker.addEventListener('close', () => {
    const to = makerReturn;
    makerReturn = null;
    if (to?.isConnected) to.focus({ preventScroll: true });
  });
  let timer = null;
  maker.querySelector('[data-maker-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = prospectLink(name.value);
    if (!url) return;
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch { ok = false; }
    if (!ok) {
      // No clipboard here (an older browser, or it said no): the link is selected, ready to copy by hand.
      link.focus();
      link.select();
      msg.textContent = 'Copying is blocked in this browser. The link is selected: copy it from the box.';
      msg.hidden = false;
      return;
    }
    copy.textContent = 'Copied';
    clearTimeout(timer);
    timer = setTimeout(() => { copy.textContent = 'Copy link'; }, 2000);
  });
}

export function openLinkMaker(from = document.activeElement) {
  if (!isDemo()) return false;
  if (!maker) buildMaker();
  if (maker.open) return true;
  makerReturn = from instanceof HTMLElement ? from : null;
  maker.showModal();
  maker.querySelector('[data-maker-name]').focus();
  return true;
}

/* ---------- Start ---------- */

function menuItem(menu, attr, text) {
  if (!menu || menu.querySelector(`[data-${attr}]`)) return;
  const btn = document.createElement('button');
  btn.className = 'menu-item';
  btn.type = 'button';
  btn.setAttribute('role', 'menuitem');
  btn.setAttribute(`data-${attr}`, '');
  btn.textContent = text;
  const before = menu.querySelector('[data-start-tour]');
  if (before) before.before(btn);
  else menu.append(btn);
}

/** The page drew again (a number saved, a value typed, the board unlocked): the bar's words follow. */
export function refreshStory() {
  if (isDemo() && readState()) drawBar();
}

export function initStory(c) {
  ctx = { ...ctx, ...c };
  if (!isDemo()) return;
  const menu = document.getElementById('dor-menu');
  menuItem(menu, 'start-story', '5-minute demo');
  menuItem(menu, 'open-link-maker', 'Make a link for a company');
  const fromMenu = (from) => {
    menu?.hidePopover?.();
    const drawer = document.getElementById('drawer');
    if (drawer?.open && from.closest('#drawer')) drawer.close();
    return from.closest('#dor-menu') ? document.querySelector('[data-topbar-more]') : from.closest('#drawer') ? document.querySelector('[data-open-drawer]') : from;
  };
  document.addEventListener('click', (e) => {
    const start = e.target.closest('[data-start-story]');
    if (start) { e.preventDefault(); fromMenu(start); startStory(); return; }
    const later = e.target.closest('[data-story-later]');
    if (later) { e.preventDefault(); markSeen(); hideBanner(); return; }
    const link = e.target.closest('[data-open-link-maker]');
    if (link) { e.preventDefault(); openLinkMaker(fromMenu(link)); }
  });
  drawBar();
  showBanner();
}
