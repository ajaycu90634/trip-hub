// Pure trip logic: money maths, merging two phones' changes, and reading tables exported from Numbers.
// No browser APIs here, so it can be tested with `node --test`.

export const SETTLEMENT = 'Settlement';

export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

export const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

export const checkId = (list, item) => slug(list) + '|' + slug(item);

/* ---------- money ---------- */

/** Amount of an expense in GBP pence. INR amounts use the rate saved with the expense. */
export function gbpPence(e) {
  const amount = Number(e.amount) || 0;
  if (e.currency === 'INR') {
    const fx = Number(e.fx) || 0;
    return fx > 0 ? Math.round((amount / fx) * 100) : 0;
  }
  return Math.round(amount * 100);
}

/** Percentage of an expense that belongs to the first traveller. */
export function firstPct(e) {
  if (e.split === 'a') return 100;
  if (e.split === 'b') return 0;
  if (e.split === 'custom') return Math.min(100, Math.max(0, Number(e.aPct) || 0));
  return 50;
}

/** Each traveller's share of an expense, in pence. The two always add up to the total. */
export function sharePence(e) {
  const total = gbpPence(e);
  const a = Math.round((total * firstPct(e)) / 100);
  return [a, total - a];
}

export function summarize(expenses, people) {
  const out = {
    count: 0, spent: 0, paid: [0, 0], share: [0, 0],
    byCategory: {}, byMethod: {}, byCity: {}, byDate: {},
  };
  const add = (obj, key, v) => { obj[key || 'Other'] = (obj[key || 'Other'] || 0) + v; };
  for (const e of expenses) {
    if (e.deleted) continue;
    const total = gbpPence(e);
    const [a, b] = sharePence(e);
    const payer = e.paidBy === people[1] ? 1 : 0;
    out.paid[payer] += total;
    out.share[0] += a;
    out.share[1] += b;
    if (e.category === SETTLEMENT) continue;
    out.count += 1;
    out.spent += total;
    add(out.byCategory, e.category, total);
    add(out.byMethod, e.method, total);
    add(out.byCity, e.city, total);
    add(out.byDate, e.date, total);
  }
  // Positive: the second traveller owes the first. Negative: the first owes the second.
  out.net = out.paid[0] - out.share[0];
  return out;
}

export function settlementText(summary, people) {
  if (summary.net === 0) return 'All settled up';
  const [from, to] = summary.net > 0 ? [people[1], people[0]] : [people[0], people[1]];
  return `${from} owes ${to} ${money(Math.abs(summary.net))}`;
}

export function money(pence, symbol = '£') {
  const neg = pence < 0;
  const v = Math.abs(Math.round(pence));
  const whole = Math.floor(v / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '−' : ''}${symbol}${whole}.${String(v % 100).padStart(2, '0')}`;
}

export function rupees(pence, fx) {
  const v = Math.round((pence / 100) * (Number(fx) || 0));
  // Indian digit grouping: 1,23,456
  const s = String(Math.abs(v));
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${v < 0 ? '−' : ''}₹${rest ? rest + ',' : ''}${last3}`;
}

/* ---------- cash in hand ---------- */

/** Whether an expense was paid in cash, going by its payment method. */
export const isCash = (e) => /cash/i.test(e?.method || '');
/** Smallest units of an amount: pence or paise. */
const minor = (n) => Math.round((Number(n) || 0) * 100);

/**
 * Every movement of cash, newest first. Cash comes in when someone adds it (what they started
 * with, a cash machine, an exchange) or counts it and corrects the figure. It goes out when an
 * expense is paid in cash. A payment between the two travellers made in cash moves it from one
 * to the other.
 * cash: records { id, kind: 'add' | 'adjust', person, amount, currency, date, note }
 * Returns [{ id, source: 'cash' | 'expense', type: 'in' | 'out' | 'move' | 'adjust', person, to, amount, currency, date, title, at }]
 * where amount is in pence or paise and is what changed for `person` (negative when it left them).
 */
