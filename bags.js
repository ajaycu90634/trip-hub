// Packing by bag: a card for each suitcase or bag that opens to show what is in it and where,
// the form for a bag, and a box where what went in can be typed, pasted or dictated in one go.
// Reading that text is done in packtext.js.
import * as M from './model.js';
import { h, icon, toast, reducedMotion } from './util.js';
import { S, people, personIndex, isDone, packing, liveBags, putBag, packItems, rerender, onMount } from './store.js';
import { btn, field, group, chipRow, segmented, bar, avatar, iconChip, pill, openSheet, askConfirm, fitToKeyboard } from './ui.js';
import { checkRow } from './parts.js';
import { BAG_KINDS, BAG_SIZES, BAG_COLORS, spotsOf, spotLabel, spotPart, inPlace, readPacking, matchUp, bagNamed } from './packtext.js';

const plural = (n, word = 'thing') => `${n} ${word}${n === 1 ? '' : 's'}`;
const tint = (bag) => ({ '--bag': `var(--bag-${BAG_COLORS.includes(bag?.color) ? bag.color : 'grey'})` });
const details = (bag) => [bag.brand, bag.size].filter(Boolean).join(' · ');
const noun = (kind) => (kind === 'Cabin bag' ? 'cabin bag' : String(kind || 'Suitcase').toLowerCase());

/* ---------- drawings ---------- */

const ART = {
  Suitcase: [['line', 'M18 13V6.5A2.5 2.5 0 0 1 20.5 4h7A2.5 2.5 0 0 1 30 6.5V13'], ['foot', 'M12 48h5v3.5h-5zM31 48h5v3.5h-5z'], ['body', 'M13 12h22a6 6 0 0 1 6 6v25a6 6 0 0 1-6 6H13a6 6 0 0 1-6-6V18a6 6 0 0 1 6-6z'], ['rib', 'M14.5 18v25M20.83 18v25M27.17 18v25M33.5 18v25']],
  'Cabin bag': [['line', 'M19 20V4h10v16'], ['foot', 'M13 48h5v3.5h-5zM30 48h5v3.5h-5z'], ['body', 'M14 19h20a5 5 0 0 1 5 5v20a5 5 0 0 1-5 5H14a5 5 0 0 1-5-5V24a5 5 0 0 1 5-5z'], ['rib', 'M9 30h30M16 37h16']],
  Backpack: [['line', 'M19 11V8a5 5 0 0 1 10 0v3'], ['body', 'M20 9h8a12 12 0 0 1 12 12v24a5 5 0 0 1-5 5H13a5 5 0 0 1-5-5V21A12 12 0 0 1 20 9z'], ['rib', 'M14 32h20v12a2 2 0 0 1-2 2H16a2 2 0 0 1-2-2zM14 37h20M18 22h12']],
  Handbag: [['line', 'M15 24v-6a9 9 0 0 1 18 0v6'], ['body', 'M11 22h26a3 3 0 0 1 3 2.6l2 20A5 5 0 0 1 37 50H11a5 5 0 0 1-5-5.4l2-20A3 3 0 0 1 11 22z'], ['rib', 'M7.5 32h33M21 32v4h6v-4']],
};
/** A small picture of the bag in its own colour. */
export function bagArt(bag, size = 46) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 54');
  svg.setAttribute('width', size);
  svg.setAttribute('height', Math.round((size * 54) / 48));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'bagart');
  for (const [part, d] of ART[bag?.kind] || ART.Suitcase) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('class', 'art-' + part);
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

