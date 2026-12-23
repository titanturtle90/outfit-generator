/* =============================================================
   photo.js: getting photos in, and getting them on screen.
   ============================================================= */
import { h } from './dom.js?v=5';

/* ---------------------- coming in ---------------------- */

// Big enough to fill an iPhone screen edge to edge; small enough that a whole
// closet still fits comfortably in free storage.
const LONG_SIDE = 1400;
const MAX_BYTES = 560 * 1024;

const toBlob = (c, type, q) => new Promise(r => c.toBlob(r, type, q));

async function compress(canvas) {
  for (const q of [0.84, 0.76, 0.66, 0.55]) {
    const blob = await toBlob(canvas, 'image/jpeg', q);
    if (blob.size <= MAX_BYTES || q === 0.55) return blob;
  }
}

/** Read a picked file: { blob, canvas, cut }. `cut` is set if it came pre-cut. */
export async function readPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await Cutout.loadImage(url);
    const k = Math.min(1, LONG_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * k);
    canvas.height = Math.round(img.naturalHeight * k);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    let cut = null;
    if (/png|webp|heic|heif|avif/.test(file.type)) {
      cut = Cutout.fromTransparency(canvas, canvas.width, canvas.height);
    }
    // JPEG has no transparency; without a backing it would turn solid black.
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#8b8b8f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return { blob: await compress(canvas), canvas, cut };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Colors in the garment itself when it is cut out, else in the whole photo. */
export async function readColors(canvas, cut) {
  let source = canvas;
  if (cut) {
    // The detector treats whatever touches the frame as backdrop, so the
    // garment needs clear space around it or it would rule itself out.
    const garment = await Cutout.paint(canvas, canvas.width, canvas.height, cut, 300);
    source = document.createElement('canvas');
    source.width = garment.width * 1.2;
    source.height = garment.height * 1.2;
    source.getContext('2d').drawImage(garment, garment.width * 0.1, garment.height * 0.1);
  }
  return Color.extractPalette(source, 5);
}

/** Cut out an item that is already in the closet. Null if nothing stood out. */
export async function cutExisting(item) {
  const img = await Cutout.loadImage(photoUrl(item));
  return Cutout.make(img, img.naturalWidth, img.naturalHeight, item.category);
}

/* ---------------------- wrinkles ---------------------- */

let presser = null, pressId = 0, pressIdle;
const pressing = new Map();

/** Runs js/smooth.js off the main thread, so scrolling stays smooth too. */
function press(job, canvas, category) {
  clearTimeout(pressIdle);
  if (!presser) {
    presser = new Worker('js/smooth.js?v=5');
    presser.onmessage = e => {
      pressing.get(e.data.id).resolve(e.data.result);
      pressing.delete(e.data.id);
      if (!pressing.size) pressIdle = setTimeout(() => { presser.terminate(); presser = null; }, 15000);
    };
    presser.onerror = () => {
      pressing.forEach(p => p.reject(new Error('Smoothing stopped.')));
      pressing.clear();
      presser.terminate();
      presser = null;
    };
  }
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  return new Promise((resolve, reject) => {
    const id = ++pressId;
    pressing.set(id, { resolve, reject });
    presser.postMessage({ id, job, category, image: { data, width, height } }, [data.buffer]);
  });
}

export const canSmooth = item => isCut(item) && item.category !== 'shoes';

/** Is this plain cloth? On a pattern, smoothing would fade the pattern. */
export async function isPlain(item) {
  const img = await Cutout.loadImage(photoUrl(item));
  const canvas = await Cutout.paint(img, img.naturalWidth, img.naturalHeight, item.cut, 700);
  return (await press('look', canvas, item.category)).plain;
}

/* ---------------------- going out ---------------------- */

export const isCut = item => !!(item.cut && item.cut.box && !item.cutOff && item.image);

const photos = new Map();   // item id -> { size, url }

/** With sync on, saving an item hands back a new but identical photo. Matching
    on size keeps its address stable, so nothing on screen reloads or blinks. */
