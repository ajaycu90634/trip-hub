// Keeps the app working offline, and looks after updates: checking for a new version,
// fetching it, and switching to it when the user says so.
import { toast } from './util.js';
import { S, rerender, saveSettings } from './store.js';

const PREFS = 'triphub.prefs';                 // must match sw.js
const prefURL = () => new URL('./__prefs/updates', location.href).href;
const CHECK_EVERY = 6 * 3600 * 1000;           // with automatic checks on, look this often while the app stays open

let reg = null;

export const autoUpdate = () => S.settings.autoUpdate !== false;
export const updatesAvailable = () => !!reg;

/** Tells the offline copy whether it may take a new version on its own: 'on', 'off' or 'once'. */
async function setMode(mode) {
  try { await (await caches.open(PREFS)).put(prefURL(), new Response(mode)); } catch { /* no cache storage: updates behave as "on" */ }
}

/** Asks the running offline copy which build it is. Empty when the app is not running from one. */
function askBuild() {
  return new Promise((resolve) => {
    const c = navigator.serviceWorker?.controller;
    if (!c) { resolve(null); return; }
    const ch = new MessageChannel();
    const t = setTimeout(() => resolve(null), 1500);
    ch.port1.onmessage = (e) => { clearTimeout(t); resolve(e.data && typeof e.data === 'object' ? e.data : null); };
    c.postMessage('version', [ch.port2]);
  });
}

function setState(state) {
  S.updateState = state;
  if (S.tab === 'settings') rerender();
}

function offer() {
  S.updateReady = reg;
  setState('ready');
  toast('A new version is ready', { label: 'Update', run: applyUpdate });
}

/** Resolves when a version being fetched has finished, or failed. */
function settled(worker) {
  return new Promise((resolve) => {
    if (!worker || worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') { resolve(); return; }
    const t = setTimeout(resolve, 180000);
    worker.addEventListener('statechange', () => { if (worker.state !== 'installing') { clearTimeout(t); resolve(); } });
  });
}

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  // For testing changes: add ?nosw to the address to run without the offline copy.
  if (new URLSearchParams(location.search).has('nosw')) {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    for (const k of await caches.keys()) if (k.startsWith('triphub-')) await caches.delete(k);
    return;
  }
  try {
    await setMode(autoUpdate() ? 'on' : 'off');
    reg = await navigator.serviceWorker.register('./sw.js');
    if (reg.waiting && navigator.serviceWorker.controller) offer();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(); });
    });
    navigator.serviceWorker.addEventListener('controllerchange', async () => {
      if (S.updating) { location.reload(); return; }
      S.build = await askBuild();
      if (S.tab === 'settings') rerender();
    });
    S.build = await askBuild();
    if (S.tab === 'settings') rerender();
    const auto = () => { if (autoUpdate() && !document.hidden && navigator.onLine !== false && Date.now() - (S.settings.updateChecked || 0) > CHECK_EVERY) checkForUpdate({ quiet: true }); };
    document.addEventListener('visibilitychange', auto);
    setInterval(auto, 30 * 60 * 1000);
    // The browser itself looks for a new version as the app opens; note that as a check.
    if (autoUpdate() && navigator.serviceWorker.controller && navigator.onLine !== false) { S.settings.updateChecked = Date.now(); saveSettings().catch(() => {}); }
  } catch (err) {
    console.warn('Offline support could not start', err);
  }
}

/** Switches automatic checks on or off. */
export async function setAutoUpdate(on) {
  S.settings.autoUpdate = !!on;
  await saveSettings();
  await setMode(on ? 'on' : 'off');
  rerender();
  if (on) checkForUpdate({ quiet: true });
}

export function applyUpdate() {
  if (!S.updateReady?.waiting) { toast('Nothing to install yet'); return; }
  S.updating = true;
  S.updateReady.waiting.postMessage('skip-waiting');
}

/**
 * Looks for a new version now. `quiet` is for the automatic check: it says nothing unless one is found.
 * Returns 'ready', 'latest', 'failed' or 'unavailable'.
 */
export async function checkForUpdate({ quiet = false } = {}) {
  if (!reg) { if (!quiet) toast('Updates work once the app is saved for offline use'); return 'unavailable'; }
  if (S.updateState === 'checking' || S.updateState === 'fetching') return S.updateState;
  if (reg.waiting) { if (!S.updateReady) offer(); else if (!quiet) setState('ready'); return 'ready'; }
  let result = 'latest';
  if (!quiet) setState('checking');
  try {
    if (!autoUpdate()) await setMode('once');
    await reg.update();
    S.settings.updateChecked = Date.now();
    await saveSettings();
    if (reg.installing) {
      if (!quiet) setState('fetching');
      await settled(reg.installing);
    }
    result = reg.waiting ? 'ready' : 'latest';
  } catch {
    result = 'failed';
  } finally {
    if (!autoUpdate()) await setMode('off');
  }
  if (result === 'ready') { if (!S.updateReady) offer(); else setState('ready'); }
  else if (!quiet || S.updateState) setState(result);
  else if (S.tab === 'settings') rerender();
  return result;
}
