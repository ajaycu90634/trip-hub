// Shows a PDF page by page using Mozilla's PDF.js, which ships with the app so it works offline.
import { h } from './util.js';

let lib = null;
const BASE = new URL('./vendor/pdfjs/', import.meta.url).href;

async function load() {
  if (!lib) {
    lib = await import('./vendor/pdfjs/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.mjs';
  }
  return lib;
}

const MAX_CANVAS_PIXELS = 12_000_000; // iPhones refuse canvases much larger than this

export async function showPdf(container, buf, askPassword) {
  const pdfjs = await load();
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf.slice(0)),
    standardFontDataUrl: BASE + 'standard_fonts/',
    wasmUrl: BASE + 'wasm/',
    isEvalSupported: false,
    enableXfa: false,
  });
  let gaveUp = false;
  task.onPassword = async (answer, reason) => {
    const text = askPassword ? await askPassword(reason === 2) : window.prompt('Enter the password for this PDF:');
    if (text == null || text === '') { gaveUp = true; task.destroy(); } else answer(text);
  };
  let pdf;
  try { pdf = await task.promise; }
  catch (err) {
    if (gaveUp) throw Object.assign(new Error('Password needed'), { name: 'PasswordException' });
    throw err;
  }
  let zoom = 1;
  let closed = false;
  const slots = [];
  const tasks = new Map();

  const observer = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) draw(Number(en.target.dataset.page));
  }, { root: container, rootMargin: '600px 0px' });

  async function draw(n) {
    const slot = slots[n - 1];
    if (closed || slot.dataset.zoom === String(zoom)) return;
    slot.dataset.zoom = String(zoom);
    tasks.get(n)?.cancel();
    try {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const cssWidth = Math.max(200, container.clientWidth - 16) * zoom;
      let scale = (cssWidth / base.width) * Math.min(window.devicePixelRatio || 1, 2);
      let vp = page.getViewport({ scale });
      if (vp.width * vp.height > MAX_CANVAS_PIXELS) {
        scale *= Math.sqrt(MAX_CANVAS_PIXELS / (vp.width * vp.height));
        vp = page.getViewport({ scale });
      }
      const canvas = h('canvas', { width: Math.floor(vp.width), height: Math.floor(vp.height) });
      canvas.style.width = cssWidth + 'px';
      const t = page.render({ canvas, viewport: vp });
      tasks.set(n, t);
      await t.promise;
      if (closed) return;
      slot.style.width = cssWidth + 'px';
      slot.style.aspectRatio = `${base.width} / ${base.height}`;
      slot.replaceChildren(canvas);
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException') {
        slot.dataset.zoom = '';
        slot.replaceChildren(h('p', { class: 'muted pad' }, `Page ${n} could not be shown.`));
      }
    }
  }

  const first = await pdf.getPage(1);
  const fv = first.getViewport({ scale: 1 });
  for (let n = 1; n <= pdf.numPages; n++) {
    const slot = h('div', { class: 'pdf-page', 'data-page': n });
    slot.style.aspectRatio = `${fv.width} / ${fv.height}`;
    slots.push(slot);
    container.append(slot);
    observer.observe(slot);
  }

  return {
    pages: pdf.numPages,
    setZoom(z) {
      zoom = Math.min(3, Math.max(1, z));
      for (const slot of slots) { slot.style.width = (Math.max(200, container.clientWidth - 16) * zoom) + 'px'; }
      // redraw whatever is on screen at the new size
      for (const slot of slots) {
        const r = slot.getBoundingClientRect(), c = container.getBoundingClientRect();
        if (r.bottom > c.top - 600 && r.top < c.bottom + 600) draw(Number(slot.dataset.page));
      }
      return zoom;
    },
    get zoom() { return zoom; },
    close() { closed = true; observer.disconnect(); for (const t of tasks.values()) t.cancel(); task.destroy(); },
  };
}
