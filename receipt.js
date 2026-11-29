// Works out the total, date and shop name from the text read off a receipt photo.
// Pure functions with no browser dependencies, so they can be tested on their own.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';

// A price with two decimals. Text recognition often reads "." as "," and adds stray spaces.
// Not part of a date (26.02.27), a time (12.30pm), a percentage or a weight.
const AMOUNT_SRC = String.raw`(?<![\d.,:\/-])(£|€|\$|₹|GBP|INR|Rs\.?)?\s?(\d{1,3}(?:,\d{2,3})+|\d{1,6})\s?[.,]\s?(\d{2})(?![.,:\/-]?\d)(?!\s?(?:%|(?:kg|g|ml|l|lb|oz|cl|mm|cm|am|pm)\b))`;
// A whole-number amount, accepted only next to a currency mark or on a "total" line.
const WHOLE_MARKED = /(£|₹|GBP|INR|Rs\.?)\s?(\d{1,3}(?:,\d{2,3})+|\d{1,6})(?![\d.,])/i;
const WHOLE_AT_END = /(?<![\d.,:\/-])(\d{1,3}(?:,\d{2,3})+|\d{2,6})\s*$/;

const STRONG = /\b(grand\s*t[o0]ta[l1i]|t[o0]ta[l1i]\s*(to\s*pay|due|payable|paid|amount|charged?|gbp|inr|incl?\.?(uding)?\s*(vat|tax|gst))|amount\s*(due|paid|payable|to\s*pay|charged)|balance\s*(due|to\s*pay)|to\s*pay|net\s*(payable|amount|t[o0]ta[l1i])|bill\s*(amount|t[o0]ta[l1i])|invoice\s*t[o0]ta[l1i]|payment\s*(t[o0]ta[l1i]|amount))\b/i;
const TOTAL = /\bt[o0]ta[l1i]\b/i;
const NOT_TOTAL = /\b(sub\s*-?\s*t[o0]ta[l1i]|t[o0]ta[l1i]\s*(items?|qty|quantity|savings?|saved|discounts?|vat|tax|gst|points|number|units|excl|before)|(vat|tax|gst|items?|savings?|discounts?|points)\s*t[o0]ta[l1i])\b/i;
const CARD = /\b(visa|master\s*card|maestro|amex|american\s*express|debit|credit|card|contactless|rupay|upi|apple\s*pay|google\s*pay)\b/i;
const SKIP = /\b(change|cash\s*back|cashback|tender(ed)?|cash|vat|tax|gst|cgst|sgst|discounts?|savings?|saved|rounding|tip|gratuity|service|deposit|points|voucher|coupon)\b/i;

const toNumber = (whole, dec = '00') => Number(whole.replace(/,/g, '') + '.' + dec);

/** Every price on a line, left to right. */
export function amountsIn(line) {
  const out = [];
  for (const m of line.matchAll(new RegExp(AMOUNT_SRC, 'gi'))) {
    const n = toNumber(m[2], m[3]);
    if (n > 0 && n < 1e6) out.push(n);
  }
  return out;
}

function wholeAmount(line) {
  const m = line.match(WHOLE_MARKED) || line.match(WHOLE_AT_END);
  if (!m) return null;
  const n = toNumber(m[m.length - 1]);
  return n > 0 && n < 1e6 ? n : null;
}

function scoreLine(line) {
  if (NOT_TOTAL.test(line)) return 10;
  if (STRONG.test(line)) return 100;
  if (TOTAL.test(line)) return 80;
  if (SKIP.test(line)) return 5;
  if (CARD.test(line)) return 60;
  return 20;
}

/**
 * Finds the amount paid. Returns { amount, confidence, candidates }.
 * confidence: 'high' (a total line was found), 'medium' (a card payment line), 'low' (a guess).
 */
export function findTotal(lines) {
  const found = [];
  lines.forEach((line, i) => {
    const score = scoreLine(line);
    let nums = amountsIn(line);
    if (!nums.length && score >= 80) {
      // "TOTAL" on its own line with the figure on the next one, or a total with no pence.
      for (const next of [lines[i + 1], lines[i + 2]]) {
        if (!next || /[a-z]{3,}/i.test(next.replace(/gbp|inr|rs/gi, ''))) continue;
        const n = amountsIn(next);
        if (n.length) { nums = [n[n.length - 1]]; break; }
      }
      if (!nums.length) { const w = wholeAmount(line); if (w != null) nums = [w]; }
    }
    if (nums.length) found.push({ amount: nums[nums.length - 1], score, i });
  });
  if (!found.length) return { amount: null, confidence: 'low', candidates: [] };

  const best = (list) => list.reduce((a, b) => (b.score > a.score || (b.score === a.score && b.amount > a.amount) ? b : a));
  const keyed = found.filter((f) => f.score >= 60);
  const pick = keyed.length ? best(keyed) : best(found.filter((f) => f.score === 20).length ? found.filter((f) => f.score === 20) : found);
  const biggestItem = Math.max(0, ...found.filter((f) => f.score === 20).map((f) => f.amount));
  let confidence = pick.score >= 80 ? 'high' : pick.score === 60 ? 'medium' : 'low';
  if (confidence === 'high' && pick.amount < biggestItem) confidence = 'low';

  const seen = new Set([pick.amount]);
  const candidates = [];
  for (const f of [...found].sort((a, b) => b.score - a.score || b.amount - a.amount)) {
    if (seen.has(f.amount)) continue;
    seen.add(f.amount);
    candidates.push(f.amount);
  }
  return { amount: pick.amount, confidence, candidates: candidates.slice(0, 5) };
}

