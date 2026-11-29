// Edit a whole day at once. The day's plan is shown as plain text that can be typed over, dictated
// (the keyboard's microphone), pasted, or read from a photo; underneath, the day is drawn as it will
// look, so nothing is a surprise when it is saved. Reading the text is done in daytext.js.
import { h, icon, fmtDate, toast, pickFiles } from './util.js';
import { S, planFor, dayInfo, isPlanDone, saveDayPlan, rerender } from './store.js';
import { btn, iconChip, pill, planIcon, openSheet, askConfirm } from './ui.js';
import { dayToText, planDay, shownOrder, splitSentences, cleanScan } from './daytext.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const TIPS = [
  ['One line is one plan.', 'Numbers and bullets are fine: "1. Breakfast", "- Castle".'],
  ['Dictating?', 'Say "new line" between plans, or number them: "one dot breakfast, two dot castle". "Then" starts a new plan too.'],
  ['Times', 'Put the time first or after "at": "9:30 Breakfast", "Dinner at 7".'],
  ['Notes', 'Carry on with another sentence, add it after a dash, or start a line with "Note".'],
  ['Removing', 'Delete a line to remove that plan. Lines you leave alone keep their ticks.'],
];

/**
 * Opens the editor for one day. `addText` is put at the end of the day's text to start with
 * (for a list that was dictated somewhere else); `photo` is read straight away.
 */
