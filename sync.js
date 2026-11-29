// Keeps the two phones in step on their own.
// Each phone holds everything locally. A locked (encrypted) copy sits in a private GitHub
// repository; a phone fetches it, merges anything new, and sends its own copy when it has
// something the stored one lacks. Files, tickets and receipt photos are never sent.
import * as DB from './db.js';
import { S, rerender, onLocalChange, onWipe } from './store.js';
import { buildSnapshot, mergeBackup } from './data.js';
import { githubRemote, syncRound, makeSetupCode, readSetupCode, SyncError, validRepo } from './synccore.js';

const POLL_MS = 20000;   // how often an open app asks "anything new?"
const SOON_MS = 2500;    // wait this long after a change, so a burst of taps is sent once

let cfg = null;          // { repo, token, api }: kept out of S so it can never reach a backup or the screen
let remote = null;
let memory = { etag: '', sha: '', remoteSig: null };
let timer = 0, running = false, again = false, applying = false, started = false;
let changes = 0;         // counts local changes, to know whether any arrived during a round
let holdUntil = 0;       // after a problem, automatic tries pause until this time
const statusListeners = new Set();

const isLocalHost = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
// Only a copy of the app running on this computer may be pointed at a stand-in server for testing.
const apiBase = (c) => (c.api && isLocalHost() ? c.api : 'https://api.github.com');

export const onSyncStatus = (fn) => { statusListeners.add(fn); };
function setStatus(patch) {
  const before = JSON.stringify(S.sync);
  Object.assign(S.sync, patch);
  if (JSON.stringify(S.sync) !== before) for (const fn of statusListeners) fn();
}

/** Redraws the screen after data arrives, but never while someone is typing on it. */
function refreshScreen() {
  const a = document.activeElement;
  if (a && a.closest?.('#view') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox') { setTimeout(refreshScreen, 1500); return; }
  rerender();
}

function use(c) {
  cfg = c;
  remote = githubRemote({ api: apiBase(c), repo: c.repo, token: c.token });
  memory = { etag: '', sha: '', remoteSig: null };
  holdUntil = 0;
  setStatus({ on: true, state: 'idle', kind: '', message: '', repo: c.repo, lastOk: c.lastOk || 0, pending: false });
}

function soon(ms, force = false) {
  if (!cfg || (!force && Date.now() < holdUntil)) return;
  clearTimeout(timer);
  timer = setTimeout(() => runSync(), ms);
}

/** Starts watching for changes. Called once when the app opens. */
export async function startSync() {
  if (started) return;
  started = true;
  onLocalChange(() => {
    if (!cfg || applying) return;
    changes++;
    setStatus({ pending: true });
    soon(SOON_MS, true);
  });
  onWipe(() => {
    cfg = null; remote = null;
    clearTimeout(timer);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(400, true); });
  window.addEventListener('online', () => soon(400, true));
  setInterval(() => { if (cfg && !document.hidden) soon(0); }, POLL_MS);
  const saved = await DB.kvGet('sync');
  if (saved?.repo && saved?.token) { use(saved); soon(300); }
}

/**
 * One round now. `replace` overwrites a stored copy that this phone cannot unlock.
 * Returns true if the round finished; otherwise S.sync says what went wrong.
 */
export async function runSync({ replace = false, manual = false } = {}) {
  if (!cfg) return false;
  if (running) { again = true; return false; }
  running = true;
  const seen = changes;
  if (manual) setStatus({ state: 'syncing' });
  try {
    const local = {
      snapshot: async () => buildSnapshot(),
      merge: async (data) => { applying = true; try { return (await mergeBackup(data)).count; } finally { applying = false; } },
    };
    const out = await syncRound({ remote, local, secret: cfg.token, memory, replace });
    if (!cfg) return false; // turned off while the round was running
    const now = Date.now();
    if (now - (cfg.lastOk || 0) > 60000 || out.pushed || out.pulled) { cfg.lastOk = now; DB.kvSet('sync', cfg).catch(() => {}); }
    holdUntil = 0;
    setStatus({ state: 'idle', kind: '', message: '', pending: changes !== seen, lastOk: now });
    if (out.pulled) refreshScreen();
    return true;
  } catch (err) {
    if (!cfg) return false;
    const kind = err instanceof SyncError ? err.kind : 'server';
    if (!(err instanceof SyncError)) console.error('Sync failed', err);
    // No connection: keep trying quietly. Trouble at GitHub: wait a little. A setup problem: wait for the user.
    const wait = kind === 'network' ? 0 : kind === 'server' || kind === 'busy' ? 60000 : kind === 'rate' ? 600000 : 300000;
    holdUntil = wait ? Date.now() + wait : 0;
    setStatus({ state: kind === 'network' ? 'offline' : wait <= 600000 && (kind === 'server' || kind === 'busy' || kind === 'rate') ? 'waiting' : 'error', kind, message: err?.message || String(err) });
    return false;
  } finally {
    running = false;
    if (again) { again = false; soon(200, true); }
  }
}

/** Turns sync on with a repository and access token. Throws a SyncError if GitHub refuses them. */
export async function connect({ repo, token, api = '' }) {
  repo = String(repo || '').trim();
  token = String(token || '').trim();
  if (!validRepo(repo)) throw new SyncError('code', 'The repository should look like "name/trip-hub-data".');
  if (!token) throw new SyncError('code', 'Paste the access token.');
  const c = { repo, token, api: isLocalHost() ? api : '', lastOk: 0 };
  await githubRemote({ api: apiBase(c), repo, token }).check();
  await DB.kvSet('sync', c);
  use(c);
  return runSync({ manual: true });
}

export const connectWithCode = (code) => connect(readSetupCode(code));

/** The one line of text the other phone needs. Empty when sync is off. */
export const setupCode = () => (cfg ? makeSetupCode({ repo: cfg.repo, token: cfg.token, api: isLocalHost() ? cfg.api : '' }) : '');

/** Stops syncing on this phone. Nothing is deleted here or in the stored copy. */
export async function disconnect() {
  cfg = null; remote = null;
  clearTimeout(timer);
  await DB.kvSet('sync', null);
  setStatus({ on: false, state: 'off', kind: '', message: '', repo: '', lastOk: 0, pending: false });
}

/** A short sentence for the Settings screen. */
export function syncSummary() {
  const s = S.sync;
  if (!s.on) return 'Off on this phone';
  if (s.state === 'syncing') return 'Checking…';
  if (s.state === 'offline') return 'No connection. Changes stay on this phone and are sent when you are back online.';
  if (s.state === 'waiting' || s.state === 'error') return s.message;
  if (s.pending) return 'Sending your changes…';
  if (!s.lastOk) return 'Starting…';
  const mins = Math.floor((Date.now() - s.lastOk) / 60000);
  const when = mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : new Date(s.lastOk).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `Up to date. Last checked ${when}.`;
}
