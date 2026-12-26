// What the app knows right now, and the only places that change it.
// Everything is kept in the phone's own storage; nothing here talks to a server.
import * as DB from './db.js';
import * as M from './model.js';
import { todayISO } from './util.js';
import { canSyncDoc, MAX_FILE_BYTES } from './synccore.js';
import { dayRecords } from './daytext.js';
import { fixRecord } from './names.js';
import { spotLabel } from './packtext.js';

export const APP_VERSION = '3.3';
export const DOC_CATEGORIES = ['Passports & visa', 'Flights', 'Hotels', 'Trains & tours', 'Insurance', 'Receipts', 'Other'];

const blankSettings = () => ({ me: '', fx: 0, fxAt: 0, preview: '', tripAt: 0, hideInstall: false, hideSetup: false, autoUpdate: true, updateChecked: 0 });
const blankSync = () => ({ on: false, state: 'off', kind: '', message: '', repo: '', lastOk: 0, pending: false });

export const S = {
  trip: null,
  settings: blankSettings(),
  expenses: [], checks: new Map(), items: [], edits: new Map(), plan: new Map(), cash: [], bags: [], docs: [],
  have: new Set(),     // ids of the files whose contents are on this phone (a synced file can be listed before it arrives)
  tab: 'today', prevTab: 'today', scroll: {}, viewDate: null,
  listTab: 'Pre-trip', owner: 'All', hideDone: false, docsTab: 'Bookings', bookingFilter: 'All', budgetOpen: false,
  bagOpen: {}, bagSpot: {}, findItem: '',   // which bags are open, the place picked in each, and an item to show after a search
  persisted: null, usage: null, updateReady: null, updating: false, build: null, updateState: '',
  sync: blankSync(),   // what the Settings screen shows about sync; the access token is never kept here
};

/* ---------- drawing and moving between screens (set up by app.js) ---------- */

let renderer = () => {};
let navigator_ = () => {};
const mounts = [];
export const setRenderer = (fn) => { renderer = fn; };
export const setNavigator = (fn) => { navigator_ = fn; };
/** Redraws the current screen in place. */
export const rerender = (opts) => renderer(opts);
/** Moves to another tab. */
export const go = (tab, opts) => navigator_(tab, opts);
/** Runs once the screen being drawn is in the page (for scroll positions and measuring). */
export const onMount = (fn) => { mounts.push(fn); };
export const runMounts = () => { for (const fn of mounts.splice(0)) fn(); };

/* ---------- telling sync that something changed on this phone ---------- */

const changeListeners = new Set();
const wipeListeners = new Set();
export const onLocalChange = (fn) => { changeListeners.add(fn); };
export const onWipe = (fn) => { wipeListeners.add(fn); };
/** Call after any change the other phone should receive. */
export const touch = () => { for (const fn of changeListeners) fn(); };

/* ---------- reading ---------- */

export const people = () => S.trip?.meta.people || M.emptyTrip().meta.people;
export const personIndex = (name) => (name === people()[1] ? 1 : 0);
export const fxRate = () => Number(S.settings.fx) || Number(S.trip?.meta.fxRate) || 122;
export const realToday = () => S.settings.preview || todayISO();
export const isLive = (date) => date === todayISO() && !S.settings.preview;
export const categories = () => S.trip?.meta.categories || M.emptyTrip().meta.categories;
export const methods = () => S.trip?.meta.methods || M.emptyTrip().meta.methods;
export const liveExpenses = () => S.expenses.filter((e) => !e.deleted);
export const liveDocs = () => S.docs.filter((d) => !d.deleted);
/** Cash each traveller holds, and every movement of it. */
export const cashNow = () => M.cashBalances(S.expenses, S.cash, people());
export const cashMoves = () => M.cashLog(S.expenses, S.cash, people());
/** The payment method that means cash, if the trip has one. */
export const cashMethod = () => methods().find((m) => /cash/i.test(m)) || 'Cash';
/**
 * Where a file stands with sync: 'private' (never sent), 'off' (sync is off), 'synced', 'sending',
 * 'big' (too large to send), 'arriving' (listed, contents on their way) or 'waiting' (the other phone has not sent it yet).
 */
