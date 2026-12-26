// "Tell Trip Hub": a box you type or dictate into. It shows what it understood and waits for a tap
// before changing anything. Dictation is the iPhone keyboard's own microphone key, so nothing extra
// is downloaded and it works wherever the keyboard's dictation works, including with no signal.
import * as M from './model.js';
import { h, icon, fmtDate, toast } from './util.js';
import { S, people, personIndex, categories, tripDays, planAll, planFor, isPlanDone, allItems, isDone, realToday, viewDate, dayInfo, fxRate, cashNow, cashMethod, putCash, toggleCheck, savePlanEntry, removePlanEntry, saveDayPlan, addItem, removeItem, putExpense, liveBags, packItems, rerender, go } from './store.js';
import { btn, iconChip, openSheet } from './ui.js';
import { parseCommand, findDay, tidy, wordsToNumbers } from './commands.js';
import { fixNames } from './names.js';
import { listPoints, dayToText, planDay } from './daytext.js';
import { readPacking, spotsOf, spotLabel } from './packtext.js';
import { dayEditSheet } from './dayeditor.js';
import { expenseSheet, quickExpense } from './expenses.js';
import { planSheet, reviewSheet } from './planner.js';
import { nowAndNext } from './parts.js';

const shortDay = (date) => fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
const LIST_NAMES = { 'Pre-trip': 'To do', Packing: 'Packing' };

function context() {
  return {
    me: S.settings.me || '', today: realToday(), days: tripDays(), people: people(), categories: categories(),
    plan: planAll().map((p) => ({ id: p.id, date: p.date, time: p.time, title: p.title, done: isPlanDone(p) })),
    items: allItems().map((i) => ({ id: i.id, list: i.list, item: i.item, done: isDone(i.id) })), bags: liveBags(),
  };
}

/** A few commands to tap, made from this trip so they are real examples. */
function examples() {
  const today = realToday();
  const plans = planAll();
  const open = plans.find((p) => p.date === today && !isPlanDone(p)) || plans.find((p) => !isPlanDone(p));
  return [open ? `Done ${open.title}` : 'Done Westminster Abbey', 'Spent 12 pounds on lunch', 'Withdrew 100 pounds', 'How much cash?', 'Add dinner at 7 tomorrow', 'Edit tomorrow’s plan', 'Pack an umbrella', 'What’s next?'];
}

