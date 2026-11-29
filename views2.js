// The Bookings and files, Money and Settings screens.
import * as M from './model.js';
import { h, icon, fmtDate, fmtBytes, toast, isStandalone } from './util.js';
import { S, APP_VERSION, DOC_CATEGORIES, people, fxRate, bookings, liveDocs, liveExpenses, planAll, isPlanDone, saveSettings, setRate, askToKeep, rerender, go } from './store.js';
import { card, cardHead, count, btn, field, group, pageHead, segmented, chipRow, bar, avatar, iconChip, pill, empty, toggleRow, actionRow as action } from './ui.js';
import { categoryIcon } from './parts.js';
import { expenseRow, expenseSheet, settleSheet, scanReceipt } from './expenses.js';
import { bookingRow, docRow, bookingSheet, addDocuments } from './documents.js';
import { importFromPicker, exportBackup, exportCSV, eraseAll } from './data.js';
import { applyUpdate, checkForUpdate, autoUpdate, setAutoUpdate } from './swclient.js';
import { tripSheet, staysSheet, budgetSheet } from './planner.js';
import { cashCard } from './cash.js';
import { guideSheet } from './guide.js';
import { welcome } from './views.js';
import { syncCard, storageSheet } from './syncui.js';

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
    out.push(card(empty('docs', 'No files yet', S.sync.on ? 'Add tickets, hotel confirmations and insurance. Each one opens without internet and is sent, locked, to the other phone. Passports & visa stay on this phone only.' : 'Add tickets, hotel confirmations, visa proof and insurance. Each one is copied onto this phone and opens without internet.',
      btn('Add files', () => addDocuments({}), 'primary', 'clip'))));
    return out;
  }
  out.push(btn('Add files', () => addDocuments({}), 'primary wide', 'clip'));
  if (S.sync.on) out.push(h('div', { class: 'notice' }, iconChip('lock', 'green', 18),
    h('div', { class: 'grow' }, 'Files reach the other phone locked, and open offline on both. Passports & visa stay on this phone only.'),
    h('button', { type: 'button', class: 'link', onclick: storageSheet }, 'Where?')));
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
  const budget = S.trip.budget || [];
  const totalBudget = budget.reduce((a, b) => a + Math.round((Number(b.amount) || 0) * 100), 0);
  const left = totalBudget - sum.spent;
  const whole = M.money(sum.spent);
  const stat = (label, value, tone = '') => h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-value ' + tone }, value));
  const out = [
    pageHead(null, 'Money'),
    h('section', { class: 'card bal' },
      h('div', { class: 'bal-top' }, h('span', { class: 'eyebrow' }, 'Spent so far'),
        h('button', { type: 'button', class: 'hero-chip', 'aria-label': `Rupee rate: ${fx} to the pound. Change it in Settings`, onclick: () => go('settings') }, `₹${fx} to £1`, icon('right', 12))),
      h('div', { class: 'bal-amt' }, whole.slice(0, -3), h('span', null, whole.slice(-3))),
      h('div', { class: 'bal-sub' }, `≈ ${M.rupees(sum.spent, fx)}`),
      h('div', { class: 'stats3' },
        stat(`${p[0]} paid`, M.money(sum.paid[0])), stat(`${p[1]} paid`, M.money(sum.paid[1])),
        totalBudget ? stat(left >= 0 ? 'Budget left' : 'Over budget', M.money(Math.abs(left)), left >= 0 ? 'good' : 'bad') : stat('Expenses', String(sum.count)))),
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
    cashCard(),
  ];

  const capOf = (c) => Math.round((Number(budget.find((b) => b.category === c)?.amount) || 0) * 100);
  const cats = [...new Set([...budget.filter((b) => Number(b.amount) > 0).map((b) => b.category), ...Object.keys(sum.byCategory)])]
    .sort((a, b) => (sum.byCategory[b] || 0) - (sum.byCategory[a] || 0) || capOf(b) - capOf(a));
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
            h('div', { class: 'budget-line' }, h('span', { class: 'row-title' }, c, cap && spent > cap ? pill('Over', 'bad') : null), h('span', { class: 'amount-sub' }, cap ? `${M.money(spent)} of ${M.money(cap)}` : `${M.money(spent)} · no budget`)),
            bar(cap ? spent / cap : spent ? 1 : 0, cap && spent > cap ? 'red' : tone)));
      })),
      h('div', { class: 'row gap spread' },
        cats.length > 4 ? h('button', { type: 'button', class: 'link', onclick: () => { S.budgetOpen = !S.budgetOpen; rerender(); } }, S.budgetOpen ? 'Show fewer' : `Show all ${cats.length}`) : h('span'),
        h('button', { type: 'button', class: 'link', onclick: budgetSheet }, icon('edit', 14), 'Change budget'))));
  } else out.push(btn('Set a budget', budgetSheet, 'soft wide', 'edit'));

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

