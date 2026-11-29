// Pieces several screens share: checklist rows, the day's timeline, the hotel card, icons by kind.
import * as M from './model.js';
import { h, icon, nowHM, toast } from './util.js';
import { S, isDone, isPlanDone, planFor, toggleCheck, rerender, personIndex, people } from './store.js';
import { card, avatar, iconChip, pill } from './ui.js';
import { planSheet, listItemSheet, staySheet } from './planner.js';

/** Icon and colour for a spending category, matched loosely so custom category names still work. */
export function categoryIcon(name = '') {
  const n = name.toLowerCase();
  if (n === 'settlement') return ['swap', 'green'];
  if (/flight|air/.test(n)) return ['plane', 'blue'];
  if (/hotel|stay|accom/.test(n)) return ['bed', 'violet'];
  if (/train|rail/.test(n)) return ['train', 'teal'];
  if (/transport|taxi|bus|tube/.test(n)) return ['bus', 'slate'];
  if (/tour/.test(n)) return ['flag', 'orange'];
  if (/attraction|sight|ticket/.test(n)) return ['landmark', 'green'];
  if (/food|meal|eat|drink/.test(n)) return ['fork', 'pink'];
  if (/shop|gift/.test(n)) return ['bag', 'amber'];
  if (/visa|insur/.test(n)) return ['shield', 'slate'];
  return ['tag', 'slate'];
}

/** Icon and colour for a booking type. */
export function bookingIcon(type = '') {
  const t = type.toLowerCase();
  if (t === 'flight') return ['plane', 'blue'];
  if (t === 'hotel') return ['bed', 'violet'];
  if (t === 'train' || t === 'railcard') return ['train', 'teal'];
  if (t === 'tour') return ['flag', 'orange'];
  if (t === 'attraction') return ['landmark', 'green'];
  if (t === 'taxi') return ['bus', 'slate'];
  if (t === 'visa' || t === 'insurance') return ['shield', 'slate'];
  if (t === 'mobile') return ['phone', 'slate'];
  return ['ticket', 'amber'];
}

function planIcon(it) {
  const t = (it.title || '').toLowerCase();
  switch (it.type) {
    case 'Stay': return ['bed', 'violet'];
    case 'Sight': return ['landmark', 'green'];
    case 'Tour': return ['flag', 'orange'];
    case 'Food': return ['fork', 'pink'];
    case 'Prep': return ['check', 'slate'];
    case 'Other': return ['pin', 'blue'];
    default:
      if (/flight|fly|land at|airport|terminal|take off|boarding/.test(t)) return ['plane', 'blue'];
      if (/train|rail|lner|station/.test(t)) return ['train', 'teal'];
      if (/taxi|bus|tube|coach|underground|tram|shuttle/.test(t)) return ['bus', 'blue'];
      return ['pin', 'blue'];
  }
}

/* ---------- checklists ---------- */

let redraw = 0;
/** Redraws a moment later, so the tick animation is seen before the counts update. */
function redrawSoon() {
  clearTimeout(redraw);
  redraw = setTimeout(() => rerender(), 340);
}

export function checkRow(it) {
  const done = isDone(it.id);
  const box = h('input', { type: 'checkbox', class: 'visually-hidden', checked: done });
  const li = h('li', { class: 'check' + (done ? ' done' : '') },
    h('label', null, box, h('span', { class: 'tick', 'aria-hidden': 'true' }, icon('check', 15)), h('span', { class: 'check-text' }, it.item)),
    it.owner && it.owner !== 'Both' && people().includes(it.owner) ? avatar(it.owner, personIndex(it.owner), 'xs') : null,
    h('button', { type: 'button', class: 'icon-btn small edit-btn', 'aria-label': `Change: ${it.item}`, onclick: () => listItemSheet(it) }, icon('edit', 15)));
  box.addEventListener('change', async () => {
    li.classList.toggle('done', box.checked);
    li.classList.add('just');
    await toggleCheck(it.id, box.checked);
    redrawSoon();
  });
  return li;
}

