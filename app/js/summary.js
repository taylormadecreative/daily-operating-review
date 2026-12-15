// The weekly summary (one page, built to print on Letter) and the closing screen.
//
// The summary is for every copy: the week's headline, a row for each measure, what it cost at the
// values typed on this device, any goal reality check, what still needs an action, and the open
// actions by state. The closing screen is demo-only (js/demo.js): where the 5-minute demo ends.
// Every figure is read from the same functions the pages use.
//
// ctx = { getMonth, getDay }

import { esc, statusMarkup } from './ui.js?v=20261215-140707';
import * as cloud from './cloud.js?v=20261215-140707';
import { weekModel, weekWorth, weekLabel, resultWord } from './wor.js?v=20261215-140707';
import { weeklyPair } from './weekly.js?v=20261215-140707';
import { boardSummary, ON, NO_GOAL } from './status.js?v=20261215-140707';
import { plainLabel, formatDayMedium } from './format.js?v=20261215-140707';
import { listActions } from './actions.js?v=20261215-140707';
import { isOpenAction } from './action-state.js?v=20261215-140707';
import { plantName } from './board.js?v=20261215-140707';
import { costFor, moneyWords, moneyInline } from './value.js?v=20261215-140707';
import { realityMarkup } from './reality.js?v=20261215-140707';
import { isDemo, isSample, CONTACT_URL } from './demo.js?v=20261215-140707';

let ctx = { getMonth: () => null, getDay: () => 1 };
let sheet = null;
let closing = null;
const returnTo = new WeakMap();

const model = () => {
  const month = ctx.getMonth();
  return month ? weekModel(month, ctx.getDay()) : null;
};

/**
 * What the summary and the closing screen say, from a week's model.
 * -> { plant, week, headline, rows, hasCost, total, reality, needs, actionCounts, printedOn }
 */
export function summaryFacts(m) {
  const w = weekWorth(m);
  const rows = m.fns.flatMap((f) => f.rows.map((e) => {
    const r = e.result;
    const kpi = e.row.kpiDaily;
    const pair = weeklyPair(r.effective, r.goalVaries ? null : r.goal, kpi, r.rule, { entered: r.mode !== 'AUTO' });
    return {
      key: e.key,
      fn: f.fn.name,
      owner: f.fn.owner ?? '',
      measure: plainLabel(kpi),
      actual: pair.actual,
      rest: r.goalVaries ? 'goal changed during the week' : pair.rest ?? '',
      status: r.goalVaries ? NO_GOAL : r.status,
      word: resultWord(r, kpi),
      kpi,
      provisional: r.provisional,
      days: r.marks.length ? `${r.met} of ${r.marks.filter((x) => x.status !== 'not-reached').length}` : '',
      cost: costFor(w.costs, e.key),
      needs: e.needs,
    };
  }));
  const open = listActions().filter(isOpenAction);
  const count = (s) => open.filter((a) => a.status === s).length;
  return {
    plant: plantName(m.month),
    week: weekLabel(m.week),
    headline: m.summary.lead,
    rows,
    hasCost: rows.some((r) => r.cost !== null),
    total: w.costs.total,
    reality: w.reality,
    needs: rows.filter((r) => r.needs).map((r) => (rows.filter((x) => x.fn === r.fn).length > 1 ? `${r.fn}, ${r.measure}` : r.fn)),
    actionCounts: { open: count('open'), inProgress: count('in-progress'), completed: count('completed'), total: open.length },
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function pageMarkup(f) {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const head = `<tr><th scope="col">Function</th><th scope="col">Owner</th><th scope="col">Measure</th><th scope="col" class="sum-num">This week</th><th scope="col">Status</th><th scope="col" class="sum-num">Days on track</th>${f.hasCost ? '<th scope="col" class="sum-num">Cost</th>' : ''}</tr>`;
  const body = f.rows.map((r) => `<tr data-sum-row="${esc(r.key)}">
      <th scope="row">${esc(r.fn)}</th>
      <td>${esc(r.owner)}</td>
      <td>${esc(r.measure)}</td>
      <td class="sum-num"><span class="sum-fig">${esc(r.actual ?? 'Not entered')}</span>${r.rest ? ` <span class="sum-rest">${esc(r.rest)}</span>` : ''}</td>
      <td>${statusMarkup(r.status, { tag: 'span', kpi: r.kpi, word: r.word })}${r.provisional ? ' <span class="sum-rest">provisional</span>' : ''}</td>
      <td class="sum-num">${esc(r.days)}</td>
      ${f.hasCost ? `<td class="sum-num" data-sum-cost>${r.cost === null ? '' : esc(moneyWords(r.cost))}</td>` : ''}
    </tr>`).join('');
  const foot = f.hasCost && f.total !== null
    ? `<tfoot><tr><th scope="row" colspan="6">Off-goal results this week, at your values</th><td class="sum-num" data-sum-total>${esc(moneyWords(f.total))}</td></tr></tfoot>`
    : '';
  const c = f.actionCounts;
  const actions = c.total
    ? `${plural(c.total, 'open action', 'open actions')}: ${[c.open ? `${c.open} open` : '', c.inProgress ? `${c.inProgress} in progress` : '', c.completed ? `${c.completed} completed, waiting for a verifier` : ''].filter(Boolean).join(', ')}.`
    : 'No open actions in the Action register.';
  return `<article class="sum-page" data-sum-page>
      <p class="sum-kicker">${esc(f.plant)} · Weekly Operating Review${isSample() ? ' · Sample data' : ''}</p>
      <h3 class="sum-title">${esc(f.week)}</h3>
      <p class="sum-headline" data-sum-headline>${esc(f.headline)}</p>
      <div class="sum-scroll" tabindex="0" role="group" aria-label="This week by measure">
        <table class="sum-table">
          <thead>${head}</thead>
          <tbody>${body}</tbody>
          ${foot}
        </table>
      </div>
      ${f.reality.length ? `<div class="sum-block">${f.reality.map((x) => realityMarkup(x.check, { fnName: x.fn.name })).join('')}</div>` : ''}
      <div class="sum-block">
        <p class="sum-line" data-sum-needs><strong>Still needs an action:</strong> ${f.needs.length ? `${esc(f.needs.join(', '))}.` : 'nothing. Every off-goal result has a next step.'}</p>
        <p class="sum-line" data-sum-actions><strong>Actions:</strong> ${esc(actions)}</p>
      </div>
      <p class="sum-foot">Printed from LinkedXL OS on ${esc(today)}.${f.hasCost ? ' Costs are estimates: the gap times the value typed for each measure.' : ''}${cloud.BOARD ? '' : ' This demo saves on this device.'}</p>
    </article>`;
}

function buildSheet() {
  sheet = document.createElement('dialog');
  sheet.className = 'sheet sheet--wide summary';
  sheet.id = 'summary';
  sheet.setAttribute('aria-labelledby', 'summary-title');
  sheet.innerHTML = `
    <div class="sheet-panel">
      <div class="sheet-head">
        <h2 class="sheet-title" id="summary-title" tabindex="-1">Weekly summary</h2>
        <div class="sheet-tools">
          <button class="btn btn--primary" type="button" data-print-summary>Print</button>
          <button class="btn btn--secondary" type="button" data-summary-close>Close</button>
        </div>
      </div>
      <div class="sum-body" data-sum-body></div>
    </div>`;
  document.body.append(sheet);
  wire(sheet, '[data-summary-close]');
}

function wire(dlg, closeSel) {
  dlg.querySelector(closeSel).addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    const to = returnTo.get(dlg);
    returnTo.delete(dlg);
    if (to?.isConnected) to.focus({ preventScroll: true });
  });
}

