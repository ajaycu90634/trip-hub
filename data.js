// Getting data in and out: the trip file, tables from Numbers, the other phone's changes, backups.
import * as DB from './db.js';
import * as M from './model.js';
import { h, toast, todayISO, pickFiles, shareFile, b64encode, b64decode, isIOS } from './util.js';
import { S, people, liveDocs, setTrip, saveSettings, tidyNames, askToKeep, refreshStorage, rerender, go, wipeAll, touch } from './store.js';
import { openSheet, askConfirm } from './ui.js';
import { canSyncDoc } from './synccore.js';

export async function importFromPicker() {
  // On an iPhone the picker greys out anything it does not recognise as one of the listed kinds,
  // and a trip file in iCloud Drive is not always recognised. So there it offers every file.
  const files = await pickFiles({ multiple: true, accept: isIOS() ? '' : '.json,.csv,application/json,text/csv,text/comma-separated-values' });
  if (files.length) await importFiles(files);
}

export async function importFiles(files) {
  const notes = [];
  for (const file of files) {
    try {
      const text = await file.text();
      if (/\.csv$/i.test(file.name) || !/^\s*[\[{]/.test(text)) {
        const table = M.readTable(M.parseCSV(text));
        if (!table) throw new Error('none of its columns match the workbook tables');
        const trip = S.trip ? structuredClone(S.trip) : M.emptyTrip();
        const what = M.applyTable(trip, table);
        await setTrip(trip);
        notes.push([true, file.name, `Loaded ${what}`]);
        continue;
      }
      const data = JSON.parse(text);
      if (data.format === 'triphub-trip') {
        M.validateTrip(data);
        if (S.trip && !(await askConfirm('Replace the plan?', `Load "${data.meta.title}" in place of the current plan? Your ticks, expenses and documents are kept.`, 'Replace'))) continue;
        await setTrip(data);
        notes.push([true, file.name, 'Plan loaded']);
      } else if (data.format === 'triphub-backup') {
        notes.push([true, file.name, (await mergeBackup(data)).summary]);
      } else throw new Error('it is not a Trip Hub file');
    } catch (err) {
      notes.push([false, file.name, `Could not be read: ${err?.message || err}`]);
    }
  }
  await askToKeep();
  refreshStorage();
  rerender();
  touch(); // anything that came in by file should reach the other phone too
  if (notes.length === 1 && notes[0][0]) toast(notes[0][2]);
  else if (notes.length) openSheet('Import finished', [h('ul', { class: 'notes' }, notes.map(([ok, name, text]) => h('li', { class: ok ? '' : 'bad' }, h('strong', null, name), h('span', null, text))))]);
}

/**
 * Merges another copy of the data into this phone: a changes file, a backup, or what sync fetched.
 * The newest change wins, record by record. Returns a sentence for the user and how much changed.
 * `viaSync`: the copy came from sync, so files are listed here even before their contents arrive.
 */
export async function mergeBackup(b, { viaSync = false } = {}) {
  const parts = [];
  let count = 0;
  const fx = b.shared?.fx;
  if (fx && Number(fx.value) > 0 && (Number(fx.at) || 0) > (Number(S.settings.fxAt) || 0)) {
    S.settings.fx = Number(fx.value);
    S.settings.fxAt = Number(fx.at);
    await saveSettings();
    parts.push('rupee rate');
    count++;
  }
  if (b.trip && (!S.trip || (Number(b.tripAt) || 0) > (Number(S.settings.tripAt) || 0))) {
    M.validateTrip(b.trip);
    const at = Number(b.tripAt) || Date.now();
    await setTrip(b.trip);
    S.settings.tripAt = at;
    await saveSettings();
    parts.push('plan updated');
    count++;
  }
  const mergeInto = async (store, local, incoming, label, apply) => {
    const { records, changed } = M.mergeRecords(local, incoming);
    if (changed.length) { await DB.putMany(store, changed); apply(records); count += changed.length; parts.push(`${changed.length} ${changed.length === 1 ? label[0] : label[1]}`); }
  };
  await mergeInto('expenses', S.expenses, b.expenses, ['expense', 'expenses'], (r) => { S.expenses = r; });
  await mergeInto('checks', [...S.checks.values()], b.checks, ['tick', 'ticks'], (r) => { S.checks = new Map(r.map((c) => [c.id, c])); });
  await mergeInto('items', S.items, b.items, ['checklist item', 'checklist items'], (r) => { S.items = r; });
  await mergeInto('bookings', [...S.edits.values()], b.bookings, ['booking update', 'booking updates'], (r) => { S.edits = new Map(r.map((e) => [e.id, e])); });
  await mergeInto('plan', [...S.plan.values()], b.plan, ['plan change', 'plan changes'], (r) => { S.plan = new Map(r.map((e) => [e.id, e])); });
  await mergeInto('cash', S.cash, b.cash, ['cash entry', 'cash entries'], (r) => { S.cash = r; });
  await mergeInto('bags', S.bags, b.bags, ['bag', 'bags'], (r) => { S.bags = r; });
  let docCount = 0;
  for (const meta of b.docs || []) {
    if (!meta || meta.id == null) continue;
    if (viaSync && !canSyncDoc(meta)) continue; // files from the private folder are never taken from the stored copy
    const cur = S.docs.find((d) => d.id === meta.id);
    if (cur && (Number(cur.at) || 0) >= (Number(meta.at) || 0)) continue;
    if (meta.deleted) {
      // From a file, a deletion of something this phone never had is ignored. From sync it is kept,
      // so both phones hold the same list and neither keeps re-sending it.
      if (!cur && !viaSync) continue;
      await DB.put('docs', meta); await DB.del('docdata', meta.id);
      S.have.delete(meta.id);
    } else {
      const data = b.files?.[meta.id];
      if (data) { await DB.putDoc(meta, b64decode(data)); S.have.add(meta.id); }
      else if (viaSync || (cur && !cur.deleted)) await DB.put('docs', meta);
      else continue;
    }
    S.docs = cur ? S.docs.map((d) => (d.id === meta.id ? meta : d)) : [...S.docs, meta];
    docCount++;
  }
  if (docCount) parts.push(`${docCount} ${docCount === 1 ? 'document' : 'documents'}`);
  if (count) await tidyNames(); // a phone that has not been updated may still send a misspelt name
  return { summary: parts.length ? 'Added ' + parts.join(', ') : 'Nothing new', count: count + docCount };
}

/**
 * Everything the other phone needs: the plan and changes to it, expenses, ticks, items, booking details.
 * `withDocs` adds the list of files that sync may carry (never the private folder); their contents travel separately.
 */
export function buildSnapshot({ withDocs = false } = {}) {
  const out = {
    format: 'triphub-backup', version: 1, exportedAt: Date.now(), from: S.settings.me || '',
    trip: S.trip, tripAt: S.settings.tripAt || 0,
    shared: S.settings.fx ? { fx: { value: S.settings.fx, at: S.settings.fxAt || 1 } } : {},
    expenses: S.expenses, checks: [...S.checks.values()], items: S.items, bookings: [...S.edits.values()], plan: [...S.plan.values()], cash: S.cash, bags: S.bags,
  };
  if (withDocs) out.docs = S.docs.filter(canSyncDoc);
  return out;
}

export async function exportBackup(withDocs) {
  const out = buildSnapshot();
  if (withDocs) {
    out.docs = S.docs;
    out.files = {};
    for (const d of liveDocs()) {
      const rec = await DB.get('docdata', d.id);
      if (rec?.buf) out.files[d.id] = b64encode(rec.buf); // a synced file that has not arrived yet is left out
    }
  }
  const who = (S.settings.me || 'phone').toLowerCase();
  const name = `triphub-${withDocs ? 'backup' : 'changes'}-${who}-${todayISO()}.json`;
  const r = await shareFile(name, 'application/json', JSON.stringify(out));
  if (r === 'downloaded') toast('File downloaded');
}

export async function exportCSV() {
  const csv = M.toCSV(M.expensesToRows(S.expenses, people()));
  const r = await shareFile(`trip-expenses-${todayISO()}.csv`, 'text/csv', csv);
  if (r === 'downloaded') toast('Expenses file downloaded');
}

export async function eraseAll() {
  if (!(await askConfirm('Erase everything?', 'This removes the plan, ticks, expenses and every document from this phone. It cannot be undone. Files in iCloud Drive are not touched.', 'Erase', true))) return;
  await wipeAll();
  go('today');
  refreshStorage();
  toast('Everything on this phone was erased');
}
