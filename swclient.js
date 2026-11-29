// Keeps the app working offline and offers updates when a new version has been downloaded.
import { toast } from './util.js';
import { S, rerender } from './store.js';

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  // For testing changes: add ?nosw to the address to run without the offline copy.
  if (new URLSearchParams(location.search).has('nosw')) {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    for (const k of await caches.keys()) if (k.startsWith('triphub-')) await caches.delete(k);
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    const offer = () => { S.updateReady = reg; toast('A new version is ready', { label: 'Update', run: applyUpdate }); if (S.tab === 'settings') rerender(); };
    if (reg.waiting && navigator.serviceWorker.controller) offer();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(); });
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (S.updating) location.reload(); else if (S.tab === 'settings') rerender(); });
  } catch (err) {
    console.warn('Offline support could not start', err);
  }
}

export function applyUpdate() {
  S.updating = true;
  S.updateReady?.waiting?.postMessage('skip-waiting');
}

export async function checkForUpdate() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
    toast(reg?.waiting || reg?.installing ? 'A new version is being fetched' : 'You have the latest version');
  } catch { toast('Could not check. Are you online?'); }
}