function drawSheet() {
  const m = model();
  sheet.querySelector('[data-sum-body]').innerHTML = m
    ? pageMarkup(summaryFacts(m))
    : '<p class="sum-line">There is no week to sum up yet.</p>';
}

export const isSummaryOpen = () => Boolean(sheet?.open);

export function openSummary(from = document.activeElement) {
  if (!sheet) buildSheet();
  drawSheet();
  if (sheet.open) return;
  returnTo.set(sheet, from instanceof HTMLElement ? from : null);
  sheet.showModal();
  sheet.querySelector('#summary-title').focus({ preventScroll: true });
}

/** The page redrew under an open sheet (a value changed, a number was saved): the summary follows. */
export function refreshSummary() {
  if (sheet?.open) drawSheet();
  if (closing?.open) drawClosing();
}

/** Print the summary alone: a copy of the page goes on the document, and print styles hide the rest. */
export function printSummary() {
  const m = model();
  if (!m) return;
  document.querySelector('.sum-print')?.remove();
  const box = document.createElement('div');
  box.className = 'sum-print';
  box.innerHTML = pageMarkup(summaryFacts(m));
  document.body.append(box);
  const before = document.title;
  document.title = `${plantName(m.month)}, weekly summary, ${weekLabel(m.week)}`;
  document.documentElement.classList.add('sum-printing');
  const done = () => {
    document.documentElement.classList.remove('sum-printing');
    document.title = before;
    box.remove();
  };
  window.addEventListener('afterprint', done, { once: true });
  window.print();
}

/* ---------- The closing screen (demo only) ---------- */

