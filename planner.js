// The itinerary maker: adding and changing plan entries, naming days, starting a trip in the app,
// and the review that shows what was done and what was missed.
import * as M from './model.js';
import { h, icon, fmtDate, toast } from './util.js';
import { S, tripDays, planAll, planFor, isPlanDone, viewDate, realToday, savePlanEntry, removePlanEntry, setDayCity, toggleCheck, setTrip, addItem, saveItem, removeItem, restoreItem, allItems, categories, updateTrip, people, liveBags, rerender, go } from './store.js';
import { btn, field, group, chipRow, ring, bar, stepper, openSheet, askConfirm } from './ui.js';
import { spotsOf, spotLabel } from './packtext.js';
import { dayEditSheet } from './dayeditor.js';

const KIND_LABELS = { Sight: 'See', Food: 'Eat', Travel: 'Travel', Tour: 'Tour', Stay: 'Stay', Prep: 'To do', Other: 'Other' };
const KIND_ICONS = { Sight: 'landmark', Food: 'fork', Travel: 'bus', Tour: 'flag', Stay: 'bed', Prep: 'check', Other: 'pin' };
const dayLabel = (d) => fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' });

/** The day a new plan or checklist item starts on: the day being looked at, or today when today is part of the trip. */
function defaultDate() {
  if (S.tab === 'plan' || S.tab === 'lists') return viewDate();
  const today = realToday();
  return tripDays().some((d) => d.date === today) ? today : viewDate();
}

/** Add a plan entry (pass { date }) or change one (pass the entry). */
export function planSheet(entry = {}) {
  const days = tripDays();
  if (!days.length) { toast('Set the trip dates first'); return; }
  const isNew = !entry.id;
  const f = {
    title: entry.title || '', date: days.some((d) => d.date === entry.date) ? entry.date : defaultDate(),
    time: entry.time || '', type: M.PLAN_KINDS.includes(entry.type) ? entry.type : (isNew ? 'Sight' : 'Other'),
    details: entry.details || '', cost: entry.cost ? String(entry.cost) : '',
  };
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const titleInput = h('input', { class: 'input', value: f.title, placeholder: 'For example: Edinburgh Castle', autocomplete: 'off', enterkeyhint: 'done', oninput: (e) => { f.title = e.target.value; error.hidden = true; } });
  const timeInput = h('input', { class: 'input', type: 'time', value: f.time, onchange: (e) => { f.time = e.target.value; }, oninput: (e) => { f.time = e.target.value; } });
  const body = [
    field('What is the plan?', titleInput),
    h('div', { class: 'two' },
      field('Day', h('select', { class: 'input', value: f.date, onchange: (e) => { f.date = e.target.value; } }, days.map((d) => h('option', { value: d.date }, dayLabel(d))))),
      field('Time', timeInput, 'Leave empty for any time')),
    group('Kind', (() => { const row = chipRow(M.PLAN_KINDS.map((k) => [k, KIND_LABELS[k], icon(KIND_ICONS[k], 15)]), f.type, (v) => { f.type = v; }, 'Kind of plan'); row.classList.add('scroll'); return row; })()),
    field('Notes', h('textarea', { class: 'input', rows: '3', placeholder: 'Tickets, meeting point, what to bring', oninput: (e) => { f.details = e.target.value; } }, f.details)),
    field('Likely cost for two, in pounds', h('input', { class: 'input', type: 'number', inputmode: 'decimal', min: '0', step: '1', value: f.cost, placeholder: 'Optional', oninput: (e) => { f.cost = e.target.value; } })),
    error,
    h('button', { type: 'button', class: 'link center', onclick: () => { s.close(); dayEditSheet(f.date); } }, icon('edit', 15), isNew ? 'Adding several? Write the whole day' : 'Edit the whole day instead'),
  ];
  const save = async () => {
    if (!f.title.trim()) { error.textContent = 'Say what the plan is.'; error.hidden = false; titleInput.focus(); return; }
    await savePlanEntry({ ...f, id: entry.id, created: entry.created, ...(f.date === entry.date ? { seq: entry.seq, slot: entry.slot } : {}) });
    S.viewDate = f.date;
    s.close();
    rerender();
    toast(isNew ? 'Added to the plan' : 'Plan saved');
  };
  const footer = [btn(isNew ? 'Add to plan' : 'Save', save, 'primary grow')];
  if (!isNew) footer.unshift(h('button', { type: 'button', class: 'btn danger square', 'aria-label': 'Remove from the plan', onclick: async () => {
    if (!(await askConfirm('Remove this from the plan?', `"${entry.title}" will be removed on both phones.`, 'Remove', true))) return;
    await removePlanEntry(entry);
    s.close();
    rerender();
    toast('Removed from the plan', { label: 'Undo', run: async () => { await savePlanEntry(entry); rerender(); } });
  } }, icon('trash', 20)));
  const s = openSheet(isNew ? 'Add to the plan' : 'Change this plan', body, { footer });
  if (isNew) setTimeout(() => titleInput.focus(), 260);
}