export function commandSheet(initial = '') {
  if (!S.trip) return;
  const input = h('textarea', { class: 'input cmd-input', rows: '2', placeholder: 'For example: done Westminster Abbey', autocapitalize: 'sentences', autocomplete: 'off', enterkeyhint: 'go', 'aria-label': 'Tell Trip Hub what happened' }, initial);
  const out = h('div', { class: 'cmd-out', 'aria-live': 'polite' });
  const done = h('div', { class: 'cmd-log', 'aria-live': 'polite' });
  let timer = 0;
  let run = null; // what the Return key does for the current result

  const finish = (message, undo) => {
    input.value = '';
    out.replaceChildren();
    run = null;
    done.prepend(h('div', { class: 'cmd-done' }, iconChip('check', 'green', 16), h('span', { class: 'grow' }, message),
      undo ? h('button', { type: 'button', class: 'link', onclick: async (e) => { await undo(); e.target.closest('.cmd-done').remove(); rerender(); toast('Undone'); } }, 'Undo') : null));
    while (done.children.length > 4) done.lastChild.remove();
    rerender();
    input.focus();
  };

  const result = (name, tone, kicker, title, sub, actions) => h('div', { class: 'cmd-card' },
    h('div', { class: 'cmd-top' }, iconChip(name, tone, 18), h('div', { class: 'grow' }, h('div', { class: 'eyebrow' }, kicker), h('div', { class: 'row-title' }, title), sub ? h('div', { class: 'row-sub' }, sub) : null)),
    h('div', { class: 'row gap' }, actions));

  function show(r) {
    run = null;
    if (r.kind === 'none') {
      out.replaceChildren(input.value.trim() ? h('p', { class: 'muted small' }, 'Not sure what that means yet. Try starting with "done", "spent", "add" or "pack".') : '');
      return;
    }
    if (r.kind === 'tick') {
      if (!r.matches.length) { out.replaceChildren(h('p', { class: 'muted small' }, `Nothing in the plan or the checklists sounds like "${r.phrase}".`)); return; }
      const act = async (m) => {
        const id = m.type === 'plan' ? M.planCheckId(m.id) : m.id;
        await toggleCheck(id, r.done);
        finish(`${r.done ? 'Ticked' : 'Unticked'}: ${m.title}`, () => toggleCheck(id, !r.done));
      };
      const where = (m) => (m.type === 'plan' ? `Plan · ${shortDay(m.date)}${m.time ? ' · ' + m.time : ''}` : `Checklist · ${LIST_NAMES[m.list] || m.list}`) + (m.done === r.done ? (r.done ? ' · already ticked' : ' · not ticked') : '');
      const [first, ...rest] = r.matches;
      run = () => act(first);
      out.replaceChildren(
        result(r.done ? 'check' : 'refresh', r.done ? 'green' : 'slate', r.done ? 'Mark as done' : 'Mark as not done', first.title, where(first), [btn(r.done ? 'Mark done' : 'Untick', () => act(first), 'primary grow', 'check')]),
        rest.length ? h('div', { class: 'cmd-alt' }, h('span', { class: 'field-label' }, 'Or did you mean'),
          h('ul', { class: 'rows plain' }, rest.map((m) => h('li', null, h('button', { type: 'button', class: 'rowitem', onclick: () => act(m) },
            h('div', { class: 'grow' }, h('div', { class: 'row-title' }, m.title), h('div', { class: 'row-sub' }, where(m))), h('span', { class: 'chev' }, icon('right', 18))))))) : null);
      return;
    }
    if (r.kind === 'expense') {
      const p = people();
      const payer = p.includes(r.paidBy) ? r.paidBy : (S.settings.me || p[0]);
      const money = r.currency === 'INR' ? `₹${r.amount.toLocaleString('en-IN')} (about ${M.money(Math.round((r.amount / fxRate()) * 100))})` : `${M.money(Math.round(r.amount * 100))} (about ${M.rupees(Math.round(r.amount * 100), fxRate())})`;
      const seed = { amount: r.amount, currency: r.currency, desc: r.desc, category: r.category || undefined, paidBy: payer, date: r.date, method: r.method };
      const save = async () => {
        const rec = await quickExpense(seed);
        finish(`Expense saved: ${r.desc || rec.category}, ${r.currency === 'INR' ? '₹' : '£'}${r.amount}`, () => putExpense({ ...rec, deleted: true, at: Date.now() }));
      };
      run = save;
      out.replaceChildren(result('money', 'green', 'Add an expense', `${r.desc || r.category || 'Expense'} · ${money}`,
        `${r.category || 'Other'} · paid by ${payer}${r.method === 'cash' ? ' in cash' : ''} · split 50/50 · ${shortDay(r.date)}`,
        [btn('Edit first', () => { s.close(); expenseSheet({ ...seed, method: undefined }); }, 'soft grow'), btn('Save expense', save, 'primary grow', 'check')]));
      return;
    }
    if (r.kind === 'plan') {
      const save = async () => {
        const rec = await savePlanEntry({ title: r.title, date: r.date, time: r.time, type: 'Other' });
        S.viewDate = r.date;
        finish(`Added to the plan: ${r.title}`, () => removePlanEntry(rec));
      };
      run = save;
      out.replaceChildren(result('plan', 'blue', 'Add to the plan', r.title, `${shortDay(r.date)}${r.time ? ' at ' + r.time : ' · no set time'}`,
        [btn('Edit first', () => { s.close(); planSheet({ title: r.title, date: r.date, time: r.time }); }, 'soft grow'), btn('Add to plan', save, 'primary grow', 'check')]));
      return;
    }
    if (r.kind === 'pack') {
      const bag = liveBags().find((b) => b.id === r.bag);
      const { items } = readPacking(r.text, { people: people(), me: S.settings.me, spots: spotsOf(bag.kind) });
      if (items.length) {
        const names = items.map((i) => (i.qty > 1 ? `${i.item} × ${i.qty}` : i.item)).join(', ');
        const save = async () => { const undo = await packItems(bag, items); finish(`In the ${bag.name.toLowerCase()}: ${names}`, undo); };
        run = save;
        out.replaceChildren(result('case', 'amber', 'Put in a bag', names, [bag.name, spotLabel(bag.kind, items[0].spot)].filter(Boolean).join(' · '), [btn('Put it in', save, 'primary grow', 'check')]));
        return;
      }
    }
    if (r.kind === 'item') {
      const day = dayInfo(tripDays().some((d) => d.date === realToday()) ? realToday() : viewDate());
      const list = r.list === 'day' ? (day ? `Day ${day.day}` : 'Pre-trip') : r.list;
      const label = r.list === 'day' && day ? `${shortDay(day.date)} checklist` : (LIST_NAMES[list] || list);
      const save = async () => {
        await addItem(list, r.list === 'day' && day ? day.date : '', r.text, 'Both');
        const added = S.items[S.items.length - 1];
        finish(`Added to ${label}: ${r.text}`, () => removeItem(added));
      };
      run = save;
      out.replaceChildren(result('lists', 'violet', 'Add a checklist item', r.text, label, [btn('Add item', save, 'primary grow', 'check')]));
      return;
    }
    if (r.kind === 'cash') {
      const p = people();
      const b = cashNow();
      const open = () => { s.close(); go('money'); setTimeout(() => document.querySelector('.cash-card')?.scrollIntoView({ block: 'center' }), 60); };
      run = open;
      out.replaceChildren(result('cash', 'green', 'Cash in hand', p.map((n, i) => `${n} ${M.cashText(b.GBP[i])}`).join(' · '),
        b.used.INR ? p.map((n, i) => `${n} ${M.cashText(b.INR[i], 'INR')}`).join(' · ') : (b.used.GBP ? `${M.cashText(b.GBP[0] + b.GBP[1])} together` : 'No cash entered yet.'), [btn('Open Money', open, 'soft grow')]));
      return;
    }
    if (r.kind === 'cash-add' || r.kind === 'cash-count') {
      const have = cashNow()[r.currency][personIndex(r.person)];
      const cents = Math.round(r.amount * 100);
      const count = r.kind === 'cash-count';
      const delta = count ? cents - have : cents;
      const save = async () => {
        if (count && !delta) { finish(`${r.person}'s cash already matches`); return; }
        const rec = { id: M.uid(), kind: count ? 'adjust' : 'add', person: r.person, amount: delta / 100, currency: r.currency, date: realToday(), note: count ? `Counted: ${M.cashText(cents, r.currency)}` : r.note, created: Date.now(), at: Date.now() };
        await putCash(rec);
        finish(count ? `${r.person}'s cash set to ${M.cashText(cents, r.currency)}` : `Cash added: ${M.cashText(cents, r.currency)} for ${r.person}`, () => putCash({ ...rec, deleted: true, at: Date.now() }));
      };
      run = save;
      out.replaceChildren(result(count ? 'check' : 'plus', count ? 'amber' : 'green', count ? 'Count the cash' : 'Add cash', `${r.person}: ${M.cashText(cents, r.currency)}`,
        count ? `Trip Hub has ${M.cashText(have, r.currency)}, so this corrects it by ${delta > 0 ? '+' : ''}${M.cashText(delta, r.currency)}.` : `${r.person} then has ${M.cashText(have + cents, r.currency)} in cash.${r.note ? ' ' + r.note + '.' : ''}`,
        [btn(count ? 'Correct it' : 'Add cash', save, 'primary grow', 'check')]));
      return;
    }
    if (r.kind === 'cash-give') {
      const p = people();
      const cents = Math.round(r.amount * 100);
      const save = async () => {
        const rec = { id: M.uid(), date: realToday(), city: '', category: M.SETTLEMENT, desc: 'Cash handed over', amount: r.amount, currency: r.currency, fx: r.currency === 'INR' ? fxRate() : undefined,
          paidBy: r.from, method: cashMethod(), split: r.to === p[0] ? 'a' : 'b', note: '', created: Date.now(), at: Date.now(), by: S.settings.me || '' };
        await putExpense(rec);
        finish(`${r.from} gave ${r.to} ${M.cashText(cents, r.currency)} in cash`, () => putExpense({ ...rec, deleted: true, at: Date.now() }));
      };
      run = save;
      out.replaceChildren(result('swap', 'blue', 'Hand over cash', `${r.from} to ${r.to}: ${M.cashText(cents, r.currency)}`,
        `${r.to} then owes ${r.from} this amount, less whatever ${r.to} pays for you both.`, [btn('Hand over', save, 'primary grow', 'check')]));
      return;
    }
    if (r.kind === 'day') {
      const date = r.said ? r.date : (S.tab === 'plan' ? viewDate() : r.date);
      const n = planFor(date).length;
      const open = () => { s.close(); dayEditSheet(date); };
      run = open;
      out.replaceChildren(result('edit', 'blue', 'Edit the whole day', shortDay(date), n ? `${n} ${n === 1 ? 'plan' : 'plans'} now. Rewrite them as text, dictate, or read a photo.` : 'Nothing planned yet. Write or dictate the day.',
        [btn('Open the day', open, 'primary grow', 'edit')]));
      return;
    }
    if (r.kind === 'go') {
      const open = () => { s.close(); go(r.tab); };
      run = open;
      out.replaceChildren(result('right', 'slate', 'Go to', r.tab === 'docs' ? 'Bookings & files' : r.tab[0].toUpperCase() + r.tab.slice(1), '', [btn('Open', open, 'primary grow')]));
      return;
    }
    if (r.kind === 'review') {
      const open = () => { s.close(); reviewSheet(); };
      run = open;
      out.replaceChildren(result('lists', 'green', 'Review', 'Did we do it all?', 'What you ticked and what you missed.', [btn('Open the review', open, 'primary grow')]));
      return;
    }
    if (r.kind === 'next') {
      const today = realToday();
      const { items, cur, next } = nowAndNext(today);
      const upcoming = next >= 0 ? items[next] : planAll().find((p) => p.date > today);
      const now = cur >= 0 ? items[cur] : null;
      out.replaceChildren(result('clock', 'blue', upcoming ? 'Next' : 'Plan', upcoming ? upcoming.title : 'Nothing else is planned',
        upcoming ? `${upcoming.date === today ? 'Today' : shortDay(upcoming.date)}${upcoming.time ? ' at ' + upcoming.time : ''}${now ? ` · now: ${now.title}` : ''}` : '',
        [btn('Open the plan', () => { s.close(); S.viewDate = upcoming?.date || today; go('plan'); }, 'soft grow')]));
    }
  }

  /** Several numbered points or lines at once: "tomorrow: 1. breakfast 2. castle 3. lunch". They go into one day. */
  function showList(text) {
    if (!/\n|(?:^|\s)(?:1[.)]|one[.):]|(?:one|1) dot|(?:number|point|step) (?:one|1))(?:\s|$)/i.test(text)) return false;
    const rows = listPoints(text);
    if (rows.length < 2) return false;
    const ctx = context();
    const lead = text.split(/\n|(?:^|\s)(?:1[.)]|one[.):]|(?:one|1) dot|(?:number|point|step) (?:one|1))(?:\s|$)/i)[0];
    const named = findDay(wordsToNumbers(tidy(lead)), ctx);
    const date = named.said && dayInfo(named.date) ? named.date : (S.tab === 'plan' || !dayInfo(realToday()) ? viewDate() : realToday());
    const asText = dayToText(rows);
    const save = async () => {
      const now = planFor(date);
      const undo = await saveDayPlan(date, planDay(now, [dayToText(now), asText].filter(Boolean).join('\n'), { city: dayInfo(date)?.city }));
      S.viewDate = date;
      finish(`${rows.length} plans added to ${shortDay(date)}`, undo);
    };
    run = save;
    out.replaceChildren(h('div', { class: 'cmd-card' },
      h('div', { class: 'cmd-top' }, iconChip('plan', 'blue', 18), h('div', { class: 'grow' }, h('div', { class: 'eyebrow' }, 'Add to the plan'), h('div', { class: 'row-title' }, `${rows.length} plans for ${shortDay(date)}`))),
      h('ol', { class: 'cmd-points' }, rows.map((p) => h('li', null, p.time ? h('span', { class: 'dp-time' }, p.time) : h('span', { class: 'dp-time' }), h('span', null, p.title)))),
      h('div', { class: 'row gap' }, btn('Edit first', () => { s.close(); dayEditSheet(date, { addText: asText }); }, 'soft grow'), btn(`Add ${rows.length} plans`, save, 'primary grow', 'check'))));
    return true;
  }

  const read = () => { run = null; const said = fixNames(input.value, people()); if (!showList(said)) show(parseCommand(said, context())); };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(read, 220); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); clearTimeout(timer); read(); run?.(); } });

  const chips = h('div', { class: 'chips scroll' }, examples().map((t) => h('button', { type: 'button', class: 'chip', onclick: () => { input.value = t; read(); input.focus(); } }, t)));
  const s = openSheet('Tell Trip Hub', [
    input,
    h('div', { class: 'cmd-hint' }, icon('mic', 15), h('span', null, 'Tap the microphone on your keyboard and say it, or type. Nothing changes until you confirm.')),
    out, done,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Things you can say'), chips),
  ], { subtitle: 'Tick things off, log spending or add plans in a few words.', onClose: () => { clearTimeout(timer); rerender(); } });
  if (initial) read();
  setTimeout(() => input.focus(), 280);
}
