// Shared interface pieces: cards, buttons, sliding sheets, progress rings, the day strip.
import { h, icon, fmtDate, reducedMotion } from './util.js';

export const card = (...kids) => h('section', { class: 'card' }, kids);
export const btn = (label, onclick, cls = '', iconName = '') =>
  h('button', { type: 'button', class: 'btn ' + cls, onclick }, iconName ? icon(iconName, 19) : null, label);
export const field = (label, control, hint) =>
  h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);
/** A group of controls with a caption, for controls that are not a single input. */
export const group = (label, control, hint) =>
  h('div', { class: 'field', role: 'group', 'aria-label': label }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);

/** The big title at the top of a screen. */
export const pageHead = (eyebrow, title, sub) => h('header', { class: 'page-head' },
  eyebrow ? h('div', { class: 'eyebrow' }, eyebrow) : null, h('h1', null, title), sub ? h('p', { class: 'page-sub' }, sub) : null);

export const cardHead = (title, trailing) => h('div', { class: 'card-head' }, h('h2', null, title), trailing || null);
export const count = (text) => h('span', { class: 'count' }, text);

const TONES = ['blue', 'pink'];
/** A round badge with the person's initial. Each traveller keeps one colour everywhere. */
export const avatar = (name, index = 0, size = '') =>
  h('span', { class: `avatar ${TONES[index] || 'blue'} ${size}`, 'aria-hidden': 'true' }, (name || '?').trim().charAt(0).toUpperCase());

export const iconChip = (name, tone = 'blue', size = 20) => h('span', { class: 'ichip ' + tone, 'aria-hidden': 'true' }, icon(name, size));
export const pill = (text, tone = '') => h('span', { class: 'pill ' + tone }, text);

/** Icon and colour for a plan entry, from its kind and, for travel, its words. */
export function planIcon(it) {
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

const lastIndex = new Map();
/**
 * A row of choices with a thumb that slides to the chosen one.
 * `key` lets the thumb glide from its old place when the screen is redrawn.
 */
export function segmented(options, value, onPick, key = '') {
  const opts = options.map((o) => (Array.isArray(o) ? o : [o, o]));
  const thumb = h('span', { class: 'seg-thumb', 'aria-hidden': 'true' });
  const wrap = h('div', { class: 'seg', role: 'group', style: { '--n': String(opts.length) } }, thumb);
  const place = (i) => {
    wrap.style.setProperty('--i', String(Math.max(0, i)));
    thumb.style.opacity = i < 0 ? '0' : '1';
  };
  const set = (v) => {
    const i = opts.findIndex(([val]) => String(val) === String(v));
    for (const b of wrap.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === String(v)));
    place(i);
    if (key) lastIndex.set(key, i);
  };
  for (const [v, label] of opts) wrap.append(h('button', { type: 'button', 'data-v': v, onclick: () => { set(v); onPick(v); } }, label));
  const now = opts.findIndex(([val]) => String(val) === String(value));
  const before = key && lastIndex.has(key) ? lastIndex.get(key) : now;
  if (before !== now && before >= 0 && now >= 0 && !reducedMotion()) {
    place(before);
    for (const b of wrap.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === String(value)));
    requestAnimationFrame(() => requestAnimationFrame(() => set(value)));
  } else set(value);
  wrap.set = set;
  return wrap;
}

/** A small number with minus and plus. */
export function stepper(value, onChange, { min = 1, max = 99, label = 'How many' } = {}) {
  let n = Math.min(max, Math.max(min, Number(value) || min));
  const out = h('output', { class: 'step-num', 'aria-live': 'polite' }, String(n));
  const less = h('button', { type: 'button', 'aria-label': `${label}: one less`, onclick: () => set(n - 1) }, icon('minus', 18));
  const more = h('button', { type: 'button', 'aria-label': `${label}: one more`, onclick: () => set(n + 1) }, icon('plus', 18));
  const set = (v, tell = true) => { n = Math.min(max, Math.max(min, v)); out.textContent = String(n); less.disabled = n <= min; more.disabled = n >= max; if (tell) onChange(n); };
  set(n, false);
  return h('div', { class: 'stepper' }, less, out, more);
}

