// Adding, editing and settling expenses, including filling one in from a photo of the receipt.
import * as M from './model.js';
import { h, icon, toast, pickFiles, todayISO } from './util.js';
import { S, people, personIndex, methods, categories, fxRate, realToday, dayInfo, liveDocs, bothAmounts, cashNow, cashMethod, putExpense, saveDoc, deleteDoc, rerender, refreshStorage, askToKeep } from './store.js';
import { btn, field, group, segmented, chipRow, avatar, iconChip, openSheet, askConfirm, bar, toggleRow } from './ui.js';
import { categoryIcon } from './parts.js';
import { openDoc } from './documents.js';

const symbol = (currency) => (currency === 'INR' ? '₹' : '£');
const hasReceipt = (e) => !!e.receipt && liveDocs().some((d) => d.id === e.receipt);

export function expenseRow(e) {
  const p = people();
  const isSettle = e.category === M.SETTLEMENT;
  const [name, tone] = categoryIcon(e.category);
  const amounts = bothAmounts(e);
  const split = e.split === 'a' ? `${p[0]} only` : e.split === 'b' ? `${p[1]} only` : e.split === 'custom' ? `${M.firstPct(e)}/${100 - M.firstPct(e)}` : '';
  const paid = e.method && e.method.toLowerCase().startsWith((e.paidBy || '').toLowerCase()) ? e.method : [e.paidBy, e.method].filter(Boolean).join(' · ');
  const other = e.paidBy === p[0] ? p[1] : p[0];
  return h('li', null, h('button', { type: 'button', class: 'rowitem', onclick: () => (isSettle ? settleSheet(e) : expenseSheet(e)) },
    iconChip(name, tone),
    h('div', { class: 'grow' },
      h('div', { class: 'row-title' }, isSettle ? (M.isCash(e) && /handed/i.test(e.desc || '') ? `${e.paidBy} gave ${other} cash` : `${e.paidBy} paid ${other} back`) : (e.desc || e.category), hasReceipt(e) ? h('span', { class: 'clipmark', 'aria-label': 'Receipt attached' }, icon('clip', 13)) : null),
      h('div', { class: 'row-sub' }, isSettle ? (M.isCash(e) ? 'In cash' : 'Settling up') : [e.desc ? e.category : null, paid, split].filter(Boolean).join(' · '))),
    h('div', { class: 'row-amt' }, h('span', { class: 'amount' }, amounts.main), h('span', { class: 'amount-sub' }, amounts.other))));
}

/** Opens the camera or photo library, then the expense form with the receipt being read. */
export async function scanReceipt(seed = {}) {
  const files = await pickFiles({ multiple: false, accept: 'image/*' });
  if (files.length) expenseSheet(seed, { receiptFile: files[0] });
}

/**
 * Saves an expense straight away, filling anything not given the way the form would:
 * this phone's person as payer, their card, a 50/50 split. Returns the saved record.
 */
export async function quickExpense(seed) {
  const p = people();
  const paidBy = p.includes(seed.paidBy) ? seed.paidBy : (S.settings.me || p[0]);
  const all = methods();
  const cash = all.find((m) => /cash/i.test(m));
  const card = all.find((m) => m.toLowerCase().startsWith(paidBy.toLowerCase())) || all.find((m) => !/cash/i.test(m)) || all[0];
  const cats = categories();
  const date = seed.date || realToday();
  const rec = {
    id: M.uid(), date, city: dayInfo(date)?.city || '', category: cats.includes(seed.category) ? seed.category : (cats.includes('Other') ? 'Other' : cats[0]),
    desc: String(seed.desc || '').trim(), amount: Number(seed.amount), currency: seed.currency === 'INR' ? 'INR' : 'GBP',
    fx: seed.currency === 'INR' ? fxRate() : undefined, paidBy, method: seed.method === 'cash' && cash ? cash : card, split: 'equal', aPct: undefined,
    note: '', receipt: undefined, created: Date.now(), at: Date.now(), by: S.settings.me || '',
  };
  await putExpense(rec);
  return rec;
}