export function cashLog(expenses = [], cash = [], people = []) {
  const out = [];
  const other = (name) => (name === people[1] ? people[0] : people[1]);
  const who = (name) => (people.includes(name) ? name : people[0]);
  for (const c of cash) {
    if (!c || c.deleted) continue;
    const amount = minor(c.amount);
    if (!amount) continue;
    out.push({ id: c.id, source: 'cash', type: c.kind === 'adjust' ? 'adjust' : 'in', person: who(c.person), to: '', amount, currency: c.currency === 'INR' ? 'INR' : 'GBP',
      date: c.date || '', title: c.note || (c.kind === 'adjust' ? 'Counted the cash' : 'Cash added'), at: c.created || c.at || 0 });
  }
  for (const e of expenses) {
    if (!e || e.deleted || !isCash(e)) continue;
    const amount = minor(e.amount);
    if (!amount) continue;
    const base = { id: e.id, source: 'expense', person: who(e.paidBy), currency: e.currency === 'INR' ? 'INR' : 'GBP', date: e.date || '', at: e.created || e.at || 0 };
    if (e.category === SETTLEMENT) out.push({ ...base, type: 'move', to: other(who(e.paidBy)), amount: -amount, title: `${who(e.paidBy)} gave ${other(who(e.paidBy))} cash` });
    else out.push({ ...base, type: 'out', to: '', amount: -amount, title: e.desc || e.category || 'Cash payment' });
  }
  return out.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.at - a.at);
}

/**
 * How much cash each traveller holds, in pence and in paise.
 * Returns { GBP: [first, second], INR: [first, second], used: { GBP, INR } } where `used` says whether that currency has any cash at all.
 */
export function cashBalances(expenses = [], cash = [], people = []) {
  const out = { GBP: [0, 0], INR: [0, 0], used: { GBP: false, INR: false } };
  const at = (name) => (name === people[1] ? 1 : 0);
  for (const m of cashLog(expenses, cash, people)) {
    out.used[m.currency] = true;
    out[m.currency][at(m.person)] += m.amount;
    if (m.type === 'move') out[m.currency][at(m.to)] -= m.amount;
  }
  return out;
}