export function docState(d) {
  if (!canSyncDoc(d)) return 'private';
  const have = S.have.has(d.id);
  if (!have) return d.remote?.path ? 'arriving' : 'waiting';
  if (d.remote?.path) return 'synced';
  if (!S.sync.on) return 'off';
  return (Number(d.size) || 0) > MAX_FILE_BYTES ? 'big' : 'sending';
}
/** How many files are in each state, for the sync summary. */
export function fileCounts() {
  const out = { private: 0, off: 0, synced: 0, sending: 0, big: 0, arriving: 0, waiting: 0 };
  for (const d of liveDocs()) out[docState(d)]++;
  return out;
}
/** The days of the trip, with any place name given to a day on a phone. */
export const tripDays = () => (S.trip?.days || []).map((d) => { const o = S.plan.get(M.dayRecId(d.date)); return o && !o.deleted ? { ...d, city: o.city || '' } : d; });
export const dayInfo = (date) => tripDays().find((d) => d.date === date) || null;
/** The whole plan: the trip file's entries with changes made on the phones, in order. */
export const planAll = () => M.mergePlan(S.trip?.itinerary, [...S.plan.values()]);
export const planFor = (date) => planAll().filter((e) => e.date === date);
export const isPlanDone = (entry) => !!S.checks.get(M.planCheckId(entry.id))?.done;
export const stayOn = (date) => S.trip?.stays.find((s) => s.from <= date && date < s.to) || null;

export function phase(date) {
  const t = S.trip;
  if (!t?.meta.start) return 'none';
  return date < t.meta.start ? 'before' : date > t.meta.end ? 'after' : 'during';
}

/** The day the Plan and daily checklist are showing: the chosen one, else today, else day one. */
export function viewDate() {
  const days = S.trip?.days || [];
  if (S.viewDate && days.some((d) => d.date === S.viewDate)) return S.viewDate;
  const today = realToday();
  if (days.some((d) => d.date === today)) return today;
  return days[0]?.date || today;
}

/** Every checklist item: the trip file's, with changes made on the phones, plus items added on a phone. */
export const allItems = () => M.mergeChecklist(S.trip?.checklists, S.items);
/** The bags being packed, oldest first, each with what is in it, and the packing items in no bag. */
export const packing = (items = allItems()) => M.sortIntoBags(items.filter((i) => i.list === 'Packing'), S.bags);
export const liveBags = () => packing([]).bags.map((b) => b.bag);
/** Where a packing item is, in words: "Brown suitcase · Top side". Empty when it is in no bag. */
export function whereIs(it) {
  const b = it?.bag && S.bags.find((x) => x.id === it.bag && !x.deleted);
  return b ? [b.name, spotLabel(b.kind, it.spot)].filter(Boolean).join(' · ') : '';
}
export const isDone = (id) => !!S.checks.get(id)?.done;
export const itemsForDay = (d) => allItems().filter((i) => i.list === `Day ${d.day}` || (i.date === d.date && /^Day /.test(i.list)));

export function bookings() {
  const base = S.trip?.bookings || [];
  const ids = new Set(base.map((b) => b.id));
  const out = [];
  for (const b of base) {
    const e = S.edits.get(b.id);
    if (e?.deleted) continue;
    out.push(e ? { ...b, ...e.fields } : { ...b });
  }
  for (const e of S.edits.values()) if (!ids.has(e.id) && e.custom && !e.deleted) out.push({ id: e.id, ...e.fields, custom: true });
  return out.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
}

/** An expense's amount as the two figures to show: what was entered, and the other currency. */
export function bothAmounts(e) {
  const pence = M.gbpPence(e);
  if (e.currency === 'INR') return { main: '₹' + Number(e.amount).toLocaleString('en-IN'), other: '≈ ' + M.money(pence), pence };
  return { main: M.money(pence), other: '≈ ' + M.rupees(pence, fxRate()), pence };
}

/* ---------- changing ---------- */

