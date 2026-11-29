// Bookings and the documents kept on the phone: rows, the booking form, adding files, the viewer.
import * as DB from './db.js';
import * as M from './model.js';
import { h, icon, toast, fmtDate, fmtBytes, pickFiles, shareFile } from './util.js';
import { S, DOC_CATEGORIES, liveDocs, docState, phase, realToday, putBookingEdit, saveDoc, deleteDoc, rerender, go, refreshStorage, askToKeep } from './store.js';
import { fetchDocNow } from './sync.js';
import { PRIVATE_FOLDER } from './synccore.js';
import { btn, field, group, segmented, iconChip, pill, openSheet, askConfirm, askText } from './ui.js';
import { bookingIcon } from './parts.js';
import { expenseSheet } from './expenses.js';

const TYPE_TO_CATEGORY = { Flight: 'Flights', Hotel: 'Hotels', Train: 'Trains', Railcard: 'Trains', Tour: 'Tours', Attraction: 'Attractions', Taxi: 'Local transport', Visa: 'Visa & insurance', Insurance: 'Visa & insurance' };
const TYPE_TO_DOC = { Flight: 'Flights', Hotel: 'Hotels', Train: 'Trains & tours', Railcard: 'Trains & tours', Tour: 'Trains & tours', Attraction: 'Trains & tours', Taxi: 'Trains & tours', Visa: 'Passports & visa', Insurance: 'Insurance' };
const isImage = (d) => /^image\//.test(d.type);

export function statusPill(status) {
  const tone = status === 'Booked' ? 'good' : status === 'To book' ? 'warn' : status === 'In progress' ? 'info' : '';
  return pill(status || 'To book', tone);
}

export function bookingRow(b) {
  const n = liveDocs().filter((d) => d.bookingId === b.id).length;
  const [name, tone] = bookingIcon(b.type);
  return h('li', null, h('button', { type: 'button', class: 'rowitem', onclick: () => bookingSheet(b) },
    iconChip(name, tone),
    h('div', { class: 'grow' },
      h('div', { class: 'row-title' }, b.item),
      h('div', { class: 'row-sub' }, [b.date ? fmtDate(b.date) : null, b.ref ? 'Ref ' + b.ref : null].filter(Boolean).join(' · ') || b.type)),
    h('div', { class: 'row-amt' }, statusPill(b.status), n ? h('span', { class: 'amount-sub clipcount' }, icon('clip', 13), String(n)) : null)));
}

/** A few words on where a file stands with sync, and the colour for them. */
const DOC_STATES = {
  private: ['This phone only', 'slate'], synced: ['Synced', 'green'], sending: ['Waiting to send', 'amber'],
  big: ['Too large to sync', 'amber'], arriving: ['Arriving', 'amber'], waiting: ['Not sent by the other phone yet', 'amber'], off: ['', ''],
};

export function docRow(d) {
  const state = docState(d);
  const [label, tone] = DOC_STATES[state];
  const here = S.have.has(d.id);
  return h('li', null, h('button', { type: 'button', class: 'rowitem' + (here ? '' : ' not-here'), onclick: () => openDoc(d) },
    iconChip(!here ? 'download' : isImage(d) ? 'image' : 'file', !here ? 'slate' : isImage(d) ? 'pink' : 'blue'),
    h('div', { class: 'grow' }, h('div', { class: 'row-title breakable' }, d.name),
      h('div', { class: 'row-sub' }, `${fmtBytes(d.size)} · added ${fmtDate(new Date(d.added).toISOString().slice(0, 10), { day: 'numeric', month: 'short' })}`,
        label ? h('span', { class: 'docstate ' + tone }, state === 'private' ? icon('lock', 11) : state === 'synced' ? icon('check', 11) : null, label) : null)),
    h('span', { class: 'chev' }, icon('right', 18))));
}