/** The bag lying open, one area for each place in it. Tap a place to see only what is there. */
function openCase(bag, items) {
  const kind = BAG_KINDS[bag.kind] || BAG_KINDS.Suitcase;
  const picked = S.bagSpot[bag.id] || '';
  const pick = (spot) => { S.bagSpot[bag.id] = picked === spot ? '' : spot; rerender(); };
  const zone = (spot, look = '', extra = null) => {
    const here = items.filter((i) => i.spot === spot);
    const done = here.filter((i) => isDone(i.id)).length;
    return h('button', { type: 'button', class: ('zone ' + look).trim(), 'aria-pressed': String(picked === spot), 'aria-label': `${spotLabel(bag.kind, spot)}: ${plural(here.length)}, ${done} packed`,
      onclick: () => pick(spot) }, extra,
    h('span', { class: 'zone-name' }, kind.big?.includes(spot) || kind.lid?.includes(spot) ? M.capital(spotPart(spot)) : spot), h('span', { class: 'zone-n' + (here.length ? '' : ' none') }, here.length ? String(here.length) : 'Empty'),
    here.length ? h('span', { class: 'zone-dots', 'aria-hidden': 'true' }, here.slice(0, 24).map((i) => h('i', { class: isDone(i.id) ? 'on' : '' }))) : null);
  };
  const extra = kind.extra.filter((s) => s !== 'Handle side' && !kind.lid?.includes(s) && (items.some((i) => i.spot === s) || picked === s));
  // A suitcase: the small half with the zip and the maker's name on top, the big half with the handle below it.
  if (kind.big) {
    const inHalf = (half) => items.filter((i) => inPlace(bag.kind, i.spot, half)).length;
    const head = (half) => h('button', { type: 'button', class: 'base-name', 'aria-pressed': String(picked === half), 'aria-label': `All of the ${half.toLowerCase()}: ${plural(inHalf(half))}`, onclick: () => pick(half) }, h('span', { class: 'zone-name' }, half), h('span', { class: 'base-n' }, String(inHalf(half))));
    const logo = bag.brand ? h('span', { class: 'logo', 'aria-hidden': 'true' }, bag.brand) : null;
    const parts = items.some((i) => kind.lid.includes(i.spot)); // the top side is one place until something is said to be on its left or right
    return h('div', { class: 'case halves', role: 'group', 'aria-label': `Places in the ${bag.name}`, style: { '--zones': String(kind.big.length) } },
      parts ? h('div', { class: 'lid parts' }, logo, head('Top side'), kind.lid.map((s) => zone(s))) : zone('Top side', 'lid', logo),
      h('div', { class: 'base' },
        head('Handle side'),
        kind.big.map((s) => zone(s)), extra.map((s) => zone(s, 'wide'))));
  }
  return h('div', { class: 'case ' + noun(bag.kind).replace(' ', '-'), role: 'group', 'aria-label': `Places in the ${bag.name}`, style: { '--zones': String(kind.spots.length) } },
    kind.spots.map((s) => zone(s)), extra.map((s) => zone(s, 'wide')));
}

/* ---------- the cards on the packing list ---------- */

/** Things grouped by where they are, in the order the places are laid out. */
function byPlace(items, kind) {
  const order = spotsOf(kind);
  const names = [...order, ...new Set(items.map((i) => i.spot).filter((s) => s && !order.includes(s))), ''];
  return names.map((spot) => [spot, items.filter((i) => (i.spot || '') === spot)]).filter(([, list]) => list.length);
}