export async function load() {
  const [trip, settings, expenses, checks, items, edits, docs, plan, have, cash, bags] = await Promise.all([
    DB.kvGet('trip'), DB.kvGet('settings'), DB.all('expenses'), DB.all('checks'), DB.all('items'), DB.all('bookings'), DB.all('docs'), DB.all('plan'), DB.keys('docdata'), DB.all('cash'), DB.all('bags'),
  ]);
  S.trip = trip || null;
  if (settings) Object.assign(S.settings, settings);
  S.expenses = expenses;
  S.checks = new Map(checks.map((c) => [c.id, c]));
  S.items = items;
  S.edits = new Map(edits.map((e) => [e.id, e]));
  S.docs = docs;
  S.plan = new Map(plan.map((p) => [p.id, p]));
  S.have = new Set(have);
  S.cash = cash;
  S.bags = bags;
}

/** A record as it is saved: a traveller's name that dictation misspelt is put right. */
const written = (kind, rec) => fixRecord(kind, rec, people());

/**
 * Puts right the names in what is already saved, or has just come from the other phone. The time of the change
 * moves by a hair and not to now, so both phones end up with the same record and a later edit still wins.
 */
export async function tidyNames() {
  const tidy = async (kind, list, apply) => {
    const changed = [];
    const next = list.map((r) => { const f = written(kind, r); if (f === r) return r; const rec = { ...f, at: (Number(r.at) || 0) + 1 }; changed.push(rec); return rec; });
    if (!changed.length) return 0;
    apply(next);
    await DB.putMany(kind, changed);
    return changed.length;
  };
  return await tidy('items', S.items, (r) => { S.items = r; })
    + await tidy('expenses', S.expenses, (r) => { S.expenses = r; })
    + await tidy('cash', S.cash, (r) => { S.cash = r; })
    + await tidy('plan', [...S.plan.values()], (r) => { S.plan = new Map(r.map((e) => [e.id, e])); })
    + await tidy('bookings', [...S.edits.values()], (r) => { S.edits = new Map(r.map((e) => [e.id, e])); });
}

export async function saveSettings() { await DB.kvSet('settings', S.settings); }

export async function toggleCheck(id, done) {
  const rec = { id, done, at: Date.now() };
  S.checks.set(id, rec);
  await DB.put('checks', rec);
  touch();
}

export async function addItem(list, date, text, owner, more = {}) {
  const rec = written('items', M.itemRecord({ ...more, id: '', list, date, item: text, owner }));
  S.items.push(rec);
  await DB.put('items', rec);
  touch();
  return rec;
}

/**
 * Puts several things in a bag at once; `packed` ticks them too. `bag` is saved first when it is new.
 * `changes`: things already in it that are now known better, as [{ was: item, fields }]. Their ticks stay.
 * Returns a function that takes it all back.
 */
export async function packItems(bag, list, { packed = true, isNew = false, changes = [] } = {}) {
  const now = Date.now();
  const again = (it, fields, at) => written('items', M.itemRecord({ ...it, ...fields, id: it.id, created: it.created || it.at }, at));
  const swap = async (recs) => {
    const by = new Map(recs.map((r) => [r.id, r]));
    S.items = S.items.filter((i) => !by.has(i.id)).concat(recs);
    await DB.putMany('items', recs);
  };
  if (isNew) await putBag(bag);
  // One millisecond apart, so they stay in the order they were said.
  const recs = list.map((i, n) => M.itemRecord({ ...i, id: '', list: 'Packing', date: '', bag: bag.id, created: now + n }, now)).map((r) => written('items', r));
  const ticks = packed ? recs.map((r) => ({ id: r.id, done: true, at: now })) : [];
  S.items.push(...recs);
  for (const t of ticks) S.checks.set(t.id, t);
  if (recs.length) await DB.putMany('items', recs);
  if (ticks.length) await DB.putMany('checks', ticks);
  if (changes.length) await swap(changes.map((c) => again(c.was, c.fields, now)));
  touch();
  return async () => {
    const gone = recs.map((r) => ({ ...r, deleted: true, at: Date.now() }));
    const ids = new Set(gone.map((r) => r.id));
    S.items = S.items.filter((i) => !ids.has(i.id)).concat(gone);
    if (gone.length) await DB.putMany('items', gone);
    if (changes.length) await swap(changes.map((c) => again(c.was, {}, Date.now())));
    if (isNew) await putBag({ ...bag, deleted: true, at: Date.now() });
    touch();
  };
}

