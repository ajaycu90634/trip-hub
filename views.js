// The Today, Plan and Checklists screens.
import * as M from './model.js';
import { h, icon, fmtDate, isStandalone, isIOS, greeting, reducedMotion } from './util.js';
import { S, people, fxRate, realToday, viewDate, isLive, phase, dayInfo, stayOn, allItems, isDone, itemsForDay, bookings, liveExpenses, saveSettings, addItem, rerender, go, onMount } from './store.js';
import { card, cardHead, count, btn, pageHead, segmented, chipRow, ring, bar, avatar, iconChip, pill, dayStrip, empty, openSheet } from './ui.js';
import { checkRow, timeline, stayCard, nowAndNext } from './parts.js';
import { expenseRow, expenseSheet, scanReceipt } from './expenses.js';
import { bookingRow, addDocuments } from './documents.js';
import { importFromPicker } from './data.js';
import { setupSheet } from './syncui.js';

const dayMonth = { weekday: 'short', day: 'numeric', month: 'short' };
const shortRange = (a, b) => `${fmtDate(a, dayMonth)} to ${fmtDate(b, dayMonth)} ${b.slice(0, 4)}`;
const doneOf = (list) => list.filter((i) => isDone(i.id)).length;

/* ---------- shared blocks ---------- */

export function welcome() {
  const step = (n, title, text) => h('li', { class: 'step' }, h('span', { class: 'step-n' }, String(n)), h('div', null, h('div', { class: 'row-title' }, title), h('div', { class: 'row-sub' }, text)));
  return [
    pageHead('Welcome', 'Trip Hub'),
    h('section', { class: 'hero welcome' },
      h('span', { class: 'hero-badge' }, icon('pin', 30)),
      h('div', { class: 'hero-title' }, 'Your whole trip in your pocket'),
      h('div', { class: 'hero-sub' }, 'The plan, checklists, tickets and shared expenses in one place. Everything is kept on this phone, so it works with no signal.')),
    card(cardHead('Get started'),
      h('ol', { class: 'steps' },
        isIOS() && !isStandalone() ? step(1, 'Add to your Home Screen', 'In Safari tap Share, then Add to Home Screen. Open Trip Hub from its icon before going on.') : null,
        step(isIOS() && !isStandalone() ? 2 : 1, 'Load your trip', 'Choose the trip file from your iCloud Drive trip folder.'),
        step(isIOS() && !isStandalone() ? 3 : 2, 'Add your tickets', 'Save booking PDFs and photos so they open offline.')),
      btn('Load trip file', importFromPicker, 'primary wide', 'download'),
      btn('Join with a setup code', () => setupSheet({ tab: 'code' }), 'soft wide', 'people'),
      h('p', { class: 'muted small center' }, 'Already set up on the other phone? Its setup code brings the whole trip across.')),
  ];
}

function whoCard() {
  const p = people();
  return h('section', { class: 'card who-card' },
    cardHead('Who is using this phone?'),
    h('p', { class: 'muted small' }, 'New expenses start with this person as the payer.'),
    h('div', { class: 'who-pick' }, p.map((name, i) => h('button', { type: 'button', class: 'who-btn', onclick: async () => { S.settings.me = name; await saveSettings(); rerender(); } }, avatar(name, i, 'lg'), h('span', null, name)))));
}

function installHint() {
  return h('div', { class: 'notice with-x' }, iconChip('share', 'blue', 18),
    h('div', { class: 'grow' }, h('strong', null, 'Put Trip Hub on your Home Screen. '), 'In Safari tap Share, then Add to Home Screen. The Home Screen app keeps its own storage, so load your trip there.'),
    h('button', { type: 'button', class: 'icon-btn small', 'aria-label': 'Hide this tip', onclick: async () => { S.settings.hideInstall = true; await saveSettings(); rerender(); } }, icon('close', 16)));
}

function quickActions() {
  const qa = (label, name, tone, run) => h('button', { type: 'button', class: 'qa', onclick: run }, iconChip(name, tone, 22), h('span', null, label));
  return h('div', { class: 'quick' },
    qa('Scan receipt', 'camera', 'blue', () => scanReceipt()),
    qa('Add expense', 'plus', 'green', () => expenseSheet({})),
    qa('Add file', 'clip', 'violet', () => addDocuments({})),
    qa('Bookings', 'ticket', 'amber', () => { S.docsTab = 'Bookings'; go('docs'); }));
}