/** An amount in pence or paise as text: "£12.50" or "₹1,250". */
export function cashText(minorUnits, currency = 'GBP') {
  if (currency !== 'INR') return money(minorUnits);
  const v = Math.round(minorUnits / 100);
  const s = String(Math.abs(v));
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${v < 0 ? '−' : ''}₹${rest ? rest + ',' : ''}${s.slice(-3)}`;
}

/* ---------- merging changes from the other phone ---------- */

/** Last change wins, record by record. Records carry `id` and `at` (time of last change). */
export function mergeRecords(local, incoming) {
  const map = new Map(local.map((r) => [r.id, r]));
  const changed = [];
  for (const r of incoming || []) {
    if (!r || r.id == null) continue;
    const cur = map.get(r.id);
    if (!cur || (Number(r.at) || 0) > (Number(cur.at) || 0)) {
      map.set(r.id, r);
      changed.push(r);
    }
  }
  return { records: [...map.values()], changed };
}

/* ---------- the plan: the trip file's entries, plus what was added or changed on a phone ---------- */

export const PLAN_KINDS = ['Sight', 'Food', 'Travel', 'Tour', 'Stay', 'Prep', 'Other'];

/** An entry from the trip file has no id of its own, so it gets one from its day, time and title. */
export const planId = (e) => 'p|' + (e.date || '') + '|' + (e.time || '') + '|' + slug(e.title || '');
/** The tick for a plan entry is kept with the other ticks, under this id. */
export const planCheckId = (id) => 'plan|' + id;
/** A day's own details (its place name) are kept as a record under this id. */
export const dayRecId = (date) => 'day|' + date;

/**
 * The plan as it should be shown. Entries from the trip file come first; a record with the same id
 * replaces its entry (an edit) or hides it (a removal); other records are entries added on a phone.
 * Sorted by day, then time. Untimed entries from the file keep their place; untimed additions go last.
 * A day that was written out in full keeps the order it was written in: each of its records then has
 * `seq` (its place) and, when it has no time, `slot` (the time it sits under).
 */
export function mergePlan(base = [], records = []) {
  const recs = new Map();
  for (const r of records || []) if (r && r.id != null && r.kind !== 'day') recs.set(r.id, r);
  const out = [];
  const used = new Set();
  const lastTime = {};
  (base || []).forEach((b, i) => {
    let id = planId(b);
    for (let n = 2; used.has(id); n++) id = planId(b) + '~' + n;
    used.add(id);
    if (b.time) lastTime[b.date] = b.time;
    const r = recs.get(id);
    if (r?.deleted) return;
    const e = r ? { ...r, edited: true } : { ...b, id };
    const moved = r && r.date !== b.date;
    out.push({ ...e, _t: e.time || e.slot || (moved ? '99:99' : lastTime[b.date] || '00:00'), _n: Number.isFinite(e.seq) ? e.seq : i });
  });
  for (const r of recs.values()) {
    if (used.has(r.id) || r.deleted || !r.date) continue;
    out.push({ ...r, custom: true, _t: r.time || r.slot || '99:99', _n: Number.isFinite(r.seq) ? r.seq : 1e6 + (Number(r.created) || Number(r.at) || 0) / 1e9 });
  }
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a._t < b._t ? -1 : a._t > b._t ? 1 : a._n - b._n));
  return out.map(({ _t, _n, ...e }) => e);
}

/**
 * The checklists as they should be shown. Items from the trip file come first; a record with the
 * same id replaces its item (an edit) or hides it (a removal); other records are items added on a phone.
 * A changed item keeps its id, so its tick stays with it. Added items keep the order they were added in.
 * Packing items may also say which bag they are in: `bag` (its id), `spot` (the place inside), `qty` and `note`.
 */
export function mergeChecklist(base = [], records = []) {
  const recs = new Map();
  for (const r of records || []) if (r && r.id != null) recs.set(r.id, r);
  const out = [];
  const used = new Set();
  for (const c of base || []) {
    const id = checkId(c.list, c.item);
    if (used.has(id)) continue;
    used.add(id);
    const r = recs.get(id);
    if (r?.deleted) continue;
    out.push(r ? { ...r, edited: true } : { ...c, id });
  }
  const added = [...recs.values()].filter((r) => !used.has(r.id) && !r.deleted);
  const when = (r) => Number(r.created) || Number(r.at) || 0;
  for (const r of added.sort((a, b) => when(a) - when(b))) out.push({ ...r, custom: true });
  return out;
}

/** One checklist item as it is stored. The packing details are kept only when there are any. */
export function itemRecord(it, now = Date.now()) {
  const rec = { id: it.id || uid(), list: it.list, date: it.date || '', item: String(it.item || '').trim(), owner: it.owner || 'Both', created: Number(it.created) || Number(it.at) || now, at: now };
  const note = String(it.note || '').trim();
  const qty = Math.min(99, Math.max(1, Math.round(Number(it.qty) || 1)));
  if (note) rec.note = note;
  if (qty > 1) rec.qty = qty;
  if (it.list === 'Packing' && it.bag) { rec.bag = it.bag; if (it.spot) rec.spot = it.spot; }
  return rec;
}

/** Packing items sorted into the bags they are in. Things in no bag, or in one that was removed, are `loose`. */
export function sortIntoBags(items = [], bags = []) {
  const live = bags.filter((b) => b && !b.deleted).sort((a, b) => (Number(a.created) || 0) - (Number(b.created) || 0));
  const inBag = new Map(live.map((b) => [b.id, []]));
  const loose = [];
  for (const it of items) (inBag.get(it.bag) || loose).push(it);
  return { bags: live.map((bag) => ({ bag, items: inBag.get(bag.id) })), loose };
}

/** A new, empty trip made in the app instead of loaded from a file. */
export function newTrip({ title, start, end, people = [] }) {
  if (!start || !end) throw new Error('Choose the first and last day.');
  const n = daysBetween(start, end);
  if (n < 0) throw new Error('The last day is before the first day.');
  if (n > 120) throw new Error('A trip can be up to 120 days long.');
  const names = [0, 1].map((i) => String(people[i] || '').trim() || `Traveller ${i + 1}`);
  if (names[0].toLowerCase() === names[1].toLowerCase()) throw new Error('The two travellers need different names.');
  const t = emptyTrip();
  t.meta.title = String(title || '').trim() || 'My trip';
  t.meta.start = start;
  t.meta.end = end;
  t.meta.people = names;
  t.meta.methods = [...names.map((p) => `${p} card`), 'Cash'];
  t.days = buildDays(start, end);
  return t;
}

/** A copy of the trip with a new name or new dates. Place names already given to days are kept. */
export function retimeTrip(trip, { title, start, end }) {
  if (!start || !end) throw new Error('Choose the first and last day.');
  const n = daysBetween(start, end);
  if (n < 0) throw new Error('The last day is before the first day.');
  if (n > 120) throw new Error('A trip can be up to 120 days long.');
  const t = structuredClone(trip);
  t.meta.title = String(title || '').trim() || t.meta.title;
  t.meta.start = start;
  t.meta.end = end;
  const cityByDate = {};
  for (const d of trip.days || []) if (d.city) cityByDate[d.date] = d.city;
  t.days = buildDays(start, end, cityByDate, t.stays || []);
  return t;
}

/* ---------- CSV ---------- */

export function toCSV(rows) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', quoted = false, i = 0;
  const s = text.replace(/^﻿/, '');
  // Numbers exports with commas or, in some regions, semicolons.
  const firstLine = s.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      cell += c; i++; continue;
    }
    if (c === '"') { quoted = true; i++; continue; }
    if (c === sep) { row.push(cell); cell = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    cell += c; i++;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => {
  y = Number(y); m = Number(m); d = Number(d);
  if (y < 100) y += 2000;
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
  return `${y}-${pad(m)}-${pad(d)}`;
};

/** Reads the date styles Numbers produces. Numeric dates are read day first, as in India and the UK. */
export function parseDate(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
  if (m) return iso(m[3], m[2], m[1]);
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?[\s\-]+([A-Za-z]{3,})\.?,?[\s\-]+(\d{2,4})/);
  if (m) { const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); if (mo >= 0) return iso(m[3], mo + 1, m[1]); }
  m = s.match(/([A-Za-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
  if (m) { const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); if (mo >= 0) return iso(m[3], mo + 1, m[2]); }
  return '';
}

export function parseTime(v) {
  const s = String(v ?? '').trim();
  const m = s.match(/(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([AaPp])?\.?[Mm]?\.?/);
  if (!m) return '';
  let h = Number(m[1]);
  const ap = (m[3] || '').toLowerCase();
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  if (h > 23 || Number(m[2]) > 59) return '';
  return `${pad(h)}:${m[2]}`;
}

export function parseNumber(v) {
  const s = String(v ?? '').replace(/[^0-9.\-]/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

const TABLES = {
  itinerary: { need: ['date', 'activity'], cols: { date: 'date', day: 'day', city: 'city', time: 'time', activity: 'title', details: 'details', type: 'type', 'est. cost (£)': 'cost', 'est. cost': 'cost', cost: 'cost' } },
  checklists: { need: ['list', 'item'], cols: { list: 'list', date: 'date', item: 'item', owner: 'owner', done: 'done' } },
  bookings: { need: ['item', 'status'], cols: { type: 'type', item: 'item', provider: 'provider', date: 'date', status: 'status', 'booking ref': 'ref', ref: 'ref', 'amount (£)': 'amount', amount: 'amount', notes: 'notes' } },
  stays: { need: ['hotel', 'city'], cols: { from: 'from', to: 'to', city: 'city', hotel: 'hotel', address: 'address', notes: 'notes' } },
  budget: { need: ['category', 'budget (£)'], cols: { category: 'category', 'budget (£)': 'amount', notes: 'notes' } },
};

/** Works out which workbook table a CSV holds and returns its rows as objects. */
export function readTable(rows) {
  for (let h = 0; h < Math.min(rows.length, 4); h++) {
    const head = rows[h].map((c) => String(c).trim().toLowerCase());
    for (const [kind, def] of Object.entries(TABLES)) {
      if (!def.need.every((n) => head.includes(n))) continue;
      const map = head.map((name) => def.cols[name] || null);
      const out = [];
      for (const r of rows.slice(h + 1)) {
        if (r.every((c) => String(c).trim() === '')) continue;
        const o = {};
        map.forEach((key, i) => { if (key) o[key] = String(r[i] ?? '').trim(); });
        out.push(o);
      }
      return { kind, rows: out };
    }
  }
  return null;
}

/** Applies one exported table to the trip plan. Returns a short description of what changed. */
export function applyTable(trip, table) {
  const { kind, rows } = table;
  if (kind === 'itinerary') {
    const items = rows.map((r) => ({
      date: parseDate(r.date), time: parseTime(r.time), title: r.title || '', details: r.details || '',
      type: r.type || 'Sight', cost: parseNumber(r.cost),
    })).filter((r) => r.date && r.title);
    if (!items.length) throw new Error('The itinerary table has no rows with a date and an activity.');
    trip.itinerary = items;
    const cityByDate = {};
    rows.forEach((r) => { const d = parseDate(r.date); if (d && r.city && !cityByDate[d]) cityByDate[d] = r.city; });
    const dates = [...new Set(items.map((i) => i.date))].sort();
    trip.meta.start = dates[0];
    trip.meta.end = dates[dates.length - 1];
    trip.days = buildDays(trip.meta.start, trip.meta.end, cityByDate, trip.stays || []);
    return `${items.length} itinerary rows`;
  }
  if (kind === 'checklists') {
    const items = rows.map((r) => ({ list: r.list || 'Pre-trip', date: parseDate(r.date), item: r.item || '', owner: r.owner || 'Both', done: /^(true|yes|1|✓)$/i.test(r.done || '') }))
      .filter((r) => r.item);
    if (!items.length) throw new Error('The checklist table has no items.');
    trip.checklists = items;
    return `${items.length} checklist items`;
  }
  if (kind === 'bookings') {
    const items = rows.filter((r) => r.item).map((r) => ({
      id: slug(r.item), type: r.type || 'Other', item: r.item, provider: r.provider || '', date: parseDate(r.date),
      status: r.status || 'To book', ref: r.ref || '', amount: parseNumber(r.amount), notes: r.notes || '',
    }));
    trip.bookings = items;
    return `${items.length} bookings`;
  }
  if (kind === 'stays') {
    trip.stays = rows.filter((r) => r.hotel).map((r) => ({ from: parseDate(r.from), to: parseDate(r.to), city: r.city, hotel: r.hotel, address: r.address || '', notes: r.notes || '' }));
    return `${trip.stays.length} stays`;
  }
  if (kind === 'budget') {
    trip.budget = rows.filter((r) => r.category && !/^total$/i.test(r.category)).map((r) => ({ category: r.category, amount: parseNumber(r.amount), notes: r.notes || '' }));
    return `${trip.budget.length} budget lines`;
  }
  throw new Error('Unknown table');
}

export function addDays(isoDate, n) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
export function daysBetween(a, b) {
  const p = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((p(b) - p(a)) / 86400000);
}

export function buildDays(start, end, cityByDate = {}, stays = []) {
  const days = [];
  const n = daysBetween(start, end);
  if (n < 0 || n > 120) return days;
  for (let i = 0; i <= n; i++) {
    const date = addDays(start, i);
    const stay = stays.find((s) => s.from <= date && date < s.to);
    days.push({ date, day: i + 1, city: cityByDate[date] || stay?.city || '' });
  }
  return days;
}

export function emptyTrip() {
  return {
    format: 'triphub-trip', version: 1,
    meta: { title: 'My trip', start: '', end: '', people: ['Traveller 1', 'Traveller 2'], tripCurrency: 'GBP', homeCurrency: 'INR', fxRate: 122,
      categories: ['Flights', 'Hotels', 'Trains', 'Local transport', 'Tours', 'Attractions', 'Food', 'Shopping', 'Visa & insurance', 'Other'],
      methods: ['Card', 'Cash'] },
    days: [], stays: [], itinerary: [], bookings: [], checklists: [], budget: [], info: [],
  };
}

/** Checks a trip file before it replaces the plan on the phone. */
export function validateTrip(t) {
  if (!t || typeof t !== 'object' || t.format !== 'triphub-trip') throw new Error('This is not a Trip Hub trip file.');
  if (!t.meta || !Array.isArray(t.meta.people) || t.meta.people.length !== 2) throw new Error('The trip file must name exactly two travellers.');
  for (const key of ['days', 'stays', 'itinerary', 'bookings', 'checklists', 'budget', 'info']) {
    if (t[key] == null) t[key] = [];
    if (!Array.isArray(t[key])) throw new Error(`The trip file's "${key}" section is damaged.`);
  }
  if (!t.days.length && t.meta.start && t.meta.end) t.days = buildDays(t.meta.start, t.meta.end, {}, t.stays);
  return t;
}

/** Rows for the Expenses table in the Numbers workbook (columns A to J). */
export function expensesToRows(expenses, people) {
  const head = ['Date', 'City', 'Category', 'Description', 'Amount', 'Currency', 'Paid by', 'Method', 'Split', `${people[0]} %`];
  const splitName = (e) => (e.split === 'a' ? `${people[0]} only` : e.split === 'b' ? `${people[1]} only` : e.split === 'custom' ? 'Custom' : '50/50');
  const live = expenses.filter((e) => !e.deleted).sort((x, y) => (x.date + (x.created || 0)).localeCompare(y.date + (y.created || 0)));
  return [head, ...live.map((e) => [e.date, e.city || '', e.category, e.desc || '', Number(e.amount) || 0, e.currency || 'GBP', e.paidBy, e.method || '', splitName(e), firstPct(e)])];
}
