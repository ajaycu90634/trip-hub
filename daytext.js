// A whole day's plan as plain text, and back again. The text can be typed, dictated, pasted or read
// from a photo: every line, number ("1." "two dot") or "then" starts a new plan, a time at the start
// or after "at" becomes its time, and further sentences or indented lines become its note.
// No browser APIs here, so it can be tested with `node --test`.
import { matchScore } from './commands.js';
import { mergePlan, uid } from './model.js';

const pad = (n) => String(n).padStart(2, '0');
const INDENT = '    ';
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/* ---------- a day as text ---------- */

const headOf = (e) => `${e.time ? e.time + ' ' : ''}${String(e.title || '').trim()}`;
const noteLines = (e) => String(e.details || '').split('\n').map((l) => l.trim()).filter(Boolean);
const entryKey = (e) => [headOf(e), ...noteLines(e)].join('\n');

/** One day's plan as text: a line for each plan, its note indented underneath. */
export function dayToText(entries = []) {
  return entries.map((e) => [headOf(e), ...noteLines(e).map((n) => INDENT + n)].join('\n')).join('\n');
}

/* ---------- lines, bullets and numbering ---------- */

const BULLET = /^(?:[-–—*•·▪■□●○◦‣⁃»>+~]+|\[[ xX✓]?\]|[☐☑✓✔])\s*/;
const NOTE = /^(?:(?:notes?|nb|n\.b\.|tip|reminder)\s*[:\-–—]\s*|note\s+(?=[a-z(]))/i;
const WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const W = WORDS.join('|');
const numOf = (s) => { const i = WORDS.indexOf(String(s).toLowerCase()); return i >= 0 ? i + 1 : Number(s); };
// "number one", "one dot", "One." and "1." or "1)". Each is only a marker if it comes in order (see explode).
const MARK = new RegExp(
  `(?:(?:number|point|step|item)\\s+(\\d{1,2}|${W})\\b\\s*[.):,–-]?`
  + `|(\\d{1,2}|${W})\\s+(?:dot|period|full stop)\\b[.,]?`
  + `|(${W})[.):]`
  + `|(\\d{1,2})[.)]`
  + `)(?:\\s+(?=\\S)|(?=[A-Za-z]))`, 'gi');
// A number after one of these is part of the sentence ("at 2.", "Terminal 5."), not the start of a point.
const NOT_BEFORE = new Set(['at', 'by', 'around', 'about', 'until', 'till', 'before', 'after', 'from', 'to', 'for', 'terminal', 'platform', 'gate', 'day', 'room', 'bus', 'line', 'floor', 'level', 'zone', 'table', 'seat', 'coach', 'no', 'over', 'under']);

/** Splits the text into blocks: a plan line, with any note lines that follow it. */
function toBlocks(text) {
  let lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, INDENT).replace(/[   ]/g, ' ').split('\n');
  const filled = lines.filter((l) => l.trim());
  if (!filled.length) return [];
  const common = Math.min(...filled.map((l) => l.match(/^ */)[0].length));
  lines = lines.map((l) => l.slice(common));
  const blocks = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const last = blocks[blocks.length - 1];
    if (last && (/^ {2,}\S/.test(raw) || NOTE.test(line))) {
      last.rawNotes.push(line);
      last.notes.push(capital(line.replace(BULLET, '').replace(NOTE, '').trim()));
      continue;
    }
    blocks.push({ head: line, rawNotes: [], notes: [] });
  }
  return blocks;
}