/** One line to put something else in, read the same way as the big box: "3 shirts for Sam". */
function quickAdd(bag, spot) {
  const where = spotLabel(bag.kind, spot).toLowerCase();
  const input = h('input', { class: 'input', placeholder: spot ? `Add to the ${where}` : 'Add something, like 3 shirts', 'aria-label': `Add to ${bag.name}`, enterkeyhint: 'done', autocomplete: 'off', 'data-adder': bag.id });
  const add = async () => {
    const { items } = readPacking(input.value, { people: people(), me: S.settings.me, spots: spotsOf(bag.kind) });
    if (!items.length) { input.focus(); return; }
    input.value = '';
    await packItems(bag, items.map((i) => ({ ...i, spot: i.spot || spot })), { packed: S.packed !== false });
    rerender();
    document.querySelector(`[data-adder="${CSS.escape(bag.id)}"]`)?.focus({ preventScroll: true });
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  return h('div', { class: 'adder' }, input, h('button', { type: 'button', class: 'btn primary square', 'aria-label': 'Add it', onclick: add }, icon('plus', 20)));
}

let opening = ''; // the bag just opened by a tap, so only that one is animated
function bagCard({ bag, items }, alone) {
  const open = S.bagOpen[bag.id] ?? alone;
  const done = items.filter((i) => isDone(i.id)).length;
  const all = items.length > 0 && done === items.length;
  const spot = open ? S.bagSpot[bag.id] || '' : '';
  const seen = items.filter((i) => inPlace(bag.kind, i.spot, spot) && !(S.hideDone && isDone(i.id)));
  const own = people().includes(bag.owner) ? avatar(bag.owner, personIndex(bag.owner), 'xs') : null;
  const toggle = () => { S.bagOpen[bag.id] = !open; opening = open ? '' : bag.id; rerender(); opening = ''; };
  const places = byPlace(seen, bag.kind);
  return h('section', { class: 'card bag' + (open ? ' open' : ''), style: tint(bag), 'data-bag': bag.id },
    h('div', { class: 'bag-head' },
      h('button', { type: 'button', class: 'bag-toggle', 'aria-expanded': String(open), onclick: toggle },
        bagArt(bag),
        h('span', { class: 'grow' },
          h('span', { class: 'bag-name' }, bag.name, own),
          details(bag) ? h('span', { class: 'row-sub' }, details(bag)) : null,
          h('span', { class: 'bag-count' }, !items.length ? 'Nothing in it yet' : all ? [icon('check', 13), `All ${items.length} packed`] : `${done} of ${items.length} packed`)),
        h('span', { class: 'chev' }, icon('down', 18))),
      h('button', { type: 'button', class: 'icon-btn small edit-btn', 'aria-label': `Change: ${bag.name}`, onclick: () => bagSheet(bag) }, icon('edit', 15))),
    items.length ? bar(done / items.length) : null,
    !open ? null : h('div', { class: 'bag-body' + (opening === bag.id ? ' opening' : '') },
      openCase(bag, items),
      places.length ? places.map(([where, list]) => h('div', { class: 'bag-place' },
        h('div', { class: 'group-label' }, `${spotLabel(bag.kind, where) || 'Place not set'} · ${list.length}`),
        h('ul', { class: 'checks inbag' }, list.map(checkRow))))
        : items.length ? h('p', { class: 'muted small' }, seen.length === 0 && S.hideDone && items.some((i) => inPlace(bag.kind, i.spot, spot)) ? 'Everything here is packed, and ticked things are hidden.' : `Nothing in the ${spotLabel(bag.kind, spot).toLowerCase()} yet.`) : null,
      quickAdd(bag, spot),
      btn(items.length ? 'Say or paste more' : 'Say or paste what is in it', () => packSheet(bag), 'soft wide', 'mic')));
}

/** The suitcases and bags at the top of the packing list. */
export function bagShelf(groups) {
  if (!groups.length) {
    return h('section', { class: 'card bag-start' },
      h('div', { class: 'row gap' }, h('span', { style: tint({ color: 'brown' }) }, bagArt({ kind: 'Suitcase' }, 40)),
        h('div', { class: 'grow' }, h('div', { class: 'row-title' }, 'Packing a suitcase?'), h('div', { class: 'row-sub' }, 'Say what you put in it and where. You can then see what is in each bag, and search for anything.'))),
      h('div', { class: 'row gap' }, btn('Say what is in it', () => packSheet(), 'primary grow', 'mic'), btn('Add a bag', () => bagSheet(), 'soft grow', 'plus')));
  }
  if (S.findItem) {
    const id = S.findItem;
    S.findItem = '';
    onMount(() => {
      const row = document.querySelector(`[data-item="${CSS.escape(id)}"]`);
      if (!row) return;
      row.classList.add('found');
      setTimeout(() => row.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' }), 60);
    });
  }
  return [
    h('div', { class: 'block-row' }, h('h2', { class: 'block-title' }, 'Bags'), h('span', { class: 'row gap' },
      h('button', { type: 'button', class: 'link', onclick: () => bagSheet() }, 'Add a bag'))),
    groups.map((g) => bagCard(g, groups.length === 1)),
  ];
}

/** Opens the bag an item is in and brings the item into view. The Packing list must be shown next. */
export function revealItem(it) {
  S.listTab = 'Packing';
  if (it.bag) { S.bagOpen[it.bag] = true; S.bagSpot[it.bag] = ''; }
  if (it.owner && it.owner !== 'Both' && S.owner !== it.owner) S.owner = 'All';
  if (isDone(it.id)) S.hideDone = false;
  S.findItem = it.id;
}

/* ---------- a bag's own details ---------- */

export function bagSheet(existing = null) {
  const p = people();
  const f = { name: existing?.name || '', kind: BAG_KINDS[existing?.kind] ? existing.kind : 'Suitcase', color: existing?.color || 'brown', size: existing?.size || '', brand: existing?.brand || '', owner: existing?.owner || 'Both' };
  const auto = () => M.capital(`${f.color} ${noun(f.kind)}`);
  const pic = h('div', { class: 'bag-pic' });
  const nameInput = h('input', { class: 'input', value: f.name, autocomplete: 'off', oninput: (e) => { f.name = e.target.value; draw(); } });
  const nameLine = h('div', { class: 'bag-pic-name' });
  const draw = () => {
    pic.style.setProperty('--bag', `var(--bag-${f.color})`);
    pic.replaceChildren(bagArt(f, 84), nameLine);
    nameLine.textContent = f.name.trim() || auto();
    nameInput.placeholder = auto();
  };
  const swatches = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Colour' }, BAG_COLORS.map((c) =>
    h('button', { type: 'button', class: 'swatch', 'data-c': c, 'aria-label': M.capital(c), 'aria-pressed': String(f.color === c), style: { '--bag': `var(--bag-${c})` }, onclick: () => {
      f.color = c;
      for (const b of swatches.children) b.setAttribute('aria-pressed', String(b.dataset.c === c));
      draw();
    } }, icon('check', 16))));
  const save = async () => {
    const rec = { id: existing?.id || M.uid(), name: f.name.trim() || auto(), kind: f.kind, color: f.color, size: f.size, brand: f.brand.trim(), owner: f.owner, created: existing?.created || Date.now(), at: Date.now() };
    await putBag(rec);
    S.bagOpen[rec.id] = S.bagOpen[rec.id] ?? true;
    s.close();
    rerender();
    toast(existing ? 'Bag saved' : 'Bag added');
  };
  const footer = [btn(existing ? 'Save' : 'Add the bag', save, 'primary grow')];
  if (existing) footer.unshift(h('button', { type: 'button', class: 'btn danger square', 'aria-label': 'Remove this bag', onclick: async () => {
    await putBag({ ...existing, deleted: true, at: Date.now() });
    s.close();
    rerender();
    toast('Bag removed. Its things are still on the packing list.', { label: 'Undo', run: async () => { await putBag({ ...existing, at: Date.now() }); rerender(); } });
  } }, icon('trash', 20)));
  const s = openSheet(existing ? 'Change this bag' : 'Add a bag', [
    pic,
    group('What is it?', (() => { const seg = segmented(Object.keys(BAG_KINDS), f.kind, (v) => { f.kind = v; draw(); }); seg.classList.add('tight'); return seg; })()),
    group('Colour', swatches),
    field('Name', nameInput),
    group('Size', chipRow([['', 'Not set'], ...BAG_SIZES], f.size, (v) => { f.size = v; }, 'Size')),
    field('Brand', h('input', { class: 'input', value: f.brand, placeholder: 'Optional', autocomplete: 'off', oninput: (e) => { f.brand = e.target.value; } })),
    group('Whose is it?', chipRow([['Both', 'Both of us'], ...p.map((n) => [n, n])], f.owner, (v) => { f.owner = v; }, 'Owner')),
  ], { footer });
  draw();
}

