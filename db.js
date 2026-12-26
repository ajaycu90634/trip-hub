// Small promise wrapper around IndexedDB. Everything the app knows lives here, on the device.
const NAME = 'triphub';
const VERSION = 4; // 2 added 'plan', 3 added 'cash', 4 added 'bags'
export const STORES = ['kv', 'expenses', 'checks', 'items', 'bookings', 'plan', 'cash', 'bags', 'docs', 'docdata'];

let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      for (const s of STORES) {
        if (s !== 'kv' && !db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => { dbp = null; reject(req.error); };
    req.onblocked = () => reject(new Error('Storage is busy in another tab. Close other copies of Trip Hub.'));
  });
  return dbp;
}

async function run(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage write was cancelled'));
    result = fn(tx);
  });
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export async function kvGet(key) {
  const db = await open();
  return wrap(db.transaction('kv').objectStore('kv').get(key));
}
export function kvSet(key, value) {
  return run(['kv'], 'readwrite', (tx) => { tx.objectStore('kv').put(value, key); });
}
export async function all(store) {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).getAll());
}
export async function keys(store) {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).getAllKeys());
}
export async function get(store, id) {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).get(id));
}
export function put(store, record) {
  return run([store], 'readwrite', (tx) => { tx.objectStore(store).put(record); });
}
export function putMany(store, records) {
  return run([store], 'readwrite', (tx) => { const os = tx.objectStore(store); for (const r of records) os.put(r); });
}
export function del(store, id) {
  return run([store], 'readwrite', (tx) => { tx.objectStore(store).delete(id); });
}
/** Saves a document's details and its file together, so one never exists without the other. */
export function putDoc(meta, buf) {
  return run(['docs', 'docdata'], 'readwrite', (tx) => {
    tx.objectStore('docs').put(meta);
    tx.objectStore('docdata').put({ id: meta.id, buf });
  });
}
export function wipe() {
  return run(STORES, 'readwrite', (tx) => { for (const s of STORES) tx.objectStore(s).clear(); });
}