/** Cuts one line into its points wherever a number marker comes in order. `state.expect` is the next number. */
function explode(head, state) {
  const cuts = [];
  const found = [...head.matchAll(MARK)];
  const hasTwo = found.some((m) => numOf(m[1] || m[2] || m[3] || m[4]) === 2);
  for (const m of found) {
    const at = m.index;
    if (at > 0 && !/\s/.test(head[at - 1])) continue;
    const n = numOf(m[1] || m[2] || m[3] || m[4]);
    const before = head.slice(0, at);
    const atStart = !before.replace(BULLET, '').trim();
    const sure = !m[3];                                   // "One." alone could be a word; the other forms are clearly markers
    const prevWord = (before.match(/([A-Za-z']+)[\s]*$/) || [])[1]?.toLowerCase();
    let ok;
    if (atStart) ok = sure || n === 1 || n === state.expect;
    else if (n === 1) ok = /[.!?;:]\s*$/.test(before) || (hasTwo && !NOT_BEFORE.has(prevWord));  // "Plan for the day: 1. Breakfast 2. ..."
    else ok = n === state.expect && state.expect > 1 && !NOT_BEFORE.has(prevWord);
    if (!ok) continue;
    cuts.push({ at, end: at + m[0].length });
    state.expect = n + 1;
  }
  if (!cuts.length) return [head];
  const parts = [];
  const lead = head.slice(0, cuts[0].at).replace(BULLET, '').trim();
  if (lead && !/:$/.test(lead)) parts.push(lead);          // "Tomorrow's plan:" is a heading, not a plan
  cuts.forEach((c, i) => parts.push(head.slice(c.end, i + 1 < cuts.length ? cuts[i + 1].at : head.length).trim()));
  return parts.filter(Boolean);
}

const SEQ = '(?:then|after that|afterwards|finally|lastly|next(?!\\s+to\\b))';
const SEQ_SPLIT = new RegExp(`(?:[.,;!?]\\s*(?:and\\s+)?|\\s+and\\s+)${SEQ}\\b[,:]?\\s+`, 'i');
const SEQ_LEAD = new RegExp(`^(?:and\\s+)?(?:then|after that|afterwards|finally|lastly|next[,:])[,:]?\\s+`, 'i');

/** "Breakfast, then the castle, and then lunch" is three plans. */
function thenSplit(s) {
  let parts = s.split(new RegExp(SEQ_SPLIT.source, 'gi'));
  // Run-on dictation with no punctuation at all: "breakfast then castle then lunch".
  if (parts.length === 1 && !/[.,;!?]/.test(s.replace(/\d[.:]\d/g, ''))) parts = s.split(/\s+then\s+/i);
  const many = parts.length > 1;
  return parts.map((p) => {
    let out = p.trim().replace(SEQ_LEAD, '');
    out = out.replace(many ? /^first(?:ly)?[,:]?\s+/i : /^first(?:ly)?[,:]\s+/i, '');
    return out.trim();
  }).filter(Boolean);
}

const ABBREV = /(?:\b(?:st|mt|dr|mr|mrs|ms|no|nos|approx|est|incl|hr|hrs|ave|rd|vs|etc|e\.g|i\.e|a\.m|p\.m)|\b[A-Z])\.$/i;

/** Splits text into sentences, leaving "St. Paul's" and "9 a.m." alone. */
function sentences(s) {
  const out = [];
  const re = /[.!?]+\s+(?=[A-Z0-9"'“(£])/g;
  let from = 0, m;
  while ((m = re.exec(s))) {
    if (ABBREV.test(s.slice(from, m.index + 1))) continue;
    out.push(s.slice(from, m.index + m[0].trimEnd().length).trim());   // each sentence keeps its full stop
    from = m.index + m[0].length;
  }
  out.push(s.slice(from).trim());
  return out.filter(Boolean);
}

/* ---------- times ---------- */

const AP = '(a\\.?m\\.?|p\\.?m\\.?)';
const END = '(?![A-Za-z\\d])';
const RANGE = `(?:\\s*(?:-|–|—|to|till|until)\\s*\\d{1,2}(?:[:.]\\d{2})?\\s*${AP}?${END})?`;
const PART = '(?:\\s+in the (morning|afternoon|evening)|\\s+at (night)|\\s+(tonight))?';
// After a bare number these mean it is an amount, not a time: "at 5 pounds", "by 2 nights".
const UNIT = /^\s*(?:(?:pounds?|quid|rupees?|people|persons?|pax|nights?|days?|hours?|hrs?|minutes?|mins?|miles?|km|stars?|x)\b|%)/i;
const HOURS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const HW = Object.keys(HOURS).join('|');
const MINUTES = { fifteen: '15', thirty: '30', 'forty five': '45' };

// A time at the very start: "9:30", "9.30am", "2 pm:", "09:00 - 10:30", "at 9".
const LEAD = new RegExp(`^(at\\s+|around\\s+|about\\s+|by\\s+|from\\s+|@\\s*)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AP}?${END}${RANGE}(\\s*o'?clock)?${PART}\\s*(?:[:,;\\-–—]\\s*|\\s+|$)`, 'i');
// A time after a cue word, anywhere: "dinner at 7", "check out by 11 am".
const CUED = new RegExp(`(^|\\s)(?:at|around|about|by|from|@)\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AP}?${END}${RANGE}(\\s*o'?clock)?${PART}`, 'i');
// A time that is clearly one without a cue word: "19:30", "7pm", "7.30 pm".
const CLEAR = new RegExp(`(^|[\\s(])(\\d{1,2})(?:(:)(\\d{2})\\s*${AP}?|(?:\\.(\\d{2}))?\\s*${AP})${END}${RANGE}${PART}`, 'i');
const NAMED = /(^|\s)(?:at|around|by|until)\s+(noon|midday|midnight)\b/i;

/** "half past nine" -> "9:30", "at seven" -> "at 7", so times that were spoken read as numbers. */
function wordTimes(s) {
  const hr = (w) => HOURS[String(w).toLowerCase()] ?? Number(w);
  return s
    .replace(new RegExp(`\\bhalf past (${HW}|\\d{1,2})\\b`, 'gi'), (_, h) => `${hr(h)}:30`)
    .replace(new RegExp(`\\b(?:a )?quarter past (${HW}|\\d{1,2})\\b`, 'gi'), (_, h) => `${hr(h)}:15`)
    .replace(new RegExp(`\\b(?:a )?quarter to (${HW}|\\d{1,2})\\b`, 'gi'), (_, h) => `${hr(h) === 1 ? 12 : hr(h) - 1}:45`)
    .replace(new RegExp(`\\b(${HW}) (thirty|fifteen|forty[ -]five)\\b`, 'gi'), (_, h, m) => `${hr(h)}:${MINUTES[m.toLowerCase().replace('-', ' ')]}`)
    .replace(new RegExp(`\\b(${HW})(?= ?(?:a\\.?m\\.?|p\\.?m\\.?|o'?clock)${END})`, 'gi'), (_, h) => String(hr(h)))
    .replace(new RegExp(`\\b(at|around|by|about) (${HW})\\b(?! (?:of|or|and|more|people|nights?|days?|hours?|minutes?|pounds?)\\b)`, 'gi'), (_, p, h) => `${p} ${hr(h)}`);
}

/** Hour, minute and am/pm as HH:MM. `loose` means it could be morning or evening ("at 7", "7:30"). */
function clock(hRaw, mRaw, ap, part) {
  let hr = Number(hRaw);
  const min = mRaw ? Number(mRaw) : 0;
  if (!(hr >= 0 && hr <= 24) || min > 59 || (hr === 24 && min)) return null;
  if (hr === 24) hr = 0;
  let half = String(ap || '').replace(/\./g, '').toLowerCase();
  if (!half && part) half = /morning/i.test(part) ? 'am' : 'pm';
  if (hr > 12 || hr === 0) half = '';
  let loose = false;
  if (half === 'pm') { if (hr < 12) hr += 12; }
  else if (half === 'am') { if (hr === 12) hr = 0; }
  else if (hr >= 1 && hr <= 11 && !/^0\d$/.test(String(hRaw)) && !(mRaw && hr >= 10)) loose = true;
  return { time: `${pad(hr)}:${pad(min)}`, loose };
}

/** A time at the start of a line. Returns { time, loose, rest } or null. */
function leadTime(s) {
  // "noon lunch", "12 noon: lunch", and the 24-hour style "0930 Breakfast" (but not a year such as 2027).
  let m = s.match(/^(?:12\s+)?(noon|midday|midnight)\b\s*[:,;\-–—]?\s*/i);
  if (m) return { time: m[1].toLowerCase() === 'midnight' ? '00:00' : '12:00', loose: false, rest: s.slice(m[0].length) };
  m = s.match(/^([01]\d|2[0-3])([0-5]\d)(\s*(?:hrs?|h)\b)?\s*(?:[:,;\-–—]\s*|\s+|$)/i);
  if (m && (m[3] || !/^(?:19|20)/.test(m[1]))) return { time: `${m[1]}:${m[2]}`, loose: false, rest: s.slice(m[0].length) };
  m = s.match(LEAD);
  if (!m) return null;
  const [all, cue, h, min, ap, apEnd, oclock, p1, p2, p3] = m;
  if (!min && !ap && !apEnd && !oclock && !cue && !(p1 || p2 || p3)) return null;   // "2 museums" is not a time
  if (cue && !min && !ap && !apEnd && !oclock && UNIT.test(s.slice(all.length))) return null;
  const c = clock(h, min, ap || apEnd, p1 || p2 || p3);
  return c ? { ...c, rest: s.slice(all.length) } : null;
}

/** A time anywhere in a title. Returns { time, loose, rest } with the time words taken out, or null. */
function anyTime(s) {
  const cut = (m, lead) => (s.slice(0, m.index + lead.length) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
  let m = s.match(NAMED);
  if (m) return { time: m[2].toLowerCase() === 'midnight' ? '00:00' : '12:00', loose: false, rest: cut(m, m[1]) };
  if ((m = s.match(CUED))) {
    const [all, lead, h, min, ap, apEnd, oclock, p1, p2, p3] = m;
    const bare = !min && !ap && !apEnd && !oclock && !(p1 || p2 || p3);
    const after = s.slice(m.index + all.length);
    // "at 7" is a time; "at 10 Downing Street" and "at 5 pounds" are not.
    const fine = !bare || (/^\s*(?:$|[,.;:)!?]|[a-z(])/.test(after) && !UNIT.test(after));
    const c = fine ? clock(h, min, ap || apEnd, p1 || p2 || p3) : null;
    if (c) return { ...c, rest: cut(m, lead) };
  }
  if ((m = s.match(CLEAR))) {
    const [, lead, h, colon, minColon, apColon, minDot, apDot, apEnd, p1, p2, p3] = m;
    if (!/[£$₹]\s*$/.test(s.slice(0, m.index + lead.length))) {
      const c = clock(h, colon ? minColon : minDot, apColon || apDot || apEnd, p1 || p2 || p3);
      if (c) return { ...c, rest: cut(m, lead) };
    }
  }
  return null;
}

/* ---------- from text to plans ---------- */

function cleanTitle(s) {
  let out = String(s || '').replace(/\s+/g, ' ').replace(/^[\s:;,.\-–—]+/, '').replace(/[\s:;,\-–—]+$/, '');
  out = out.replace(/\s+(?:at|on|by|around|from|until|till)$/i, '').replace(/^(?:and|then)\s+/i, '').replace(/\.$/, '').trim();
  return out ? out[0].toUpperCase() + out.slice(1) : '';
}

/** A line that only names the day ("Day 3 - Inverness", "Thursday 25 Feb") is a heading, not a plan. */
function dayHeading(head, ctx) {
  const WD = '(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?';
  const MO = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';
  const m = head.match(new RegExp(`^(?:day\\s*\\d{1,2}|${WD},?(?:\\s+\\d{1,2}(?:st|nd|rd|th)?(?:\\s+${MO})?(?:\\s+\\d{4})?)?|\\d{1,2}(?:st|nd|rd|th)?\\s+${MO}(?:\\s+\\d{4})?)\\s*(?:$|[:\\-–—,.|]+\\s*(.*)$)`, 'i'));
  if (!m) return null;
  const rest = (m[1] || '').trim();
  if (!rest || rest.toLowerCase() === String(ctx.city || '').toLowerCase()) return '';
  return rest;
}

/** One point of text as a draft plan: { time, loose, title, details }. */
function toDraft(part) {
  let s = wordTimes(part.replace(BULLET, '').trim());
  let t = leadTime(s);
  if (t) s = t.rest;
  const [first = '', ...more] = sentences(s);
  let title = first;
  const dash = title.match(/\s+(?:[-–—]|--)\s+/);          // "Castle - buy tickets online"
  if (dash) { more.unshift(title.slice(dash.index + dash[0].length)); title = title.slice(0, dash.index); }
  if (!t) { t = anyTime(title); if (t) title = t.rest; }
  const details = more.map((n) => capital(n.replace(NOTE, '').trim())).filter(Boolean).join(' ');
  // `joined` says further sentences on the line were taken as the note, so the editor can offer to split them instead.
  return { time: t?.time || '', loose: !!t?.loose, title: cleanTitle(title), details, joined: more.length > (dash ? 1 : 0) && !more.some((n) => NOTE.test(n)) };
}

/** Decides morning or evening for times written without am or pm, from the words and from what came before. */
function settle(drafts) {
  let prev = '';
  for (const d of drafts) {
    if (d.time && d.loose) {
      const [h, m] = d.time.split(':').map(Number);
      const am = d.time, pm = `${pad(h + 12)}:${pad(m)}`;
      const t = d.title.toLowerCase();
      if (/\b(breakfast|sunrise|morning|wake|alarm)\b/.test(t)) d.time = am;
      else if (/\b(dinner|supper|evening|sunset|tonight|night|pub|show|theatre|theater|concert|musical)\b/.test(t)) d.time = pm;
      else if (/\b(lunch|afternoon)\b/.test(t)) d.time = h <= 5 ? pm : am;
      else if (prev) d.time = am >= prev ? am : pm >= prev ? pm : (prev >= '12:00' ? pm : am);
      else d.time = h >= 6 ? am : pm;
    }
    delete d.loose;
    if (d.time) prev = d.time;
  }
}

const like = (a, b) => {
  const x = String(a).trim().toLowerCase(), y = String(b).trim().toLowerCase();
  if (x === y) return 1;
  return (matchScore(a, b) + matchScore(b, a)) / 2;
};

/** The kind of plan, guessed from its words. */
export function guessKind(title) {
  const t = String(title || '').toLowerCase();
  const has = (re) => re.test(t);
  if (has(/^(?:tube|bus|train|taxi|cab|uber|walk|drive|flight|fly|ferry|tram|coach|shuttle|transfer)\b/)) return 'Travel';
  if (has(/\bcheck[- ]?in online\b/)) return 'Prep';
  if (has(/\b(?:check[- ]?in|check[- ]?out|drop (?:the |our )?bags|leave (?:the |our )?bags)\b/)) return 'Stay';
  if (has(/\b(?:breakfast|brunch|lunch|dinner|supper|coffee|cafe|café|restaurant|pub|eat|meal|snack|drinks?|bar|tea|bakery|dessert|ice cream|chocolate|cake|pizza|curry|takeaway|food)\b/)) return 'Food';
  if (has(/\b(?:tour|cruise|excursion|guided|day trip)\b/)) return 'Tour';
  if (has(/\b(?:flight|fly|airport|terminal|train|bus|coach|taxi|cab|uber|tube|underground|tram|ferry|drive|transfer|depart|arrive|land at|station|shuttle|walk to|walk back|head to|go to|back to|back in|leave for|set off|return to)\b/)) return 'Travel';
  if (has(/^(?:pack|book|buy|confirm|charge|print|collect|pick up|withdraw|do (?:the )?laundry|call|email)\b/)) return 'Prep';
  if (has(/\b(?:hotel|hostel|b&b|airbnb)\b/)) return 'Stay';
  if (has(/\b(?:castle|museum|abbey|cathedral|church|palace|gallery|bridge|park|gardens?|tower|market|view|viewpoint|loch|lake|monument|square|street|mile|shopping|shop|walk|stroll|explore|visit|see|beach|hill|sunset|sunrise|show|theatre|zoo|library|stadium|photos?)\b/)) return 'Sight';
  return 'Other';
}

/**
 * Reads the text of a day against the plan it has now.
 * existing: the day's entries as shown ({ id, time, title, details, type, cost, ... }), in order.
 * ctx: { city } (the day's place name, so a heading that only repeats it is skipped).
 * Returns { rows, removed, counts }. Each row is a plan in the order written:
 *   { status: 'same' | 'changed' | 'new', id (unless new), time, title, details, type, cost, was (the entry it replaces) }
 * A line left exactly as it was is never re-read, so opening and saving changes nothing.
 */
export function planDay(existing = [], text = '', ctx = {}) {
  const pool = existing.map((e) => ({ e, key: entryKey(e), used: false }));
  const blocks = toBlocks(text);

  // 1. Lines that are exactly as they were.
  for (const b of blocks) {
    const key = [b.head, ...b.rawNotes].join('\n');
    const bare = [b.head.replace(/^(?:\d{1,2}[.)]\s+|[-–—*•·]\s+)/, ''), ...b.rawNotes].join('\n');
    const hit = pool.find((p) => !p.used && (p.key === key || p.key === bare));
    if (hit) { hit.used = true; b.same = hit.e; }
  }

  // 2. "1 Breakfast / 2 Castle / 3 Lunch": numbers with no dot, when every new line has one in order.
  const fresh = blocks.filter((b) => !b.same);
  const plainNumber = /^(\d{1,2})\s+(?!(?:am|pm|a\.m|p\.m|o'?clock|hrs?|hours?|mins?|minutes?|nights?|days?|x)\b)(?=[A-Za-z])/i;
  if (fresh.length >= 2 && fresh.every((b, i) => Number((b.head.match(plainNumber) || [])[1]) === i + 1)) for (const b of fresh) b.head = b.head.replace(plainNumber, '');

  // 3. Everything else is read: points, times and notes.
  const drafts = [];
  const state = { expect: 1 };
  for (const b of blocks) {
    if (b.same) { drafts.push({ same: b.same, time: b.same.time || '', title: b.same.title, details: b.same.details || '' }); continue; }
    let head = b.head.replace(BULLET, '').trim();
    const heading = dayHeading(head, ctx);
    if (heading === '') continue;
    if (heading) head = heading;
    // A line that is still mostly one existing plan stays one plan, even if its name has "then" or a dash in it.
    const parts = explode(head, state);
    let made = null;
    if (parts.length === 1) {
      const lead = leadTime(wordTimes(parts[0]));
      const body = lead ? lead.rest.trim() : parts[0];
      if (pool.some((p) => !p.used && like(body, p.e.title) >= 0.75)) {
        const inline = lead ? null : anyTime(body);        // "Westminster Abbey at 4"
        const at = lead || inline;
        made = [{ time: at?.time || '', loose: !!at?.loose, title: (inline ? inline.rest : body).replace(/\s+/g, ' ').trim(), details: '' }];
      }
    }
    if (!made) {
      made = parts.flatMap(thenSplit).map(toDraft);
      // On a numbered, bulleted or timed line a second sentence is plainly a note, so there is nothing to ask about.
      if (parts.length > 1 || parts[0] !== head || b.head !== head || leadTime(wordTimes(head))) for (const m of made) delete m.joined;
    }
    if (b.notes.length && made.length) {
      const lastOne = made[made.length - 1];
      lastOne.details = [lastOne.details, ...b.notes].filter(Boolean).join('\n');
    }
    drafts.push(...made);
  }

  // A line that is only a time ("09:00") belongs to the line after it.
  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i];
    if (d.same || d.title) continue;
    const next = drafts[i + 1];
    if (d.time && next && !next.same && !next.time) { next.time = d.time; next.loose = d.loose; }
  }
  const kept = drafts.filter((d) => d.same || d.title);
  settle(kept);

  // 4. Changed lines keep their plan (and its tick) when the name is still alike.
  const open = kept.map((d, i) => ({ d, i })).filter((x) => !x.d.same);
  const pairs = [];
  for (const { d, i } of open) {
    for (const p of pool) {
      if (p.used) continue;
      const s = like(d.title, p.e.title);
      const sameTime = !!d.time && d.time === (p.e.time || '');
      if (s >= 0.6 || (sameTime && s >= 0.45)) pairs.push({ i, p, score: s + (sameTime ? 0.1 : 0) });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const taken = new Set();
  for (const { i, p } of pairs) {
    if (p.used || taken.has(i)) continue;
    p.used = true;
    taken.add(i);
    kept[i].was = p.e;
  }

  const rows = kept.map((d) => {
    const e = d.same || d.was;
    if (!e) return { status: 'new', time: d.time, title: d.title, details: d.details, type: guessKind(d.title), cost: 0, ...(d.joined ? { joined: true } : {}) };
    const changed = !d.same && (d.time !== (e.time || '') || d.title !== e.title || d.details !== (e.details || ''));
    return { status: changed ? 'changed' : 'same', id: e.id, time: d.time, title: d.title, details: d.details, type: e.type || 'Other', cost: Number(e.cost) || 0, was: e, ...(d.joined ? { joined: true } : {}) };
  });
  const removed = pool.filter((p) => !p.used).map((p) => p.e);
  const count = (s) => rows.filter((r) => r.status === s).length;
  return { rows, removed, counts: { total: rows.length, same: count('same'), changed: count('changed'), new: count('new'), removed: removed.length } };
}

/** The points in a piece of text, read on their own (nothing to compare with). */
export function listPoints(text) {
  return planDay([], text).rows;
}

/* ---------- from plans to saved records ---------- */

/**
 * The rows in the order the day will show them: by time, and a plan with no time straight after
 * the line written above it.
 */
export function shownOrder(rows) {
  let slot = '00:00';
  const placed = rows.map((r, i) => { if (r.time) slot = r.time; return { r, i, slot }; });
  return placed.sort((a, b) => (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : a.i - b.i)).map((x) => x.r);
}

/**
 * The records to save for a day that was written out in full.
 * plan: what planDay returned. base: the trip file's entries. records: every saved plan record.
 * Only what changed is written, unless the order written cannot be kept without saying so: then every
 * plan of the day is saved with its place (`seq`) and, for plans with no time, the time it sits under (`slot`).
 */
export function dayRecords(date, plan, base = [], records = [], now = Date.now(), newId = uid) {
  const out = new Map();
  const rows = plan.rows.map((r, i) => ({ ...r, id: r.id || newId(), i }));
  let slot = '00:00';
  for (const r of rows) { if (r.time) slot = r.time; r.slot = slot; }
  const record = (r, extra = {}) => ({
    id: r.id, date, time: r.time || '', title: r.title, details: r.details || '', type: r.type || 'Other', cost: Number(r.cost) || 0,
    created: r.was?.created || now + r.i, at: now, ...extra,
  });
  const keptPlace = (r) => {
    const o = {};
    if (Number.isFinite(r.was?.seq)) o.seq = r.was.seq;
    if (!r.time && r.was?.slot) o.slot = r.was.slot;
    return o;
  };
  for (const r of rows) if (r.status !== 'same') out.set(r.id, record(r, keptPlace(r)));
  for (const e of plan.removed) out.set(e.id, { id: e.id, date: e.date || date, title: e.title, deleted: true, at: now });

  const ids = new Set(rows.map((r) => r.id));
  const want = shownOrder(rows).map((r) => r.id);
  const shown = () => {
    const all = new Map((records || []).map((r) => [r.id, r]));
    for (const [id, r] of out) all.set(id, r);
    return mergePlan(base, [...all.values()]).filter((e) => e.date === date && ids.has(e.id)).map((e) => e.id);
  };
  if (shown().join('\n') !== want.join('\n')) {
    for (const r of rows) out.set(r.id, record(r, { seq: r.i, ...(r.time ? {} : { slot: r.slot }) }));
  }
  return [...out.values()];
}

/* ---------- helpers for the editor ---------- */

/** Puts every sentence of the plan lines on a line of its own, so each becomes a plan. Notes are left alone. */
export function splitSentences(text) {
  return String(text || '').split('\n').map((raw) => {
    if (!raw.trim() || /^ {2,}\S/.test(raw) || NOTE.test(raw.trim())) return raw;
    return sentences(raw.trim()).map((s) => s.replace(/[.]$/, '')).join('\n');
  }).join('\n');
}

/** Tidies text read from a photo: one clean line for each line of print, without stray marks. */
export function cleanScan(text) {
  const out = [];
  for (const raw of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    let line = raw.replace(/[|¦]/g, ' ').replace(/\s+/g, ' ').trim();
    // Bullets are often read as a stray letter or symbol in front of the line.
    line = line.replace(/^(?:[•●○◦▪■□☐✓✔*+=~»«¢©®°>\-–—_.,:;'"`^]+\s*)+/, '').replace(/^[eo]\s+(?=[A-Z0-9])/, '');
    line = line.replace(/[_~^`|]+$/, '').trim();
    if ((line.match(/[A-Za-z0-9]/g) || []).length < 2) continue;
    if (!/[A-Za-z]{2}/.test(line) && !/\d{1,2}[:.]\d{2}/.test(line)) continue;   // noise: no word and no time
    out.push(line);
  }
  return out.join('\n');
}
