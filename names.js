// Dictation often spells a name its own way. This puts the travellers' names back the way the trip has them,
// and leaves every other word alone. No browser APIs here, so it can be tested with `node --test`.

/** How a name sounds, roughly: "ee", "ea", "ie", "y", "i" and "e" are one sound, and so are "ay" and "ai" at the end. */
function sound(word) {
  let w = word.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const end = /(?:a[iy]|e[iy]|ae)$/.test(w) ? 'AY' : '';
  if (end) w = w.slice(0, -2);
  return w.replace(/ph/g, 'f').replace(/ea(?=[^aeiouy])|[eiy]+/g, 'i').replace(/(.)\1+/g, '$1') + end;
}
/** The same sound without an "r" or "l" straight after the first letter, which dictation tends to lose. */
const softer = (s) => s.replace(/^([bcdfgkpst])[rl]/, '$1');

/** 'same' when a word sounds like the name, 'close' when it only lacks the "r" or "l", '' when it is another word. */
export function soundsLike(word, name) {
  const a = sound(word), b = sound(name);
  if (a.length < 4 || b.length < 4) return ''; // too short to be sure
  if (a === b) return 'same';
  return a === softer(b) ? 'close' : '';
}

const WORD = /(?<![\p{L}\p{N}@/_])\p{L}{4,}(?![\p{L}\p{N}@/_]|\.\p{L})/gu;

/** Corrects the travellers' names in a text. Web addresses, words in capitals and other people's full names stay as they are. */
export function fixNames(text, people = []) {
  const names = people.filter((p) => /^\p{L}{4,}$/u.test(p || ''));
  const s = String(text ?? '');
  if (!names.length || !s) return s;
  return s.replace(WORD, (w, at) => {
    if (w === w.toUpperCase() || names.some((n) => n.toLowerCase() === w.toLowerCase())) return w;
    const capital = /^\p{Lu}/u.test(w);
    for (const n of names) {
      const how = soundsLike(w, n);
      if (how === 'same' && (capital || n.length >= 5)) return n;
      // Less sure, so only for a word written as a name that is not the first half of someone else's.
      if (how === 'close' && capital && !/^(?:['’]s)?[ \t]+\p{Lu}/u.test(s.slice(at + w.length))) return n;
    }
    return w;
  });
}

/** The parts of each kind of record that people write in themselves. */
const WRITTEN = { items: ['item', 'note'], plan: ['title', 'details'], expenses: ['desc', 'note'], cash: ['note'] };

/** A record with the names in it corrected. The same record comes back when there was nothing to correct. */
export function fixRecord(kind, rec, people) {
  if (!rec || rec.deleted) return rec;
  const part = (from, keys) => {
    const out = {};
    for (const k of keys) if (typeof from[k] === 'string') { const next = fixNames(from[k], people); if (next !== from[k]) out[k] = next; }
    return Object.keys(out).length ? { ...from, ...out } : from;
  };
  if (kind === 'bookings') { const fields = part(rec.fields || {}, ['item', 'notes']); return fields === rec.fields || !rec.fields ? rec : { ...rec, fields }; }
  return part(rec, WRITTEN[kind] || []);
}