/** Adds a bag, or saves a change to one. Removing it (`deleted`) leaves its things on the packing list. */
export async function putBag(rec) {
  const i = S.bags.findIndex((b) => b.id === rec.id);
  if (i >= 0) S.bags[i] = rec; else S.bags.push(rec);
  await DB.put('bags', rec);
  touch();
}

/** Saves a change to a checklist item. An item from the trip file keeps its id, so the change replaces it. */
export async function saveItem(it, fields) {
  const rec = written('items', M.itemRecord({ ...fields, id: it.id, created: it.created || it.at }));
  const i = S.items.findIndex((x) => x.id === rec.id);
  if (i >= 0) S.items[i] = rec; else S.items.push(rec);
  await DB.put('items', rec);
  touch();
  return rec;
}

/** Removes a checklist item, whether it was added on a phone or came with the trip file. */
export async function removeItem(it) {
  const rec = { ...M.itemRecord(it), deleted: true };
  const i = S.items.findIndex((x) => x.id === it.id);
  if (i >= 0) S.items[i] = rec; else S.items.push(rec);
  await DB.put('items', rec);
  touch();
}

/** Puts back a checklist item as it was (used by Undo). A record that only existed to hide a trip-file item is dropped. */
export async function restoreItem(it) {
  if (it.custom || it.edited) return saveItem(it, it);
  // A trip-file item that had never been changed: keep a record equal to the original, which shows it again.
  return saveItem(it, it);
}

/** Changes part of the trip itself (hotels, the budget) and sends it to the other phone. The newest change to the trip wins as a whole. */
export async function updateTrip(change) {
  const t = structuredClone(S.trip);
  change(t);
  S.trip = t;
  S.settings.tripAt = Date.now();
  await DB.kvSet('trip', t);
  await saveSettings();
  touch();
}

export async function putExpense(entry) {
  const rec = written('expenses', entry);
  const i = S.expenses.findIndex((e) => e.id === rec.id);
  if (i >= 0) S.expenses[i] = rec; else S.expenses.push(rec);
  await DB.put('expenses', rec);
  touch();
}

/** Adds or changes a cash entry: cash added, or a correction after counting it. */
export async function putCash(entry) {
  const rec = written('cash', entry);
  const i = S.cash.findIndex((c) => c.id === rec.id);
  if (i >= 0) S.cash[i] = rec; else S.cash.push(rec);
  await DB.put('cash', rec);
  touch();
}

export async function putBookingEdit(edit) {
  const rec = written('bookings', edit);
  S.edits.set(rec.id, rec);
  await DB.put('bookings', rec);
  touch();
}

/** Adds a plan entry, or saves a change to one. An entry from the trip file keeps its id, so the change replaces it. */
export async function savePlanEntry(entry) {
  const rec = written('plan', {
    id: entry.id || M.uid(), date: entry.date, time: entry.time || '', title: String(entry.title || '').trim(),
    details: String(entry.details || '').trim(), type: entry.type || 'Other', cost: Number(entry.cost) || 0,
    created: entry.created || Date.now(), at: Date.now(),
  });
  // A day that was written out in full keeps its order: this entry stays in its place.
  if (Number.isFinite(entry.seq)) rec.seq = entry.seq;
  if (!rec.time && entry.slot) rec.slot = entry.slot;
  S.plan.set(rec.id, rec);
  await DB.put('plan', rec);
  touch();
  return rec;
}

/**
 * Saves a day that was written out in full (`plan` is what planDay returned for it).
 * Returns a function that puts the day back as it was, or null when there was nothing to save.
 */
