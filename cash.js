// Cash in hand: how much each traveller is carrying, and the forms that add to it, hand it
// over or correct it after a count. Paying an expense in cash takes it off by itself.
import * as M from './model.js';
import { h, icon, fmtDate, toast } from './util.js';
import { S, people, personIndex, fxRate, realToday, cashNow, cashMoves, cashMethod, putCash, putExpense, rerender, go } from './store.js';
import { card, cardHead, count, btn, field, group, segmented, avatar, iconChip, openSheet, askConfirm } from './ui.js';
import { expenseSheet, settleSheet } from './expenses.js';

const day = (date) => fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
const symbol = (currency) => (currency === 'INR' ? '₹' : '£');

/** One line of the cash history. Tapping it opens whatever made it. */
function moveRow(m, close) {
  const [name, tone] = m.type === 'in' ? ['plus', 'green'] : m.type === 'move' ? ['swap', 'blue'] : m.type === 'adjust' ? ['check', 'amber'] : ['cash', 'slate'];
  const shown = m.type === 'move' ? M.cashText(Math.abs(m.amount), m.currency) : (m.amount > 0 ? '+' : '') + M.cashText(m.amount, m.currency);
  const open = () => {
    close?.();
    if (m.source === 'cash') cashSheet({ existing: S.cash.find((c) => c.id === m.id) });
    else {
      const e = S.expenses.find((x) => x.id === m.id);
      if (e) (e.category === M.SETTLEMENT ? settleSheet(e) : expenseSheet(e));
    }
  };
  return h('li', null, h('button', { type: 'button', class: 'rowitem', onclick: open }, iconChip(name, tone, 17),
    h('div', { class: 'grow' }, h('div', { class: 'row-title' }, m.title), h('div', { class: 'row-sub' }, `${m.type === 'move' ? `${m.person} to ${m.to}` : m.person} · ${day(m.date)}`)),
    h('span', { class: 'amount' + (m.type === 'in' || (m.type === 'adjust' && m.amount > 0) ? ' plus' : '') }, shown)));
}

/** The Cash section of the Money screen. */
export function cashCard() {
  const p = people();
  const moves = cashMoves();
  if (!moves.length) {
    return h('section', { class: 'card cash-card' }, cardHead('Cash in hand'),
      h('p', { class: 'muted small' }, 'Carrying cash? Enter what each of you has. Anything paid in cash then comes off it by itself, so you always know what is left.'),
      btn('Set starting cash', startCashSheet, 'soft wide', 'cash'));
  }
  const b = cashNow();
  const fx = fxRate();
  const short = p.filter((_, i) => b.GBP[i] < 0 || b.INR[i] < 0);
  return h('section', { class: 'card cash-card' },
    cardHead('Cash in hand', count(`${M.cashText(b.GBP[0] + b.GBP[1])} together`)),
    h('div', { class: 'duo flat' }, p.map((name, i) => h('div', { class: 'duo-cell' },
      h('div', { class: 'duo-name' }, avatar(name, i, 'xs'), name),
      h('div', { class: 'cash-amt' + (b.GBP[i] < 0 ? ' bad' : '') }, M.cashText(b.GBP[i])),
      h('div', { class: 'amount-sub' + (b.INR[i] < 0 ? ' bad' : '') }, b.used.INR ? `and ${M.cashText(b.INR[i], 'INR')} in rupees` : `≈ ${M.rupees(Math.max(0, b.GBP[i]), fx)}`)))),
    short.length ? h('div', { class: 'notice flat' }, iconChip('info', 'amber', 16), h('div', { class: 'grow' }, `${short.join(' and ')} ${short.length === 1 ? 'has' : 'have'} paid out more cash than was entered. Add the cash that is missing, or count what is there.`)) : null,
    h('div', { class: 'row gap' }, btn('Add cash', () => cashSheet({ mode: 'add' }), 'soft grow'), btn('Hand over', () => cashSheet({ mode: 'give' }), 'soft grow'), btn('Count', () => cashSheet({ mode: 'count' }), 'soft grow')),
    h('div', { class: 'group-label' }, 'Latest'),
    h('ul', { class: 'rows' }, moves.slice(0, 4).map((m) => moveRow(m))),
    moves.length > 4 ? h('button', { type: 'button', class: 'link center', onclick: cashLogSheet }, `See all ${moves.length} cash entries`) : null);
}