/* ---------- say, type or paste what is in it ---------- */

const EXAMPLE = 'Large blue suitcase\nHandle side: 3 shirts, jeans\nTop side: boots, scarf (red)';
const TIPS = [
  ['One thing at a time.', 'A full stop, a comma or a new line starts the next one.'],
  ['Where it is', 'A suitcase has a big handle side, with a left, middle and right, and a small top side. Start with "Top side:", or finish with "this is all in the middle".'],
  ['Whose it is', 'Add "for" and a name. "Both for" and a name covers the last two things, and "all of this is for" and a name covers everything so far.'],
  ['How many', '"3 shirts" or "socks x4".'],
  ['Changed your mind?', 'Say "scratch that", or "make it one".'],
  ['Have a longer list now?', 'Paste all of it. What is in the bag already is updated, not added twice.'],
];

/** `bag`: put everything in this one. Without it, the bag is taken from the text or picked here. */
export function packSheet(bag = null, { text = '' } = {}) {
  const p = people();
  const bags = liveBags();
  let choice = bag?.id || '';     // '' until a bag is tapped: then the text decides
  let timer = 0;
  let packed = S.packed !== false;

  const area = h('textarea', { class: 'input day-text pack-text', rows: '6', autocapitalize: 'sentences', autocomplete: 'off', spellcheck: 'true', enterkeyhint: 'enter', 'aria-label': 'What is in the bag',
    placeholder: bag ? EXAMPLE.split('\n').slice(1).join('\n') : EXAMPLE }, text);
  const into = h('div', { class: 'chips scroll', role: 'group', 'aria-label': 'Which bag' });
  const preview = h('div', { class: 'day-preview', 'aria-live': 'polite' });
  const sum = h('div', { class: 'day-sum' });

  /** The bag this goes into: one that exists, or a new one made from the text. */
  function target(said, into) {
    const named = (into && bagNamed(into, bags)) || said && (bags.find((b) => b.name.toLowerCase() === said.name.toLowerCase()) || bags.find((b) => said.color && b.color === said.color && b.kind === said.kind));
    if (choice && choice !== 'new') return { bag: bags.find((b) => b.id === choice), isNew: false };
    if (!choice && named) return { bag: named, isNew: false };
    if (!choice && !said && !into && bags.length) return { bag: bags[0], isNew: false };
    const d = said || { name: 'Suitcase', kind: 'Suitcase', color: '', size: '', brand: '' };
    return { bag: { id: '', ...d, color: d.color || 'grey', owner: 'Both' }, isNew: true };
  }

  function read() {
    const ctx = { people: p, me: S.settings.me };
    const first = readPacking(area.value, ctx);
    const to = target(first.bag, bags.length ? first.into : '');
    const { items } = readPacking(area.value, { ...ctx, spots: spotsOf(to.bag.kind) });
    const there = to.isNew ? [] : packing().bags.find((b) => b.bag.id === to.bag.id)?.items || [];
    // A thing that is there already is listed where it is, with whose it is, when the text does not say.
    const rows = matchUp(items, there).map((r) => (r.was ? { ...r, spot: r.spot || r.was.spot || '', owner: r.owner || (r.was.owner === 'Both' ? '' : r.was.owner) } : r));
    return { ...to, rows, fresh: rows.filter((r) => r.status === 'new'), changed: rows.filter((r) => r.status === 'changed'), mixed: rows.some((r) => r.status !== 'new') };
  }

  function draw() {
    const r = read();
    into.replaceChildren(...[...bags.map((b) => [b.id, b.name, b]), ['new', 'New bag', null]].map(([id, label, b]) => {
      const on = r.isNew ? id === 'new' : id === r.bag.id;
      return h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { choice = id; draw(); } }, b ? h('i', { class: 'bag-dot', style: tint(b), 'aria-hidden': 'true' }) : icon('plus', 14), label);
    }));
    /** What the text changes about a thing that is in the bag already. */
    const change = (i) => [i.fields.owner ? `Now ${i.fields.owner}’s` : '', i.fields.spot ? `moves to the ${spotLabel(r.bag.kind, i.fields.spot).toLowerCase()}` : '', i.fields.qty ? `now ${i.fields.qty} of them` : '', i.fields.note ? 'detail added' : ''].filter(Boolean).map((t, n) => (n ? t : t[0].toUpperCase() + t.slice(1))).join(', ');
    const row = (i) => h('li', { class: 'pk-row' + (i.status === 'same' ? ' twice' : '') },
      h('span', { class: 'grow' }, h('span', { class: 'dp-title' }, i.item, i.qty > 1 ? h('span', { class: 'check-qty' }, `× ${i.qty}`) : null), i.note ? h('span', { class: 'check-note' }, i.note) : null, i.status === 'changed' ? h('span', { class: 'pk-change' }, change(i)) : null),
      i.status === 'same' ? pill('Already in it') : i.status === 'changed' ? pill('Update', 'warn') : r.mixed ? pill('New', 'good') : null,
      i.owner ? avatar(i.owner, personIndex(i.owner), 'xs') : null);
    preview.replaceChildren(...[
      h('div', { class: 'pk-bag', style: tint(r.bag) }, bagArt(r.bag, 34), h('span', { class: 'grow' }, h('span', { class: 'row-title' }, r.bag.name), h('span', { class: 'row-sub' }, [r.isNew ? 'New bag' : null, details(r.bag)].filter(Boolean).join(' · '))), h('span', { class: 'count' }, r.rows.length ? plural(r.rows.length) : '')),
      ...(r.rows.length ? byPlace(r.rows, r.bag.kind).map(([where, list]) => h('div', { class: 'bag-place' }, h('div', { class: 'group-label' }, `${spotLabel(r.bag.kind, where) || 'Place not set'} · ${list.length}`), h('ul', { class: 'pk' }, list.map(row))))
        : [h('p', { class: 'muted small' }, 'What you say appears here as a list, sorted by where it is.')]),
    ]);
    const [n, c] = [r.fresh.length, r.changed.length];
    sum.textContent = r.mixed ? (n || c ? [n ? `${n} new` : '', c ? `${c} to update` : ''].filter(Boolean).join(', ') : 'All of it is in there already') : n ? plural(n) : 'Nothing yet';
    sum.classList.toggle('on', n + c > 0);
    addBtn.lastChild.textContent = c ? 'Update the bag' : 'Add to the bag';
    return r;
  }

  const save = async () => {
    clearTimeout(timer);
    const r = draw();
    if (!r.fresh.length && !r.changed.length && !(r.isNew && area.value.trim())) { toast(r.rows.length ? 'All of it is in there already' : 'Say what is in the bag first'); return; }
    const to = r.isNew ? { ...r.bag, id: M.uid(), created: Date.now(), at: Date.now() } : r.bag;
    const undo = await packItems(to, r.fresh, { packed, isNew: r.isNew, changes: r.changed.map(({ was, fields }) => ({ was, fields })) });
    S.packed = packed;
    S.bagOpen[to.id] = true;
    S.bagSpot[to.id] = '';
    S.listTab = 'Packing';
    s.close();
    rerender();
    const did = [r.fresh.length ? `${plural(r.fresh.length)} added` : '', r.changed.length ? `${r.changed.length} updated` : ''].filter(Boolean).join(', ');
    toast(did ? `${did} ${r.changed.length ? 'in' : 'to'} ${to.name}` : `Added ${to.name}`, { label: 'Undo', run: async () => { await undo(); rerender(); } });
  };

  const addBtn = btn('Add to the bag', save, 'primary', 'check');
  const tips = h('div', { class: 'day-tips', hidden: true }, TIPS.map(([lead, t]) => h('p', null, h('strong', null, lead), ' ' + t)));
  const tipsBtn = h('button', { type: 'button', class: 'link', 'aria-expanded': 'false', onclick: () => { tips.hidden = !tips.hidden; tipsBtn.setAttribute('aria-expanded', String(!tips.hidden)); tipsBtn.textContent = tips.hidden ? 'Tips' : 'Hide tips'; } }, 'Tips');
  const grow = () => { area.style.height = 'auto'; area.style.height = area.scrollHeight + 2 + 'px'; };
  area.addEventListener('input', () => { grow(); clearTimeout(timer); timer = setTimeout(draw, 140); });

  const s = openSheet(bag ? `What is in the ${bag.name.toLowerCase()}?` : 'What is in the bag?', [
    h('div', { class: 'cmd-hint day-hint' }, icon('mic', 15), h('span', { class: 'grow' }, 'Tap the microphone on the keyboard and say it, or type or paste a list.'), tipsBtn),
    tips, area,
    bag || !bags.length ? null : group('Which bag?', into),
    segmented([['yes', 'Already packed'], ['no', 'Still to pack']], packed ? 'yes' : 'no', (v) => { packed = v === 'yes'; }),
    preview,
  ].filter(Boolean), {
    footer: [h('div', { class: 'day-foot' }, sum, addBtn)],
    canClose: async () => !area.value.trim() || area.value === text || askConfirm('Leave without adding?', 'What you wrote will be lost.', 'Leave', true),
    onClose: () => { clearTimeout(timer); unfit(); },
  });
  s.sheet.classList.add('tall');
  const unfit = fitToKeyboard(area);
  draw();
  requestAnimationFrame(grow);
  if (!text) setTimeout(() => area.focus(), 300);
}
