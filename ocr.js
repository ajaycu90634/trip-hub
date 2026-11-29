// Reads the text on a photo (a receipt, or a page of a plan), on the phone itself. The photo is never uploaded anywhere:
// the Tesseract text-recognition engine ships inside the app and runs in a background worker.

const BASE = new URL('./vendor/tesseract/', import.meta.url).href;
const MAX_SIDE = 2000;      // long side used for reading; bigger is slower, not better
const KEEP_SIDE = 1600;     // long side of the copy kept with the expense

const IDLE_MS = 90000;      // the reader is shut down after this long unused, to give memory back

let workerPromise = null;
let listener = null;
let idleTimer = 0;

function restIfIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const pending = workerPromise;
    workerPromise = null;
    try { (await pending)?.terminate(); } catch { /* already gone */ }
  }, IDLE_MS);
}

const hasSimd = () => {
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch { return false; }
};

function getWorker() {
  clearTimeout(idleTimer);
  if (!workerPromise) {
    workerPromise = (async () => {
      if (typeof WebAssembly !== 'object' || !hasSimd()) throw new Error('This phone cannot read receipts');
      const mod = await import('./vendor/tesseract/tesseract.esm.min.js');
      const T = mod.default || mod;
      const worker = await T.createWorker('eng', 1, {
        workerPath: BASE + 'worker.min.js',
        corePath: BASE + 'tesseract-core-simd-lstm.wasm.js',
        langPath: BASE + 'lang',
        workerBlobURL: false,
        cacheMethod: 'none',
        gzip: true,
        logger: (m) => listener?.(m),
      });
      // Mode 6 reads the photo as one block of rows, so "TOTAL .... 23.40" stays on one line.
      // (The automatic layout modes treat the price column as a separate block and drop it.)
      await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1', user_defined_dpi: '200' });
      return worker;
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

/** Starts loading the reader ahead of time, so the first receipt is quicker. */
export function warmUp() { getWorker().then(restIfIdle, () => {}); }

async function decode(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error('That photo could not be opened');
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function draw(img, maxSide, minSide = 0) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const long = Math.max(w, h);
  let scale = Math.min(1, maxSide / long);
  if (minSide && long < minSide) scale = Math.min(2, minSide / long);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Turns a phone photo into even, high-contrast grey.
 * The photo is cut into small squares; the brightest point of each square is the paper there.
 * Dividing every pixel by its local paper brightness removes shadows and yellow indoor light,
 * and squares much darker than the paper (the table around the receipt) are painted white.
 */
export function flatten(canvas) {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  const grey = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < grey.length; i += 4, j++) grey[j] = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;

  const B = Math.max(8, Math.round(Math.max(w, h) / 160));
  const gw = Math.ceil(w / B), gh = Math.ceil(h / B);
  // Brightest point per square, measured on 2x2 averages so single noisy pixels do not count.
  const top = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let m = 0;
      const yEnd = Math.min(h - 1, (gy + 1) * B), xEnd = Math.min(w - 1, (gx + 1) * B);
      for (let y = gy * B; y < yEnd; y += 2) {
        for (let x = gx * B; x < xEnd; x += 2) {
          const v = (grey[y * w + x] + grey[y * w + x + 1] + grey[(y + 1) * w + x] + grey[(y + 1) * w + x + 1]) / 4;
          if (v > m) m = v;
        }
      }
      top[gy * gw + gx] = m;
    }
  }
  const sorted = Float32Array.from(top).sort();
  const paper = Math.max(40, sorted[Math.floor(sorted.length * 0.95)]);
  const at = (arr, x, y) => arr[Math.min(gh - 1, Math.max(0, y)) * gw + Math.min(gw - 1, Math.max(0, x))];
  const pass = (src, fn) => {
    const out = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) out[y * gw + x] = fn(src, x, y);
    return out;
  };
  const around = (src, x, y, pick) => {
    let v = at(src, x, y);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v = pick(v, at(src, x + dx, y + dy));
    return v;
  };
  // A square is paper if it is nearly as bright as the paper; drop the squares on the paper's rim,
  // where a strip of dark table would otherwise be read as stray characters.
  const isPaper = pass(pass(top, (s, x, y) => (at(s, x, y) >= paper * 0.6 ? 1 : 0)), (s, x, y) => around(s, x, y, Math.min));
  // Local paper brightness: spread each square's brightest value, then smooth.
  const spread = pass(top, (s, x, y) => around(s, x, y, Math.max));
  const bg = pass(spread, (s, x, y) => { let t = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) t += at(s, x + dx, y + dy); return t / 9; });

  for (let y = 0; y < h; y++) {
    const fy = y / B - 0.5, y0 = Math.floor(fy), ty = fy - y0;
    const gy = Math.min(gh - 1, Math.floor(y / B));
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      let v = 255;
      if (isPaper[gy * gw + Math.min(gw - 1, Math.floor(x / B))]) {
        const fx = x / B - 0.5, x0 = Math.floor(fx), tx = fx - x0;
        const local = (at(bg, x0, y0) * (1 - tx) + at(bg, x0 + 1, y0) * tx) * (1 - ty) + (at(bg, x0, y0 + 1) * (1 - tx) + at(bg, x0 + 1, y0 + 1) * tx) * ty;
        v = (grey[y * w + x] / Math.max(1, local * 0.92)) * 255;
        v = v >= 215 ? 255 : v * v / 215; // near-white becomes white, ink gets deeper
      }
      px[k] = px[k + 1] = px[k + 2] = v;
      px[k + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** True for light text on a dark background, such as a screenshot taken in dark mode. */
function isDark(canvas) {
  const { width: w, height: h } = canvas;
  const cw = Math.max(1, Math.round(w * 0.7)), ch = Math.max(1, Math.round(h * 0.7));
  const px = canvas.getContext('2d', { willReadFrequently: true }).getImageData(Math.round(w * 0.15), Math.round(h * 0.15), cw, ch).data;
  const hist = new Uint32Array(256);
  const step = 4 * Math.max(1, Math.floor((cw * ch) / 40000));
  let n = 0;
  for (let i = 0; i < px.length; i += step) { hist[(px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8]++; n++; }
  let seen = 0;
  for (let v = 0; v < 256; v++) { seen += hist[v]; if (seen >= n / 2) return v < 96; }
  return false;
}

function invert(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) { px[i] = 255 - px[i]; px[i + 1] = 255 - px[i + 1]; px[i + 2] = 255 - px[i + 2]; }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

const toBlob = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The photo could not be saved'))), type, quality));

/** A smaller JPEG copy of the photo to keep with the expense. */
export async function shrinkPhoto(file) {
  const img = await decode(file);
  const canvas = draw(img, KEEP_SIDE);
  const blob = await toBlob(canvas, 'image/jpeg', 0.82);
  return { blob, width: canvas.width, height: canvas.height };
}

/**
 * Reads a receipt photo. onProgress gets a number from 0 to 1.
 * Returns { text, confidence } where confidence is the engine's own 0 to 100 score.
 */
export function readReceipt(file, onProgress) {
  return read(file, onProgress, (img) => flatten(draw(img, MAX_SIDE, 1100)));
}

/**
 * Reads a photo or screenshot of any printed or typed page, such as an itinerary. Dark-mode
 * screenshots are turned light first. Handwriting is mostly beyond this reader.
 */
export function readPage(file, onProgress) {
  return read(file, onProgress, (img) => {
    const canvas = draw(img, MAX_SIDE, 1400);
    return flatten(isDark(canvas) ? invert(canvas) : canvas);
  });
}

async function read(file, onProgress, prepare) {
  listener = (m) => {
    if (!onProgress) return;
    if (m.status === 'recognizing text') onProgress(0.3 + 0.7 * (m.progress || 0));
    else onProgress(Math.min(0.3, 0.05 + 0.25 * (m.progress || 0)));
  };
  try {
    onProgress?.(0.02);
    const img = await decode(file);
    const canvas = prepare(img);
    const worker = await getWorker();
    const { data } = await worker.recognize(canvas);
    onProgress?.(1);
    return { text: data.text || '', confidence: Math.round(data.confidence || 0) };
  } finally {
    listener = null;
    restIfIdle();
  }
}