/** Chips: a row of rounded choices, one chosen. `set(value)` changes the choice from outside. */
export function chipRow(options, value, onPick, label = '') {
  const wrap = h('div', { class: 'chips', role: 'group', 'aria-label': label || 'Filter' });
  // In a swipeable row, bring the chosen chip into view.
  const reveal = () => {
    const on = wrap.querySelector('.chip.on');
    if (on && wrap.scrollWidth > wrap.clientWidth) wrap.scrollLeft = on.offsetLeft - (wrap.clientWidth - on.offsetWidth) / 2;
  };
  const set = (v) => {
    for (const b of wrap.querySelectorAll('.chip[data-v]')) {
      const on = b.dataset.v === String(v);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    reveal();
  };
  for (const o of options) {
    const [v, text, lead] = Array.isArray(o) ? o : [o, o];
    wrap.append(h('button', { type: 'button', class: 'chip', 'data-v': v, onclick: () => { set(v); onPick(v); } }, lead || null, text));
  }
  set(value);
  wrap.set = set;
  wrap.reveal = reveal;
  return wrap;
}

/** A circular progress meter with the count in the middle. */
export function ring(done, total, { size = 64, stroke = 7, tone = '', label = '' } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const frac = total ? Math.min(1, done / total) : 0;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  const mk = (cls, offset) => {
    const el = document.createElementNS(NS, 'circle');
    el.setAttribute('cx', size / 2); el.setAttribute('cy', size / 2); el.setAttribute('r', r);
    el.setAttribute('fill', 'none'); el.setAttribute('stroke-width', stroke); el.setAttribute('class', cls);
    if (offset != null) {
      el.setAttribute('stroke-dasharray', c.toFixed(2));
      el.setAttribute('stroke-dashoffset', (c * (1 - offset)).toFixed(2));
      el.style.setProperty('--c', c.toFixed(2));
      el.setAttribute('stroke-linecap', 'round');
      el.setAttribute('transform', `rotate(-90 ${size / 2} ${size / 2})`);
    }
    return el;
  };
  svg.append(mk('ring-track'), mk('ring-fill', frac));
  return h('div', { class: 'ring ' + tone, role: 'img', 'aria-label': `${label ? label + ': ' : ''}${done} of ${total} done`, style: { width: size + 'px', height: size + 'px' } },
    svg, h('span', { class: 'ring-text' }, total && done === total ? icon('check', Math.round(size * 0.36)) : `${Math.round(frac * 100)}%`));
}

export function bar(frac, tone = '') {
  return h('div', { class: 'meter ' + tone }, h('span', { style: { width: Math.round(Math.min(1, Math.max(0, frac)) * 100) + '%' } }));
}

/** A tappable row with an icon, a title, a line of explanation and a chevron. */
export function actionRow(iconName, tone, title, sub, run, danger = false) {
  return h('li', null, h('button', { type: 'button', class: 'rowitem' + (danger ? ' danger' : ''), onclick: run },
    iconChip(iconName, tone, 18), h('div', { class: 'grow' }, h('div', { class: 'row-title' }, title), sub ? h('div', { class: 'row-sub' }, sub) : null), h('span', { class: 'chev' }, icon('right', 18))));
}

/** A row with an on/off switch. */
export function toggleRow(title, sub, value, onChange) {
  const sw = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(!!value), 'aria-label': title,
    onclick: () => { const on = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', String(on)); onChange(on); } }, h('span', { 'aria-hidden': 'true' }));
  return h('div', { class: 'toggle-row' }, h('div', { class: 'grow' }, h('div', { class: 'row-title' }, title), sub ? h('div', { class: 'row-sub' }, sub) : null), sw);
}

export const empty = (iconName, title, text, action) => h('div', { class: 'empty' },
  h('span', { class: 'empty-icon' }, icon(iconName, 30)), h('h2', null, title), text ? h('p', null, text) : null, action || null);

/** The row of dates across the top of the Plan and the daily checklist. */
export function dayStrip(days, selected, onPick, today = '') {
  const wrap = h('div', { class: 'daystrip', role: 'tablist', 'aria-label': 'Days of the trip' });
  const buttons = new Map();
  for (const d of days) {
    const b = h('button', { type: 'button', role: 'tab', class: 'daychip' + (d.date === today ? ' is-today' : ''), 'data-date': d.date, onclick: () => onPick(d.date) },
      h('span', { class: 'daychip-top' }, fmtDate(d.date, { weekday: 'short' })),
      h('span', { class: 'daychip-num' }, fmtDate(d.date, { day: 'numeric' })),
      h('span', { class: 'daychip-dot', 'aria-hidden': 'true' }));
    buttons.set(d.date, b);
    wrap.append(b);
  }
  wrap.select = (date, smooth = true) => {
    for (const [d, b] of buttons) { b.classList.toggle('on', d === date); b.setAttribute('aria-selected', String(d === date)); }
    const b = buttons.get(date);
    if (b) wrap.scrollTo({ left: b.offsetLeft - (wrap.clientWidth - b.offsetWidth) / 2, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
  };
  wrap.select(selected, false);
  return wrap;
}

/* ---------- sheets ---------- */

function dragToDismiss(sheet, handles, close) {
  let startY = 0, dy = 0, active = false, t0 = 0;
  const down = (e) => {
    if (e.target.closest('button, input, select, textarea, a')) return;
    active = true; startY = e.clientY; dy = 0; t0 = e.timeStamp;
    sheet.style.transition = 'none';
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (!active) return;
    dy = Math.max(0, e.clientY - startY);
    sheet.style.transform = `translateY(${dy}px)`;
  };
  const up = (e) => {
    if (!active) return;
    active = false;
    sheet.style.transition = '';
    const speed = dy / Math.max(1, e.timeStamp - t0);
    if (dy > 120 || (dy > 36 && speed > 0.6)) { sheet.style.setProperty('--from', dy + 'px'); sheet.style.transform = ''; close(); }
    else sheet.style.transform = '';
  };
  for (const el of handles) {
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.style.touchAction = 'none';
  }
}

/**
 * Slides a panel up from the bottom. Close it with the X, a tap outside, Escape, or by dragging it down.
 * `footer` stays pinned under the scrolling body, so the main button is always in reach.
 * `canClose` (optional) is asked before the user closes it; resolve false to keep it open.
 */
export function openSheet(title, body, { onClose, footer, subtitle, canClose } = {}) {
  const root = document.getElementById('sheet-root');
  let closed = false;
  let asking = false;
  const onKey = (e) => { if (e.key === 'Escape' && root.lastElementChild === back) leave(); };
  /** The X, a tap outside, Escape or a drag: `canClose` may ask first (unsaved work). `close()` itself never asks. */
  async function leave() {
    if (closed || asking) return;
    if (canClose) {
      asking = true;
      let ok = false;
      try { ok = await canClose(); } finally { asking = false; }
      if (!ok) return;
    }
    close();
  }
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    back.classList.add('closing');
    const done = () => { back.remove(); onClose?.(); };
    if (reducedMotion()) done(); else setTimeout(done, 230);
  }
  const grab = h('div', { class: 'sheet-grab', 'aria-hidden': 'true' }, h('span'));
  const head = h('header', { class: 'sheet-head' },
    h('div', { class: 'grow' }, h('h2', null, title), subtitle ? h('p', { class: 'muted small' }, subtitle) : null),
    h('button', { type: 'button', class: 'icon-btn soft', 'aria-label': 'Close', onclick: leave }, icon('close', 20)));
  const bodyEl = h('div', { class: 'sheet-body' }, body);
  const foot = h('footer', { class: 'sheet-foot' }, footer || null);
  foot.hidden = !footer;
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, grab, head, bodyEl, foot);
  const back = h('div', { class: 'backdrop', onclick: (e) => { if (e.target === back) leave(); } }, sheet);
  dragToDismiss(sheet, [grab, head], leave);
  document.addEventListener('keydown', onKey);
  root.append(back);
  return { close, sheet, body: bodyEl, foot };
}

/**
 * While the keyboard is up, keeps a tall text box short enough to sit above it, so what is being
 * dictated stays in view. Returns a function that stops doing so.
 */
export function fitToKeyboard(area) {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const fit = () => {
    const keyboardUp = window.innerHeight - vv.height > 120;
    if (!keyboardUp || document.activeElement !== area) { area.style.maxHeight = ''; return; }
    const room = vv.offsetTop + vv.height - area.getBoundingClientRect().top - 10;
    area.style.maxHeight = Math.max(130, Math.round(room)) + 'px';
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
  area.addEventListener('focus', () => setTimeout(fit, 350));
  area.addEventListener('blur', () => { area.style.maxHeight = ''; });
  return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
}

export function askConfirm(title, message, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    let answered = false;
    const s = openSheet(title, [h('p', null, message)], {
      onClose: () => resolve(answered),
      footer: [btn('Cancel', () => s.close(), 'soft grow'), btn(okLabel, () => { answered = true; s.close(); }, (danger ? 'danger' : 'primary') + ' grow')],
    });
  });
}

export function askText(title, message, type = 'text') {
  return new Promise((resolve) => {
    let value = null;
    const input = h('input', { type, class: 'input', autocomplete: 'off' });
    const s = openSheet(title, [h('p', null, message), input], {
      onClose: () => resolve(value),
      footer: [btn('Cancel', () => s.close(), 'soft grow'), btn('OK', () => { value = input.value; s.close(); }, 'primary grow')],
    });
    input.focus();
  });
}
