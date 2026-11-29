// The Bookings and files, Money and Settings screens.
import * as M from './model.js';
import { h, icon, fmtDate, fmtBytes, toast, isStandalone } from './util.js';
import { S, APP_VERSION, DOC_CATEGORIES, people, fxRate, bookings, liveDocs, liveExpenses, saveSettings, askToKeep, rerender, go } from './store.js';
import { card, cardHead, count, btn, field, group, pageHead, segmented, chipRow, bar, avatar, iconChip, empty } from './ui.js';
import { categoryIcon } from './parts.js';
import { expenseRow, expenseSheet, settleSheet, scanReceipt } from './expenses.js';
import { bookingRow, docRow, bookingSheet, addDocuments } from './documents.js';
import { importFromPicker, exportBackup, exportCSV, eraseAll } from './data.js';
import { applyUpdate, checkForUpdate } from './swclient.js';
import { welcome } from './views.js';

/* ---------- Bookings and files ---------- */

export function viewDocs() {
  if (!S.trip) return welcome();
  const bs = bookings();
  const docs = liveDocs();
  const out = [
    pageHead(null, 'Bookings & files'),
    segmented([['Bookings', 'Bookings'], ['Files', 'Files']], S.docsTab, (v) => { S.docsTab = v; S.scroll.docs = 0; rerender({ top: true }); }, 'docs'),
  ];

  if (S.docsTab === 'Bookings') {
    const order = ['To book', 'In progress', 'Chosen', 'Booked'];
    const statuses = order.filter((s) => bs.some((b) => b.status === s)).concat([...new Set(bs.map((b) => b.status))].filter((s) => s && !order.includes(s)));
    if (S.bookingFilter !== 'All' && !statuses.includes(S.bookingFilter)) S.bookingFilter = 'All';
    const booked = bs.filter((b) => b.status === 'Booked').length;
    const toBook = bs.filter((b) => b.status === 'To book').length;
    const list = S.bookingFilter === 'All' ? bs : bs.filter((b) => b.status === S.bookingFilter);
    if (bs.length) {
      out.push(h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, `${booked} of ${bs.length} booked`), count(toBook ? `${toBook} still to book` : 'Nothing left to book')), bar(bs.length ? booked / bs.length : 0, 'green')));
      const chips = chipRow([['All', `All ${bs.length}`], ...statuses.map((s) => [s, `${s} ${bs.filter((b) => b.status === s).length}`])], S.bookingFilter, (v) => { S.bookingFilter = v; rerender(); }, 'Booking status');
      chips.classList.add('scroll');
      out.push(chips);
      out.push(card(h('ul', { class: 'rows' }, list.map(bookingRow))));
    } else out.push(card(empty('ticket', 'No bookings yet', 'Flights, hotels, trains and tours appear here with their references.')));
    out.push(btn('Add a booking', () => bookingSheet(null), 'soft wide', 'plus'));
    return out;
  }

  if (!docs.length) {
    out.push(card(empty('docs', 'No files yet', 'Add tickets, hotel confirmations, visa proof and insurance. Each one is copied onto this phone and opens without internet.',
      btn('Add files', () => addDocuments({}), 'primary', 'clip'))));
    return out;
  }
  out.push(btn('Add files', () => addDocuments({}), 'primary wide', 'clip'));
  for (const cat of DOC_CATEGORIES) {
    const list = docs.filter((d) => (DOC_CATEGORIES.includes(d.category) ? d.category : 'Other') === cat);
    if (list.length) out.push(card(cardHead(cat, count(String(list.length))), h('ul', { class: 'rows' }, list.map(docRow))));
  }
  return out;
}

/* ---------- Money ---------- */