export function bookingSheet(existing) {
  const isNew = !existing;
  const b = existing ? { ...existing } : { id: M.uid(), custom: true, type: 'Other', item: '', provider: '', date: '', status: 'To book', ref: '', amount: 0, notes: '' };
  const f = { status: b.status, ref: b.ref || '', amount: b.amount || 0, notes: b.notes || '', item: b.item, type: b.type, date: b.date, provider: b.provider || '' };
  const statuses = ['To book', 'Chosen', 'Booked'];
  if (!statuses.includes(f.status)) statuses.splice(1, 0, f.status);
  const body = [];
  {
    body.push(field('What is it?', h('input', { class: 'input', value: f.item, placeholder: 'For example: West End show', oninput: (e) => { f.item = e.target.value; } })));
    body.push(h('div', { class: 'grid2' },
      field('Type', h('select', { class: 'input', value: f.type, onchange: (e) => { f.type = e.target.value; } }, ['Flight', 'Hotel', 'Train', 'Tour', 'Attraction', 'Taxi', 'Insurance', 'Visa', 'Other'].map((o) => h('option', { value: o }, o)))),
      field('Date', h('input', { class: 'input', type: 'date', value: f.date, onchange: (e) => { f.date = e.target.value; } }))));
    body.push(field('Booked with', h('input', { class: 'input', value: f.provider, placeholder: 'Airline, hotel, website', autocomplete: 'off', oninput: (e) => { f.provider = e.target.value; } })));
  }
  const seg = segmented(statuses, f.status, (v) => { f.status = v; });
  if (statuses.length > 3) seg.classList.add('tight');
  body.push(group('Status', seg));
  body.push(field('Booking reference', h('input', { class: 'input mono', value: f.ref, autocapitalize: 'characters', autocomplete: 'off', placeholder: 'Add when booked', oninput: (e) => { f.ref = e.target.value; } })));
  body.push(field('Price in pounds, for both of you', h('input', { class: 'input', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', value: f.amount || '', placeholder: '0.00', oninput: (e) => { f.amount = Number(e.target.value) || 0; } })));
  body.push(field('Notes', h('textarea', { class: 'input', rows: '2', value: f.notes, oninput: (e) => { f.notes = e.target.value; } })));

  const save = async () => {
    if (!f.item.trim()) { toast('Give the booking a name'); return false; }
    // A booking from the trip file keeps its id; these details are laid over it.
    const fields = { ...f, item: f.item.trim(), ref: f.ref.trim(), provider: f.provider.trim() };
    await putBookingEdit({ id: b.id, fields, custom: !!b.custom || undefined, at: Date.now() });
    return true;
  };

  if (!isNew) {
    const docs = liveDocs().filter((d) => d.bookingId === b.id);
    body.push(h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Documents'),
      docs.length ? h('ul', { class: 'rows boxed' }, docs.map((d) => h('li', null, h('button', { type: 'button', class: 'rowitem', onclick: () => { s.close(); openDoc(d); } },
        iconChip(isImage(d) ? 'image' : 'file', isImage(d) ? 'pink' : 'blue'), h('div', { class: 'grow row-title breakable' }, d.name), h('span', { class: 'chev' }, icon('right', 18)))))) : null,
      btn('Attach a ticket or confirmation', () => { s.close(); addDocuments({ bookingId: b.id, category: TYPE_TO_DOC[b.type] || 'Other' }); }, 'soft wide', 'clip')));
    body.push(btn('Add its cost as an expense', async () => {
      if (!(await save())) return;
      s.close(); rerender();
      expenseSheet({ date: b.date && phase(b.date) === 'during' ? b.date : realToday(), desc: f.item || b.item, amount: f.amount || '', category: TYPE_TO_CATEGORY[b.custom ? f.type : b.type] || 'Other' });
    }, 'soft wide', 'money'));
  }

  const footer = [btn('Save', async () => { if (await save()) { s.close(); rerender(); toast('Booking saved'); } }, 'primary grow')];
  if (!isNew) footer.unshift(h('button', { type: 'button', class: 'btn danger square', 'aria-label': 'Delete this booking', onclick: async () => {
    if (!(await askConfirm('Delete this booking?', 'Its documents stay in your files.', 'Delete', true))) return;
    await putBookingEdit({ id: b.id, fields: {}, custom: !!b.custom || undefined, deleted: true, at: Date.now() });
    s.close(); rerender();
  } }, icon('trash', 20)));
  const s = openSheet(isNew ? 'New booking' : 'Booking', body, { footer });
}

function guessFolder(name, fallback) {
  const n = name.toLowerCase();
  if (/passport|visa|evisa|ukvi|share.?code/.test(n)) return 'Passports & visa';
  if (/train|rail|lner|scotrail|gwr|avanti/.test(n)) return 'Trains & tours';
  if (/flight|boarding|e-?ticket|airline|airways/.test(n)) return 'Flights';
  if (/hotel|reservation|accommodation|stay|radisson|novotel|leonardo|hilton|marriott|hyatt|ibis|premier.?inn|travelodge|holiday.?inn|airbnb|agoda|booking\.com/.test(n)) return 'Hotels';
  if (/tour|voucher|ticket|castle|tower/.test(n)) return 'Trains & tours';
  if (/insur|policy/.test(n)) return 'Insurance';
  if (/receipt|invoice|bill|payment/.test(n)) return 'Receipts';
  return fallback || 'Other';
}

function mimeFor(file) {
  if (file.type) return file.type;
  const ext = file.name.split('.').pop().toLowerCase();
  return { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', webp: 'image/webp', gif: 'image/gif', txt: 'text/plain' }[ext] || 'application/octet-stream';
}

export async function addDocuments({ bookingId = '', category = '', files = null } = {}) {
  if (!files) files = await pickFiles({ multiple: true });
  if (!files.length) return;
  const rows = files.map((file) => ({ file, name: file.name, category: category || guessFolder(file.name) }));
  const tooBig = rows.filter((r) => r.file.size > 40 * 1048576);
  const body = [
    h('p', { class: 'muted' }, 'Each file is copied onto this phone so it opens without internet. The original stays where it is.',
      S.sync.on ? ` It is also locked and sent to the other phone, unless you put it in ${PRIVATE_FOLDER}, which never leaves this phone.` : ''),
    tooBig.length ? h('div', { class: 'notice' }, `${tooBig.length === 1 ? 'One file is' : tooBig.length + ' files are'} over 40 MB and may be slow to open.`) : null,
    ...rows.map((r) => h('div', { class: 'docdraft' },
      field('Name', h('input', { class: 'input', value: r.name, oninput: (e) => { r.name = e.target.value; } }), fmtBytes(r.file.size)),
      field('Folder', h('select', { class: 'input', value: r.category, onchange: (e) => { r.category = e.target.value; } }, DOC_CATEGORIES.map((c) => h('option', { value: c }, c)))))),
  ];
  const footer = [btn(`Save ${rows.length === 1 ? 'file' : rows.length + ' files'}`, async () => {
    try {
      for (const r of rows) {
        const buf = await r.file.arrayBuffer();
        await saveDoc({ id: M.uid(), name: r.name.trim() || r.file.name, type: mimeFor(r.file), size: r.file.size, category: r.category, bookingId, added: Date.now(), at: Date.now() }, buf);
      }
    } catch (err) {
      toast(err?.name === 'QuotaExceededError' ? 'This phone is out of space for Trip Hub' : 'Could not save: ' + (err?.message || err));
      rerender();
      return;
    }
    s.close();
    askToKeep();
    S.docsTab = 'Files';
    if (S.tab === 'docs') rerender(); else go('docs'); // show where the files went
    refreshStorage();
    toast(rows.length === 1 ? 'Saved on this phone' : `${rows.length} files saved on this phone`);
  }, 'primary grow')];
  const s = openSheet(rows.length === 1 ? 'Add a file' : `Add ${rows.length} files`, body, { footer });
}

export async function openDoc(meta) {
  let rec = await DB.get('docdata', meta.id);
  if (!rec?.buf && meta.remote?.path) {
    // Listed by sync but not fetched yet: fetch it now.
    toast('Fetching this file…');
    try { if (await fetchDocNow(meta)) { rec = await DB.get('docdata', meta.id); rerender(); } }
    catch (err) { toast(err?.kind === 'network' ? 'No connection. This file has not been fetched to this phone yet.' : (err?.message || 'Could not fetch this file.')); return; }
  }
  if (!rec?.buf) { toast(meta.remote?.path ? 'This file could not be fetched yet' : 'The other phone has not sent this file yet. Open Trip Hub there while online.'); return; }
  const root = document.getElementById('overlay');
  let pdf = null, url = null;
  const stage = h('div', { class: 'viewer-stage' });
  const close = () => { pdf?.close(); if (url) URL.revokeObjectURL(url); root.replaceChildren(); root.hidden = true; };
  const tools = h('div', { class: 'row' });
  const head = h('header', { class: 'viewer-head' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon('left')),
    h('div', { class: 'viewer-title' }, meta.name), tools,
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Share or save a copy', onclick: () => shareFile(meta.name, meta.type, rec.buf) }, icon('share')),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Delete this file', onclick: async () => {
      const both = S.sync.on && docState(meta) !== 'private';
      if (!(await askConfirm('Delete this file?', `"${meta.name}" will be removed from ${both ? 'both phones and the stored copy' : 'this phone'}. A copy in iCloud Drive is not touched.`, 'Delete', true))) return;
      await deleteDoc(meta);
      close(); rerender(); refreshStorage();
    } }, icon('trash')));
  root.replaceChildren(h('div', { class: 'viewer' }, head, stage));
  root.hidden = false;

  const cannot = (why = 'This kind of file cannot be shown inside Trip Hub.') => h('div', { class: 'pad center' }, h('p', null, why),
    h('p', { class: 'muted' }, 'You can still open it in another app.'), btn('Open in another app', () => shareFile(meta.name, meta.type, rec.buf), 'primary'));

  if (isImage(meta)) {
    url = URL.createObjectURL(new Blob([rec.buf], { type: meta.type }));
    const img = h('img', { src: url, alt: meta.name, class: 'viewer-img' });
    img.addEventListener('error', () => stage.replaceChildren(cannot()));
    stage.append(img);
  } else if (meta.type === 'application/pdf' || /\.pdf$/i.test(meta.name)) {
    stage.append(h('p', { class: 'muted pad' }, 'Opening…'));
    try {
      const { showPdf } = await import('./pdfview.js');
      stage.replaceChildren();
      pdf = await showPdf(stage, rec.buf, (wrong) => askText('Protected PDF', wrong ? 'That password did not work. Try again.' : 'Enter the password for this PDF.', 'password'));
      tools.append(
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Zoom out', onclick: () => pdf.setZoom(pdf.zoom - 0.5) }, icon('zoomout')),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Zoom in', onclick: () => pdf.setZoom(pdf.zoom + 0.5) }, icon('zoomin')));
    } catch (err) {
      stage.replaceChildren(cannot(err?.name === 'PasswordException' ? 'The password was not entered.' : 'This PDF could not be opened here.'));
    }
  } else if (/^text\//.test(meta.type)) {
    stage.append(h('pre', { class: 'viewer-text' }, new TextDecoder().decode(rec.buf)));
  } else stage.append(cannot());
}
