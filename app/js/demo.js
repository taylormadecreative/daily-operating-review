// Is this a copy made for showing people the product, and whose name is on it?
//
// The demo-only parts (the 5-minute demo, the link maker, the closing screen) show in three places:
//   - a sample board on the pilot site (a board named "Sample …": store.js says so when it loads),
//   - the CEO copy (its build sets window.DOR_DEMO),
//   - this machine with ?demo=1 in the address (for building and testing).
// A real plant's board never shows them, and a link can never rename it.

import * as cloud from './cloud.js?v=20261215-140707';

/** Where "Bring this to your plant" goes. */
export const CONTACT_URL = 'https://www.linkedxl.com';

const NAME_MAX = 60;

let sampleBoard = false;
/** store.js: the board that just loaded is a sample board. */
export const markSampleBoard = (yes) => { sampleBoard = Boolean(yes); };

const localDemo = (() => {
  try {
    if (cloud.BOARD || !['localhost', '127.0.0.1'].includes(location.hostname)) return false;
    if (new URLSearchParams(location.search).get('demo') === '1') sessionStorage.setItem('pilot.demoMode', '1');
    return sessionStorage.getItem('pilot.demoMode') === '1';
  } catch {
    return false;
  }
})();

/** Do the demo-only parts show here? */
export const isDemo = () => (typeof window !== 'undefined' && window.DOR_DEMO === true) || sampleBoard || localDemo;
/** A sample board: its numbers are made up and fill in by themselves. */
export const isSample = () => sampleBoard;

/** A company's name as it will be shown: trimmed, inner spaces collapsed, cut at 60. null when there is none. */
export function cleanName(raw) {
  const name = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return name || null;
}

/** The company name a link asks for ("?plant=Acme%20Foods"), or null. */
export const prospectName = (search = location.search) => cleanName(new URLSearchParams(search).get('plant'));

/** The name to show in place of the plant's, or null: only where the demo-only parts show. */
export const prospect = () => (isDemo() ? prospectName() : null);

/** A link that opens this demo under a company's name. '' when the name is empty. */
export function prospectLink(name) {
  const clean = cleanName(name);
  if (!clean) return '';
  const board = cloud.BOARD ? `b=${cloud.BOARD}&` : '';
  return new URL(`./?${board}view=dor&plant=${encodeURIComponent(clean)}`, location.href).href;
}