/* ---------- the day's timeline ---------- */

/** Which plan entry is happening now and which comes next, by the phone's clock. */
export function nowAndNext(date) {
  const items = planFor(date);
  const now = nowHM();
  let cur = -1;
  items.forEach((it, i) => { if (it.time && it.time <= now) cur = i; });
  const next = items.findIndex((it, i) => i > cur && it.time && it.time > now);
  return { items, cur, next };
}

/**
 * One day's plan. Tap an entry to change it; tap its circle to tick it as done.
 * `live` marks what is on now and what is next, for the real current day.
 */
export function timeline(date, live = false) {
  const { items, cur, next } = nowAndNext(date);
  if (!items.length) return h('p', { class: 'muted' }, 'Nothing planned for this day yet.');
  return h('ol', { class: 'timeline' }, items.map((it, i) => {
    const [name, tone] = planIcon(it);
    const done = isPlanDone(it);
    const box = h('input', { type: 'checkbox', class: 'visually-hidden', checked: done, 'aria-label': `Done: ${it.title}` });
    const li = h('li', { class: 'tl' + (done ? ' done' : '') + (live && i === cur ? ' now' : '') },
      h('span', { class: 'tl-time' }, it.time || ''),
      h('span', { class: 'tl-rail' }, iconChip(name, tone, 16)),
      h('button', { type: 'button', class: 'tl-body', title: 'Change this plan', onclick: () => planSheet(it) },
        h('span', { class: 'tl-title' }, it.title, live && i === cur && !done ? pill('Now', 'accent') : live && i === next ? pill('Next') : null),
        it.details ? h('span', { class: 'tl-details' }, it.details) : null,
        it.cost ? h('span', { class: 'tl-cost' }, `About £${it.cost} for two`) : null),
      h('button', { type: 'button', class: 'icon-btn small edit-btn tl-edit', 'aria-label': `Change: ${it.title}`, onclick: () => planSheet(it) }, icon('edit', 15)),
      h('label', { class: 'tl-tick' }, box, h('span', { class: 'tick', 'aria-hidden': 'true' }, icon('check', 15))));
    box.addEventListener('change', async () => {
      li.classList.toggle('done', box.checked);
      li.classList.add('just');
      await toggleCheck(M.planCheckId(it.id), box.checked);
      redrawSoon();
    });
    return li;
  }));
}

/* ---------- where you are sleeping ---------- */

export function stayCard(stay, leaving) {
  const s = stay || leaving;
  const label = stay && leaving && stay !== leaving ? `Check out of ${leaving.hotel}, then tonight` : stay ? 'Tonight' : 'Check out today';
  const where = `${s.hotel}, ${s.address}`;
  return card(
    h('div', { class: 'row gap' }, iconChip('bed', 'violet', 22),
      h('div', { class: 'grow' }, h('div', { class: 'eyebrow' }, label), h('div', { class: 'row-title' }, s.hotel), h('div', { class: 'row-sub' }, s.address)),
      h('button', { type: 'button', class: 'icon-btn small edit-btn', 'aria-label': `Change the stay at ${s.hotel}`, onclick: () => staySheet((S.trip?.stays || []).indexOf(s)) }, icon('edit', 15))),
    s.notes ? h('p', { class: 'muted small' }, s.notes) : null,
    h('div', { class: 'row gap' },
      h('a', { class: 'btn soft grow', href: 'https://maps.apple.com/?q=' + encodeURIComponent(where), target: '_blank', rel: 'noopener noreferrer' }, icon('pin', 18), 'Open in Maps'),
      h('button', { type: 'button', class: 'btn soft grow', onclick: async () => { try { await navigator.clipboard.writeText(where); toast('Address copied'); } catch { toast('Could not copy on this phone'); } } }, icon('copy', 18), 'Copy address')));
}