/** Which version this phone runs, whether it looks for new ones on its own, and a button to look now. */
function updateCard() {
  const b = S.build;
  const st = S.updateState;
  const busy = st === 'checking' || st === 'fetching';
  const at = S.settings.updateChecked;
  const sameDay = at && new Date(at).toDateString() === new Date().toDateString();
  const when = !at ? 'Not yet' : (sameDay ? 'Today, ' : '') + new Date(at).toLocaleString('en-GB', sameDay ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const status = st === 'checking' ? 'Checking for a new version…' : st === 'fetching' ? 'Fetching the new version…' : S.updateReady ? 'A new version is ready to install.'
    : st === 'latest' ? 'You have the latest version.' : st === 'failed' ? 'Could not check. Are you online?' : '';
  const build = b ? `${String(b.version).slice(0, 7)}${b.built ? ' · ' + fmtDate(b.built, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}` : navigator.serviceWorker?.controller ? 'Shown after the next update' : 'Not saved for offline use yet';
  return card(cardHead('App version', S.updateReady ? pill('Update ready', 'accent') : null),
    h('dl', { class: 'facts' },
      h('dt', null, 'Version'), h('dd', null, `Trip Hub ${APP_VERSION}`),
      h('dt', null, 'Build'), h('dd', null, build),
      h('dt', null, 'Last checked'), h('dd', null, when)),
    toggleRow('Check for updates automatically', autoUpdate() ? 'Looks for a new version when the app opens, and tells you when one is ready.' : 'Off. The app stays on this version until you tap Check now.', autoUpdate(), setAutoUpdate),
    status ? h('p', { class: 'small update-status', 'aria-live': 'polite' }, status) : null,
    S.updateReady ? btn('Install the new version', applyUpdate, 'primary wide', 'download')
      : h('button', { type: 'button', class: 'btn soft wide', disabled: busy, onclick: () => checkForUpdate() }, icon('refresh', 19), busy ? 'Checking…' : 'Check now'));
}

export function viewSettings() {
  const p = people();
  const t = S.trip;
  const offlineReady = !!navigator.serviceWorker?.controller;
  const out = [pageHead(null, 'Settings')];
  if (S.updateReady) out.push(h('div', { class: 'notice' }, iconChip('refresh', 'blue', 18), h('div', { class: 'grow' }, 'A new version of Trip Hub is ready.'), h('button', { type: 'button', class: 'link', onclick: applyUpdate }, 'Update')));

  out.push(card(cardHead('This phone'),
    t ? group('Who is using it?', segmented(p.map((n, i) => [n, [avatar(n, i, 'xs'), n]]), S.settings.me, async (v) => { S.settings.me = v; await saveSettings(); })) : null,
    field('Rupees per pound', h('input', { class: 'input', type: 'number', inputmode: 'decimal', min: '1', step: '0.01', value: fxRate(), onchange: async (e) => { await setRate(e.target.value); toast('Rate saved'); } }),
      'Used for every rupee figure, on both phones when sync is on. Set it to what your card charges, including its foreign-currency fee.')));

  const plan = t ? planAll() : [];
  out.push(card(cardHead('Trip plan'),
    t ? h('p', { class: 'muted small' }, `${t.meta.title}: ${t.meta.start ? `${fmtDate(t.meta.start, { day: 'numeric', month: 'short' })} to ${fmtDate(t.meta.end, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'no dates yet'}. ${plan.length} ${plan.length === 1 ? 'plan' : 'plans'}, ${plan.filter(isPlanDone).length} done.`) : h('p', { class: 'muted small' }, 'No trip on this phone yet.'),
    h('ul', { class: 'rows' },
      t ? action('edit', 'green', 'Trip name and dates', '', () => tripSheet()) : action('plan', 'green', 'Start a new trip here', 'Name it, set the dates, then build the plan.', () => tripSheet()),
      action('download', 'blue', t ? 'Update the plan from a file' : 'Load my trip file', 'The trip file, or tables saved from Numbers as CSV. Your ticks, expenses and files are kept.', importFromPicker),
      t ? action('bed', 'violet', 'Hotels and stays', `${t.stays.length} on this trip. Change, add or remove them.`, staysSheet) : null,
      t ? action('money', 'pink', 'Budget', 'What you expect to spend on each kind of thing.', budgetSheet) : null,
      action('info', 'slate', 'How Trip Hub works', '', guideSheet),
      S.settings.hideSetup ? action('check', 'slate', 'Show the setting-up list again', 'On the Today screen.', async () => { S.settings.hideSetup = false; await saveSettings(); go('today'); }) : null)));

  out.push(syncCard());

  out.push(updateCard());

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
      h('dt', null, 'Files kept'), h('dd', null, String(liveDocs().filter((d) => S.have.has(d.id)).length))),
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
    h('p', { class: 'muted small' }, `Trip Hub ${APP_VERSION}. Everything is stored on this phone, and receipt photos are read on the phone itself. Nothing is sent anywhere unless you turn on sync, which sends a locked copy of your trip data and files to your own private storage. Files under Passports & visa are never sent.`),
    h('ul', { class: 'rows' },
      action('trash', 'red', 'Erase everything on this phone', 'The plan, ticks, expenses and every file.', eraseAll, true))));
  return out;
}