const pad = (n) => String(n).padStart(2, '0');
function validDate(y, m, d) {
  if (y < 100) y += 2000;
  if (y < 2015 || y > 2045 || m < 1 || m > 12 || d < 1) return null;
  if (d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** The receipt's date as YYYY-MM-DD, read day-first as in the UK and India. Never later than tomorrow. */
export function findDate(text, today = '') {
  const hits = [];
  const add = (index, iso) => { if (iso) hits.push({ index, iso }); };
  for (const m of text.matchAll(/(?<!\d)(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})(?!\d)/g)) add(m.index, validDate(+m[1], +m[2], +m[3]));
  for (const m of text.matchAll(/(?<![\d.])(\d{1,2})[\/.-](\d{1,2})[\/.-](20\d{2}|\d{2})(?!\d)/g)) add(m.index, validDate(+m[3], +m[2], +m[1]));
  for (const m of text.matchAll(new RegExp(String.raw`(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s.-]?(${MONTH_RE})[a-z]*[\s.,'-]{0,2}(20\d{2}|\d{2})(?!\d)`, 'gi'))) add(m.index, validDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]));
  for (const m of text.matchAll(new RegExp(String.raw`\b(${MONTH_RE})[a-z]*\.?\s?(\d{1,2})(?:st|nd|rd|th)?,?\s?(20\d{2})(?!\d)`, 'gi'))) add(m.index, validDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]));
  hits.sort((a, b) => a.index - b.index);
  if (!today) return hits[0]?.iso || null;
  const limit = new Date(Date.parse(today + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  return hits.find((x) => x.iso <= limit)?.iso || null;
}

const NOT_A_NAME = /\b(receipt|invoice|vat|tax|tel|phone|www|http|thank|welcome|date|time|order|table|customer|copy|cashier|served|store\s*(no|number)|gstin|reg(istered)?\s*(no|office))\b/i;

/** Drops one- or two-character scraps at either end of a line: marks read off the paper's edge. */
function trimEdges(line) {
  const parts = line.split(/\s{2,}/).filter(Boolean);
  while (parts.length > 1 && parts[0].length <= 2) parts.shift();
  while (parts.length > 1 && parts[parts.length - 1].length <= 2) parts.pop();
  return parts.join(' ');
}

/** The shop or restaurant name: the first line near the top that reads like a name. */
export function findMerchant(lines) {
  for (const raw of lines.slice(0, 8)) {
    const s = trimEdges(raw).replace(/[^A-Za-z0-9&'’.\- ]/g, ' ').replace(/\s+/g, ' ').trim();
    const letters = (s.match(/[A-Za-z]/g) || []).length;
    if (letters < 3 || letters / s.length < 0.6) continue;
    const words = s.split(' ');
    if (letters / words.length < 2.6) continue; // a row of scraps, not a name
    if (NOT_A_NAME.test(s) || amountsIn(raw).length) continue;
    const name = s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-&'’])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : s;
    return name.slice(0, 40).trim();
  }
  return '';
}

export function findCurrency(text) {
  const gbp = (text.match(/£|\bGBP\b/g) || []).length;
  const inr = (text.match(/₹|\bINR\b|\bRs\b\.?|\bGSTIN\b|\b[CS]GST\b/gi) || []).length;
  if (inr > gbp) return 'INR';
  return gbp ? 'GBP' : null;
}

const CATEGORY_HINTS = [
  ['Trains', /\b(lner|scotrail|trainline|railway|rail|train|gwr|avanti)\b/i],
  ['Local transport', /\b(tfl|transport for london|oyster|uber|bolt|taxi|cab|bus|tram|underground|parking|stagecoach)\b/i],
  ['Flights', /\b(airways|airlines?|boarding)\b/i],
  ['Hotels', /\b(hotel|inn|hostel|lodge|guest\s*house)\b/i],
  ['Tours', /\b(tours?|excursion|cruise)\b/i],
  ['Attractions', /\b(castle|museum|gallery|palace|abbey|cathedral|admission|entry|exhibition|zoo)\b/i],
  ['Food', /\b(tesco|sainsbury'?s?|asda|morrisons|waitrose|aldi|lidl|co-?op|pret|costa|starbucks|nero|greggs|mcdonald'?s?|kfc|subway|nando'?s?|wagamama|restaurant|cafe|café|coffee|bistro|kitchen|pizza|burger|bakery|bar|pub|grill|diner|tea|food|eat|sandwich|chips|lunch|dinner|breakfast)\b/i],
  ['Shopping', /\b(boots|primark|souvenirs?|gifts?|store|shop|pharmacy|chemist|books?)\b/i],
];

/** A likely spending category, chosen only from the categories the trip actually has. */
export function guessCategory(text, categories = []) {
  const byName = new Map(categories.map((c) => [c.toLowerCase(), c]));
  for (const [name, re] of CATEGORY_HINTS) {
    if (byName.has(name.toLowerCase()) && re.test(text)) return byName.get(name.toLowerCase());
  }
  return null;
}

/** Everything the expense form needs from a receipt's text. */
export function parseReceipt(text, { today = '', categories = [] } = {}) {
  const clean = String(text || '').replace(/\r/g, '');
  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);
  const total = findTotal(lines);
  const merchant = findMerchant(lines);
  return {
    amount: total.amount,
    confidence: total.confidence,
    candidates: total.candidates,
    currency: findCurrency(clean),
    date: findDate(clean, today),
    merchant,
    category: guessCategory(clean, categories),
    lines: lines.length,
  };
}
