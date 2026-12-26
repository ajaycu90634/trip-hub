// Trip Hub: start-up, the floating tab bar, and drawing whichever screen is showing.
// Testing switches in the address: ?nosw runs without the offline copy, ?still turns animations off.
import { h, icon, reducedMotion } from './util.js';
import { fixNames } from './names.js';
import { S, APP_VERSION, load, tidyNames, setRenderer, setNavigator, runMounts, refreshStorage, people, personIndex, fileCounts } from './store.js';
import { avatar, iconChip, openSheet } from './ui.js';
import { viewToday, viewPlan, viewLists } from './views.js';
import { viewDocs, viewMoney, viewSettings } from './views2.js';
import { expenseSheet, scanReceipt } from './expenses.js';
import { addDocuments, bookingSheet } from './documents.js';
import { planSheet, listItemSheet } from './planner.js';
import { commandSheet } from './commandui.js';
import { dayEditSheet } from './dayeditor.js';
import { searchSheet } from './searchui.js';
import { importFiles } from './data.js';
import { registerSW } from './swclient.js';
import { startSync, onSyncStatus, connectWithCode, runSync, setupCode } from './sync.js';

const TABS = [['today', 'Today'], ['plan', 'Plan'], ['lists', 'Lists'], ['docs', 'Docs'], ['money', 'Money']];
const VIEWS = { today: viewToday, plan: viewPlan, lists: viewLists, docs: viewDocs, money: viewMoney, settings: viewSettings };
const TITLES = { plan: 'Plan', lists: 'Checklists', docs: 'Bookings & files', money: 'Money', settings: 'Settings' };
const $ = (sel) => document.querySelector(sel);

function buildChrome() {
  $('#tabs').replaceChildren(...TABS.map(([id, label]) =>
    h('button', { type: 'button', 'data-tab': id, onclick: () => go(id, { restore: true }) }, icon(id, 21), h('span', null, label))));
  $('#fab').replaceChildren(icon('plus', 24));
  $('#fab').addEventListener('click', quickAdd);
  $('#me-btn').addEventListener('click', () => go(S.tab === 'settings' ? S.prevTab : 'settings'));
  $('#search-btn').replaceChildren(icon('search', 19));
  $('#search-btn').addEventListener('click', () => searchSheet());
  $('#view').addEventListener('scroll', onScroll, { passive: true });
}

function onScroll() {
  $('#bar').classList.toggle('scrolled', $('#view').scrollTop > 44);
}

/** Moves to a tab. The tab bar restores where you were; links inside a screen start at the top. */
function go(tab, { restore = false } = {}) {
  const view = $('#view');
  if (!S.trip && tab !== 'settings') tab = 'today'; // nothing else to show before a trip exists
  if (tab === S.tab) {
    if (restore) view.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
    else render({ top: true });
    return;
  }
  S.scroll[S.tab] = view.scrollTop;
  if (!restore) S.scroll[tab] = 0;
  if (S.tab !== 'settings') S.prevTab = S.tab;
  const order = (t) => { const i = TABS.findIndex(([id]) => id === t); return i < 0 ? 99 : i; };
  document.documentElement.dataset.dir = order(tab) >= order(S.tab) ? 'fwd' : 'back';
  S.tab = tab;
  render({ nav: true });
}