export async function saveDayPlan(date, plan) {
  const before = new Map(planFor(date).map((e) => [e.id, e]));
  const recs = dayRecords(date, plan, S.trip?.itinerary, [...S.plan.values()]).map((r) => written('plan', r));
  if (!recs.length) return null;
  for (const r of recs) S.plan.set(r.id, r);
  await DB.putMany('plan', recs);
  touch();
  return async () => {
    const now = Date.now();
    const back = recs.map((r) => {
      const e = before.get(r.id);
      if (!e) return { id: r.id, date, title: r.title, deleted: true, at: now };
      const { edited, custom, ...was } = e;
      return { ...was, details: was.details || '', type: was.type || 'Other', cost: Number(was.cost) || 0, at: now };
    });
    for (const r of back) S.plan.set(r.id, r);
    await DB.putMany('plan', back);
    touch();
  };
}

export async function removePlanEntry(entry) {
  const rec = { id: entry.id, date: entry.date, title: entry.title, deleted: true, at: Date.now() };
  S.plan.set(rec.id, rec);
  await DB.put('plan', rec);
  touch();
}

/** The place name shown for one day of the trip. */
export async function setDayCity(date, city) {
  const rec = { id: M.dayRecId(date), kind: 'day', date, city: String(city || '').trim(), at: Date.now() };
  S.plan.set(rec.id, rec);
  await DB.put('plan', rec);
  touch();
}

export async function saveDoc(meta, buf) {
  await DB.putDoc(meta, buf);
  S.docs.push(meta);
  S.have.add(meta.id);
  touch();
}

export async function deleteDoc(meta) {
  // The note of where it was stored is kept, so sync can remove the stored copy too.
  const tomb = { ...meta, deleted: true, at: Date.now() };
  await DB.put('docs', tomb);
  await DB.del('docdata', meta.id);
  S.docs = S.docs.map((d) => (d.id === meta.id ? tomb : d));
  S.have.delete(meta.id);
  touch();
}

/** Keeps the contents of a file that sync fetched. Its details are already known. */
export async function storeDocBytes(meta, buf) {
  await DB.putDoc(meta, buf);
  S.have.add(meta.id);
}

/** Saves changed details of a file (for example where sync stored it). `tellOthers` sends them to the other phone. */
export async function updateDocMeta(meta, tellOthers = false) {
  await DB.put('docs', meta);
  S.docs = S.docs.map((d) => (d.id === meta.id ? meta : d));
  if (tellOthers) touch();
}

export async function setTrip(trip) {
  S.trip = trip;
  S.settings.tripAt = Date.now();
  S.viewDate = null;
  await DB.kvSet('trip', trip);
  await saveSettings();
  // Ticks already made in the Numbers sheet come across, unless this phone has its own answer.
  const fresh = [];
  for (const c of trip.checklists) {
    const id = M.checkId(c.list, c.item);
    if (c.done && !S.checks.has(id)) { const rec = { id, done: true, at: 1 }; S.checks.set(id, rec); fresh.push(rec); }
  }
  if (fresh.length) await DB.putMany('checks', fresh);
  touch();
}

/** The rupee rate is shared: changing it on one phone changes the totals on both. */
export async function setRate(value) {
  S.settings.fx = Number(value) || 0;
  S.settings.fxAt = Date.now();
  await saveSettings();
  touch();
}

export async function refreshStorage() {
  try {
    S.persisted = (await navigator.storage?.persisted?.()) ?? null;
    const est = await navigator.storage?.estimate?.();
    S.usage = est?.usage ?? null;
  } catch { /* storage details are optional */ }
  if (S.tab === 'settings') rerender();
}

/** Asks the phone not to clear this app's data when space runs low. Returns true, false or null. */
export async function askToKeep() {
  try {
    if (!navigator.storage?.persist) return null;
    S.persisted = await navigator.storage.persist();
    return S.persisted;
  } catch { return null; }
}

export async function wipeAll() {
  await DB.wipe();
  Object.assign(S, { trip: null, settings: blankSettings(), expenses: [], checks: new Map(), items: [], edits: new Map(), plan: new Map(), cash: [], bags: [], docs: [], have: new Set(), viewDate: null, bagOpen: {}, bagSpot: {}, sync: blankSync() });
  for (const fn of wipeListeners) fn();
}