export function viewMoney() {
  if (!S.trip) return welcome();
  const p = people();
  const sum = M.summarize(S.expenses, p);
  const fx = fxRate();
  const out = [
    pageHead(null, 'Money'),
    h('section', { class: 'hero money' },
      h('div', { class: 'hero-kicker' }, 'Spent so far'),
      h('div', { class: 'hero-num' }, M.money(sum.spent)),
      h('div', { class: 'hero-second' }, M.rupees(sum.spent, fx)),
      h('button', { type: 'button', class: 'hero-chip', onclick: () => go('settings') }, `₹${fx} to £1`, icon('right', 13))),
    h('div', { class: 'row gap' }, btn('Scan receipt', () => scanReceipt(), 'primary grow', 'camera'), btn('Add expense', () => expenseSheet({}), 'soft grow', 'plus')),
    card(
      h('div', { class: 'balance' },
        h('span', { class: 'avatars' }, avatar(p[0], 0), avatar(p[1], 1)),
        h('div', { class: 'grow' }, h('div', { class: 'eyebrow' }, 'Between you'), h('div', { class: 'settle' }, M.settlementText(sum, p))),
        sum.net !== 0 ? btn('Settle up', () => settleSheet(null), 'soft small') : null),
      h('div', { class: 'duo' }, p.map((name, i) => h('div', { class: 'duo-cell' },
        h('div', { class: 'duo-name' }, avatar(name, i, 'xs'), name),
        h('div', { class: 'duo-line' }, h('span', null, 'Paid'), h('span', { class: 'amount' }, M.money(sum.paid[i]))),
        h('div', { class: 'duo-line' }, h('span', null, 'Share'), h('span', { class: 'amount' }, M.money(sum.share[i]))))))),
  ];

  const budget = S.trip.budget || [];
  const capOf = (c) => Math.round((Number(budget.find((b) => b.category === c)?.amount) || 0) * 100);
  const cats = [...new Set([...budget.filter((b) => Number(b.amount) > 0).map((b) => b.category), ...Object.keys(sum.byCategory)])]
    .sort((a, b) => (sum.byCategory[b] || 0) - (sum.byCategory[a] || 0) || capOf(b) - capOf(a));
  const totalBudget = budget.reduce((a, b) => a + Math.round((Number(b.amount) || 0) * 100), 0);
  if (cats.length) {
    const shown = S.budgetOpen ? cats : cats.slice(0, 4);
    out.push(card(
      cardHead('Budget', totalBudget ? count(`${M.money(sum.spent)} of ${M.money(totalBudget)}`) : null),
      totalBudget ? bar(sum.spent / totalBudget, sum.spent > totalBudget ? 'red' : 'blue') : null,
      h('ul', { class: 'budget' }, shown.map((c) => {
        const spent = sum.byCategory[c] || 0;
        const cap = capOf(c);
        const [name, tone] = categoryIcon(c);
        return h('li', null, iconChip(name, tone, 18),
          h('div', { class: 'grow' },
            h('div', { class: 'budget-line' }, h('span', { class: 'row-title' }, c), h('span', { class: 'amount-sub' }, cap ? `${M.money(spent)} of ${M.money(cap)}` : `${M.money(spent)} · no budget`)),
            bar(cap ? spent / cap : spent ? 1 : 0, cap && spent > cap ? 'red' : tone)));
      })),
      cats.length > 4 ? h('button', { type: 'button', class: 'link center', onclick: () => { S.budgetOpen = !S.budgetOpen; rerender(); } }, S.budgetOpen ? 'Show fewer' : `Show all ${cats.length} categories`) : null));
  }

  const live = liveExpenses();
  if (!live.length) {
    out.push(card(empty('receipt', 'No expenses yet', 'Scan a receipt or add an expense each time either of you pays. Totals show in pounds and rupees.')));
    return out;
  }
  const dates = [...new Set(live.map((e) => e.date))].sort().reverse();
  out.push(h('section', { class: 'card' }, cardHead('Expenses', count(String(sum.count))), dates.map((d) => {
    const list = live.filter((e) => e.date === d).sort((a, b) => (b.created || 0) - (a.created || 0));
    const total = list.filter((e) => e.category !== M.SETTLEMENT).reduce((a, e) => a + M.gbpPence(e), 0);
    return [h('div', { class: 'datehead' }, h('span', null, fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' })), h('span', null, `${M.money(total)} · ${M.rupees(total, fx)}`)), h('ul', { class: 'rows' }, list.map(expenseRow))];
  })));
  const methodKeys = Object.keys(sum.byMethod);
  if (methodKeys.length) out.push(h('section', { class: 'block' }, h('h2', { class: 'block-title' }, 'By payment method'),
    h('div', { class: 'tiles' }, methodKeys.map((k) => h('div', { class: 'tile' },
      iconChip(/cash/i.test(k) ? 'cash' : 'card', /cash/i.test(k) ? 'green' : 'blue', 18),
      h('div', { class: 'tile-label' }, k), h('div', { class: 'amount' }, M.money(sum.byMethod[k])), h('div', { class: 'amount-sub' }, M.rupees(sum.byMethod[k], fx)))))));
  out.push(btn('Export expenses for Numbers', exportCSV, 'soft wide', 'share'));
  return out;
}

/* ---------- Settings ---------- */

function action(iconName, tone, title, sub, run, danger = false) {
  return h('li', null, h('button', { type: 'button', class: 'rowitem' + (danger ? ' danger' : ''), onclick: run },
    iconChip(iconName, tone, 18), h('div', { class: 'grow' }, h('div', { class: 'row-title' }, title), sub ? h('div', { class: 'row-sub' }, sub) : null), h('span', { class: 'chev' }, icon('right', 18))));
}

export function viewSettings() {
  const p = people();
  const t = S.trip;
  const offlineReady = !!navigator.serviceWorker?.controller;
  const out = [pageHead(null, 'Settings')];
  if (S.updateReady) out.push(h('div', { class: 'notice' }, iconChip('refresh', 'blue', 18), h('div', { class: 'grow' }, 'A new version of Trip Hub is ready.'), h('button', { type: 'button', class: 'link', onclick: applyUpdate }, 'Update')));

  out.push(card(cardHead('This phone'),
    group('Who is using it?', segmented(p.map((n, i) => [n, [avatar(n, i, 'xs'), n]]), S.settings.me, async (v) => { S.settings.me = v; await saveSettings(); })),
    field('Rupees per pound', h('input', { class: 'input', type: 'number', inputmode: 'decimal', min: '1', step: '0.01', value: fxRate(), onchange: async (e) => { S.settings.fx = Number(e.target.value) || 0; await saveSettings(); toast('Rate saved'); } }),
      'Used for every rupee figure. Set it to what your card charges, including its foreign-currency fee.')));

  out.push(card(cardHead('Trip plan'),
    t ? h('p', { class: 'muted small' }, `${t.meta.title}: ${fmtDate(t.meta.start, { day: 'numeric', month: 'short' })} to ${fmtDate(t.meta.end, { day: 'numeric', month: 'short', year: 'numeric' })}. ${t.itinerary.length} plan items and ${t.checklists.length} checklist items.`) : h('p', { class: 'muted small' }, 'No trip loaded yet.'),
    h('ul', { class: 'rows' }, action('download', 'blue', t ? 'Update the plan from a file' : 'Load trip file', 'The trip file, or tables saved from Numbers as CSV. Your ticks, expenses and files are kept.', importFromPicker))));

  out.push(card(cardHead('Two phones'),
    h('ul', { class: 'rows' },
      action('upload', 'green', 'Send my changes', 'Expenses, ticks and booking details, as a small file for AirDrop or WhatsApp.', () => exportBackup(false)),
      action('download', 'green', 'Add changes from the other phone', 'The newest change wins, item by item.', importFromPicker))));

  out.push(card(cardHead('Backup'),
    h('ul', { class: 'rows' },
      action('shield', 'violet', 'Save a full backup', 'Includes every file and receipt. Keep it in your iCloud trip folder.', () => exportBackup(true)),
      action('refresh', 'violet', 'Restore from a backup', '', importFromPicker))));

  const keep = S.persisted === true ? 'Yes' : S.persisted === false ? 'Not yet' : 'Unknown';
  out.push(card(cardHead('Storage'),
    h('dl', { class: 'facts' },
      h('dt', null, 'Works without internet'), h('dd', null, offlineReady ? 'Yes' : 'Not yet'),
      h('dt', null, 'Protected from clean-up'), h('dd', null, keep),
      h('dt', null, 'Opened from the Home Screen'), h('dd', null, isStandalone() ? 'Yes' : 'No'),
      h('dt', null, 'Space used'), h('dd', null, S.usage != null ? fmtBytes(S.usage) : 'Unknown'),
      h('dt', null, 'Files kept'), h('dd', null, String(liveDocs().length))),
    offlineReady ? null : h('p', { class: 'muted small' }, 'To finish saving the app for offline use, open it once more while you are online.'),
    S.persisted === false ? btn('Ask the phone to protect this data', async () => {
      const ok = await askToKeep();
      toast(ok ? 'This data is now protected from clean-up' : ok === false ? 'The phone declined for now. Opening from the Home Screen helps.' : 'This browser cannot promise to keep data');
      rerender();
    }, 'soft wide', 'lock') : null,
    h('p', { class: 'muted small' }, 'Removing the Trip Hub icon from the Home Screen deletes everything stored here, so keep a backup.')));

  out.push(card(cardHead('Preview a day'),
    h('p', { class: 'muted small' }, 'See the Today screen as it will look on a day of the trip.'),
    h('div', { class: 'row gap' }, h('input', { class: 'input grow', type: 'date', value: S.settings.preview, 'aria-label': 'Preview date', onchange: async (e) => { S.settings.preview = e.target.value; S.viewDate = null; await saveSettings(); rerender(); toast(e.target.value ? 'Preview on. Open Today to see it.' : 'Preview off'); } }),
      S.settings.preview ? btn('Stop', async () => { S.settings.preview = ''; S.viewDate = null; await saveSettings(); rerender(); }, 'soft') : null)));

  out.push(card(cardHead('About'),
    h('p', { class: 'muted small' }, `Trip Hub ${APP_VERSION}. Everything is stored on this phone. Nothing is sent anywhere, and receipt photos are read on the phone itself.`),
    h('ul', { class: 'rows' },
      action('refresh', 'slate', 'Check for a new version', '', checkForUpdate),
      action('trash', 'red', 'Erase everything on this phone', 'The plan, ticks, expenses and every file.', eraseAll, true))));
  return out;
}