export function dayEditSheet(date, { addText = '', photo = null } = {}) {
  const d = dayInfo(date);
  if (!d) { toast('That day is not part of the trip'); return; }
  const opened = planFor(date);
  const openedIds = new Set(opened.map((e) => e.id));
  // Plans that arrive from the other phone while this is open are left alone: they are not in the text.
  const current = () => planFor(date).filter((e) => openedIds.has(e.id));
  const startText = dayToText(opened);
  const undoStack = [];
  let timer = 0;
  let reading = false;

  const area = h('textarea', {
    class: 'input day-text', rows: '8', autocapitalize: 'sentences', autocomplete: 'off', spellcheck: 'true', enterkeyhint: 'enter',
    'aria-label': `The plan for ${fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}, one plan on each line`,
    placeholder: '1. Breakfast at the hotel\n2. 10:00 Edinburgh Castle\n3. Lunch on the Royal Mile\n4. Dinner at 7',
  }, [startText, addText.trim()].filter(Boolean).join('\n') + (startText && !addText.trim() ? '\n' : ''));   // an empty last line, so dictating at the end starts a new plan
  const status = h('div', { class: 'day-status', role: 'status', hidden: true });
  const preview = h('div', { class: 'day-preview', 'aria-live': 'polite' });
  const sum = h('div', { class: 'day-sum' });
  const undoChip = h('button', { type: 'button', class: 'chip', hidden: true, onclick: () => { if (undoStack.length) { area.value = undoStack.pop(); undoChip.hidden = !undoStack.length; say(''); changed(); } } }, icon('refresh', 15), 'Undo');

  const grow = () => { area.style.height = 'auto'; area.style.height = area.scrollHeight + 2 + 'px'; };
  const say = (text, tone = '') => { status.hidden = !text; status.className = 'day-status ' + tone; status.dataset.kind = ''; status.replaceChildren(text || ''); };
  const splitNow = () => { const next = splitSentences(area.value); if (next === area.value) say('Every line is already one sentence.'); else { say(''); setText(next); } };
  /** Changes the text from a button, remembering what it was so Undo can put it back. */
  const setText = (text) => { undoStack.push(area.value); undoChip.hidden = false; area.value = text; changed(); };
  const read = () => planDay(current(), area.value, { city: d.city });

  function draw() {
    const plan = read();
    const c = plan.counts;
    const tag = (status) => (status === 'new' ? pill('New', 'good') : status === 'changed' ? pill('Changed', 'warn') : null);
    const rows = shownOrder(plan.rows).map((r) => {
      const [name, tone] = planIcon(r);
      return h('li', { class: 'dp-row ' + r.status + (r.id && isPlanDone(r) ? ' done' : '') },
        h('span', { class: 'dp-time' }, r.time || ''),
        iconChip(name, tone, 15),
        h('span', { class: 'dp-main' }, h('span', { class: 'dp-title' }, r.title), r.details ? h('span', { class: 'dp-note' }, r.details) : null),
        tag(r.status));
    });
    const gone = plan.removed.map((e) => h('li', { class: 'dp-row gone' },
      h('span', { class: 'dp-time' }, e.time || ''),
      h('span', { class: 'dp-main' }, h('span', { class: 'dp-title' }, e.title)),
      h('button', { type: 'button', class: 'link', 'aria-label': `Keep ${e.title}`, onclick: () => { setText([area.value.replace(/\s+$/, ''), dayToText([e])].filter(Boolean).join('\n')); } }, 'Keep')));
    preview.replaceChildren(...[
      h('div', { class: 'day-preview-head' }, h('span', { class: 'field-label' }, 'How the day will look'), h('span', { class: 'count' }, c.total ? plural(c.total, 'plan') : '')),
      rows.length ? h('ol', { class: 'dp' }, rows) : h('p', { class: 'muted small' }, opened.length ? 'Nothing is left in this day.' : 'Write the first plan above. Each line becomes a plan here.'),
      gone.length ? h('div', { class: 'dp-gone' }, h('span', { class: 'field-label' }, gone.length === 1 ? 'Will be removed' : `Will be removed (${gone.length})`), h('ul', { class: 'dp' }, gone)) : null,
    ].filter(Boolean));
    // Plans that were there before and are still there: have they changed places?
    const stay = new Set(plan.rows.map((r) => r.id).filter(Boolean));
    const moved = shownOrder(plan.rows).map((r) => r.id).filter(Boolean).join() !== current().map((e) => e.id).filter((id) => stay.has(id)).join();
    const bits = [c.new ? `${c.new} new` : '', c.changed ? `${c.changed} changed` : '', c.removed ? `${c.removed} removed` : '', moved ? 'order changed' : ''].filter(Boolean);
    sum.textContent = bits.length ? bits.join(' · ').replace(/^o/, 'O') : 'No changes yet';
    sum.classList.toggle('on', bits.length > 0);
    // Several sentences on one line: the first is the plan and the rest its note. Offer the other reading.
    const joined = plan.rows.some((r) => r.joined);
    if (joined && !reading && (status.hidden || status.dataset.kind === 'split')) {
      status.hidden = false;
      status.className = 'day-status';
      status.dataset.kind = 'split';
      status.replaceChildren(h('span', null, 'Extra sentences on a line became its note. ', h('button', { type: 'button', class: 'link inline', onclick: splitNow }, 'Make each sentence a plan')));
    } else if (!joined && status.dataset.kind === 'split') say('');
    return plan;
  }
  function changed() { grow(); clearTimeout(timer); draw(); }
  area.addEventListener('input', () => { grow(); clearTimeout(timer); timer = setTimeout(draw, 160); });

  // While the keyboard is up, the box is kept short enough to sit above it, so what is being dictated stays in view.
  const vv = window.visualViewport;
  function fit() {
    if (!vv) return;
    const keyboardUp = window.innerHeight - vv.height > 120;
    if (!keyboardUp || document.activeElement !== area) { area.style.maxHeight = ''; return; }
    const room = vv.offsetTop + vv.height - area.getBoundingClientRect().top - 10;
    area.style.maxHeight = Math.max(130, Math.round(room)) + 'px';
  }

  async function readPhoto(file) {
    if (reading) return;
    if (!file) [file] = await pickFiles({ multiple: false, accept: 'image/*' });
    if (!file) return;
    reading = true;
    const fill = h('span');
    say('');
    status.hidden = false;
    status.className = 'day-status';
    status.replaceChildren(h('span', null, 'Reading the photo. This can take a little while the first time.'), h('div', { class: 'meter' }, fill));
    try {
      const { readPage } = await import('./ocr.js');
      const got = await readPage(file, (v) => { fill.style.width = Math.round(v * 100) + '%'; });
      const text = cleanScan(got.text);
      if (!text) { say('No words could be read from that photo. Printed or typed text works best; handwriting usually does not.', 'warn'); return; }
      const lines = text.split('\n').length;
      const had = area.value.trim();
      setText([area.value.replace(/\s+$/, ''), text].filter(Boolean).join('\n'));
      say(`${plural(lines, 'line')} read from the photo${had ? ' and added at the end' : ''}. Check ${lines === 1 ? 'it' : 'them'}, tidy up, then save.`, 'good');
      // The photo may be the whole new day: one tap drops what was there before.
      if (had) status.append(h('button', { type: 'button', class: 'link inline', onclick: () => { setText(text); say('Only the lines from the photo are left. Tap Undo to bring the rest back.'); } }, 'Use only the photo’s lines'));
      area.scrollTop = area.scrollHeight;
    } catch (err) {
      say(err?.message || 'That photo could not be read.', 'warn');
    } finally {
      reading = false;
    }
  }

  async function save() {
    clearTimeout(timer);
    const plan = draw();
    const c = plan.counts;
    if (c.removed) {
      const names = plan.removed.slice(0, 4).map((e) => e.title).join(', ') + (c.removed > 4 ? ` and ${c.removed - 4} more` : '');
      const ok = await askConfirm(`Remove ${plural(c.removed, 'plan')}?`, `${names}. ${c.removed === 1 ? 'It is' : 'They are'} no longer in the text, so ${c.removed === 1 ? 'it' : 'they'} will be removed on both phones.`, 'Remove', true);
      if (!ok) return;
    }
    const undo = await saveDayPlan(date, plan);
    S.viewDate = date;
    s.close();
    rerender();
    if (!undo) { toast('Nothing changed'); return; }
    const bits = [c.new ? `${c.new} added` : '', c.changed ? `${c.changed} changed` : '', c.removed ? `${c.removed} removed` : ''].filter(Boolean);
    toast(bits.length ? `Day saved: ${bits.join(', ')}` : 'Day saved', { label: 'Undo', run: async () => { await undo(); rerender(); toast('Day put back as it was'); } });
  }

  const tips = h('div', { class: 'day-tips', hidden: true }, TIPS.map(([lead, text]) => h('p', null, h('strong', null, lead), ' ' + text)));
  const tipsBtn = h('button', { type: 'button', class: 'link', 'aria-expanded': 'false', onclick: () => { tips.hidden = !tips.hidden; tipsBtn.setAttribute('aria-expanded', String(!tips.hidden)); tipsBtn.textContent = tips.hidden ? 'Tips' : 'Hide tips'; } }, 'Tips');
  const tools = h('div', { class: 'chips scroll day-tools' },
    h('button', { type: 'button', class: 'chip', onclick: () => readPhoto() }, icon('camera', 15), 'Read a photo'),
    h('button', { type: 'button', class: 'chip', title: 'Puts every sentence on its own line, so each becomes a plan', onclick: splitNow }, icon('lists', 15), 'One plan per sentence'),
    h('button', { type: 'button', class: 'chip', onclick: () => { if (area.value.trim()) { setText(''); say('The box is empty. Write the day again, or tap Undo.'); area.focus(); } } }, icon('trash', 15), 'Clear'),
    undoChip);

  const s = openSheet('Edit the whole day', [
    h('div', { class: 'cmd-hint day-hint' }, icon('mic', 15), h('span', { class: 'grow' }, 'Type, paste or tap the microphone on the keyboard and say it. One line is one plan. '), tipsBtn),
    tips, tools, area, status, preview,
  ], {
    subtitle: `${fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' })} · Day ${d.day}${d.city ? ' · ' + d.city : ''}`,
    footer: [h('div', { class: 'day-foot' }, sum, btn('Save the day', save, 'primary', 'check'))],
    canClose: async () => area.value.replace(/\s+$/, '') === startText || askConfirm('Leave without saving?', 'What you wrote for this day will be lost.', 'Leave', true),
    onClose: () => { clearTimeout(timer); vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit); },
  });
  s.sheet.classList.add('tall');
  vv?.addEventListener('resize', fit);
  vv?.addEventListener('scroll', fit);
  area.addEventListener('focus', () => setTimeout(fit, 350));
  area.addEventListener('blur', () => { area.style.maxHeight = ''; });
  draw();
  requestAnimationFrame(grow);
  if (photo) readPhoto(photo);
  else if (addText || !startText) setTimeout(() => { area.focus(); area.setSelectionRange(area.value.length, area.value.length); }, 300);
}
