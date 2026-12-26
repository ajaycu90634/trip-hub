// A locked inbox beside the synced copy, so a packing list can be sent to the phones from the computer.
// The phones make a pair of keys: the open half is stored as it is, the secret half is locked with the
// setup code. Anyone who can write to the private repository can put something in; only the phones can read it.
// Only packing things are taken from it, and a change made on a phone always wins over an older one from here.
// Works in a browser and in Node, so it can be tested without a phone.
import { seal, open, toB64, fromB64, SyncError } from './synccore.js';
import { matchUp } from './packtext.js';

export const KEY_FILE = 'inbox/key.json';
export const MAIL_FILE = 'inbox/packing.json';
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const enc = new TextEncoder();
const dec = new TextDecoder();

/* ---------- locking ---------- */

/** A new pair of keys, as the text to store. */
export async function makeKeys(secret) {
  const pair = await crypto.subtle.generateKey(CURVE, true, ['deriveBits']);
  const { x, y } = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return JSON.stringify({ format: 'triphub-inbox-key', v: 1, x, y, locked: await seal({ d }, secret) });
}
function readKeyFile(text) {
  let k;
  try { k = JSON.parse(text); } catch { k = null; }
  if (k?.format !== 'triphub-inbox-key' || !k.x || !k.y || !k.locked) throw new SyncError('key', 'This is not a Trip Hub inbox key.');
  return k;
}
/** The secret half. Throws a SyncError of kind 'key' when it was locked with another setup code. */
export async function openKeys(text, secret) {
  const { x, y, locked } = readKeyFile(text);
  const { d } = await open(locked, secret);
  return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, d }, CURVE, false, ['deriveBits']);
}

async function boxKey(priv, pub, salt) {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('triphub-inbox-v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const openHalf = (jwk) => crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, CURVE, true, []);

/** Locks an object so that only the phones can read it. `keyText` is the stored key file. */
export async function sealMail(obj, keyText) {
  const to = await openHalf(readKeyFile(keyText));
  const own = await crypto.subtle.generateKey(CURVE, true, ['deriveBits']);
  const { x, y } = await crypto.subtle.exportKey('jwk', own.publicKey);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await boxKey(own.privateKey, to, salt), enc.encode(JSON.stringify(obj)));
  return JSON.stringify({ format: 'triphub-inbox', v: 1, x, y, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(data)) });
}
/** Reverses sealMail with the secret half from openKeys. */
export async function openMail(text, priv) {
  try {
    const m = JSON.parse(text);
    if (m.format !== 'triphub-inbox') throw new Error('format');
    const key = await boxKey(priv, await openHalf(m), fromB64(m.salt));
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(m.iv) }, key, fromB64(m.data))));
  } catch { throw new SyncError('key', 'What is in the inbox was locked for other phones.'); }
}

/* ---------- what is taken from it ---------- */

const text = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Only bags, packing items and their ticks, with nothing dated in the future. Everything else is dropped. */
export function onlyPacking(data, now = Date.now()) {
  const when = (v) => Math.min(now, Math.max(1, Number(v) || 1));
  const list = (v) => (Array.isArray(v) ? v.slice(0, 500) : []).filter((r) => r && typeof r === 'object' && text(r.id, 80));
  const bags = list(data?.bags).filter((b) => text(b.name)).map((b) => ({
    id: text(b.id, 80), name: text(b.name, 60), kind: text(b.kind, 20) || 'Suitcase', color: text(b.color, 20), size: text(b.size, 20), brand: text(b.brand, 60), owner: text(b.owner, 40) || 'Both', created: when(b.created), at: when(b.at) }));
  const items = list(data?.items).filter((i) => text(i.item)).map((i) => {
    const rec = { id: text(i.id, 80), list: 'Packing', date: '', item: text(i.item), owner: text(i.owner, 40) || 'Both', created: when(i.created), at: when(i.at) };
    if (text(i.note)) rec.note = text(i.note);
    if (Number(i.qty) > 1) rec.qty = Math.min(99, Math.round(Number(i.qty)));
    if (text(i.bag, 80)) { rec.bag = text(i.bag, 80); if (text(i.spot, 40)) rec.spot = text(i.spot, 40); }
    // When each part was last changed on the computer, for things the phones have already.
    const when_ = Object.fromEntries(['item', 'note', 'qty', 'owner', 'spot'].filter((f) => Number(i.when?.[f]) > 0).map((f) => [f, when(i.when[f])]));
    if (Object.keys(when_).length) rec.when = when_;
    return rec;
  });
  const ids = new Set(items.map((i) => i.id));
  return { bags, items, checks: list(data?.checks).filter((c) => ids.has(c.id)).map((c) => ({ id: c.id, done: !!c.done, at: when(c.at) })) };
}