function checklistCard(title, list, more) {
  return card(cardHead(title, count(`${doneOf(list)} of ${list.length}`)), h('ul', { class: 'checks' }, list.map(checkRow)), more || null);
}

function spendCard(date, label = 'Spent this day') {
  const spent = liveExpenses().filter((e) => e.date === date && e.category !== M.SETTLEMENT);
  const total = spent.reduce((a, e) => a + M.gbpPence(e), 0);
  return card(
    cardHead(label, total ? h('div', { class: 'row-amt' }, h('span', { class: 'amount' }, M.money(total)), h('span', { class: 'amount-sub' }, '≈ ' + M.rupees(total, fxRate()))) : null),
    spent.length ? h('ul', { class: 'rows' }, spent.map(expenseRow)) : h('p', { class: 'muted small' }, 'Nothing recorded yet.'),
    h('div', { class: 'row gap' }, btn('Scan receipt', () => scanReceipt({ date }), 'soft grow', 'camera'), btn('Add expense', () => expenseSheet({ date }), 'soft grow', 'plus')));
}

/* ---------- Today ---------- */

export function viewToday() {
  if (!S.trip) return welcome();
  const t = S.trip;
  const today = realToday();
  const ph = phase(today);
  const me = S.settings.me;
  const info = dayInfo(today);
  const out = [];

  if (ph === 'during' && info) out.push(pageHead(`Day ${info.day} of ${t.days.length}${info.city ? ' · ' + info.city : ''}`, fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' })));
  else out.push(pageHead(t.meta.title, me ? `${greeting()}, ${me}` : greeting()));

  if (S.settings.preview) out.push(h('div', { class: 'notice' }, iconChip('eye', 'amber', 18), h('div', { class: 'grow' }, `Previewing ${fmtDate(S.settings.preview)} as if it were today.`),
    h('button', { type: 'button', class: 'link', onclick: async () => { S.settings.preview = ''; S.viewDate = null; await saveSettings(); rerender(); } }, 'Stop')));
  // One-time prompts sit just under the main card, so the trip itself is the first thing seen.
  const prompts = [!me ? whoCard() : null, !isStandalone() && isIOS() && !S.settings.hideInstall ? installHint() : null].filter(Boolean);

  if (ph === 'none' || (ph === 'during' && !info)) {
    out.push(...prompts, card(empty('calendar', 'The plan has no dates yet', 'Load the trip file, or the Itinerary table from the Numbers workbook.', btn('Load a file', importFromPicker, 'primary', 'download'))));
    return out;
  }
  const body = ph === 'before' ? beforeTrip(t, today) : ph === 'after' ? afterTrip(t) : duringTrip(t, today, info);
  return [...out, body[0], ...prompts, ...body.slice(1)];
}

function beforeTrip(t, today) {
  const n = M.daysBetween(today, t.meta.start);
  const items = allItems();
  const pre = items.filter((i) => i.list === 'Pre-trip');
  const pack = items.filter((i) => i.list === 'Packing');
  const bs = bookings();
  const toBook = bs.filter((b) => b.status === 'To book');
  const route = t.stays.map((s) => s.city).filter((c, i, a) => c && c !== a[i - 1]);
  const ringBtn = (label, done, total, tone, run) => h('button', { type: 'button', class: 'ringbtn', onclick: run },
    ring(done, total, { tone, label }), h('span', { class: 'ringbtn-label' }, label), h('span', { class: 'ringbtn-sub' }, `${done} of ${total}`));
  const next = pre.filter((i) => !isDone(i.id)).slice(0, 3);
  const out = [
    h('section', { class: 'hero' },
      h('div', { class: 'hero-count' }, h('span', { class: 'hero-num' }, String(n)), h('span', { class: 'hero-label' }, n === 1 ? 'day to go' : 'days to go')),
      h('div', { class: 'hero-sub' }, `${shortRange(t.meta.start, t.meta.end)} · ${t.days.length} days`),
      route.length ? h('div', { class: 'route' }, route.map((c, i) => h('span', { class: 'route-stop' }, i ? h('span', { class: 'route-sep', 'aria-hidden': 'true' }, icon('right', 13)) : null, h('span', { class: 'route-name' }, c)))) : null),
    quickActions(),
    card(cardHead('Getting ready'),
      h('div', { class: 'rings' },
        ringBtn('To do', doneOf(pre), pre.length, 'blue', () => { S.listTab = 'Pre-trip'; go('lists'); }),
        ringBtn('Packing', doneOf(pack), pack.length, 'violet', () => { S.listTab = 'Packing'; go('lists'); }),
        ringBtn('Booked', bs.filter((b) => b.status === 'Booked').length, bs.length, 'green', () => { S.docsTab = 'Bookings'; go('docs'); }))),
  ];
  if (next.length) out.push(card(cardHead('Do next', h('button', { type: 'button', class: 'link', onclick: () => { S.listTab = 'Pre-trip'; go('lists'); } }, 'See all')), h('ul', { class: 'checks' }, next.map(checkRow))));
  if (toBook.length) out.push(card(cardHead('Still to book', h('button', { type: 'button', class: 'link', onclick: () => { S.docsTab = 'Bookings'; S.bookingFilter = 'To book'; go('docs'); } }, `See all ${toBook.length}`)), h('ul', { class: 'rows' }, toBook.slice(0, 3).map(bookingRow))));
  if (t.stays.length) out.push(h('section', { class: 'block' }, h('h2', { class: 'block-title' }, 'Where you are staying'),
    h('div', { class: 'carousel' }, t.stays.map((s) => {
      const nights = M.daysBetween(s.from, s.to);
      return h('button', { type: 'button', class: 'stay', onclick: () => { S.viewDate = s.from; go('plan'); } },
        h('span', { class: 'stay-top' }, iconChip('bed', 'violet', 18), pill(`${nights} night${nights === 1 ? '' : 's'}`)),
        h('span', { class: 'stay-name' }, s.hotel), h('span', { class: 'stay-city' }, s.city),
        h('span', { class: 'stay-dates' }, `${fmtDate(s.from, { day: 'numeric', month: 'short' })} to ${fmtDate(s.to, { day: 'numeric', month: 'short' })}`));
    }))));
  out.push(btn('See the day-by-day plan', () => { S.viewDate = t.meta.start; go('plan'); }, 'soft wide', 'plan'));
  return out;
}

function duringTrip(t, today, info) {
  const live = isLive(today);
  const { items, cur, next } = nowAndNext(today);
  const tomorrow = t.itinerary.find((i) => i.date > today);
  let kicker, title, sub;
  if (cur >= 0) { kicker = 'Now'; title = items[cur].title; sub = items[cur].time ? `Since ${items[cur].time}` : ''; }
  else if (next >= 0) { kicker = 'First up'; title = items[next].title; sub = `At ${items[next].time}`; }
  else if (!items.length) { kicker = 'Today'; title = 'A free day'; sub = 'Nothing is planned.'; }
  const out = [
    h('section', { class: 'hero now' },
      h('div', { class: 'hero-kicker' }, kicker || 'Today'),
      h('div', { class: 'hero-title' }, title || info.city || 'Enjoy the day'),
      sub ? h('div', { class: 'hero-sub' }, sub) : null,
      cur >= 0 && next >= 0 ? h('div', { class: 'hero-next' }, pill('Next'), h('span', null, `${items[next].time} · ${items[next].title}`)) : null,
      cur === items.length - 1 && tomorrow ? h('div', { class: 'hero-next' }, pill('Tomorrow'), h('span', null, `${tomorrow.time || ''} ${tomorrow.title}`.trim())) : null,
      h('div', { class: 'hero-progress' }, bar(info.day / t.days.length, 'on-hero'), h('span', null, `Day ${info.day} of ${t.days.length}`))),
    quickActions(),
    card(cardHead('Today’s plan', h('button', { type: 'button', class: 'link', onclick: () => { S.viewDate = today; go('plan'); } }, 'All days')), timeline(today, live)),
  ];
  const list = itemsForDay(info);
  if (list.length) out.push(checklistCard('Today’s checklist', list));
  const stay = stayOn(today);
  const leaving = t.stays.find((s) => s.to === today);
  if (stay || leaving) out.push(stayCard(stay, leaving));
  out.push(spendCard(today, 'Spent today'));
  return out;
}

function afterTrip(t) {
  const sum = M.summarize(S.expenses, people());
  return [
    h('section', { class: 'hero' }, h('div', { class: 'hero-kicker' }, 'Trip complete'),
      h('div', { class: 'hero-title' }, M.money(sum.spent)), h('div', { class: 'hero-sub' }, `About ${M.rupees(sum.spent, fxRate())} · ${M.settlementText(sum, people())}`)),
    btn('Open the money summary', () => go('money'), 'primary wide', 'money'),
    btn('Look back at the plan', () => { S.viewDate = t.meta.end; go('plan'); }, 'soft wide', 'plan'),
  ];
}

/* ---------- Plan ---------- */

function infoSheet() {
  const t = S.trip;
  const est = t.itinerary.reduce((a, i) => a + (Number(i.cost) || 0), 0);
  openSheet('Good to know', [
    t.info?.length ? h('dl', { class: 'facts' }, t.info.map((i) => [h('dt', null, i.label), h('dd', null, i.value)])) : h('p', { class: 'muted' }, 'No notes in this trip file.'),
    est ? h('p', { class: 'muted small' }, `Planned activities and transport come to about £${est} for two, before hotels and flights.`) : null,
  ]);
}

function dayPage(d, total) {
  const t = S.trip;
  const stay = stayOn(d.date);
  const leaving = t.stays.find((s) => s.to === d.date);
  const list = itemsForDay(d);
  return [
    h('header', { class: 'day-head' }, h('div', { class: 'eyebrow' }, `Day ${d.day} of ${total}${d.city ? ' · ' + d.city : ''}`),
      h('h2', null, fmtDate(d.date, { weekday: 'long', day: 'numeric', month: 'long' }), d.date === realToday() ? pill('Today', 'accent') : null)),
    card(timeline(d.date, isLive(d.date))),
    list.length ? checklistCard('Checklist', list) : null,
    stay || leaving ? stayCard(stay, leaving) : null,
    spendCard(d.date),
  ];
}

export function viewPlan() {
  if (!S.trip) return welcome();
  const days = S.trip.days;
  if (!days.length) return [pageHead(null, 'Plan'), card(empty('plan', 'No days in the plan yet', 'Load the trip file, or the Itinerary table from the Numbers workbook.', btn('Load a file', importFromPicker, 'primary', 'download')))];
  const cur = viewDate();
  const index = (date) => Math.max(0, days.findIndex((d) => d.date === date));
  const pager = h('div', { class: 'pager' }, days.map((d) => h('section', { class: 'page', 'data-date': d.date, 'data-scroll-key': 'plan-' + d.date, 'aria-label': fmtDate(d.date, { weekday: 'long', day: 'numeric', month: 'long' }) }, dayPage(d, days.length))));
  const strip = dayStrip(days, cur, (date) => {
    S.viewDate = date;
    strip.select(date);
    pager.scrollTo({ left: index(date) * pager.clientWidth, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, realToday());
  // Swiping between days moves the highlight in the date strip.
  pager.addEventListener('scroll', () => {
    const d = days[Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth))];
    if (d && d.date !== S.viewDate) { S.viewDate = d.date; strip.select(d.date); }
  }, { passive: true });
  onMount(() => { S.viewDate = cur; pager.scrollLeft = index(cur) * pager.clientWidth; strip.select(cur, false); });
  return [
    h('header', { class: 'page-head with-action' }, h('h1', null, 'Plan'),
      h('button', { type: 'button', class: 'chip', onclick: infoSheet }, icon('info', 16), 'Good to know')),
    strip, pager,
  ];
}

/* ---------- Checklists ---------- */

const LIST_LABELS = { 'Pre-trip': 'To do', Daily: 'Each day' };

function adder(list, date = '') {
  const input = h('input', { class: 'input', placeholder: 'Add an item', 'aria-label': 'New checklist item', enterkeyhint: 'done', autocomplete: 'off' });
  const add = async () => {
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    await addItem(list, date, text, S.owner === 'All' ? 'Both' : S.owner);
    rerender();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  return h('div', { class: 'adder' }, input, h('button', { type: 'button', class: 'btn primary square', 'aria-label': 'Add item', onclick: add }, icon('plus', 20)));
}

export function viewLists() {
  if (!S.trip) return welcome();
  const p = people();
  const items = allItems();
  const named = [...new Set(items.map((i) => i.list).filter((l) => !/^Day \d+$/.test(l)))];
  for (const base of ['Packing', 'Pre-trip']) if (!named.includes(base)) named.unshift(base);
  const tabs = [...named, 'Daily'];
  if (!tabs.includes(S.listTab)) S.listTab = tabs[0];
  const mine = (i) => S.owner === 'All' || i.owner === 'Both' || !i.owner || i.owner === S.owner;
  const shown = (list) => (S.hideDone ? list.filter((i) => !isDone(i.id)) : list);
  const out = [
    pageHead(null, 'Checklists'),
    segmented(tabs.map((t) => [t, LIST_LABELS[t] || t]), S.listTab, (v) => { S.listTab = v; S.scroll.lists = 0; rerender({ top: true }); }, 'lists'),
    (() => {
      const row = chipRow([['All', 'Everyone'], ...p.map((n, i) => [n, n, avatar(n, i, 'xs')])], S.owner, (v) => { S.owner = v; rerender(); }, 'Whose items');
      row.classList.add('scroll');
      row.append(h('span', { class: 'chip-gap', 'aria-hidden': 'true' }),
        h('button', { type: 'button', class: 'chip' + (S.hideDone ? ' on' : ''), 'aria-pressed': String(S.hideDone), onclick: () => { S.hideDone = !S.hideDone; rerender(); } }, icon('eye', 15), S.hideDone ? 'Ticked hidden' : 'Hide ticked'));
      return row;
    })(),
  ];

  if (S.listTab !== 'Daily') {
    const list = items.filter((i) => i.list === S.listTab && mine(i));
    const done = doneOf(list);
    out.push(h('section', { class: 'card summary' }, ring(done, list.length, { size: 76, stroke: 8, tone: S.listTab === 'Packing' ? 'violet' : 'blue', label: LIST_LABELS[S.listTab] || S.listTab }),
      h('div', { class: 'grow' }, h('div', { class: 'summary-big' }, `${done} of ${list.length} done`),
        h('div', { class: 'muted small' }, list.length === done && list.length ? 'All finished. Nice work.' : `${list.length - done} left${S.owner === 'All' ? '' : ' for ' + S.owner}`))));
    const rows = shown(list);
    out.push(card(rows.length ? h('ul', { class: 'checks' }, rows.map(checkRow)) : h('p', { class: 'muted small' }, list.length ? 'Everything here is ticked.' : 'Nothing on this list yet.'), adder(S.listTab)));
    return out;
  }

  const days = S.trip.days;
  if (!days.length) { out.push(card(empty('calendar', 'No days yet', 'Load the trip file to see a checklist for each day.'))); return out; }
  const cur = viewDate();
  const d = days.find((x) => x.date === cur) || days[0];
  const list = itemsForDay(d).filter(mine);
  const strip = dayStrip(days, d.date, (date) => { S.viewDate = date; rerender(); }, realToday());
  onMount(() => strip.select(d.date, false));
  out.push(strip);
  const rows = shown(list);
  out.push(card(
    cardHead(fmtDate(d.date, { weekday: 'long', day: 'numeric', month: 'long' }), count(`${doneOf(list)} of ${list.length}`)),
    h('div', { class: 'eyebrow tight' }, `Day ${d.day}${d.city ? ' · ' + d.city : ''}`),
    rows.length ? h('ul', { class: 'checks' }, rows.map(checkRow)) : h('p', { class: 'muted small' }, list.length ? 'Everything for this day is ticked.' : 'Nothing to tick off this day.'),
    adder(`Day ${d.day}`, d.date)));
  return out;
}