function closingMarkup() {
  const month = ctx.getMonth();
  const day = ctx.getDay();
  const m = model();
  const sum = boardSummary(month, day).yesterday;
  const daily = sum.total ? `${sum[ON]} of ${sum.total} on track on ${formatDayMedium(month, day)}.` : 'No functions on the board yet.';
  const lines = [`<li data-close-daily><strong>Daily:</strong> ${esc(daily)}</li>`];
  if (m) {
    const f = summaryFacts(m);
    lines.push(`<li data-close-weekly><strong>Weekly:</strong> ${esc(f.headline)}</li>`);
    if (f.total !== null) lines.push(`<li data-close-cost><strong>Cost:</strong> misses this week cost ${esc(moneyInline(f.total))} at your values.</li>`);
    else lines.push('<li data-close-cost-ask><strong>Cost:</strong> not counted yet. <button class="btn--text" type="button" data-open-worth>Put a dollar value on misses</button></li>');
    const first = f.reality[0];
    if (first) lines.push(`<li data-close-reality><strong>Goal reality check:</strong> ${esc(first.fn.name)}: ${esc(first.check.short.charAt(0).toLowerCase() + first.check.short.slice(1))}.</li>`);
  }
  const honest = isSample()
    ? 'This plant is a sample: its numbers are made up. Your board starts with your own functions, owners, measures and goals, and your team enters the numbers each morning.'
    : "This demo saves on this device. A plant's own board is shared: everyone sees the same numbers.";
  return `
    <p class="close-lead">One loop, every day and every week: a number, a status nobody types, an owner and a next step for every miss, and proof that the fix worked.</p>
    <ul class="close-list">${lines.join('')}</ul>
    <p class="close-note">${esc(honest)}</p>
    <div class="close-actions">
      <a class="btn btn--primary" href="${esc(CONTACT_URL)}" target="_blank" rel="noopener noreferrer" data-close-contact>Bring this to your plant</a>
      <button class="btn btn--secondary" type="button" data-print-summary>Print the weekly summary</button>
      ${cloud.BOARD ? '' : '<button class="btn btn--quiet" type="button" data-reset>Start the demo over</button>'}
    </div>`;
}

function buildClosing() {
  closing = document.createElement('dialog');
  closing.className = 'sheet closing';
  closing.id = 'closing';
  closing.setAttribute('aria-labelledby', 'closing-title');
  closing.innerHTML = `
    <div class="sheet-panel">
      <div class="sheet-head">
        <h2 class="sheet-title" id="closing-title" tabindex="-1">That's the operating rhythm.</h2>
        <div class="sheet-tools"><button class="btn btn--secondary" type="button" data-closing-close>Close</button></div>
      </div>
      <div class="close-body" data-close-body></div>
    </div>`;
  document.body.append(closing);
  wire(closing, '[data-closing-close]');
}

function drawClosing() { closing.querySelector('[data-close-body]').innerHTML = closingMarkup(); }

export const isClosingOpen = () => Boolean(closing?.open);

/** Opens only where the demo-only parts show. */
export function openClosing(from = document.activeElement) {
  if (!isDemo() || !ctx.getMonth()) return false;
  if (!closing) buildClosing();
  drawClosing();
  if (!closing.open) {
    returnTo.set(closing, from instanceof HTMLElement ? from : null);
    closing.showModal();
    closing.querySelector('#closing-title').focus({ preventScroll: true });
  }
  return true;
}

export function closeClosing() { if (closing?.open) closing.close(); }

function menuItem(menu, attr, text) {
  if (!menu || menu.querySelector(`[data-${attr}]`)) return;
  const btn = document.createElement('button');
  btn.className = 'menu-item';
  btn.type = 'button';
  btn.setAttribute('role', 'menuitem');
  btn.setAttribute(`data-${attr}`, '');
  btn.textContent = text;
  const before = menu.querySelector('[data-off-only-menu]') ?? menu.querySelector('[data-start-tour]');
  if (before) before.before(btn);
  else menu.append(btn);
}

export function initSummary(c) {
  ctx = { ...ctx, ...c };
  const menu = document.getElementById('dor-menu');
  menuItem(menu, 'open-summary', 'Weekly summary');
  if (isDemo()) menuItem(menu, 'open-closing', 'Finish the demo');
  const opener = (from) => {
    menu?.hidePopover?.();
    const drawer = document.getElementById('drawer');
    if (drawer?.open && from.closest('#drawer')) drawer.close();
    return from.closest('#dor-menu') ? document.querySelector('[data-topbar-more]') : from.closest('#drawer') ? document.querySelector('[data-open-drawer]') : from;
  };
  document.addEventListener('click', (e) => {
    const print = e.target.closest('[data-print-summary]');
    if (print) { e.preventDefault(); printSummary(); return; }
    const sum = e.target.closest('[data-open-summary]');
    if (sum) { e.preventDefault(); openSummary(opener(sum)); return; }
    const fin = e.target.closest('[data-open-closing]');
    if (fin) { e.preventDefault(); openClosing(opener(fin)); }
  });
}