export function expenseSheet(seed = {}, { receiptFile = null } = {}) {
  const p = people();
  const editing = !!seed.id;
  const me = S.settings.me || p[0];
  const defaultMethod = (who) => methods().find((m) => m.toLowerCase().startsWith(who.toLowerCase())) || methods()[0];
  const cats = [...new Set([...categories(), seed.category].filter(Boolean))];
  const f = {
    amount: seed.amount != null && seed.amount !== '' ? String(seed.amount) : '', currency: seed.currency || 'GBP', fx: seed.fx || fxRate(), desc: seed.desc || '',
    category: seed.category || (cats.includes('Food') ? 'Food' : cats[0]), date: seed.date || realToday(),
    paidBy: seed.paidBy || me, method: seed.method || defaultMethod(seed.paidBy || me),
    split: seed.split || 'equal', aPct: seed.aPct ?? 50, note: seed.note || '',
  };
  // Anything already filled in, by the user or by the caller, is never overwritten by the receipt.
  const touched = new Set(['amount', 'currency', 'desc', 'category', 'date'].filter((k) => editing || (seed[k] != null && seed[k] !== '')));
  let methodTouched = editing;
  let alive = true;
  const rc = { file: null, docId: hasReceipt(seed) ? seed.receipt : null, state: 'none', result: null, url: '', error: '' };

  /* ----- amount ----- */
  const sym = h('span', { class: 'amount-symbol', 'aria-hidden': 'true' }, symbol(f.currency));
  const amount = h('input', { class: 'amount-input', type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off', 'aria-label': 'Amount', value: f.amount,
    oninput: (e) => {
      let v = e.target.value.replace(/,/g, '.').replace(/[^\d.]/g, '');
      const dot = v.indexOf('.');
      if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '').slice(0, 2);
      if (v !== e.target.value) e.target.value = v;
      f.amount = v; touched.add('amount'); refresh();
    } });
  const currencySeg = segmented([['GBP', '£ Pounds'], ['INR', '₹ Rupees']], f.currency, (v) => { f.currency = v; touched.add('currency'); refresh(); });
  const convert = h('p', { class: 'convert', 'aria-live': 'polite' });
  const fxInput = h('input', { class: 'input', type: 'number', inputmode: 'decimal', min: '1', step: '0.01', value: f.fx, oninput: (e) => { f.fx = Number(e.target.value) || 0; refresh(); } });
  const fxField = field('Rupees per pound for this expense', fxInput);
  const others = h('div', { class: 'cand', hidden: true });

  /* ----- details ----- */
  const desc = h('input', { class: 'input', value: f.desc, placeholder: 'For example: lunch', autocomplete: 'off', oninput: (e) => { f.desc = e.target.value; touched.add('desc'); } });
  const catChips = chipRow(cats.map((c) => [c, c, icon(categoryIcon(c)[0], 16)]), f.category, (v) => { f.category = v; touched.add('category'); }, 'Category');
  catChips.classList.add('scroll');
  const date = h('input', { class: 'input', type: 'date', value: f.date, onchange: (e) => { f.date = e.target.value; touched.add('date'); } });
  const cashHint = h('span', { class: 'field-hint', 'aria-live': 'polite', hidden: true });
  // Paying in cash comes out of the payer's cash. Say how much they have, allowing for this expense if it is being edited.
  const showCash = () => {
    const b = cashNow();
    const on = M.isCash(f) && (b.used.GBP || b.used.INR);
    cashHint.hidden = !on;
    if (!on) return;
    const was = editing && M.isCash(seed) && seed.paidBy === f.paidBy && (seed.currency || 'GBP') === f.currency ? Math.round((Number(seed.amount) || 0) * 100) : 0;
    const have = b[f.currency][personIndex(f.paidBy)] + was;
    const left = have - Math.round((Number(f.amount) || 0) * 100);
    cashHint.textContent = `${f.paidBy} has ${M.cashText(have, f.currency)} in cash${Number(f.amount) > 0 ? `, ${M.cashText(left, f.currency)} after this` : ''}.${left < 0 ? ' That is more than was entered.' : ''}`;
  };
  const methodChips = chipRow(methods(), f.method, (v) => { f.method = v; methodTouched = true; showCash(); }, 'Paid with');
  methodChips.classList.add('scroll');
  const paidSeg = segmented(p.map((n, i) => [n, [avatar(n, i, 'xs'), n]]), f.paidBy, (v) => {
    f.paidBy = v;
    if (!methodTouched) { f.method = defaultMethod(v); methodChips.set(f.method); }
    showCash();
  });
  const pctLabel = h('span', { class: 'field-hint' });
  const pct = h('input', { class: 'range', type: 'range', min: '0', max: '100', step: '5', value: f.aPct, 'aria-label': `${p[0]}'s share in percent`, oninput: (e) => { f.aPct = Number(e.target.value); refresh(); } });
  const pctField = h('div', { class: 'field' }, pct, pctLabel);
  const shares = h('p', { class: 'shares', 'aria-live': 'polite' });
  const splitSeg = segmented([['equal', '50/50'], ['a', `${p[0]} only`], ['b', `${p[1]} only`], ['custom', 'Custom']], f.split, (v) => { f.split = v; refresh(); });
  splitSeg.classList.add('tight');

  function refresh() {
    sym.textContent = symbol(f.currency);
    amount.placeholder = f.currency === 'INR' ? '0' : '0.00';
    amount.style.width = Math.max(2.2, (f.amount || amount.placeholder).length + 0.25) + 'ch'; // hug the digits, so the £ sits beside them
    fxField.hidden = f.currency !== 'INR';
    showCash();
    pctField.hidden = f.split !== 'custom';
    pctLabel.textContent = `${p[0]} ${f.aPct}% · ${p[1]} ${100 - f.aPct}%`;
    const n = Number(f.amount);
    const rate = f.currency === 'INR' ? (Number(f.fx) || 0) : fxRate();
    const pence = M.gbpPence({ amount: n, currency: f.currency, fx: f.fx });
    if (n > 0 && rate > 0) {
      convert.textContent = `${f.currency === 'INR' ? '≈ ' + M.money(pence) : '≈ ' + M.rupees(pence, rate)} at ₹${rate} to £1`;
      const [a, b] = M.sharePence({ ...f, amount: n });
      shares.replaceChildren(avatar(p[0], 0, 'xs'), `${p[0]} ${M.money(a)}`, h('span', { class: 'dot' }, '·'), avatar(p[1], 1, 'xs'), `${p[1]} ${M.money(b)}`);
    } else {
      convert.textContent = `₹${rate || fxRate()} to £1`;
      shares.replaceChildren();
    }
  }

  /* ----- receipt ----- */
  const slot = h('div', { class: 'rcpt-slot' });
  let meter = null;

  function drawReceipt() {
    if (rc.state === 'none' && rc.docId) {
      const meta = liveDocs().find((d) => d.id === rc.docId);
      slot.replaceChildren(h('div', { class: 'rcpt' }, iconChip('receipt', 'green', 22),
        h('div', { class: 'grow' }, h('div', { class: 'row-title' }, 'Receipt attached'), h('div', { class: 'row-sub' }, S.sync.on ? 'Opens offline, on both phones' : 'Kept on this phone')),
        btn('View', () => openDoc(meta), 'soft small')));
      return;
    }
    if (rc.state === 'none') {
      slot.replaceChildren(h('button', { type: 'button', class: 'scan-btn', onclick: pickReceipt }, iconChip('camera', 'blue', 22),
        h('span', { class: 'grow' }, h('span', { class: 'row-title' }, 'Scan a receipt'), h('span', { class: 'row-sub' }, 'Take a photo and the amount is filled in')),
        icon('right', 18)));
      return;
    }
    const r = rc.result;
    let title, sub;
    if (rc.state === 'reading') {
      meter = bar(0.03);
      title = 'Reading the receipt…';
      sub = meter;
    } else if (rc.state === 'done') {
      const found = symbol(r.currency || f.currency) + (Number.isInteger(r.amount) ? r.amount : r.amount.toFixed(2));
      title = r.confidence === 'high' ? `Found ${found}${r.merchant ? ' at ' + r.merchant : ''}` : `Best guess: ${found}`;
      sub = h('div', { class: 'row-sub' }, r.confidence === 'high' ? 'Check the details below, then save.' : 'The total was hard to read. Check it before saving.');
    } else {
      title = 'Could not read the total';
      sub = h('div', { class: 'row-sub' }, rc.error || 'Type the amount in. The photo is still kept with the expense.');
    }
    slot.replaceChildren(h('div', { class: 'rcpt ' + rc.state },
      h('img', { class: 'rcpt-thumb', src: rc.url, alt: 'Receipt photo' }),
      h('div', { class: 'grow' }, h('div', { class: 'row-title' }, title), sub),
      h('button', { type: 'button', class: 'icon-btn small', 'aria-label': 'Remove the photo', onclick: () => { forget(); drawReceipt(); } }, icon('close', 16))));
  }

  function forget() {
    if (rc.url) URL.revokeObjectURL(rc.url);
    Object.assign(rc, { file: null, state: 'none', result: null, url: '', error: '' });
    others.hidden = true;
  }

  function setAmount(n, currency) {
    f.amount = (currency || f.currency) === 'INR' && Number.isInteger(n) ? String(n) : n.toFixed(2);
    amount.value = f.amount;
    amount.classList.remove('flash');
    void amount.offsetWidth; // restart the highlight
    amount.classList.add('flash');
  }

  function applyReceipt(r) {
    if (r.currency && !touched.has('currency')) { f.currency = r.currency; currencySeg.set(r.currency); }
    if (r.amount != null && !touched.has('amount')) setAmount(r.amount, r.currency);
    if (r.merchant && !touched.has('desc')) { f.desc = r.merchant; desc.value = r.merchant; }
    if (r.date && !touched.has('date')) { f.date = r.date; date.value = r.date; }
    if (r.category && !touched.has('category')) { f.category = r.category; catChips.set(r.category); }
    const all = r.amount != null ? [r.amount, ...r.candidates] : r.candidates;
    if (all.length > 1 || (r.amount == null && all.length)) {
      const fmt = (n) => symbol(f.currency) + (Number.isInteger(n) && f.currency === 'INR' ? n : n.toFixed(2));
      const chips = chipRow(all.map((n) => [n, fmt(n)]), touched.has('amount') ? '' : r.amount, (n) => { setAmount(Number(n)); touched.add('amount'); refresh(); }, 'Other amounts on the receipt');
      chips.classList.add('scroll');
      others.replaceChildren(h('span', { class: 'field-label' }, 'Amounts on the receipt'), chips);
      others.hidden = false;
    }
    refresh();
  }

  async function startReading(file) {
    forget();
    Object.assign(rc, { file, state: 'reading', url: URL.createObjectURL(file) });
    drawReceipt();
    try {
      const [{ readReceipt }, { parseReceipt }] = await Promise.all([import('./ocr.js'), import('./receipt.js')]);
      const read = await readReceipt(file, (v) => { if (alive && rc.file === file && meter) meter.firstChild.style.width = Math.round(v * 100) + '%'; });
      if (!alive || rc.file !== file) return;
      rc.result = parseReceipt(read.text, { today: todayISO(), categories: cats });
      rc.state = rc.result.amount != null ? 'done' : 'failed';
      applyReceipt(rc.result);
    } catch (err) {
      if (!alive || rc.file !== file) return;
      rc.state = 'failed';
      rc.error = /cannot read receipts/i.test(err?.message || '') ? 'This phone cannot read receipts. Type the amount in; the photo is still kept.' : (/could not be opened/i.test(err?.message || '') ? 'That photo could not be opened. Try another one.' : '');
      console.warn('Receipt reading failed', err);
    }
    if (alive) drawReceipt();
  }

  async function pickReceipt() {
    const files = await pickFiles({ multiple: false, accept: 'image/*' });
    if (files.length && alive) startReading(files[0]);
  }

  /* ----- saving ----- */
  async function saveReceiptPhoto(expenseId) {
    const { shrinkPhoto } = await import('./ocr.js');
    let blob = rc.file;
    try { blob = (await shrinkPhoto(rc.file)).blob; } catch { /* keep the original photo */ }
    const buf = await blob.arrayBuffer();
    const label = (f.desc.trim() || f.category).replace(/[\\/:*?"<>|]/g, ' ').slice(0, 40).trim();
    const meta = { id: M.uid(), name: `Receipt ${label} ${f.date}.jpg`, type: blob.type || 'image/jpeg', size: buf.byteLength, category: 'Receipts', bookingId: '', expenseId, added: Date.now(), at: Date.now() };
    await saveDoc(meta, buf);
    return meta.id;
  }

  const saveBtn = btn(editing ? 'Save changes' : 'Save expense', async () => {
    const n = Number(f.amount);
    if (!(n > 0)) { toast('Enter an amount'); amount.focus(); return; }
    if (!f.date) { toast('Choose a date'); return; }
    if (f.currency === 'INR' && !(f.fx > 0)) { toast('Enter the rupee rate'); fxInput.focus(); return; }
    saveBtn.disabled = true;
    const id = seed.id || M.uid();
    let receipt = rc.docId || undefined;
    let photoFailed = false;
    if (rc.file) {
      try { receipt = await saveReceiptPhoto(id); }
      catch (err) { photoFailed = true; console.warn('Receipt photo not saved', err); }
    }
    await putExpense({
      id, date: f.date, city: dayInfo(f.date)?.city || '', category: f.category, desc: f.desc.trim(), amount: n,
      currency: f.currency, fx: f.currency === 'INR' ? f.fx : undefined, paidBy: f.paidBy, method: f.method, split: f.split,
      aPct: f.split === 'custom' ? Math.min(100, Math.max(0, Number(f.aPct) || 0)) : undefined, note: f.note.trim(), receipt,
      created: seed.created || Date.now(), at: Date.now(), by: S.settings.me || '',
    });
    s.close(); rerender();
    toast(photoFailed ? 'Expense saved, but the photo could not be kept' : editing ? 'Expense updated' : 'Expense saved');
    if (receipt && rc.file) { askToKeep(); refreshStorage(); }
  }, 'primary grow');

  const footer = [saveBtn];
  if (editing) footer.unshift(h('button', { type: 'button', class: 'btn danger square', 'aria-label': 'Delete this expense', onclick: async () => {
    if (!(await askConfirm('Delete this expense?', `${f.desc || f.category}, ${symbol(f.currency)}${f.amount}${rc.docId ? '. Its receipt photo is deleted too.' : ''}`, 'Delete', true))) return;
    await putExpense({ ...seed, deleted: true, at: Date.now() });
    const doc = rc.docId && liveDocs().find((d) => d.id === rc.docId);
    if (doc) await deleteDoc(doc);
    s.close(); rerender(); toast('Expense deleted');
  } }, icon('trash', 20)));

  const note = h('input', { class: 'input', value: f.note, placeholder: 'Optional', autocomplete: 'off', oninput: (e) => { f.note = e.target.value; } });
  const body = [
    slot,
    h('div', { class: 'amount-block' }, currencySeg, h('div', { class: 'amount-line' }, sym, amount), convert),
    others, fxField,
    field('What was it?', desc),
    group('Category', catChips),
    field('Date', date),
    group('Who paid?', paidSeg),
    group('Paid with', methodChips, cashHint),
    group('Split', splitSeg), pctField, shares,
    field('Note', note),
  ];
  const s = openSheet(editing ? 'Edit expense' : 'New expense', body, { footer, onClose: () => { alive = false; if (rc.url) URL.revokeObjectURL(rc.url); } });
  refresh();
  drawReceipt();
  catChips.reveal();
  methodChips.reveal();
  if (receiptFile) startReading(receiptFile);
  else if (!editing && !f.amount) amount.focus();
}

export function settleSheet(existing) {
  const p = people();
  const sum = M.summarize(S.expenses, p);
  const from = existing ? existing.paidBy : sum.net > 0 ? p[1] : p[0];
  const to = from === p[0] ? p[1] : p[0];
  const f = { amount: existing ? String(existing.amount) : (Math.abs(sum.net) / 100).toFixed(2), date: existing?.date || realToday(), cash: existing ? M.isCash(existing) : false };
  const fit = () => { input.style.width = Math.max(2.2, String(f.amount).length + 0.25) + 'ch'; };
  const input = h('input', { class: 'amount-input', type: 'text', inputmode: 'decimal', value: f.amount, 'aria-label': 'Amount in pounds', oninput: (e) => { f.amount = e.target.value.replace(/,/g, '.'); fit(); } });
  fit();
  const footer = [btn('Record payment', async () => {
    const n = Number(f.amount);
    if (!(n > 0)) { toast('Enter an amount'); return; }
    await putExpense({ id: existing?.id || M.uid(), date: f.date, city: '', category: M.SETTLEMENT, desc: existing?.desc || 'Settling up', amount: n, currency: existing?.currency || 'GBP', fx: existing?.fx, paidBy: from, method: f.cash ? cashMethod() : '', split: to === p[0] ? 'a' : 'b', created: existing?.created || Date.now(), at: Date.now(), by: S.settings.me || '' });
    s.close(); rerender(); toast('Payment recorded');
  }, 'primary grow')];
  if (existing) footer.unshift(h('button', { type: 'button', class: 'btn danger square', 'aria-label': 'Delete this payment', onclick: async () => { await putExpense({ ...existing, deleted: true, at: Date.now() }); s.close(); rerender(); } }, icon('trash', 20)));
  const s = openSheet('Settle up', [
    h('div', { class: 'settle-flow' }, h('div', { class: 'who' }, avatar(from, personIndex(from), 'lg'), h('span', null, from)), h('span', { class: 'arrow' }, icon('right', 22)), h('div', { class: 'who' }, avatar(to, personIndex(to), 'lg'), h('span', null, to))),
    h('div', { class: 'amount-block' }, h('div', { class: 'amount-line' }, h('span', { class: 'amount-symbol' }, '£'), input)),
    h('p', { class: 'muted small center' }, `Records that ${from} has paid ${to} back. Only the balance between you changes.`),
    toggleRow('Paid in cash', `Moves the amount from ${from}'s cash to ${to}'s.`, f.cash, (on) => { f.cash = on; }),
    field('Date', h('input', { class: 'input', type: 'date', value: f.date, onchange: (e) => { f.date = e.target.value; } })),
  ], { footer });
}
