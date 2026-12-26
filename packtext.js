// Reads what is in a bag from text that was typed, pasted or dictated, such as
// "Left side: jacket for Sam, 3 shirts. Boots and a scarf, this is all on the right."
// It only works out what was meant; the screen shows the list before anything is saved.
// No browser APIs here, so it can be tested with `node --test`.
import { wordLike } from './commands.js';

/** The kinds of bag, and the places inside each one. A place marked `extra` is shown only when it is used. */
export const BAG_KINDS = {
  Suitcase: { spots: ['Left side', 'Middle', 'Right side'], extra: ['Pocket'] },
  'Cabin bag': { spots: ['Left side', 'Middle', 'Right side'], extra: ['Pocket'] },
  Backpack: { spots: ['Main part', 'Front pocket', 'Side pocket'], extra: [] },
  Handbag: { spots: ['Main part', 'Pocket'], extra: [] },
};
export const BAG_SIZES = ['Small', 'Medium', 'Large'];
export const BAG_COLORS = ['brown', 'black', 'grey', 'blue', 'green', 'red', 'pink', 'beige'];
export const spotsOf = (kind) => { const k = BAG_KINDS[kind] || BAG_KINDS.Suitcase; return [...k.spots, ...k.extra]; };

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUM = '(?:\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const toNumber = (s) => NUMBERS[String(s).toLowerCase()] ?? Number(s);

const COLOR_WORDS = { brown: 'brown', tan: 'brown', chocolate: 'brown', coffee: 'brown', black: 'black', grey: 'grey', gray: 'grey', silver: 'grey', blue: 'blue', navy: 'blue', teal: 'blue',
  green: 'green', olive: 'green', red: 'red', maroon: 'red', wine: 'red', burgundy: 'red', pink: 'pink', purple: 'pink', beige: 'beige', cream: 'beige', white: 'beige', yellow: 'beige', gold: 'beige', orange: 'red' };
// Words that only describe: on their own they belong to the thing said just before.
const DESCRIBING = new Set([...Object.keys(COLOR_WORDS), 'dark', 'light', 'pale', 'bright', 'colour', 'color', 'coloured', 'colored', 'and', 'in', 'flowery', 'floral', 'flower', 'print', 'printed', 'checked', 'checkered',
  'striped', 'stripes', 'plain', 'dotted', 'polka', 'denim', 'leather', 'woollen', 'woolen', 'wool', 'cotton', 'silk', 'linen', 'velvet', 'long', 'short', 'small', 'medium', 'large', 'big', 'new', 'old', 'thick', 'thin', 'warm']);
const BRANDS = new Set(['quechua', 'decathlon', 'uniqlo', 'zara', 'h&m', 'nike', 'adidas', 'puma', 'levis', "levi's", 'forclaz', 'columbia', 'wildcraft', 'mango', 'gap', 'superdry', 'patagonia', 'bata', 'woodland', 'skechers']);

const SIDE = '(?:hand )?side';
const PLACES = [
  ['Left side', `left(?: ${SIDE})?`], ['Right side', `right(?: ${SIDE})?`], ['Middle', '(?:middle|centre|center)(?: part| section)?'],
  ['Front pocket', 'front(?: pocket| part)?'], ['Side pocket', 'side pockets?'], ['Pocket', '(?:(?:inner|inside|outer|top|zip|mesh|net) )?(?:pocket|zip)s?'], ['Main part', 'main(?: part| compartment| section| pocket)?'],
];
const PLACE = PLACES.map(([, re]) => re).join('|');
const OF_BAG = '(?: of (?:the |my |our )?(?:suitcase|bag|case|backpack|trolley|it))?';

