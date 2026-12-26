// Understands short commands that are typed or dictated, such as "done Westminster Abbey",
// "spent 12 pounds on lunch" or "add dinner at 7 tomorrow". It only works out what was meant;
// the screen shows that to the user, who confirms before anything changes.
// No browser APIs here, so it can be tested with `node --test`.
import { guessCategory } from './receipt.js';

const WORD_NUMBERS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'at', 'in', 'on', 'and', 'for', 'with', 'our', 'my', 'we', 'i', 'is', 'are', 'was', 'it', 'that', 'this', 'part', 'bit', 'one', 'item', 'have', 'has', 'been', 'just', 'now', 'already', 'please']);
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');

/** Lower case, plain quotes, no stray punctuation, single spaces. */
export function tidy(text) {
  return String(text || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"')
    .replace(/[!?;]+/g, ' ').replace(/(?<!\d)[.,](?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
}

/** "twenty five" -> "25", so amounts and times that were spoken as words still read as numbers. */
export function wordsToNumbers(text) {
  const out = [];
  const words = text.split(' ');
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!(w in WORD_NUMBERS)) { out.push(w); continue; }
    let n = WORD_NUMBERS[w];
    const next = WORD_NUMBERS[words[i + 1]];
    if (n >= 20 && next > 0 && next < 10) { n += next; i++; }
    if (words[i + 1] === 'hundred') { n *= 100; i++; const more = WORD_NUMBERS[words[i + 1]]; if (more != null) { n += more; i++; } }
    out.push(String(n));
  }
  return out.join(' ');
}

/* ---------- matching what was said to the name of a plan or checklist item ---------- */

const tokens = (s) => tidy(s).replace(/[^a-z0-9' ]+/g, ' ').split(' ').filter((w) => w && !STOP.has(w));

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/** How alike two words are, from 0 to 1. Allows for a letter or two misheard. */
export function wordLike(a, b) {
  if (a === b) return 1;
  if (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.9;
  const d = editDistance(a, b);
  const long = Math.max(a.length, b.length);
  if (long >= 4 && d === 1) return 0.82;
  if (long >= 7 && d === 2) return 0.7;
  return 0;
}

/** How well a spoken phrase names a title, from 0 to 1. */
export function matchScore(phrase, title) {
  const q = tokens(phrase);
  const t = tokens(title);
  if (!q.length || !t.length) return 0;
  const used = new Set();
  let sum = 0;
  for (const w of q) {
    let best = 0, at = -1;
    t.forEach((x, i) => { const s = wordLike(w, x); if (s > best) { best = s; at = i; } });
    if (at >= 0) used.add(at);
    sum += best;
  }
  const coverage = sum / q.length;         // how much of what was said is in the title
  const precision = used.size / t.length;  // how much of the title was said
  return Math.round((0.72 * coverage + 0.28 * precision) * 1000) / 1000;
}

/* ---------- dates and times inside a phrase ---------- */

/** Finds a day of the trip named in the phrase. Returns { date, rest } with the day words removed. */
export function findDay(text, ctx) {
  const days = ctx.days || [];
  const has = (date) => days.some((d) => d.date === date);
  const shift = (date, n) => { const [y, m, d] = date.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
  const weekdayOf = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
  const cut = (re) => text.replace(re, ' ').replace(/\s+/g, ' ').trim();
  let m;
  if ((m = text.match(/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/))) return { date: ctx.today, rest: cut(m[0]), said: true };
  if ((m = text.match(/\b(?:tomorrow|tmrw)(?: (?:morning|afternoon|evening|night))?\b/))) return { date: shift(ctx.today, 1), rest: cut(m[0]), said: true };
  if ((m = text.match(/\byesterday\b/))) return { date: shift(ctx.today, -1), rest: cut(m[0]), said: true };
  if ((m = text.match(/\b(?:on )?day (\d{1,2})\b/))) {
    const d = days.find((x) => x.day === Number(m[1]));
    if (d) return { date: d.date, rest: cut(m[0]), said: true };
  }
  if ((m = text.match(new RegExp(`\\b(?:on |this |next )?(${WEEKDAYS.join('|')})\\b`)))) {
    const want = WEEKDAYS.indexOf(m[1]);
    const from = days.filter((d) => d.date >= ctx.today);
    const d = from.find((x) => weekdayOf(x.date) === want) || days.find((x) => weekdayOf(x.date) === want);
    if (d) return { date: d.date, rest: cut(m[0]), said: true };
  }
  if ((m = text.match(new RegExp(`\\b(?:on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MONTHS.join('|')})[a-z]*\\b`)))) {
    const d = days.find((x) => Number(x.date.slice(8)) === Number(m[1]) && Number(x.date.slice(5, 7)) === MONTHS.indexOf(m[2]) + 1);
    if (d) return { date: d.date, rest: cut(m[0]), said: true };
  }
  if ((m = text.match(/\bon (?:the )?(\d{1,2})(?:st|nd|rd|th)\b/))) {
    const d = days.find((x) => Number(x.date.slice(8)) === Number(m[1]));
    if (d) return { date: d.date, rest: cut(m[0]), said: true };
  }
  return { date: has(ctx.today) ? ctx.today : (days[0]?.date || ctx.today), rest: text, said: false };
}

/** Finds a time such as "at 7", "at 7.30pm" or "19:15". An hour from 1 to 7 with no am or pm is taken as the evening. */
export function findTime(text) {
  const cut = (s) => text.replace(s, ' ').replace(/\s+/g, ' ').trim();
  let m;
  if ((m = text.match(/\b(?:at )?(noon|midday|midnight)\b/))) return { time: m[1] === 'midnight' ? '00:00' : '12:00', rest: cut(m[0]) };
  if ((m = text.match(/\b(?:at |around |by )?(\d{1,2})[:.](\d{2}) ?(am|pm|a\.m\.|p\.m\.)?(?![\d.])/))) {
    let hr = Number(m[1]);
    const ap = (m[3] || '').replace(/\./g, '');
    if (ap === 'pm' && hr < 12) hr += 12;
    if (ap === 'am' && hr === 12) hr = 0;
    if (hr <= 23 && Number(m[2]) <= 59) return { time: `${pad(hr)}:${m[2]}`, rest: cut(m[0]) };
  }
  if ((m = text.match(/\b(?:at |around |by )?(\d{1,2}) ?(am|pm|a\.m\.|p\.m\.|o'?clock)\b/)) || (m = text.match(/\b(?:at|around) (\d{1,2})\b(?! ?(?:pounds?|quid|rupees?|p\b|%))/))) {
    let hr = Number(m[1]);
    const ap = (m[2] || '').replace(/\./g, '');
    if (ap === 'pm' && hr < 12) hr += 12;
    else if (ap === 'am' && hr === 12) hr = 0;
    else if (!/am|pm/.test(ap) && hr >= 1 && hr <= 7) hr += 12;
    if (hr <= 23) return { time: `${pad(hr)}:00`, rest: cut(m[0]) };
  }
  return { time: '', rest: text };
}

/* ---------- the kinds of command ---------- */

const SPEND = /^(?:i |we |i've |we've |i have |we have )?(?:just )?(?:spent|paid|pay|bought|spend|cost|expense|add (?:an )?expense(?: of)?|log(?:ged)?(?: an expense)?(?: of)?)\b/;
const MONEY = /(£|₹|\$)? ?(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?) ?(pounds?|quid|gbp|rupees?|rs\.?|inr|p\b|pence)?(?: (?:and )?(\d{1,2}) ?(?:p\b|pence)?)?/;

function readExpense(text, ctx) {
  const people = ctx.people || [];
  const said = SPEND.test(text);
  const hasCurrency = /£|₹|\b(?:pounds?|quid|gbp|rupees?|rs|inr|pence)\b|\d ?p\b/.test(text);
  const paidFirst = people.find((p) => new RegExp(`^${p.toLowerCase()} (?:paid|spent|bought)\\b`).test(text));
  if (!said && !hasCurrency && !paidFirst) return null;
  let rest = text.replace(SPEND, ' ').trim();
  if (paidFirst) rest = rest.replace(new RegExp(`^${paidFirst.toLowerCase()} (?:paid|spent|bought)`), ' ').trim();
  const m = rest.match(MONEY);
  if (!m || !m[2]) return null;
  const whole = Number(m[2].replace(/,/g, ''));
  const unit = (m[3] || '').replace('.', '');
  let amount = whole;
  let currency = 'GBP';
  if (m[1] === '₹' || /^(rupees?|rs|inr)$/.test(unit)) currency = 'INR';
  else if (/^(p|pence)$/.test(unit) && !m[1]) amount = whole / 100;
  else if (m[4] && /pounds?|quid/.test(unit) && !m[2].includes('.')) amount = whole + Number(m[4]) / 100;
  if (!(amount > 0)) return null;
  rest = (rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();

  let paidBy = paidFirst || '';
  const by = rest.match(new RegExp(`\\b(?:paid )?by (${people.map((p) => p.toLowerCase()).join('|') || 'x^'})\\b`));
  if (by) { paidBy = people.find((p) => p.toLowerCase() === by[1]); rest = rest.replace(by[0], ' '); }
  let method = '';
  if (/\b(?:in |by |with |using )?cash\b/.test(rest)) { method = 'cash'; rest = rest.replace(/\b(?:in |by |with |using )?cash\b/, ' '); }
  else if (/\b(?:by|with|on|using) (?:the |my |a )?(?:credit |debit )?card\b/.test(rest)) { method = 'card'; rest = rest.replace(/\b(?:by|with|on|using) (?:the |my |a )?(?:credit |debit )?card\b/, ' '); }
  const day = findDay(rest.replace(/\s+/g, ' ').trim(), ctx);
  let desc = day.rest.replace(/^(?:on|for|at|to|towards) /, '').replace(/ (?:on|for|at)$/, '').trim();
  desc = desc.replace(/^(?:a|an|the|some) /, '');
  const date = day.date > ctx.today ? ctx.today : day.date; // money is not spent in the future
  return { kind: 'expense', amount: Math.round(amount * 100) / 100, currency, desc: desc ? desc[0].toUpperCase() + desc.slice(1) : '',
    category: guessCategory(desc, ctx.categories || []) || '', paidBy, method, date };
}

/* ---------- cash in hand ---------- */

/** Reads the first amount of money in a phrase: { amount, currency } or null. */
function readMoney(text) {
  const m = text.match(MONEY);
  if (!m || !m[2]) return null;
  const whole = Number(m[2].replace(/,/g, ''));
  const unit = (m[3] || '').replace('.', '');
  let amount = whole;
  let currency = 'GBP';
  if (m[1] === '₹' || /^(rupees?|rs|inr)$/.test(unit)) currency = 'INR';
  else if (/^(p|pence)$/.test(unit) && !m[1]) amount = whole / 100;
  else if (m[4] && /pounds?|quid/.test(unit) && !m[2].includes('.')) amount = whole + Number(m[4]) / 100;
  return amount > 0 ? { amount: Math.round(amount * 100) / 100, currency } : null;
}

function readCash(text, ctx) {
  const people = ctx.people || [];
  const names = people.map((p) => p.toLowerCase()).join('|') || 'x^';
  const named = (word) => people.find((p) => p.toLowerCase() === word) || '';
  const self = ctx.me && people.includes(ctx.me) ? ctx.me : (people[0] || '');
  if (/^(?:how much cash(?: (?:do|have) (?:we|i)(?: have| got)?)?(?: left)?|what cash (?:do|have) (?:we|i)(?: have| got)?(?: left)?|cash(?: left| in hand| balance)?)$/.test(text)) return { kind: 'cash' };
  let m;
  // "withdrew 100 pounds", "Sam took out £50 from the cash machine", "add 200 pounds cash"
  if ((m = text.match(new RegExp(`^(?:(${names}|i|we) )?(?:have |has |'ve )?(?:just )?(withdrew|withdrawn|withdraw|took out|take out|drew out|got|exchanged|changed|added|add|topped up(?: with)?) (.+)$`)))) {
    const money = readMoney(m[3]);
    const about = /\b(?:cash|atm|cash ?machine|cashpoint|bank|exchange)\b/.test(m[3]) || /withdr|took out|take out|drew out|exchanged/.test(m[2]);
    if (money && about) {
      const from = (m[3].match(/\b(?:from|at) (?:the |an? )?(atm|cash ?machine|cashpoint|bank|exchange|airport)\b/) || [])[1] || '';
      return { kind: 'cash-add', person: named(m[1]) || self, ...money, note: from ? `From the ${from === 'atm' ? 'cash machine' : from}` : '' };
    }
  }
  // "gave Sam 50 pounds", "Alex handed Sam £40 in cash"
  if ((m = text.match(new RegExp(`^(?:(${names}|i) )?(?:have |has |'ve )?(?:just )?(?:gave|given|handed|passed) (${names}) (.+)$`)))) {
    const money = readMoney(m[3]);
    const to = named(m[2]);
    const from = named(m[1]) || people.find((p) => p !== to) || self;
    if (money && to && from !== to) return { kind: 'cash-give', from, to, ...money };
  }
  // "I have 80 pounds in cash", "Sam has £60 cash left"
  if ((m = text.match(new RegExp(`^(?:(${names}|i|we) )?(?:have|has|'ve got|got) (.+?) (?:in |of )?cash(?: left| now| on (?:me|her|him))?$`)))) {
    const money = readMoney(m[2]);
    if (money) return { kind: 'cash-count', person: named(m[1]) || self, ...money };
  }
  return null;
}

const TICK_START = /^(?:please )?(?:mark|tick(?: off)?|check(?: off)?|checked|done(?: with)?|finished|finish|completed?|did|visited|saw|seen|packed|booked|bought|we(?: have|'ve)? (?:did|done|finished|completed|seen|saw|visited|packed|booked|been to)|i(?: have|'ve)? (?:did|done|finished|completed|seen|saw|visited|packed|booked|been to)) /;
const TICK_END = / (?:is |are |was |as |all )?(?:now )?(?:done|finished|completed?|ticked(?: off)?|checked(?: off)?|sorted)$/;
const UNTICK_START = /^(?:untick|uncheck|unmark|undo|not done|didn't do|did not do|skip(?:ped)?|we skipped|missed|we missed) /;
const UNTICK_END = / (?:is |are |was |as )?(?:not done|not finished|undone|unticked|unchecked)$/;

function candidates(phrase, ctx, wantDone) {
  const out = [];
  for (const p of ctx.plan || []) {
    let s = matchScore(phrase, p.title);
    if (!s) continue;
    if (p.date === ctx.today) s += 0.06;                 // today's plans are the likeliest
    if (!!p.done === wantDone) s -= 0.12;                // already in that state
    out.push({ type: 'plan', id: p.id, title: p.title, date: p.date, time: p.time || '', done: !!p.done, score: s });
  }
  for (const it of ctx.items || []) {
    let s = matchScore(phrase, it.item);
    if (!s) continue;
    if (!!it.done === wantDone) s -= 0.12;
    out.push({ type: 'item', id: it.id, title: it.item, list: it.list, done: !!it.done, score: s });
  }
  return out.filter((c) => c.score >= 0.5).sort((a, b) => b.score - a.score).slice(0, 4);
}

function readTick(text, ctx) {
  let done = true, phrase = null;
  if (UNTICK_START.test(text)) { done = false; phrase = text.replace(UNTICK_START, ''); }
  else if (UNTICK_END.test(text)) { done = false; phrase = text.replace(UNTICK_END, ''); }
  else if (TICK_START.test(text)) phrase = text.replace(TICK_START, '');
  else if (TICK_END.test(text)) phrase = text.replace(TICK_END, '');
  if (phrase == null) return null;
  phrase = phrase.replace(TICK_END, '').replace(/^(?:off|as) /, '').trim();
  if (!phrase) return null;
  return { kind: 'tick', done, phrase, matches: candidates(phrase, ctx, done) };
}

/** "Pack two towels in the brown suitcase", for a bag that exists. What goes in is read by packtext.js. */
function readPack(text, ctx) {
  for (const b of ctx.bags || []) {
    const name = tidy(b.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = name && text.match(new RegExp(`^(?:please )?(?:pack|put|add) (.+?) (?:in|into|inside|to|of) (?:the |my |our )?${name}$`));
    if (m) return { kind: 'pack', bag: b.id, text: m[1] };
  }
  return null;
}

const LIST_WORDS = [[/pack(?:ing)?(?: list)?/, 'Packing'], [/(?:to ?do|todo|pre-?trip|before (?:the )?trip)(?: list)?/, 'Pre-trip'], [/(?:today'?s?|the day'?s?|daily)(?: check)?(?: ?list)?/, 'day'], [/check ?list|list/, 'Pre-trip']];

function readItem(text) {
  let m;
  if ((m = text.match(/^(?:remember to |don't forget to |remind (?:me|us) to )(.+)$/))) return { kind: 'item', list: 'Pre-trip', text: m[1] };
  if ((m = text.match(/^(?:we need to |need to |must )?pack (?:the |a |an |some |my |our )?(.+)$/))) return { kind: 'item', list: 'Packing', text: m[1] };
  if ((m = text.match(/^(?:to ?do|todo)[: ]+(.+)$/))) return { kind: 'item', list: 'Pre-trip', text: m[1] };
  for (const [re, list] of LIST_WORDS) {
    const full = new RegExp(`^(?:add |put )?(.+?) (?:to|on|in|onto) (?:the |my |our )?${re.source}$`);
    if ((m = text.match(full))) return { kind: 'item', list, text: m[1].replace(/^(?:a|an|the|some) /, '') };
  }
  return null;
}

function readPlan(text, ctx) {
  const m = text.match(/^(?:add|plan|schedule|book in|put in)(?: (?:a|an|the))?(?: (?:new )?plan(?: for)?)? (.+)$/);
  if (!m) return null;
  let body = m[1].replace(/ (?:to|in|on) (?:the |our |my )?(?:plan|itinerary|schedule)\b/, '').trim();
  const t = findTime(body);
  const d = findDay(t.rest, ctx);
  const title = d.rest.replace(/^(?:for|a|an|the) /, '').replace(/ (?:at|on|for)$/, '').trim();
  if (!title) return null;
  return { kind: 'plan', title: title[0].toUpperCase() + title.slice(1), date: d.date, time: t.time };
}

/** "edit day 3", "rewrite Thursday's plan", "redo today": opens that day to be written out in full. */
function readDay(text, ctx) {
  const m = text.match(/^(?:edit|rewrite|redo|re-?plan|rework|change|write(?: out)?|plan(?: out)?) (.+)$/);
  if (!m) return null;
  const d = findDay(m[1].replace(/'s\b/g, ''), ctx);
  if (!d.said && !/\b(?:day|plan|itinerary|schedule)\b/.test(m[1])) return null;
  const rest = d.rest.replace(/\b(?:the|my|our|whole|complete|full|entire|plan|itinerary|schedule|day|for|of|on)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  if (rest) return null;                                   // "change dinner plan" is about one plan, not the day
  return { kind: 'day', date: d.date, said: d.said };
}

const TABS = [[/today|home/, 'today'], [/plan|itinerary|schedule/, 'plan'], [/(?:check)?lists?|packing|to ?do/, 'lists'], [/docs?|documents?|files?|bookings?|tickets?/, 'docs'], [/money|expenses?|spending|budget/, 'money'], [/settings?/, 'settings']];

/**
 * Works out what a command means.
 * ctx: { me, today, days: [{date, day}], plan: [{id, date, time, title, done}], items: [{id, list, item, done}], bags: [{id, name}], people: [a, b], categories: [] }
 * Returns one of:
 *   { kind: 'tick', done, phrase, matches: [{ type: 'plan' | 'item', id, title, ... }] }   (matches may be empty)
 *   { kind: 'expense', amount, currency, desc, category, paidBy, method, date }
 *   { kind: 'plan', title, date, time }
 *   { kind: 'item', list: 'Packing' | 'Pre-trip' | 'day', text }
 *   { kind: 'pack', bag, text }   (put something in a bag; `bag` is its id)
 *   { kind: 'cash' } | { kind: 'cash-add', person, amount, currency, note } | { kind: 'cash-give', from, to, amount, currency } | { kind: 'cash-count', person, amount, currency }
 *   { kind: 'day', date, said }   (open that day to edit it as a whole; `said` is false when no day was named)
 *   { kind: 'go', tab } | { kind: 'next' } | { kind: 'review' } | { kind: 'none' }
 */
export function parseCommand(input, ctx) {
  const r = understand(input, ctx);
  // Names keep the capitals they were typed or dictated with ("Lunch at Tesco", not "Lunch at tesco").
  const recase = (part) => {
    const low = String(input).toLowerCase();
    const at = part ? low.indexOf(part.toLowerCase()) : -1;
    if (at < 0) return part;
    const found = String(input).slice(at, at + part.length);
    return found[0].toUpperCase() + found.slice(1);
  };
  if (r.kind === 'expense') r.desc = recase(r.desc);
  if (r.kind === 'plan') r.title = recase(r.title);
  if (r.kind === 'item' || r.kind === 'pack') r.text = recase(r.text);
  return r;
}

function understand(input, ctx) {
  const text = wordsToNumbers(tidy(input));
  if (!text) return { kind: 'none' };
  let m;
  if (/^(?:what(?:'s| is)(?: on)? next|what(?:'s| is) (?:happening )?now|next)$/.test(text)) return { kind: 'next' };
  if (/^(?:did we do (?:it|everything)(?: all)?|review|what did we miss|show (?:the )?review)$/.test(text)) return { kind: 'review' };
  if ((m = text.match(/^(?:open|show|go to|take me to)(?: the| my| our)? (.+)$/))) {
    const tab = TABS.find(([re]) => new RegExp(`^(?:${re.source})$`).test(m[1]));
    if (tab) return { kind: 'go', tab: tab[1] };
  }
  const pack = readPack(text, ctx);
  if (pack) return pack;
  const day = readDay(text, ctx);
  if (day) return day;
  const cash = readCash(text, ctx);
  if (cash) return cash;
  const expense = readExpense(text, ctx);
  if (expense) return expense;
  const item = readItem(text);
  if (item) { item.text = item.text[0].toUpperCase() + item.text.slice(1); return item; }
  const tick = readTick(text, ctx);
  if (tick) return tick;
  const plan = readPlan(text, ctx);
  if (plan) return plan;
  // No verb at all: if it names something in the plan or a list, offer to tick it.
  const loose = candidates(text, ctx, true).filter((c) => c.score >= 0.72);
  if (loose.length) return { kind: 'tick', done: true, phrase: text, matches: loose, guessed: true };
  return { kind: 'none' };
}
