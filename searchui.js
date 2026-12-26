// The search screen: one box that looks through expenses, files, bookings, the plan and the checklists.
import * as M from './model.js';
import { h, icon, fmtDate, fmtBytes } from './util.js';
import { S, liveExpenses, liveDocs, bookings, planAll, allItems, isPlanDone, isDone, bothAmounts, tripDays, people, whereIs, go } from './store.js';
import { iconChip, openSheet } from './ui.js';
import { buildIndex, runSearch, queryTokens } from './search.js';
import { categoryIcon, bookingIcon } from './parts.js';
import { fixNames } from './names.js';
import { expenseSheet, settleSheet } from './expenses.js';
import { bookingSheet, openDoc, statusPill } from './documents.js';
import { planSheet } from './planner.js';
import { revealItem } from './bags.js';

const GROUPS = [['expense', 'Expenses'], ['file', 'Files'], ['booking', 'Bookings'], ['plan', 'Plan'], ['item', 'Checklists']];
const LIST_NAMES = { 'Pre-trip': 'To do', Packing: 'Packing' };
const day = (date) => fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' });

/** The text with the searched words picked out. */
function marked(text, tokens) {
  const s = String(text || '');
  const low = s.toLowerCase();
  const spans = [];
  for (const t of tokens) {
    if (/^\d/.test(t) && t.length < 2) continue;
    for (let i = low.indexOf(t); i >= 0; i = low.indexOf(t, i + t.length)) spans.push([i, i + t.length]);
  }
  if (!spans.length) return s;
  spans.sort((a, b) => a[0] - b[0]);
  const out = [];
  let at = 0;
  for (const [from, to] of spans) {
    if (from < at) continue;
    if (from > at) out.push(s.slice(at, from));
    out.push(h('mark', null, s.slice(from, to)));
    at = to;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}

export function searchSheet(initial = '') {
  if (!S.trip) return;
  let kind = 'all';
  let records = {};
  let index = [];

  // Read everything fresh, so a change made from a result shows when coming back.
  const load = () => {
    const days = tripDays();
    const plan = planAll().filter((p) => days.some((d) => d.date === p.date));
    const data = { expenses: liveExpenses(), docs: liveDocs(), bookings: bookings(), plan, items: allItems().map((i) => ({ ...i, where: whereIs(i) })) };
    records = Object.fromEntries(Object.entries({ expense: data.expenses, file: data.docs, booking: data.bookings, plan: data.plan, item: data.items }).map(([k, list]) => [k, new Map(list.map((r) => [r.id, r]))]));
    index = buildIndex({ ...data, listNames: LIST_NAMES });
  };

  const input = h('input', { class: 'search-input', type: 'search', placeholder: 'Search expenses, files, bookings…', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', 'aria-label': 'Search the trip', value: initial });
  const clear = h('button', { type: 'button', class: 'icon-btn small', 'aria-label': 'Clear the search', hidden: true, onclick: () => { input.value = ''; draw(); input.focus(); } }, icon('close', 16));
  const chips = h('div', { class: 'chips scroll', role: 'group', 'aria-label': 'What to search' });
  const out = h('div', { class: 'search-out', 'aria-live': 'polite' });

  const row = (chip, title, sub, right, run) => h('li', null, h('button', { type: 'button', class: 'rowitem', onclick: run },
    chip, h('div', { class: 'grow' }, h('div', { class: 'row-title' }, title), sub ? h('div', { class: 'row-sub' }, sub) : null), right || h('span', { class: 'chev' }, icon('right', 18))));

  function result(r, tokens) {
    const rec = records[r.kind].get(r.id);
    if (!rec) return null;
    if (r.kind === 'expense') {
      const settle = rec.category === M.SETTLEMENT;
      const [name, tone] = categoryIcon(rec.category);
      const amounts = bothAmounts(rec);
      const p = people();
      return row(iconChip(name, tone, 18), settle ? `${rec.paidBy} paid ${rec.paidBy === p[0] ? p[1] : p[0]} back` : marked(rec.desc || rec.category, tokens),
        marked([day(rec.date), rec.desc ? rec.category : null, rec.method || rec.paidBy].filter(Boolean).join(' · '), tokens),
        h('div', { class: 'row-amt' }, h('span', { class: 'amount' }, amounts.main), h('span', { class: 'amount-sub' }, amounts.other)),
        () => (settle ? settleSheet(rec) : expenseSheet(rec)));
    }
    if (r.kind === 'file') {
      const image = /^image\//.test(rec.type || '');
      return row(iconChip(image ? 'image' : 'file', image ? 'pink' : 'blue', 18), marked(rec.name, tokens), marked(`${rec.category} · ${fmtBytes(rec.size || 0)}`, tokens), null, () => openDoc(rec));
    }
    if (r.kind === 'booking') {
      const [name, tone] = bookingIcon(rec.type);
      return row(iconChip(name, tone, 18), marked(rec.item, tokens),
        marked([rec.date ? day(rec.date) : null, rec.ref ? 'Ref ' + rec.ref : null, rec.provider].filter(Boolean).join(' · ') || rec.type, tokens), statusPill(rec.status), () => bookingSheet(rec));
    }
    if (r.kind === 'plan') {
      return row(iconChip('plan', 'teal', 18), marked(rec.title, tokens), marked(`${day(rec.date)}${rec.time ? ' · ' + rec.time : ''}${isPlanDone(rec) ? ' · done' : ''}`, tokens), null, () => planSheet(rec));
    }
    const daily = /^Day \d+$/.test(rec.list);
    // Something packed shows the bag and the place it is in, which is usually what is being looked for.
    if (rec.list === 'Packing') {
      return row(iconChip(rec.where ? 'case' : 'lists', rec.where ? 'amber' : 'violet', 18), marked(rec.item + (rec.note ? ` (${rec.note})` : ''), tokens), marked([rec.where || 'Packing · not in a bag', isDone(rec.id) ? 'packed' : null].filter(Boolean).join(' · '), tokens), null,
        () => { s.close(); revealItem(rec); go('lists'); });
    }
    return row(iconChip('lists', 'violet', 18), marked(rec.item, tokens), `${daily ? `${rec.list} checklist` : (LIST_NAMES[rec.list] || rec.list)}${isDone(rec.id) ? ' · ticked' : ''}`, null, () => {
      s.close();
      S.listTab = daily ? 'Daily' : rec.list;
      if (daily && rec.date) S.viewDate = rec.date;
      go('lists');
    });
  }

  function draw() {
    const q = fixNames(input.value, people());
    const tokens = queryTokens(q);
    clear.hidden = !q;
    const all = tokens.length ? runSearch(index, q) : [];
    const countOf = (k) => (tokens.length ? all.filter((r) => r.kind === k).length : index.filter((e) => e.kind === k).length);
    chips.replaceChildren(...[['all', 'All', tokens.length ? all.length : null], ...GROUPS.map(([k, label]) => [k, label, countOf(k)])].map(([k, label, n]) =>
      h('button', { type: 'button', class: 'chip' + (kind === k ? ' on' : ''), 'aria-pressed': String(kind === k), onclick: () => { kind = k; draw(); } }, label, n != null ? h('span', { class: 'chip-n' }, String(n)) : null)));

    // Nothing typed: either a short guide, or everything of the chosen kind.
    if (!tokens.length) {
      if (kind === 'all') {
        const ref = bookings().find((b) => b.ref)?.ref;
        const tries = ['cash', 'hotel', ref, 'pdf', 'packing'].filter(Boolean);
        out.replaceChildren(h('div', { class: 'search-hint' },
          h('p', { class: 'muted small' }, 'Type a name, a place, an amount, a date, a booking reference or who paid. Or pick a kind above to browse it.'),
          h('div', { class: 'chips' }, tries.map((t) => h('button', { type: 'button', class: 'chip', onclick: () => { input.value = t; draw(); } }, t)))));
        return;
      }
      const list = index.filter((e) => e.kind === kind).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.at - a.at).slice(0, 80);
      out.replaceChildren(list.length ? h('ul', { class: 'rows' }, list.map((r) => result(r, []))) : h('p', { class: 'muted small' }, 'Nothing here yet.'));
      return;
    }
    if (!all.length) { out.replaceChildren(h('p', { class: 'muted' }, `Nothing matches "${q.trim()}".`)); return; }
    if (kind !== 'all') {
      const list = all.filter((r) => r.kind === kind).slice(0, 80);
      out.replaceChildren(list.length ? h('ul', { class: 'rows' }, list.map((r) => result(r, tokens))) : h('p', { class: 'muted small' }, 'No matches of this kind. Try "All".'));
      return;
    }
    out.replaceChildren(...GROUPS.map(([k, label]) => {
      const list = all.filter((r) => r.kind === k);
      if (!list.length) return null;
      return h('section', { class: 'search-group' },
        h('div', { class: 'group-label' }, `${label} · ${list.length}`),
        h('ul', { class: 'rows' }, list.slice(0, 5).map((r) => result(r, tokens))),
        list.length > 5 ? h('button', { type: 'button', class: 'link', onclick: () => { kind = k; draw(); } }, `Show all ${list.length}`) : null);
    }).filter(Boolean));
  }

  let timer = 0;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(draw, 120); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });

  // Coming back from something opened from a result: read the data again, since it may have changed.
  const root = document.getElementById('sheet-root');
  const overlay = document.getElementById('overlay');
  const refresh = () => { if (root.lastElementChild === s.sheet.parentElement && overlay.hidden) { load(); draw(); } };
  const watch = new MutationObserver(refresh);

  const s = openSheet('Search', [
    h('div', { class: 'search-field' }, icon('search', 18), input, clear),
    chips, out,
  ], { onClose: () => { watch.disconnect(); clearTimeout(timer); } });
  s.sheet.classList.add('tall');
  watch.observe(root, { childList: true });
  watch.observe(overlay, { attributes: true, attributeFilter: ['hidden'] });
  load();
  draw();
  setTimeout(() => input.focus(), 280);
}
