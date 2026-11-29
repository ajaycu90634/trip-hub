// The parts of sync that do not depend on the app's screens or storage:
// locking the data so only the two phones can read it, talking to the private GitHub
// repository that holds the locked copy, and one round of "fetch, merge, send".
// Works in a browser and in Node, so it can be tested without a phone.

const enc = new TextEncoder();
const dec = new TextDecoder();

export class SyncError extends Error {
  /** kind: 'auth' | 'missing' | 'forbidden' | 'rate' | 'server' | 'network' | 'key' | 'busy' | 'code' */
  constructor(kind, message) { super(message); this.name = 'SyncError'; this.kind = kind; }
}

/* ---------- bytes ---------- */

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(b64) {
  const s = atob(String(b64).replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function through(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
const canZip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

/* ---------- locking and unlocking ---------- */

// The key comes from the setup code itself, so both phones need the same code and nothing else.
async function keyFrom(secret) {
  const hash = await crypto.subtle.digest('SHA-256', enc.encode('triphub-sync-v1|' + secret));
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Turns an object into locked text (compressed, then encrypted with AES-256-GCM). */
export async function seal(obj, secret) {
  let bytes = enc.encode(JSON.stringify(obj));
  const z = canZip() ? 1 : 0;
  if (z) bytes = await through(bytes, new CompressionStream('gzip'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(secret), bytes));
  return JSON.stringify({ format: 'triphub-sync', v: 1, z, iv: toB64(iv), data: toB64(data) });
}

/** Reverses seal(). Throws a SyncError of kind 'key' if the text was locked with a different code. */
export async function open(text, secret) {
  let box;
  try { box = JSON.parse(text); } catch { throw new SyncError('key', 'The stored copy is not a Trip Hub sync file.'); }
  if (box?.format !== 'triphub-sync' || !box.iv || !box.data) throw new SyncError('key', 'The stored copy is not a Trip Hub sync file.');
  let bytes;
  try {
    bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv) }, await keyFrom(secret), fromB64(box.data)));
  } catch {
    throw new SyncError('key', 'The stored copy was locked with a different setup code.');
  }
  if (box.z) {
    if (!canZip()) throw new SyncError('key', 'This phone cannot unpack the stored copy.');
    bytes = await through(bytes, new DecompressionStream('gzip'));
  }
  return JSON.parse(dec.decode(bytes));
}

/* ---------- what a copy contains ---------- */

/**
 * A fingerprint of a snapshot: every record's id and time of last change. Two copies with the
 * same fingerprint hold the same data, so there is nothing to send.
 */
export function signature(s) {
  const part = (list) => (list || []).map((r) => `${r.id}:${Number(r.at) || 0}`).sort().join(',');
  return [
    'trip:' + (s?.trip ? Number(s.tripAt) || 0 : 'none'),
    'fx:' + (Number(s?.shared?.fx?.at) || 0),
    part(s?.expenses), part(s?.checks), part(s?.items), part(s?.bookings), part(s?.plan),
  ].join('|');
}

/* ---------- the setup code shared between the two phones ---------- */