/** What the computer changed in a thing this phone has already. A change made here later stays, and so does a removal. */
function patch(cur, rec, bagId) {
  if (cur.deleted) return null;
  const out = { ...cur };
  let at = 0;
  for (const [f, when] of Object.entries(rec.when || {})) {
    if (when <= (Number(cur.at) || 0) || (f === 'spot' && cur.bag !== bagId)) continue;
    out[f] = rec[f] ?? (f === 'owner' ? 'Both' : '');
    at = Math.max(at, when);
  }
  return at ? { ...out, at } : null;
}

/**
 * Fits what was sent to what this phone has. Things it has are only changed where the computer changed them since.
 * When it has a bag of the same name that was made by hand, things go into that one, and nothing is added twice.
 */
export function fitBags(mail, { bags = [], items = [] } = {}) {
  const have = new Map(items.map((i) => [i.id, i]));
  const known = new Set(bags.map((b) => b.id));
  const out = { bags: [], items: [], checks: [] };
  const drop = new Set();
  const plain = ({ when, ...rec }) => rec;
  const groups = [...mail.bags.map((bag) => [bag, mail.items.filter((i) => i.bag === bag.id)]), [null, mail.items.filter((i) => !mail.bags.some((b) => b.id === i.bag))]];
  for (const [bag, mine] of groups) {
    const own = !bag || known.has(bag.id) ? null : bags.find((b) => !b.deleted && b.name.toLowerCase() === bag.name.toLowerCase());
    if (bag && !own) out.bags.push(bag);
    const bagId = own ? own.id : bag?.id;
    const fresh = [];
    for (const rec of mine) {
      const cur = have.get(rec.id);
      if (!cur) { fresh.push(rec); continue; }
      const next = patch(cur, rec, bagId);
      if (next) out.items.push(next);
    }
    if (!own) { out.items.push(...fresh.map(plain)); continue; }
    const sent = new Set(mine.map((i) => i.id));
    const there = items.filter((i) => i.bag === own.id && !i.deleted && !sent.has(i.id));
    for (const r of matchUp(fresh.map((i) => ({ ...i, qty: i.qty || 1, note: i.note || '', spot: i.spot || '', owner: i.owner === 'Both' ? '' : i.owner })), there)) {
      const rec = fresh.find((i) => i.id === r.id);
      if (r.status === 'new') { out.items.push({ ...plain(rec), bag: own.id }); continue; }
      drop.add(r.id);
      if (r.status === 'changed' && rec.at > (Number(r.was.at) || 0)) out.items.push({ ...r.was, ...r.fields, at: rec.at });
    }
  }
  out.checks = mail.checks.filter((c) => !drop.has(c.id));
  return out;
}

/* ---------- one look at the inbox ---------- */

/**
 * Makes the keys the first time, then fetches what is in the inbox when it changed.
 * remote: getFile(path, etag), putFile, statFile. memory: { priv, tag }, kept by the caller while the app is open.
 * Returns the packing things to merge, or null when there is nothing new.
 */
export async function lookInInbox({ remote, secret, memory }) {
  if (!memory.priv) {
    for (let attempt = 0; attempt < 3 && !memory.priv; attempt++) {
      const got = await remote.getFile(KEY_FILE);
      if (!got.missing) {
        try { memory.priv = await openKeys(got.text, secret); break; }
        catch { /* locked with an earlier setup code, or damaged: replaced below */ }
      }
      const { sha } = got.missing ? { sha: '' } : await remote.statFile(KEY_FILE);
      const fresh = await makeKeys(secret);
      const put = await remote.putFile(KEY_FILE, fresh, sha);
      if (!put.conflict) memory.priv = await openKeys(fresh, secret); // on a conflict the other phone was first: look again
    }
    if (!memory.priv) return null;
  }
  const got = await remote.getFile(MAIL_FILE, memory.tag);
  if (got.unchanged || got.missing) return null;
  memory.tag = got.etag || '';
  try { return onlyPacking(await openMail(got.text, memory.priv)); }
  catch (err) { if (err instanceof SyncError && err.kind === 'key') return null; throw err; }
}