const BAG_NOUN = 'suitcase|trolley(?: bag)?|cabin bag|backpack|rucksack|duffel(?: bag)?|duffle(?: bag)?|handbag|hand bag|tote(?: bag)?';
const kindOf = (noun) => (/back|ruck/.test(noun) ? 'Backpack' : /cabin/.test(noun) ? 'Cabin bag' : /hand|tote/.test(noun) ? 'Handbag' : 'Suitcase');

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const words = (s) => String(s).toLowerCase().replace(/[^a-z0-9&'’-]+/g, ' ').trim().split(' ').filter(Boolean);
const singular = (w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
const head = (s) => { const w = words(s); return w.length ? singular(w[w.length - 1]) : ''; };

/* ---------- whose it is ---------- */

const skeleton = (s) => s.toLowerCase().replace(/[aeiou]/g, '').replace(/(.)\1+/g, '$1');
function near(a, b) { // the consonants differ by at most one
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, miss = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++miss > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  return miss + (a.length - i) + (b.length - j) <= 1;
}

/** The traveller a word names, allowing for a name that dictation spelt its own way. '' when it names nobody. */
export function whoIs(word, people = [], me = '') {
  const w = String(word || '').trim();
  if (!w) return '';
  if (/^(?:me|mine|my|myself)$/i.test(w)) return me;
  const low = w.toLowerCase();
  const exact = people.find((p) => p.toLowerCase() === low);
  if (exact) return exact;
  if (!/^[A-Z]/.test(w)) return ''; // only a word written as a name may be a near match
  return people.find((p) => {
    const q = p.toLowerCase();
    if (q[0] !== low[0]) return false;
    if (wordLike(low, q) >= 0.8) return true;
    const a = skeleton(low), b = skeleton(q);
    return low.at(-1) === q.at(-1) && a.length >= 2 && b.length >= 2 && near(a, b);
  }) || '';
}

/** Takes "for Sam", "of Sam", "Sam's" or "(Sam)" out of a phrase. */
function takeOwner(text, ctx) {
  let owner = '';
  const out = text.replace(/(?:\b(?:for|of|belongs to|belonging to)\s+([A-Za-z]+)(?:['’]s)?(?![A-Za-z])|\(\s*([A-Za-z]+)\s*\)|(?:^|\s)([A-Za-z]+)['’]s(?=\s|$))/g, (all, a, b, c) => {
    const p = owner ? '' : whoIs(a || b || c, ctx.people, ctx.me);
    if (!p) return all;
    owner = p;
    return ' ';
  });
  return { owner, rest: out.replace(/\s+/g, ' ').trim() };
}

/* ---------- the bag itself ---------- */

/** Reads a description such as "large blue Acme suitcase". Null when no bag is named. */
export function readBag(text) {
  const m = String(text).match(new RegExp(`\\b(${BAG_NOUN})s?\\b`, 'i'));
  if (!m) return null;
  const noun = m[1].toLowerCase();
  const kind = kindOf(noun);
  let color = '', said = '', size = '';
  const brand = [];
  const around = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
  for (const w of around.split(/[^A-Za-z0-9&'’-]+/).filter(Boolean)) {
    const low = w.toLowerCase();
    if (!color && COLOR_WORDS[low]) { color = COLOR_WORDS[low]; said = low; }
    else if (!size && /^(?:small|medium|large|big)$/.test(low)) size = low === 'big' ? 'Large' : cap(low);
    else if (/^(?:so|this|that|it|its|it's|is|the|a|an|our|my|we|i|have|has|here|one|two|and|of|colou?r|coloured|colored|size|sized|by|from|with|in|for|check-in|hard|soft|shell)$/.test(low)) continue;
    else if (/^[A-Z0-9]/.test(w)) brand.push(w);
  }
  return { name: cap(`${said ? said + ' ' : ''}${noun === 'hand bag' ? 'handbag' : noun}`), kind, color, size, brand: brand.join(' ') };
}

/* ---------- splitting ---------- */

/** Splits on full stops, commas and semicolons, but never inside brackets or a number. */
function clauses(line) {
  const out = [];
  let cur = '', depth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '(') depth++;
    if (c === ')') depth = Math.max(0, depth - 1);
    const inNumber = /\d/.test(line[i - 1] || '') && /\d/.test(line[i + 1] || '');
    if (!depth && !inNumber && /[.,;!?]/.test(c)) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** "blue shirt and green shirt" is two things; "black and white scarf" is one. */
function splitAnd(text) {
  const out = [];
  let rest = text;
  for (;;) {
    let cut = null;
    for (const m of rest.matchAll(/\s+(?:and|&|plus)\s+/gi)) {
      if ((rest.slice(0, m.index).match(/\(/g) || []).length > (rest.slice(0, m.index).match(/\)/g) || []).length) continue;
      if (DESCRIBING.has(words(rest.slice(0, m.index)).at(-1))) continue;
      cut = m; break;
    }
    if (!cut) { out.push(rest.trim()); break; }
    out.push(rest.slice(0, cut.index).trim());
    rest = rest.slice(cut.index + cut[0].length);
  }
  return out.filter(Boolean);
}

const FILLER = /^(?:hmm+|umm*|uhh*|er|so|ok|okay|and|then|also|now|yes|yeah|well|sorry|oh|next|plus|right then|after that)\b[\s,:-]*(?=\S)/i;
const LEAD = /^(?:(?:in (?:which|it|this)|where) )?(?:(?:i|we)(?: have|'ve|’ve)? (?:also )?(?:kept|put|packed|got|have|placed|added)|(?:i|we) have|there (?:is|are)|there's|it has|has|contains?|with|kept|put|packed|also)\s+/i;
const ARTICLE = /^(?:the|some|my|our|her|his)\s+/i;

/* ---------- the whole text ---------- */

/**
 * Turns text into a list of things and, when one is described, the bag they are in.
 * ctx: { people: [a, b], me, spots: places in the bag it is for (optional) }
 * Returns { bag: { name, kind, color, size, brand } | null, items: [{ item, qty, note, owner, spot }] }.
 * `owner` and `spot` are '' when nothing was said about them.
 */
export function readPacking(text, ctx = {}) {
  const items = [];
  let bag = null;
  let spot = '';           // from a heading such as "Right side:", for what follows
  let owner = '';          // from a heading such as "Sam:"
  let since = 0;           // where the things not yet given a place begin
  const people = ctx.people || [];
  const c = { people, me: ctx.me || '' };
  const placeOf = (said) => {
    const low = said.toLowerCase().trim();
    const hit = PLACES.find(([, re]) => new RegExp(`^(?:${re})$`).test(low));
    if (!hit) return '';
    const allowed = ctx.spots || spotsOf(bag?.kind);
    if (allowed.includes(hit[0])) return hit[0];
    return allowed.find((s) => /pocket/i.test(hit[0]) && /pocket/i.test(s)) || (/main|middle/i.test(hit[0]) && allowed.find((s) => /main|middle/i.test(s))) || '';
  };
  const last = () => items[items.length - 1];
  const addNote = (it, note) => { const n = cap(note.replace(/\s+/g, ' ').trim()); if (n && !it.note.toLowerCase().includes(n.toLowerCase())) it.note = it.note ? `${it.note}, ${n.toLowerCase() === n || BRANDS.has(n.toLowerCase()) ? n : n[0].toLowerCase() + n.slice(1)}` : n; };

  const addThing = (raw) => {
    let t = raw.trim();
    let mine = '', where = '', note = '', qty = 1;
    ({ owner: mine, rest: t } = takeOwner(t, c));
    // "umbrella in the left side"
    const at = t.match(new RegExp(`^(.+?) (?:is |are )?(?:on|in|at) (?:the )?(${PLACE})${OF_BAG}$`, 'i'));
    if (at && placeOf(at[2])) { where = placeOf(at[2]); t = at[1]; }
    t = t.replace(/\(([^)]*)\)/g, (_, inner) => { const x = inner.match(/^\s*[x×]\s*(\d{1,2})\s*$/i); if (x) qty = Number(x[1]); else note = [note, inner.trim()].filter(Boolean).join(', '); return ' '; });
    const dash = t.match(/^(.{2,}?)\s+[-–—]\s+(.+)$/);
    if (dash) { t = dash[1]; note = [note, dash[2].trim()].filter(Boolean).join(', '); }
    t = t.replace(/\s+/g, ' ').trim();
    const times = t.match(/^(.+?)\s*(?:[x×]\s*(\d{1,2})|(\d{1,2})\s*(?:pcs|pieces|nos))$/i);
    if (times) { qty = Number(times[2] || times[3]); t = times[1].trim(); }
    t = t.replace(ARTICLE, '');
    const n = t.match(new RegExp(`^(${NUM}|an?)\\s+(?!in\\b)(.+)$`, 'i'));
    if (n) { qty = toNumber(n[1]); t = n[2].replace(/^(?:nos?|pcs|pieces?)(?: of)? /i, ''); }
    // "white trousers for hotel stay": what it is for is a detail, not its name.
    const use = t.match(/^(.+?)\s+(for (?:the |our |my )?(?:hotel|night|flight|plane|trip|tours?|hik(?:e|es|ing)|walk(?:s|ing)?|rain|snow|cold|sleeping|dinners?|part(?:y|ies)|gym|swimming)\b.*)$/i);
    if (use) { t = use[1]; note = [note, use[2]].filter(Boolean).join(', '); }
    t = t.replace(/^[\s:–—-]+|[\s:–—-]+$/g, '').trim();
    if (!t) return;
    items.push({ item: cap(t), qty: Math.min(99, Math.max(1, qty || 1)), note: cap(note), owner: mine || owner, spot: where || spot, set: !!(where || spot) });
  };

  const clause = (raw) => {
    let t = raw.replace(/[’‘`]/g, "'").trim();
    for (let i = 0; i < 4 && FILLER.test(t); i++) t = t.replace(FILLER, '').trim();
    if (!t || /^(?:hmm+|umm*|uhh*|er|so|ok|okay|and|then|also|now|yes|yeah|no|well|sorry|oh|next|plus|that's all|that is all|that's it|done)$/i.test(t)) return;
    let m;
    // "This is all on the right hand side": the place of everything said since the last time a place was given.
    if ((m = t.match(new RegExp(`^(?:all (?:of )?)?(?:this|that|these|those|they|it|everything)(?:'s| is| are| was| were| goes| go)?(?: all| both)?(?: kept)? (?:on|in|at) (?:the )?(${PLACE})${OF_BAG}$`, 'i'))) && placeOf(m[1])) {
      const p = placeOf(m[1]);
      for (let i = since; i < items.length; i++) if (!items[i].set) { items[i].spot = p; items[i].set = true; }
      since = items.length;
      return;
    }
    // "Scratch that"
    if (/^(?:scratch|cancel|delete|remove|forget|ignore|undo|not) (?:that|it|this|the last(?: one)?|last(?: one)?)$/i.test(t)) { items.pop(); since = Math.min(since, items.length); return; }
    if (new RegExp(`^(?:scratch|cancel|forget|ignore|not) ${NUM}$`, 'i').test(t)) return; // "scratch two", said before "make it one"
    // "Make it one", "that is one shirt"
    if (last() && (m = t.match(new RegExp(`^(?:make (?:it|that|them)|i mean|it is|it's|that is|that's|only|just)(?: only| just)? (${NUM})(?: (.+))?$`, 'i')))) {
      if (!m[2] || head(m[2]) === head(last().item)) { last().qty = toNumber(m[1]); fixPlural(last()); return; }
    }
    // "Both for Sam", "all for Sam", "for Sam"
    if (items.length && (m = t.match(/^(?:(both|all|all of them|these|they|this|that|it)(?:'s| are| is)?(?: all| both)? )?(?:for|of|belongs? to) ([A-Za-z]+)$/i))) {
      const p = whoIs(m[2], people, c.me);
      if (p) {
        const n = !m[1] || /^(?:this|that|it)$/i.test(m[1]) ? 1 : /^both$/i.test(m[1]) || /both/i.test(t) ? 2 : items.length - since;
        for (const it of items.slice(-Math.max(1, n))) it.owner = p;
        return;
      }
    }
    // Only describing words, or only a brand: about the thing just said.
    const w = words(t);
    if (last() && w.length && w.length <= 4 && (w.every((x) => DESCRIBING.has(x)) || BRANDS.has(t.toLowerCase()))) {
      addNote(last(), t.replace(/\s*\bcolou?r(?:ed)?\b/i, '').replace(/^in /i, ''));
      return;
    }
    t = t.replace(LEAD, '').trim();
    for (const part of splitAnd(t)) {
      const piece = part.replace(LEAD, '').trim();
      if (!piece) continue;
      const prev = last();
      if (prev && prev.said) {
        const plain = takeOwner(piece, c).rest.replace(ARTICLE, '');
        const q = plain.match(new RegExp(`^(${NUM}|an?)\\s+(.+)$`, 'i'));
        const name = q ? q[2] : plain;
        // "Two red scarves. One scarf.": the same thing again with nothing new but the number, so it is a correction.
        if (q && words(name).length === 1 && words(prev.item).length > 1 && head(name) === head(prev.item)) { prev.qty = toNumber(q[1]); fixPlural(prev); continue; }
        // "Jacket. Denim jacket.": the same thing, said again in more detail.
        if (words(prev.item).length === 1 && words(name).length > 1 && head(name) === head(prev.item) && !prev.note && items.length === prev.said) { const keep = items.pop(); addThing(piece); const now = last(); if (now) { now.owner ||= keep.owner; if (!now.set) { now.spot = keep.spot; now.set = keep.set; } now.said = items.length; } continue; }
      }
      const before = items.length;
      addThing(piece);
      if (items.length > before) last().said = items.length;
    }
  };

  for (const rawLine of String(text || '').replace(/\r/g, '').split('\n')) {
    let line = rawLine.replace(/^\s*(?:[-*•◦▪–]|\d{1,2}[.)](?=\s))\s*/, '').trim();
    if (!line) continue;
    // A heading: "Right side:", "Middle", "On the left:", "Sam:"
    const h = line.match(new RegExp(`^(?:(?:on|in|at) )?(?:the )?(${PLACE})${OF_BAG}\\s*(?::\\s*(.*)|$)`, 'i'));
    if (h && placeOf(h[1])) {
      spot = placeOf(h[1]);
      since = items.length;
      line = (h[2] || '').trim();
      if (!line) continue;
    } else {
      const o = line.match(/^(?:for )?([A-Za-z]+)(?:['’]s(?: things)?)?\s*:\s*(.*)$/);
      const p = o && (/^both$/i.test(o[1]) ? 'Both' : whoIs(cap(o[1]), people, c.me));
      if (p) { owner = p === 'Both' ? '' : p; line = o[2].trim(); if (!line) continue; }
    }
    // A line that describes the bag, before anything has been put in it.
    const colon = line.match(new RegExp(`^([^:]*\\b(?:${BAG_NOUN})\\b[^:]*):\\s*(.*)$`, 'i'));
    if (!items.length && !bag && colon) { bag = readBag(colon[1]); line = colon[2].trim(); if (!line) continue; }
    else if (!items.length && !bag && !/[.]\s/.test(line) && new RegExp(`^[A-Za-z0-9&'’ -]*\\b(?:${BAG_NOUN})\\b`, 'i').test(line) && !/\b(?:kept|put|packed|contains?|has)\b/i.test(line)) { bag = readBag(line); continue; }

    for (const part of clauses(line)) {
      const isBag = !items.length && new RegExp(`\\b(?:${BAG_NOUN})\\b`, 'i').test(part);
      if (isBag) {
        // "One large blue suitcase in which I have kept the jacket"
        const cut = part.match(new RegExp(`^(.*?\\b(?:${BAG_NOUN})\\b)\\s*(.*)$`, 'i'));
        const seen = readBag(cut[1]);
        bag = bag ? { ...seen, ...Object.fromEntries(Object.entries(bag).filter(([, v]) => v)), size: bag.size || seen.size, brand: bag.brand || seen.brand, color: bag.color || seen.color } : seen;
        const rest = cut[2].replace(LEAD, '').trim();
        if (rest && rest !== cut[2]) clause(rest);
        continue;
      }
      // "On the right side there is a coat": a place for what follows on this line.
      const here = part.match(new RegExp(`^(?:so |and |then |now )*(?:on|in|at) (?:the )?(${PLACE})${OF_BAG}(?:\\s+(.*))?$`, 'i'));
      if (here && placeOf(here[1])) { spot = placeOf(here[1]); since = items.length; if (here[2]) clause(here[2]); continue; }
      clause(part);
    }
  }
  return { bag, items: items.map(({ item, qty, note, owner: o, spot: s }) => ({ item, qty, note, owner: o, spot: s })) };
}

/** After "make it one", "Red shirts" reads better as "Red shirt". */
function fixPlural(it) {
  if (it.qty !== 1) return;
  const w = it.item.split(' ');
  const end = w[w.length - 1];
  if (/[^s]s$/.test(end) && !/^(?:pants|jeans|shorts|trousers|leggings|tights|stockings|socks|gloves|shoes|boots|glasses|sunglasses|pyjamas|slippers|sandals|earrings|scissors)$/i.test(end)) { w[w.length - 1] = end.slice(0, -1); it.item = w.join(' '); }
}

/** Two entries are the same thing in the same bag when their words, detail and owner match. */
export const sameThing = (a, b) => ['item', 'note'].every((k) => words(a[k] || '').join(' ') === words(b[k] || '').join(' ')) && (a.owner || 'Both') === (b.owner || 'Both');
