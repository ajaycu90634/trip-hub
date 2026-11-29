// Getting data in and out: the trip file, tables from Numbers, the other phone's changes, backups.
import * as DB from './db.js';
import * as M from './model.js';
import { h, toast, todayISO, pickFiles, shareFile, b64encode, b64decode } from './util.js';
import { S, people, liveDocs, setTrip, saveSettings, askToKeep, refreshStorage, rerender, go, wipeAll } from './store.js';
import { openSheet, askConfirm } from './ui.js';

export async function importFromPicker() {
  const files = await pickFiles({ multiple: true, accept: '.json,.csv,application/json,text/csv,text/comma-separated-values' });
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
        notes.push([true, file.name, await mergeBackup(data)]);
      } else throw new Error('it is not a Trip Hub file');
    } catch (err) {
      notes.push([false, file.name, `Could not be read: ${err?.message || err}`]);
    }
  }
  await askToKeep();
  refreshStorage();
  rerender();
  if (notes.length === 1 && notes[0][0]) toast(notes[0][2]);
  else if (notes.length) openSheet('Import finished', [h('ul', { class: 'notes' }, notes.map(([ok, name, text]) => h('li', { class: ok ? '' : 'bad' }, h('strong', null, name), h('span', null, text))))]);
}

async function mergeBackup(b) {
  const parts = [];
  if (b.trip && (!S.trip || (Number(b.tripAt) || 0) > (Number(S.settings.tripAt) || 0))) {
    M.validateTrip(b.trip);
    const at = Number(b.tripAt) || Date.now();
    await setTrip(b.trip);
    S.settings.tripAt = at;
    await saveSettings();
    parts.push('plan updated');
  }
  const mergeInto = async (store, local, incoming, label, apply) => {
    const { records, changed } = M.mergeRecords(local, incoming);
    if (changed.length) { await DB.putMany(store, changed); apply(records); parts.push(`${changed.length} ${changed.length === 1 ? label[0] : label[1]}`); }
  };
  await mergeInto('expenses', S.expenses, b.expenses, ['expense', 'expenses'], (r) => { S.expenses = r; });
  await mergeInto('checks', [...S.checks.values()], b.checks, ['tick', 'ticks'], (r) => { S.checks = new Map(r.map((c) => [c.id, c])); });
  await mergeInto('items', S.items, b.items, ['checklist item', 'checklist items'], (r) => { S.items = r; });
  await mergeInto('bookings', [...S.edits.values()], b.bookings, ['booking update', 'booking updates'], (r) => { S.edits = new Map(r.map((e) => [e.id, e])); });
  let docCount = 0;
  for (const meta of b.docs || []) {
    const cur = S.docs.find((d) => d.id === meta.id);
    if (cur && (Number(cur.at) || 0) >= (Number(meta.at) || 0)) continue;
    if (meta.deleted) {
      if (!cur) continue;
      await DB.put('docs', meta); await DB.del('docdata', meta.id);
    } else {
      const data = b.files?.[meta.id];
      if (data) await DB.putDoc(meta, b64decode(data));
      else if (cur && !cur.deleted) await DB.put('docs', meta);
      else continue;
    }
    S.docs = cur ? S.docs.map((d) => (d.id === meta.id ? meta : d)) : [...S.docs, meta];
    docCount++;
  }
  if (docCount) parts.push(`${docCount} ${docCount === 1 ? 'document' : 'documents'}`);
  return parts.length ? 'Added ' + parts.join(', ') : 'Nothing new';
}

export async function exportBackup(withDocs) {
  const out = {
    format: 'triphub-backup', version: 1, exportedAt: Date.now(), from: S.settings.me || '',
    trip: S.trip, tripAt: S.settings.tripAt || 0,
    expenses: S.expenses, checks: [...S.checks.values()], items: S.items, bookings: [...S.edits.values()],
  };
  if (withDocs) {
    out.docs = S.docs;
    out.files = {};
    for (const d of liveDocs()) {
      const rec = await DB.get('docdata', d.id);
      if (rec?.buf) out.files[d.id] = b64encode(rec.buf);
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