function paintChrome() {
  for (const b of document.querySelectorAll('#tabs button')) {
    if (b.dataset.tab === S.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  // The highlight behind the tabs slides to the current one, and fades out in Settings.
  const at = TABS.findIndex(([id]) => id === S.tab);
  if (at >= 0) $('#tabs').style.setProperty('--i', String(at));
  $('#tabs').style.setProperty('--on', at >= 0 ? '1' : '0');
  $('#bar-title').textContent = S.tab === 'today' ? (S.trip?.meta.title || 'Trip Hub') : TITLES[S.tab];
  const me = S.settings.me;
  const inSettings = S.tab === 'settings';
  const meBtn = $('#me-btn');
  meBtn.replaceChildren(inSettings ? icon('close', 20) : me && people().includes(me) ? avatar(me, personIndex(me)) : icon('settings', 20));
  meBtn.setAttribute('aria-label', inSettings ? 'Close settings' : 'Settings');
  meBtn.classList.toggle('plain', inSettings || !me);
  // A small dot on the button shows sync at a glance: green up to date, amber waiting, red needs attention.
  const sy = S.sync;
  const fc = sy.on ? fileCounts() : null;
  meBtn.dataset.sync = !sy.on || inSettings ? '' : sy.state === 'error' ? 'error' : sy.pending || sy.state === 'offline' || sy.state === 'waiting' || fc.sending || fc.arriving ? 'waiting' : 'ok';
  // Until this phone has a trip there is one setup screen, so the tab bar would only repeat it.
  $('#search-btn').hidden = !S.trip || inSettings; // search sits beside Settings on every tab
  $('#dock').hidden = !S.trip;
  $('#fab').hidden = !S.trip || inSettings;
  $('#dock').classList.toggle('solo', inSettings);
}

function render({ nav = false, top = false } = {}) {
  const view = $('#view');
  const paint = () => {
    const kept = {};
    if (!nav && !top) for (const el of view.querySelectorAll('[data-scroll-key]')) kept[el.dataset.scrollKey] = el.scrollTop;
    const y = nav ? (S.scroll[S.tab] || 0) : top ? 0 : view.scrollTop;
    view.className = 'view-' + S.tab + (nav ? ' enter' : '');
    view.replaceChildren(...[VIEWS[S.tab]()].flat(Infinity).filter(Boolean));
    paintChrome();
    view.scrollTop = y;
    runMounts();
    for (const el of view.querySelectorAll('[data-scroll-key]')) if (kept[el.dataset.scrollKey]) el.scrollTop = kept[el.dataset.scrollKey];
    onScroll();
  };
  if (nav && document.startViewTransition && !reducedMotion()) document.startViewTransition(paint);
  else paint();
}

/** The + button: the things people add most. */
function quickAdd() {
  const tile = (label, sub, name, tone, run) => h('button', { type: 'button', class: 'tilebtn', onclick: () => { s.close(); run(); } },
    iconChip(name, tone, 19), h('span', { class: 'row-title' }, label), h('span', { class: 'row-sub' }, sub));
  const s = openSheet('Add', [h('div', { class: 'tilegrid' },
    h('button', { type: 'button', class: 'tilebtn wide', onclick: () => { s.close(); commandSheet(); } },
      iconChip('mic', 'blue', 20), h('span', { class: 'grow' }, h('span', { class: 'row-title' }, 'Tell Trip Hub'), h('span', { class: 'row-sub' }, 'Say or type it: "done Westminster Abbey", "spent 12 pounds on lunch"')), icon('right', 18)),
    tile('Scan receipt', 'A photo fills in the amount', 'camera', 'blue', () => scanReceipt()),
    tile('Add expense', 'Type it in yourself', 'plus', 'green', () => expenseSheet({})),
    tile('Add to plan', 'Something to do or see', 'plan', 'teal', () => planSheet({})),
    tile('Checklist item', 'To do, packing or a day', 'lists', 'pink', () => listItemSheet()),
    tile('Add files', 'Tickets and confirmations', 'clip', 'violet', () => addDocuments({})),
    tile('Add booking', 'Something new to book', 'ticket', 'amber', () => bookingSheet(null)))]);
}

async function boot() {
  // For testing: add ?still to the address to switch every animation off.
  if (new URLSearchParams(location.search).has('still')) document.documentElement.setAttribute('data-still', '');
  buildChrome();
  setRenderer(render);
  setNavigator(go);
  try {
    await load();
    await tidyNames();
  } catch (err) {
    $('#view').replaceChildren(h('section', { class: 'card' }, h('h2', null, 'Storage is not available'),
      h('p', null, 'Trip Hub could not open its storage on this phone. If you are in Private Browsing, switch it off and reopen the app.'),
      h('p', { class: 'muted small' }, String(err?.message || err))));
    return;
  }
  render();
  registerSW();
  refreshStorage();
  onSyncStatus(() => {
    paintChrome();
    const a = document.activeElement;
    const typing = a && a.closest?.('#view') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
    // The first screen also shows whether sync is connected.
    if ((S.tab === 'settings' || !S.trip || (S.tab === 'docs' && S.docsTab === 'Files')) && !typing) render();
  });
  startSync();
}

// Dictation can misspell a traveller's name. The box itself is put right when you leave it, never while the
// microphone may still be on. What is read from it, and what is saved, is right from the start.
document.addEventListener('focusout', (e) => {
  const el = e.target;
  const text = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type === 'text');
  if (!text || !el.classList.contains('input') || el.classList.contains('mono') || el.getAttribute('autocapitalize') === 'words') return;
  const next = fixNames(el.value, people());
  if (next === el.value) return;
  el.value = next;
  el.dispatchEvent(new Event('input', { bubbles: true }));
});

window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); });
// Coming back to the app refreshes "Now" and "Next", unless a form or document is open.
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.trip && !$('#sheet-root').children.length && $('#overlay').hidden) render(); });

// A small handle for testing from the browser console.
globalThis.TripHub = { importFiles, addDocuments, scanFile: (file, seed = {}) => expenseSheet(seed, { receiptFile: file }), go, version: APP_VERSION,
  command: commandSheet, search: searchSheet, editDay: dayEditSheet,
  sync: { join: connectWithCode, now: () => runSync({ manual: true }), code: setupCode, status: () => ({ ...S.sync }) } };

boot();