export function photoUrl(item) {
  if (!item.image) return null;
  const known = photos.get(item.id);
  if (known && known.size === item.image.size) return known.url;
  if (known) URL.revokeObjectURL(known.url);
  const url = URL.createObjectURL(item.image);
  if (item.id) photos.set(item.id, { size: item.image.size, url });
  return url;
}

function cutKey(item) {
  let hash = 5381;
  const s = item.cut.mask + item.cut.box.join();
  for (let i = 0; i < s.length; i++) hash = ((hash << 5) + hash + s.charCodeAt(i)) | 0;
  // The number is the smoothing recipe's version: raise it to redo saved ones.
  const pressed = item.smooth && item.category !== 'shoes' ? `-${item.category}1` : '';
  return `${item.id || 'draft'}-${item.image.size}-${(hash >>> 0).toString(36)}${pressed}`;
}

const cuts = new Map();     // key -> Promise<url>
const ready = new Map();    // key -> url, once painted: repaints don't blink
const CACHE = 'workweek-cutouts-v1';
const cachePath = key => new URL(`__cutouts/${key}`, document.baseURI).href;
const openCache = () => ('caches' in window ? caches.open(CACHE).catch(() => null) : Promise.resolve(null));
let queue = Promise.resolve();

/** The garment alone, transparent around it. Painted once, then remembered
    on this device so the next visit is instant. */
export function cutUrl(item) {
  const key = cutKey(item);
  if (!cuts.has(key)) {
    const job = (async () => {
      const cache = await openCache();
      const hit = cache && await cache.match(cachePath(key)).catch(() => null);
      if (hit) return URL.createObjectURL(await hit.blob());
      // One at a time: painting thirty at once stalls a phone.
      const painted = queue.then(async () => {
        const img = await Cutout.loadImage(photoUrl(item));
        const canvas = await Cutout.paint(img, img.naturalWidth, img.naturalHeight, item.cut);
        if (item.smooth && item.category !== 'shoes') {
          const done = await press('apply', canvas, item.category);
          canvas.getContext('2d').putImageData(new ImageData(done.data, done.width, done.height), 0, 0);
        }
        return toBlob(canvas, 'image/png');
      });
      queue = painted.catch(() => {});
      const blob = await painted;
      if (cache && item.id) {
        cache.put(cachePath(key), new Response(blob, { headers: { 'Content-Type': 'image/png' } })).catch(() => {});
      }
      return URL.createObjectURL(blob);
    })();
    job.then(url => ready.set(key, url), () => cuts.delete(key));
    cuts.set(key, job);
  }
  return cuts.get(key);
}

/** Forget saved cutouts whose item has been changed or deleted. */
export async function pruneCutouts(items) {
  const cache = await openCache();
  if (!cache) return;
  // Keep the wrinkled one as well, so switching back and forth is instant.
  const live = new Set(items.filter(i => i.cut && i.image)
    .flatMap(i => [i, Object.assign({}, i, { smooth: false })]).map(i => cachePath(cutKey(i))));
  for (const req of await cache.keys()) if (!live.has(req.url)) cache.delete(req);
}

/**
 * An <img> for an item. Cut-out garments are shown whole on the page's own
 * background; plain photos fill their frame.
 */
export function picture(item, { original = false } = {}) {
  const alt = item.name || 'New item';
  if (!item.image) {
    return h('span.pic.pic-none', { style: { '--swatch': item.color }, role: 'img', 'aria-label': alt });
  }
  if (original || !isCut(item)) return h('img.pic.pic-photo', { src: photoUrl(item), alt, draggable: false });
  const img = h('img.pic.pic-cut', { alt, draggable: false });
  const now = ready.get(cutKey(item));
  if (now) { img.src = now; return img; }
  const wrinkled = item.smooth && ready.get(cutKey(Object.assign({}, item, { smooth: false })));
  if (wrinkled) img.src = wrinkled;     // something to look at meanwhile
  cutUrl(item).then(url => { img.src = url; }, () => {
    img.className = 'pic pic-photo';
    img.src = photoUrl(item);
  });
  return img;
}