const CODE_PREFIX = 'TRIPHUB1.';
const b64url = (s) => toB64(enc.encode(s)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => dec.decode(fromB64(s.replace(/-/g, '+').replace(/_/g, '/')));
export const validRepo = (repo) => /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/.test(repo || '');

/** One line of text that carries everything the other phone needs. Treat it like a password. */
export function makeSetupCode({ repo, token, api }) {
  return CODE_PREFIX + b64url(JSON.stringify(api ? { r: repo, t: token, a: api } : { r: repo, t: token }));
}
export function readSetupCode(code) {
  const text = String(code || '').trim();
  if (!text.startsWith(CODE_PREFIX)) throw new SyncError('code', 'That is not a Trip Hub setup code.');
  let o;
  try { o = JSON.parse(unb64url(text.slice(CODE_PREFIX.length))); } catch { throw new SyncError('code', 'The setup code is incomplete. Copy all of it and try again.'); }
  if (!validRepo(o.r) || typeof o.t !== 'string' || !o.t) throw new SyncError('code', 'The setup code is incomplete. Copy all of it and try again.');
  return { repo: o.r, token: o.t, api: typeof o.a === 'string' ? o.a : '' };
}

/* ---------- the GitHub repository that holds the locked copy ---------- */

function httpError(res) {
  const s = res.status;
  if (s === 401) return new SyncError('auth', 'GitHub did not accept the access token. It may have expired.');
  if (s === 404) return new SyncError('missing', 'The storage repository was not found, or the token is not allowed to see it.');
  if (s === 403 || s === 429) {
    const out = res.headers?.get?.('x-ratelimit-remaining') === '0' || s === 429;
    return out ? new SyncError('rate', 'GitHub asked the app to slow down. It will try again shortly.')
      : new SyncError('forbidden', 'The access token is not allowed to change the storage repository. It needs "Contents: Read and write".');
  }
  return new SyncError('server', `GitHub is having trouble (error ${s}). It will try again shortly.`);
}

/**
 * read(etag) -> { unchanged } | { missing } | { text, sha, etag }
 * write(text, sha) -> { sha } | { conflict }
 * check() -> resolves if the repository is visible with this token
 */
export function githubRemote({ api = 'https://api.github.com', repo, path = 'trip-hub-sync.json', token, fetchFn = (...a) => fetch(...a) }) {
  if (!validRepo(repo)) throw new SyncError('code', 'The repository should look like "name/trip-hub-data".');
  const base = `${api.replace(/\/+$/, '')}/repos/${repo}`;
  const url = `${base}/contents/${path}`;
  const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' };
  const call = async (target, init) => {
    try { return await fetchFn(target, { cache: 'no-store', ...init }); }
    catch { throw new SyncError('network', 'No connection.'); }
  };
  return {
    async check() {
      const res = await call(base, { headers });
      if (!res.ok) throw httpError(res);
      return true;
    },
    async read(etag) {
      const res = await call(url, { headers: etag ? { ...headers, 'If-None-Match': etag } : headers });
      if (res.status === 304) return { unchanged: true };
      if (res.status === 404) return { missing: true };
      if (!res.ok) throw httpError(res);
      const body = await res.json();
      if (typeof body.content !== 'string' || !body.sha) throw new SyncError('server', 'GitHub sent an unexpected answer.');
      return { text: dec.decode(fromB64(body.content)), sha: body.sha, etag: res.headers.get('etag') || '' };
    },
    async write(text, sha) {
      const body = { message: 'Trip Hub sync', content: toB64(enc.encode(text)), committer: { name: 'Trip Hub', email: 'trip-hub@users.noreply.github.com' } };
      if (sha) body.sha = sha;
      const res = await call(url, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      // 409: the other phone saved first. 422: the file appeared since we looked. Either way, look again.
      if (res.status === 409 || res.status === 422) return { conflict: true };
      if (!res.ok) throw httpError(res);
      const out = await res.json();
      return { sha: out.content?.sha || '' };
    },
  };
}

/* ---------- one round of sync ---------- */

/**
 * Fetches the stored copy, merges anything new into this phone, then sends this phone's copy
 * if it holds something the stored copy lacks.
 *
 * remote: { read, write } as above
 * local:  { snapshot() -> object, merge(object) -> number of records changed here }
 * memory: kept by the caller between rounds: { etag, sha, remoteSig }
 * replace: true to overwrite a stored copy this phone cannot unlock (asked for explicitly)
 */
export async function syncRound({ remote, local, secret, memory, replace = false }) {
  let pulled = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    const got = await remote.read(memory.etag);
    if (got.missing) {
      Object.assign(memory, { etag: '', sha: '', remoteSig: null });
    } else if (!got.unchanged) {
      let data = null;
      try { data = await open(got.text, secret); }
      catch (err) { if (!replace) throw err; }
      Object.assign(memory, { etag: got.etag || '', sha: got.sha });
      if (data) {
        pulled += await local.merge(data);
        memory.remoteSig = signature(data);
      } else memory.remoteSig = null;
    }
    const snap = await local.snapshot();
    const sig = signature(snap);
    if (sig === memory.remoteSig) return { pulled, pushed: false };
    const put = await remote.write(await seal(snap, secret), memory.sha);
    if (put.conflict) { memory.etag = ''; continue; }
    // GitHub's ETag for a file is its sha in quotes, so the next check can be a cheap "anything new?".
    Object.assign(memory, { sha: put.sha, etag: put.sha ? `"${put.sha}"` : '', remoteSig: sig });
    return { pulled, pushed: true };
  }
  throw new SyncError('busy', 'Both phones were saving at once. It will try again shortly.');
}
