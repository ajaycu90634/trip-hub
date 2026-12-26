// Search across the trip: expenses, files, bookings, the plan and the checklists.
// Pure logic, so it can be tested with `node --test`. The screen is in searchui.js.
import { wordLike } from './commands.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const KINDS = ['expense', 'file', 'booking', 'plan', 'item'];

/** Words a date can be searched by: "25", "feb", "february", "thu", "thursday", "2027-02-25". */
function dateWords(iso) {
  if (!iso) return [];
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return [];
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return [String(iso).slice(0, 10), String(d), MONTHS[m - 1], MONTHS[m - 1].slice(0, 3), WEEKDAYS[wd], WEEKDAYS[wd].slice(0, 3), String(y)];
}

/** Ways an amount can be typed: "12.5", "12.50", "12". */
function amountWords(n) {
  const v = Number(n) || 0;
  return v ? [...new Set([String(v), v.toFixed(2), String(Math.trunc(v))])] : [];
}

const lower = (s) => String(s ?? '').toLowerCase().replace(/[’‘`]/g, "'");
const wordsOf = (s) => lower(s).split(/[^a-z0-9.'-]+/).filter(Boolean);

function entry(kind, id, title, texts, extra = {}) {
  const hay = lower([title, ...texts].filter(Boolean).join(' '));
  return { kind, id, title: String(title || ''), titleLow: lower(title), titleWords: wordsOf(title), hay, words: wordsOf(hay), ...extra };
}

/**
 * Everything that can be searched, as one flat list.
 * data: { expenses, docs, bookings, plan, items, listNames } with deleted records already left out.
 * A packing item may carry `where`, the bag and place it is in, so "brown suitcase" finds what is inside.
 */
export function buildIndex({ expenses = [], docs = [], bookings = [], plan = [], items = [], listNames = {} } = {}) {
  const out = [];
  for (const e of expenses) {
    const settle = e.category === 'Settlement';
    out.push(entry('expense', e.id, e.desc || e.category || 'Expense',
      [e.category, e.paidBy, e.method, e.city, e.note, settle ? 'settlement settle paid back' : 'expense', e.currency === 'INR' ? 'rupees inr' : 'pounds gbp',
        ...amountWords(e.amount), ...dateWords(e.date), e.receipt ? 'receipt photo' : ''], { date: e.date || '', at: e.created || e.at || 0 }));
  }
  for (const d of docs) {
    const added = d.added ? new Date(d.added).toISOString().slice(0, 10) : '';
    out.push(entry('file', d.id, d.name, [d.category, 'file document', /^image\//.test(d.type || '') ? 'photo image picture' : '', /pdf/i.test(d.type || d.name || '') ? 'pdf' : '', ...dateWords(added)], { date: added, at: d.added || 0 }));
  }
  for (const b of bookings) {
    out.push(entry('booking', b.id, b.item, [b.type, b.provider, b.status, b.ref, b.notes, 'booking reservation', ...amountWords(b.amount), ...dateWords(b.date)], { date: b.date || '', at: 0 }));
  }
  for (const p of plan) {
    out.push(entry('plan', p.id, p.title, [p.details, p.type, p.time, 'plan', ...dateWords(p.date)], { date: p.date || '', at: 0 }));
  }
  for (const i of items) {
    out.push(entry('item', i.id, i.item, [listNames[i.list] || i.list, i.owner, i.note, i.where, 'checklist list', ...dateWords(i.date)], { date: i.date || '', at: i.at || 0 }));
  }
  return out;
}

/** The words of a query, with currency signs and commas dropped: "£12.50 Lunch" -> ["12.50", "lunch"]. */
export function queryTokens(query) {
  return lower(query).replace(/[£₹$,]/g, ' ').split(/\s+/).map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')).filter(Boolean);
}

function tokenScore(tok, e) {
  if (/^\d+(\.\d+)?$/.test(tok)) {
    // A number must start a word, so "12" finds £12.50 and the 12th but not the 12 inside 2027-02-12.
    if (e.words.includes(tok)) return 3;
    return e.words.some((w) => w.startsWith(tok)) ? 2 : 0;
  }
  if (e.titleLow.includes(tok)) return e.titleWords.some((w) => w.startsWith(tok)) ? 5 : 4;
  if (e.hay.includes(tok)) return e.words.some((w) => w.startsWith(tok)) ? 3 : 2;
  // A letter or two out, as happens when typing fast or dictating.
  if (tok.length >= 4 && e.words.some((w) => wordLike(tok, w) >= 0.7 && Math.abs(w.length - tok.length) <= 2)) return 1;
  return 0;
}

/**
 * Finds entries that match every word of the query. Best matches first, then the most recent.
 * Returns [{ ...entry, score }].
 */
export function runSearch(entries, query, kind = 'all') {
  const tokens = queryTokens(query);
  if (!tokens.length) return [];
  const phrase = tokens.join(' ');
  const out = [];
  for (const e of entries) {
    if (kind !== 'all' && e.kind !== kind) continue;
    let score = 0;
    let ok = true;
    for (const t of tokens) {
      const s = tokenScore(t, e);
      if (!s) { ok = false; break; }
      score += s;
    }
    if (!ok) continue;
    // The words together, in order, count for more than the same words scattered about.
    if (tokens.length > 1) score += e.titleLow.includes(phrase) ? 4 : e.hay.includes(phrase) ? 3 : 0;
    out.push({ ...e, score });
  }
  return out.sort((a, b) => b.score - a.score || (b.date || '').localeCompare(a.date || '') || b.at - a.at || a.title.localeCompare(b.title));
}