/** A slim line for the Today screen. Nothing until some cash has been entered. */
export function cashRow() {
  if (!cashMoves().length) return null;
  const p = people();
  const b = cashNow();
  return h('button', { type: 'button', class: 'notice cash-line', onclick: () => { go('money'); setTimeout(() => document.querySelector('.cash-card')?.scrollIntoView({ block: 'center' }), 60); } },
    iconChip('cash', 'green', 16),
    h('div', { class: 'grow' }, h('span', { class: 'eyebrow' }, 'Cash in hand'), h('span', { class: 'cash-pair' }, p.map((name, i) => h('span', { class: b.GBP[i] < 0 ? 'bad' : '' }, `${name} ${M.cashText(b.GBP[i])}`)))),
    h('span', { class: 'chev' }, icon('right', 16)));
}

export function cashLogSheet() {
  const moves = cashMoves();
  const s = openSheet('Cash entries', [h('ul', { class: 'rows' }, moves.map((m) => moveRow(m, () => s.close())))], { subtitle: 'Cash added, handed over, counted and spent. Newest first.' });
}

/** What each of you starts with, in pounds and, if you carry them, rupees. */
export function startCashSheet() {
  const p = people();
  const f = p.map(() => ({ GBP: '', INR: '' }));
  const box = (i, cur) => h('input', { class: 'input', type: 'text', inputmode: 'decimal', placeholder: cur === 'GBP' ? '£0' : '₹0', 'aria-label': `${p[i]}: ${cur === 'GBP' ? 'pounds' : 'rupees'}`, oninput: (e) => { f[i][cur] = e.target.value.replace(/,/g, '').replace(/[^\d.]/g, ''); } });
  const save = async () => {
    let n = 0;
    for (let i = 0; i < p.length; i++) for (const cur of ['GBP', 'INR']) {
      const amount = Number(f[i][cur]);
      if (!(amount > 0)) continue;
      await putCash({ id: M.uid(), kind: 'add', person: p[i], amount, currency: cur, date: realToday(), note: 'Starting cash', created: Date.now() + n, at: Date.now() });
      n++;
    }
    if (!n) { toast('Enter at least one amount'); return; }
    s.close();
    rerender();
    toast('Cash saved');
  };
  const s = openSheet('Starting cash', [
    h('p', { class: 'muted small' }, 'Enter the cash each of you is carrying now. Leave a box empty if there is none.'),
    ...p.map((name, i) => h('div', { class: 'field' }, h('span', { class: 'field-label cash-who' }, avatar(name, i, 'xs'), name), h('div', { class: 'two' }, box(i, 'GBP'), box(i, 'INR')))),
    h('p', { class: 'muted small' }, 'Left box: pounds. Right box: rupees.'),
  ], { footer: [btn('Save', save, 'primary grow')] });
}

/**
 * mode 'add': cash in from a cash machine or an exchange.
 * mode 'give': one of you hands cash to the other.
 * mode 'count': say what is really there and the figure is corrected.
 * existing: a cash entry to change or delete.
 */