/** Add a checklist item, or change one (pass the item). Items that came with the trip file can be changed and removed too. */
export function listItemSheet(existing = null) {
  const days = tripDays();
  const p = people();
  const isDay = (list) => /^Day \d+$/.test(list || '');
  const itsDay = existing && isDay(existing.list) ? (days.find((d) => `Day ${d.day}` === existing.list)?.date || existing.date) : defaultDate();
  const f = {
    text: existing?.item || '', list: existing ? (isDay(existing.list) ? 'day' : existing.list) : 'Pre-trip',
    note: existing?.note || '', qty: existing?.qty || 1, bag: existing?.bag || '', spot: existing?.spot || '',
    date: days.some((d) => d.date === itsDay) ? itsDay : (days[0]?.date || ''), owner: existing?.owner && ['Both', ...p].includes(existing.owner) ? existing.owner : (existing ? 'Both' : (S.owner === 'All' ? 'Both' : S.owner)),
  };
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const input = h('input', { class: 'input', value: f.text, placeholder: 'For example: Buy travel adapters', autocomplete: 'off', enterkeyhint: 'done', oninput: (e) => { f.text = e.target.value; error.hidden = true; } });
  const named = [...new Set(allItems().map((i) => i.list).filter((l) => !isDay(l) && l !== 'Pre-trip' && l !== 'Packing'))];
  const lists = [['Pre-trip', 'To do before the trip'], ['Packing', 'Packing'], ...named.map((l) => [l, l])];
  if (days.length) lists.push(['day', 'A day of the trip']);
  const dayField = field('Which day?', h('select', { class: 'input', value: f.date, onchange: (e) => { f.date = e.target.value; } }, days.map((d) => h('option', { value: d.date }, `${dayLabel(d)} · Day ${d.day}`))));
  // Packing items can also say how many, a detail such as the colour, and which bag they are in and where.
  const bags = liveBags();
  if (!bags.some((b) => b.id === f.bag)) f.bag = '';
  const spotField = h('div');
  const showSpots = () => {
    const b = bags.find((x) => x.id === f.bag);
    spotField.hidden = !b;
    spotField.replaceChildren(...(b ? [group('Where in it?', chipRow([...spotsOf(b.kind).map((s) => [s, spotLabel(b.kind, s)]), ['', 'Not set']], f.spot, (v) => { f.spot = v; }, 'Place in the bag'))] : []));
  };
  const packFields = h('div', { class: 'pane' },
    bags.length ? group('Which bag?', chipRow([...bags.map((b) => [b.id, b.name]), ['', 'Not in a bag']], f.bag, (v) => { if (f.bag !== v) f.spot = ''; f.bag = v; showSpots(); }, 'Bag')) : null,
    spotField,
    h('div', { class: 'two uneven' }, field('Detail', h('input', { class: 'input', value: f.note, placeholder: 'Colour, brand, what for', autocomplete: 'off', oninput: (e) => { f.note = e.target.value; } })),
      group('How many', stepper(f.qty, (n) => { f.qty = n; }))));
  const showDay = () => { dayField.hidden = f.list !== 'day'; packFields.hidden = f.list !== 'Packing'; showSpots(); };
  const save = async () => {
    const text = f.text.trim();
    if (!text) { error.textContent = 'Type the item first.'; error.hidden = false; input.focus(); return; }
    const d = days.find((x) => x.date === f.date);
    const list = f.list === 'day' ? (d ? `Day ${d.day}` : 'Pre-trip') : f.list;
    const date = f.list === 'day' && d ? d.date : '';
    const more = list === 'Packing' ? { note: f.note, qty: f.qty, bag: f.bag, spot: f.spot } : {};
    if (existing) await saveItem(existing, { list, date, item: text, owner: f.owner, ...more });
    else await addItem(list, date, text, f.owner, more);
    if (!existing) S.listTab = f.list === 'day' ? 'Daily' : f.list;
    if (f.list === 'day' && d && !existing) S.viewDate = d.date;
    s.close();
    rerender();
    toast(existing ? 'Item saved' : 'Added to the checklist');
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  const footer = [btn(existing ? 'Save' : 'Add item', save, 'primary grow')];
  if (existing) footer.unshift(h('button', { type: 'button', class: 'btn danger square', 'aria-label': 'Remove this item', onclick: async () => {
    await removeItem(existing);
    s.close();
    rerender();
    toast('Item removed', { label: 'Undo', run: async () => { await restoreItem(existing); rerender(); } });
  } }, icon('trash', 20)));
  const listChips = chipRow(lists, f.list, (v) => { f.list = v; showDay(); }, 'List');
  listChips.classList.add('scroll');
  const s = openSheet(existing ? 'Change this item' : 'Add a checklist item', [
    field('Item', input),
    group('Which list?', listChips), dayField, packFields,
    group('Whose is it?', chipRow([['Both', 'Both of us'], ...p.map((n) => [n, n])], f.owner, (v) => { f.owner = v; }, 'Owner')),
    error,
  ], { footer });
  showDay();
  if (!existing) setTimeout(() => input.focus(), 260);
}

/* ---------- hotels and stays ---------- */

const nightsOf = (st) => (st.from && st.to ? M.daysBetween(st.from, st.to) : 0);

/** Every stay, to change one or add another. */
export function staysSheet() {
  const stays = S.trip?.stays || [];
  const s = openSheet('Hotels and stays', [
    stays.length ? h('ul', { class: 'rows' }, stays.map((st, i) => h('li', null, h('button', { type: 'button', class: 'rowitem', onclick: () => { s.close(); staySheet(i); } },
      h('div', { class: 'grow' }, h('div', { class: 'row-title' }, st.hotel || 'Stay'),
        h('div', { class: 'row-sub' }, [st.city, st.from && st.to ? `${fmtDate(st.from, { day: 'numeric', month: 'short' })} to ${fmtDate(st.to, { day: 'numeric', month: 'short' })} · ${nightsOf(st)} night${nightsOf(st) === 1 ? '' : 's'}` : null].filter(Boolean).join(' · '))),
      h('span', { class: 'chev' }, icon('right', 18)))))) : h('p', { class: 'muted small' }, 'No stays yet. Add where you are sleeping each night.'),
  ], { footer: [btn('Add a stay', () => { s.close(); staySheet(-1); }, 'primary grow', 'plus')] });
}

/** Change one stay (pass its position), or add one (pass -1). */
export function staySheet(index = -1) {
  const t = S.trip;
  const cur = index >= 0 ? t.stays[index] : null;
  const f = { hotel: cur?.hotel || '', city: cur?.city || '', address: cur?.address || '', from: cur?.from || t.meta.start || '', to: cur?.to || '', notes: cur?.notes || '' };
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const set = (key) => (e) => { f[key] = e.target.value; error.hidden = true; };
  const save = async () => {
    if (!f.hotel.trim()) { error.textContent = 'Give the place a name.'; error.hidden = false; return; }
    if (!f.from || !f.to || f.to <= f.from) { error.textContent = 'Check-out must be after check-in.'; error.hidden = false; return; }
    const rec = { from: f.from, to: f.to, city: f.city.trim(), hotel: f.hotel.trim(), address: f.address.trim(), notes: f.notes.trim() };
    await updateTrip((trip) => {
      if (index >= 0) trip.stays[index] = rec; else trip.stays.push(rec);
      trip.stays.sort((a, b) => (a.from || '').localeCompare(b.from || ''));
    });
    s.close();
    rerender();
    toast('Stay saved');
  };
  const footer = [btn('Save', save, 'primary grow')];
  if (cur) footer.unshift(h('button', { type: 'button', class: 'btn danger square', 'aria-label': 'Remove this stay', onclick: async () => {
    if (!(await askConfirm('Remove this stay?', `"${cur.hotel}" will be removed on both phones.`, 'Remove', true))) return;
    await updateTrip((trip) => { trip.stays.splice(index, 1); });
    s.close(); rerender();
  } }, icon('trash', 20)));
  const s = openSheet(cur ? 'Change this stay' : 'Add a stay', [
    field('Hotel or place', h('input', { class: 'input', value: f.hotel, placeholder: 'For example: River Ness Hotel', autocomplete: 'off', oninput: set('hotel') })),
    field('Town or city', h('input', { class: 'input', value: f.city, autocomplete: 'off', oninput: set('city') })),
    field('Address', h('input', { class: 'input', value: f.address, autocomplete: 'off', oninput: set('address') }), 'Used for "Open in Maps".'),
    h('div', { class: 'two' },
      field('Check in', h('input', { class: 'input', type: 'date', value: f.from, onchange: set('from'), oninput: set('from') })),
      field('Check out', h('input', { class: 'input', type: 'date', value: f.to, onchange: set('to'), oninput: set('to') }))),
    field('Notes', h('textarea', { class: 'input', rows: '2', oninput: set('notes') }, f.notes)),
    error,
  ], { footer });
}

/* ---------- the budget ---------- */

/** A budget figure for each kind of spending, in pounds. */
export function budgetSheet() {
  const t = S.trip;
  const cats = [...new Set([...categories(), ...(t.budget || []).map((b) => b.category)])];
  const f = Object.fromEntries(cats.map((c) => [c, String(Number((t.budget || []).find((b) => b.category === c)?.amount) || '')]));
  const total = h('span', { class: 'amount' });
  const sum = () => { total.textContent = M.money(Math.round(cats.reduce((a, c) => a + (Number(f[c]) || 0), 0) * 100)); };
  const save = async () => {
    await updateTrip((trip) => {
      trip.budget = cats.filter((c) => Number(f[c]) > 0).map((c) => ({ category: c, amount: Number(f[c]), notes: (t.budget || []).find((b) => b.category === c)?.notes || '' }));
    });
    s.close();
    rerender();
    toast('Budget saved');
  };
  const s = openSheet('Budget', [
    h('p', { class: 'muted small' }, 'What you expect to spend on each kind of thing, in pounds, for both of you. Leave a box empty for no budget.'),
    h('ul', { class: 'budget-edit' }, cats.map((c) => h('li', null, h('label', null, h('span', { class: 'row-title' }, c),
      h('input', { class: 'input', type: 'text', inputmode: 'decimal', value: f[c], placeholder: '£0', 'aria-label': `Budget for ${c}`, oninput: (e) => { f[c] = e.target.value.replace(/,/g, '').replace(/[^\d.]/g, ''); sum(); } }))))),
    h('div', { class: 'budget-line' }, h('span', { class: 'muted' }, 'Total'), total),
  ], { footer: [btn('Save budget', save, 'primary grow')] });
  sum();
}

/** The place name for one day, shown beside "Day 3 of 12". */
export function daySheet(d) {
  const input = h('input', { class: 'input', value: d.city || '', placeholder: 'For example: Inverness', autocomplete: 'off', enterkeyhint: 'done' });
  const save = async () => { await setDayCity(d.date, input.value); s.close(); rerender(); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  const s = openSheet(`Day ${d.day}`, [field('Where are you this day?', input)], { subtitle: fmtDate(d.date, { weekday: 'long', day: 'numeric', month: 'long' }), footer: [btn('Save', save, 'primary grow')] });
}

/** Start a trip in the app (no trip yet), or change the name and dates of the one loaded. */
export function tripSheet() {
  const t = S.trip;
  const isNew = !t;
  const f = { title: t?.meta.title || '', start: t?.meta.start || '', end: t?.meta.end || '', a: t?.meta.people[0] || '', b: t?.meta.people[1] || '' };
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const set = (key) => (e) => { f[key] = e.target.value; error.hidden = true; };
  const body = [
    isNew ? h('p', { class: 'muted small' }, 'Give the trip a name and dates. You then add what you plan to do, day by day, and tick things off as you go.') : null,
    field('Trip name', h('input', { class: 'input', value: f.title, placeholder: 'For example: Scotland and London', autocomplete: 'off', oninput: set('title') })),
    h('div', { class: 'two' },
      field('First day', h('input', { class: 'input', type: 'date', value: f.start, onchange: set('start'), oninput: set('start') })),
      field('Last day', h('input', { class: 'input', type: 'date', value: f.end, onchange: set('end'), oninput: set('end') }))),
    isNew ? h('div', { class: 'two' },
      field('Traveller 1', h('input', { class: 'input', value: f.a, placeholder: 'Name', autocomplete: 'off', autocapitalize: 'words', oninput: set('a') })),
      field('Traveller 2', h('input', { class: 'input', value: f.b, placeholder: 'Name', autocomplete: 'off', autocapitalize: 'words', oninput: set('b') })))
      : h('p', { class: 'muted small' }, `Travellers: ${people().join(' and ')}. Names are part of every expense, so they stay as they are. Plans on days outside the new dates are kept, but hidden.`),
    error,
  ];
  const save = async () => {
    try {
      const trip = isNew ? M.newTrip({ title: f.title, start: f.start, end: f.end, people: [f.a, f.b] }) : M.retimeTrip(t, { title: f.title, start: f.start, end: f.end });
      await setTrip(trip);
    } catch (err) {
      error.textContent = err?.message || 'Could not save the trip.';
      error.hidden = false;
      return;
    }
    s.close();
    if (isNew) { go('plan'); toast('Trip created. Add your first plan.'); } else { rerender(); toast('Trip saved'); }
  };
  const s = openSheet(isNew ? 'Start a new trip' : 'Trip name and dates', body, { footer: [btn(isNew ? 'Create trip' : 'Save', save, 'primary grow')] });
}

/** How much of the plan is ticked, for one day or the whole trip. */
export function planProgress(date) {
  const list = date ? planFor(date) : planAll().filter((e) => tripDays().some((d) => d.date === e.date));
  return { done: list.filter(isPlanDone).length, total: list.length };
}

/** "Did we do what we set out to do?": a day-by-day tally, and what is still unticked on days gone by. */
export function reviewSheet() {
  const days = tripDays();
  const today = realToday();
  const all = planAll().filter((e) => days.some((d) => d.date === e.date));
  const done = all.filter(isPlanDone).length;
  const missed = all.filter((e) => e.date < today && !isPlanDone(e));
  const started = days.length && days[0].date <= today;
  const jump = (date) => { s.close(); S.viewDate = date; go('plan'); };
  const body = h('div', { class: 'review' });
  const draw = () => {
    const doneNow = all.filter(isPlanDone).length;
    const left = all.filter((e) => e.date < today && !isPlanDone(e));
    body.replaceChildren(...[
      h('div', { class: 'summary' }, ring(doneNow, all.length, { size: 76, stroke: 8, tone: 'green', label: 'Plan' }),
        h('div', { class: 'grow' }, h('div', { class: 'summary-big' }, `${doneNow} of ${all.length} done`),
          h('div', { class: 'muted small' }, !all.length ? 'Nothing is planned yet.' : !started ? 'The trip has not started. Tick each plan as you do it.' : left.length ? `${left.length} not ticked on days gone by` : 'Nothing missed so far.'))),
      started && left.length ? h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Not done on days gone by'),
        h('ul', { class: 'checks' }, left.map((e) => {
          const box = h('input', { type: 'checkbox', class: 'visually-hidden' });
          const li = h('li', { class: 'check' }, h('label', null, box, h('span', { class: 'tick', 'aria-hidden': 'true' }, icon('check', 15)),
            h('span', { class: 'check-text' }, e.title, h('span', { class: 'check-when' }, `${fmtDate(e.date, { weekday: 'short', day: 'numeric', month: 'short' })}${e.time ? ' · ' + e.time : ''}`))));
          box.addEventListener('change', async () => { li.classList.add('done', 'just'); await toggleCheck(M.planCheckId(e.id), box.checked); setTimeout(draw, 340); });
          return li;
        }))) : null,
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Day by day'),
        h('ul', { class: 'rows boxed' }, days.map((d) => {
          const list = all.filter((e) => e.date === d.date);
          const n = list.filter(isPlanDone).length;
          const past = d.date < today;
          return h('li', null, h('button', { type: 'button', class: 'rowitem', onclick: () => jump(d.date) },
            h('div', { class: 'grow' },
              h('div', { class: 'budget-line' }, h('span', { class: 'row-title' }, `${fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}${d.city ? ' · ' + d.city : ''}`),
                h('span', { class: 'amount-sub' }, list.length ? `${n} of ${list.length}` : 'No plans')),
              bar(list.length ? n / list.length : 0, past && n < list.length ? 'amber' : 'green')),
            h('span', { class: 'chev' }, icon('right', 18))));
        }))),
    ].filter(Boolean));
  };
  draw();
  const s = openSheet('Did we do it all?', [body], { subtitle: `${done} of ${all.length} plans ticked${missed.length ? `, ${missed.length} missed` : ''}`, onClose: () => rerender() });
}
