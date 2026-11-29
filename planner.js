// The itinerary maker: adding and changing plan entries, naming days, starting a trip in the app,
// and the review that shows what was done and what was missed.
import * as M from './model.js';
import { h, icon, fmtDate, toast } from './util.js';
import { S, tripDays, planAll, planFor, isPlanDone, viewDate, realToday, savePlanEntry, removePlanEntry, setDayCity, toggleCheck, setTrip, addItem, people, rerender, go } from './store.js';
import { btn, field, group, chipRow, ring, bar, openSheet, askConfirm } from './ui.js';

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
  ];
  const save = async () => {
    if (!f.title.trim()) { error.textContent = 'Say what the plan is.'; error.hidden = false; titleInput.focus(); return; }
    await savePlanEntry({ ...f, id: entry.id, created: entry.created });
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

/** A quick way to add a checklist item from the + button. */
export function listItemSheet() {
  const days = tripDays();
  const day = days.find((d) => d.date === defaultDate());
  const p = people();
  const f = { text: '', list: 'Pre-trip', owner: S.owner === 'All' ? 'Both' : S.owner };
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const input = h('input', { class: 'input', placeholder: 'For example: Buy travel adapters', autocomplete: 'off', enterkeyhint: 'done', oninput: (e) => { f.text = e.target.value; error.hidden = true; } });
  const lists = [['Pre-trip', 'To do before the trip'], ['Packing', 'Packing']];
  if (day) lists.push(['day', `${fmtDate(day.date, { weekday: 'short', day: 'numeric', month: 'short' })} checklist`]);
  const save = async () => {
    if (!f.text.trim()) { error.textContent = 'Type the item first.'; error.hidden = false; input.focus(); return; }
    if (f.list === 'day') await addItem(`Day ${day.day}`, day.date, f.text.trim(), f.owner);
    else await addItem(f.list, '', f.text.trim(), f.owner);
    S.listTab = f.list === 'day' ? 'Daily' : f.list;
    s.close();
    rerender();
    toast('Added to the checklist');
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  const s = openSheet('Add a checklist item', [
    field('Item', input),
    group('Which list?', chipRow(lists, f.list, (v) => { f.list = v; }, 'List')),
    group('Whose is it?', chipRow([['Both', 'Both of us'], ...p.map((n) => [n, n])], f.owner, (v) => { f.owner = v; }, 'Owner')),
    error,
  ], { footer: [btn('Add item', save, 'primary grow')] });
  setTimeout(() => input.focus(), 260);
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