export function cashSheet({ mode = 'add', existing = null } = {}) {
  const p = people();
  if (existing) mode = existing.kind === 'adjust' ? 'fix' : 'add';
  const me = S.settings.me && p.includes(S.settings.me) ? S.settings.me : p[0];
  const f = { person: existing?.person || me, amount: existing ? String(Math.abs(existing.amount)) : '', currency: existing?.currency || 'GBP', date: existing?.date || realToday(), note: existing?.note || '' };
  const other = () => (f.person === p[0] ? p[1] : p[0]);
  const held = () => cashNow()[f.currency][personIndex(f.person)];
  const info = h('p', { class: 'muted small center', 'aria-live': 'polite' });
  const sym = h('span', { class: 'amount-symbol', 'aria-hidden': 'true' }, symbol(f.currency));
  const fit = () => { input.style.width = Math.max(2.2, (f.amount || '0').length + 0.25) + 'ch'; };
  const input = h('input', { class: 'amount-input', type: 'text', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', value: f.amount, 'aria-label': 'Amount',
    oninput: (e) => { f.amount = e.target.value.replace(/,/g, '').replace(/[^\d.]/g, ''); e.target.value = f.amount; fit(); show(); } });
  const show = () => {
    sym.textContent = symbol(f.currency);
    const have = held();
    const n = Math.round((Number(f.amount) || 0) * 100);
    if (mode === 'add') info.textContent = `${f.person} has ${M.cashText(have, f.currency)} in cash now${n ? `, and ${M.cashText(have + n, f.currency)} after this` : ''}.`;
    if (mode === 'give') info.textContent = `${f.person} has ${M.cashText(have, f.currency)} in cash. ${other()} then owes ${f.person} this amount, less whatever ${other()} goes on to pay for you both.`;
    if (mode === 'count') info.textContent = f.amount === '' ? `Trip Hub has ${f.person} at ${M.cashText(have, f.currency)}. Enter what is really there.` : n === have ? 'That matches. Nothing to correct.' : `Trip Hub has ${M.cashText(have, f.currency)}, so this corrects it by ${n > have ? '+' : ''}${M.cashText(n - have, f.currency)}.`;
    if (mode === 'fix') info.textContent = 'A correction made after counting the cash.';
  };
  const who = segmented(p.map((n, i) => [n, [avatar(n, i, 'xs'), n]]), f.person, (v) => { f.person = v; show(); });
  const cur = segmented([['GBP', '£ Pounds'], ['INR', '₹ Rupees']], f.currency, (v) => { f.currency = v; show(); });
  const save = async () => {
    const n = Number(f.amount);
    if (mode !== 'count' && !(n > 0)) { toast('Enter an amount'); input.focus(); return; }
    if (mode === 'count' && f.amount === '') { toast('Enter what is there'); input.focus(); return; }
    if (mode === 'give') {
      await putExpense({ id: M.uid(), date: f.date, city: '', category: M.SETTLEMENT, desc: 'Cash handed over', amount: n, currency: f.currency, fx: f.currency === 'INR' ? fxRate() : undefined,
        paidBy: f.person, method: cashMethod(), split: other() === p[0] ? 'a' : 'b', note: f.note.trim(), created: Date.now(), at: Date.now(), by: S.settings.me || '' });
    } else if (mode === 'count') {
      const delta = Math.round(n * 100) - held();
      if (!delta) { s.close(); toast('It already matches'); return; }
      await putCash({ id: M.uid(), kind: 'adjust', person: f.person, amount: delta / 100, currency: f.currency, date: f.date, note: f.note.trim() || `Counted: ${M.cashText(Math.round(n * 100), f.currency)}`, created: Date.now(), at: Date.now() });
    } else {
      const sign = mode === 'fix' && existing.amount < 0 ? -1 : 1;
      await putCash({ id: existing?.id || M.uid(), kind: mode === 'fix' ? 'adjust' : 'add', person: f.person, amount: sign * n, currency: f.currency, date: f.date, note: f.note.trim(), created: existing?.created || Date.now(), at: Date.now() });
    }
    s.close();
    rerender();
    toast(mode === 'give' ? 'Cash handed over' : mode === 'count' ? 'Cash corrected' : 'Cash saved');
  };
  const footer = [btn(mode === 'give' ? 'Hand over' : mode === 'count' ? 'Correct it' : 'Save', save, 'primary grow')];
  if (existing) footer.unshift(h('button', { type: 'button', class: 'btn danger square', 'aria-label': 'Delete this cash entry', onclick: async () => {
    if (!(await askConfirm('Delete this cash entry?', 'The cash figures change as if it had never been entered.', 'Delete', true))) return;
    await putCash({ ...existing, deleted: true, at: Date.now() });
    s.close(); rerender();
  } }, icon('trash', 20)));
  const title = existing ? (mode === 'fix' ? 'Cash correction' : 'Cash added') : mode === 'give' ? 'Hand over cash' : mode === 'count' ? 'Count the cash' : 'Add cash';
  const s = openSheet(title, [
    group(mode === 'give' ? 'Who is handing it over?' : mode === 'count' ? 'Whose cash?' : 'Who has it?', who),
    h('div', { class: 'amount-block' }, cur, h('div', { class: 'amount-line' }, sym, input), info),
    field('Date', h('input', { class: 'input', type: 'date', value: f.date, onchange: (e) => { f.date = e.target.value; } })),
    field('Note', h('input', { class: 'input', value: f.note, placeholder: mode === 'add' ? 'For example: cash machine at Heathrow' : 'Optional', autocomplete: 'off', oninput: (e) => { f.note = e.target.value; } })),
  ], { footer });
  fit();
  show();
  if (!existing) setTimeout(() => input.focus(), 280);
}
