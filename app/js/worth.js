// "What is a miss worth?": one dollar box for every measure on the board. A value saves as it's typed,
// stays on this device, and from then on every off-goal result for that measure shows its cost
// (js/value.js does the math; the app ships no values).

import { esc } from './ui.js?v=20261215-140707';
import { getMonth, kpiRowsFor, readValues, writeValue, boardDay } from './store.js?v=20261215-140707';
import { valueLabel, cleanValue, valueProblem, dayCosts, moneyInline, money } from './value.js?v=20261215-140707';
import { plainLabel, formatDayMedium } from './format.js?v=20261215-140707';

let dlg = null;
let returnTo = null;
let opts = { onChange: () => {}, getDay: null };

const rowsOf = (month) => month.functions.flatMap((fn) => kpiRowsFor(fn).map((row) => ({ fn, row })));
const shownValue = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'sheet worth';
  dlg.id = 'worth';
  dlg.setAttribute('aria-labelledby', 'worth-title');
  dlg.innerHTML = `
    <div class="sheet-panel">
      <div class="sheet-head">
        <h2 class="sheet-title" id="worth-title" tabindex="-1">What is a miss worth?</h2>
        <div class="sheet-tools"><button class="btn btn--secondary" type="button" data-worth-close>Done</button></div>
      </div>
      <div class="worth-body" data-worth-body></div>
    </div>`;
  document.body.append(dlg);
  dlg.querySelector('[data-worth-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    const to = returnTo;
    returnTo = null;
    if (to?.isConnected) to.focus({ preventScroll: true });
  });
  dlg.addEventListener('input', (e) => { if (e.target.matches('[data-worth-input]')) commit(e.target); });
  // Leaving a box tidies what it shows ("12.3456" reads "12.35", the value that was saved).
  dlg.addEventListener('change', (e) => {
    const box = e.target.closest?.('[data-worth-input]');
    if (!box) return;
    const n = cleanValue(box.value);
    if (n !== null) box.value = shownValue(n);
  });
}

/** Save a box as it's typed: a good value saves, an empty box clears it, anything else is refused beside the box. */
function commit(box) {
  const key = box.dataset.worthInput;
  const text = box.value.trim();
  const err = dlg.querySelector(`[data-worth-error="${CSS.escape(key)}"]`);
  const problem = valueProblem(text);
  box.setAttribute('aria-invalid', problem ? 'true' : 'false');
  if (err) { err.textContent = problem; err.hidden = !problem; }
  if (problem) return; // nothing is saved; the last good value stays
  const n = text ? cleanValue(text) : null;
  if ((readValues()[key] ?? null) === n) return;
  writeValue(key, n);
  drawTotal();
  opts.onChange();
}

function day(month) {
  const d = opts.getDay?.();
  return Number.isInteger(d) ? d : boardDay(month);
}

function drawTotal() {
  const month = getMonth();
  const d = day(month);
  const total = dayCosts(month, d, readValues()).total;
  const p = dlg.querySelector('[data-worth-total]');
  if (!p) return;
  p.hidden = total === null;
  p.textContent = total === null ? '' : `At these values, misses on ${formatDayMedium(month, d)} cost ${moneyInline(total)}.`;
}

function draw() {
  const month = getMonth();
  const values = readValues();
  const rows = rowsOf(month);
  const body = dlg.querySelector('[data-worth-body]');
  if (!rows.length) {
    body.innerHTML = '<p class="worth-lead">This board has no measures yet. Add one in Board setup, then put a value on it here.</p>';
    return;
  }
  body.innerHTML = `
    <p class="worth-lead">Type what one unit of each gap costs your plant. From then on, every off-goal result for that measure shows its cost.</p>
    <ul class="worth-list">
      ${rows.map(({ fn, row }, i) => {
        const v = values[row.id];
        const id = `worth-${i}`;
        return `
        <li class="worth-row" data-worth-row="${esc(row.id)}">
          <div class="worth-what">
            <p class="worth-fn">${esc(fn.name)}</p>
            <p class="worth-kpi">${esc(plainLabel(row.kpiDaily))}</p>
          </div>
          <div class="worth-field">
            <label for="${id}">Dollars ${esc(valueLabel(row.kpiDaily))}</label>
            <span class="worth-box"><input id="${id}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="16"
              data-worth-input="${esc(row.id)}" value="${v ? esc(shownValue(v)) : ''}" aria-describedby="${id}-err" aria-invalid="false"></span>
            <p class="worth-error" id="${id}-err" data-worth-error="${esc(row.id)}" role="alert" hidden></p>
          </div>
        </li>`;
      }).join('')}
    </ul>
    <p class="worth-total" data-worth-total hidden></p>
    <p class="worth-note">Costs are estimates: the gap times your value. Your values stay on this device.</p>`;
  drawTotal();
}

export const isWorthOpen = () => Boolean(dlg?.open);

export function openWorth(from = document.activeElement) {
  if (!dlg) build();
  if (dlg.open) return;
  returnTo = from instanceof HTMLElement ? from : null;
  draw();
  dlg.showModal();
  dlg.querySelector('#worth-title').focus({ preventScroll: true });
}

export function closeWorth() { if (dlg?.open) dlg.close(); }

/** "Misses on Fri, Feb 27 cost about $27,146 at your values." with Change values; or the quiet ask when no value is set. */
export function dayCostNote(month, d, { tag = 'p', cls = 'cost-note' } = {}) {
  const values = readValues();
  const total = dayCosts(month, d, values).total;
  if (total !== null) {
    return `<${tag} class="${cls}" data-cost-day>Misses on ${esc(formatDayMedium(month, d))} cost <strong>${esc(moneyInline(total))}</strong> at your values. <button class="btn--text" type="button" data-open-worth>Change values</button></${tag}>`;
  }
  return '';
}

/** The quiet way in, shown where no value is set yet. */
export const worthAsk = ({ tag = 'p' } = {}) => `<${tag} class="cost-ask" data-cost-ask><button class="btn--text" type="button" data-open-worth>Put a dollar value on misses</button></${tag}>`;

export { money };

/** Adds "What is a miss worth?" to the Menu and opens the sheet from any [data-open-worth]. onChange redraws the page. */
export function initWorth({ onChange, getDay } = {}) {
  opts = { onChange: onChange ?? (() => {}), getDay: getDay ?? null };
  const menu = document.getElementById('dor-menu');
  if (menu && !menu.querySelector('[data-open-worth]')) {
    const btn = document.createElement('button');
    btn.className = 'menu-item';
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.dataset.openWorth = '';
    btn.textContent = 'What is a miss worth?';
    const before = menu.querySelector('[data-off-only-menu]') ?? menu.querySelector('[data-start-tour]');
    if (before) before.before(btn);
    else menu.append(btn);
  }
  document.addEventListener('click', (e) => {
    const from = e.target.closest('[data-open-worth]');
    if (!from) return;
    e.preventDefault();
    menu?.hidePopover?.();
    const drawer = document.getElementById('drawer');
    if (drawer?.open && from.closest('#drawer')) drawer.close();
    openWorth(from.closest('#dor-menu') ? document.querySelector('[data-topbar-more]') : from.closest('#drawer') ? document.querySelector('[data-open-drawer]') : from);
  });
}
