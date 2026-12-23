/* =============================================================
   cutout.js — cuts a garment out of its photo, on this device.

   What gets stored is not a second picture but a stencil: a small
   mask plus the box the garment occupies. The original photo is
   never altered, so a bad cutout can always be switched off.

     item.cut = { mask: 'data:image/png;…', box: [x, y, w, h] }
     item.cutOff = true     keep showing the original photo

   `box` is in fractions of the photo.
   ============================================================= */
const Cutout = (function () {
  const N = 320;               // the model's fixed input size
  const MASK_LONG_SIDE = 900;  // mask resolution; compresses to ~20 KB

  /* ---------------------- worker ---------------------- */

  let worker = null, idle = null, nextId = 1;
  const waiting = new Map();

  function stop() {
    if (worker) worker.terminate();
    worker = null;
    waiting.forEach(w => w.reject(new Error('Background removal stopped.')));
    waiting.clear();
  }

  function infer(input) {
    clearTimeout(idle);
    if (!worker) {
      worker = new Worker('js/cutout-worker.js');
      worker.onmessage = e => {
        const w = waiting.get(e.data.id);
        if (!w) return;
        waiting.delete(e.data.id);
        e.data.error ? w.reject(new Error(e.data.error)) : w.resolve(e.data.map);
        // The model holds a fair amount of memory; let it go when unused.
        if (!waiting.size) idle = setTimeout(stop, 20000);
      };
      worker.onerror = () => stop();
    }
    return new Promise((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, input }, [input.buffer]);
    });
  }

  /* ---------------------- helpers ---------------------- */

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  const smoothstep = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  function toInput(source) {
    const c = canvas(N, N);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, N, N);
    const px = ctx.getImageData(0, 0, N, N).data;
    let max = 1;
    for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i], px[i + 1], px[i + 2]);
    const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    const out = new Float32Array(3 * N * N);
    for (let i = 0; i < N * N; i++)
      for (let ch = 0; ch < 3; ch++)
        out[ch * N * N + i] = (px[i * 4 + ch] / max - mean[ch]) / std[ch];
    return { input: out, rgb: px };
  }

  /**
   * Drop specks: a light switch or a door handle the model also liked. Pieces
   * comparable to the largest one stay, because a pair of shoes is two pieces.
   */
  function keepMainPieces(map) {
    const label = new Int32Array(N * N);
    const sizes = [0];
    const stack = [];
    for (let start = 0; start < N * N; start++) {
      if (label[start] || map[start] < 0.5) continue;
      const id = sizes.length;
      let size = 0;
      stack.push(start); label[start] = id;
      while (stack.length) {
        const p = stack.pop(); size++;
        const x = p % N;
        for (const q of [x > 0 ? p - 1 : -1, x < N - 1 ? p + 1 : -1, p - N, p + N]) {
          if (q >= 0 && q < N * N && !label[q] && map[q] >= 0.5) { label[q] = id; stack.push(q); }
        }
      }
      sizes.push(size);
    }
    const largest = Math.max(...sizes);
    const total = sizes.reduce((a, b) => a + b, 0);
    for (let i = 0; i < N * N; i++) {
      if (label[i] && sizes[label[i]] < largest * 0.12) map[i] = 0;
    }
    return { largest, coverage: total / (N * N) };
  }

  /**
   * On a hanger, a patch of wall shows between the hanger and the back of the
   * neck, and the model counts it as clothing. Inside the collar area only,
   * remove what matches the wall and not the garment. When the two are too
   * alike to tell apart (a white shirt on a white wall) leave it be.
   */
  function openCollar(map, rgb) {
    let x0 = N, x1 = 0, y0 = N, y1 = 0;
    for (let i = 0; i < N * N; i++) if (map[i] > 0.5) {
      const x = i % N, y = (i / N) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const w = x1 - x0, h = y1 - y0;
    if (w < 20 || h < 20) return;
    const median = pick => {
      const ch = [[], [], []];
      pick(i => { for (let c = 0; c < 3; c++) ch[c].push(rgb[i * 4 + c]); });
      return ch[0].length < 30 ? null : ch.map(a => a.sort((p, q) => p - q)[a.length >> 1]);
    };
    // The wall just around the shoulders, not the whole room.
    const wall = median(add => {
      for (let y = Math.max(0, y0 - 6); y < y0 + h * 0.3; y++)
        for (let x = Math.max(0, x0 - 8); x < Math.min(N, x1 + 8); x++)
          if (map[(y | 0) * N + x] < 0.08) add((y | 0) * N + x);
    });
    const cloth = median(add => {
      for (let y = y0 + h * 0.2; y < y0 + h * 0.55; y++)
        for (let x = x0 + w * 0.25; x < x1 - w * 0.25; x++) {
          const i = (y | 0) * N + (x | 0);
          if (map[i] > 0.8) add(i);
        }
    });
    if (!wall || !cloth) return;
    const dist = (a, i) => Math.hypot(a[0] - rgb[i * 4], a[1] - rgb[i * 4 + 1], a[2] - rgb[i * 4 + 2]);
    const apart = Math.hypot(wall[0] - cloth[0], wall[1] - cloth[1], wall[2] - cloth[2]);
    if (apart < 70) return;
    for (let y = y0; y < y0 + h * 0.17; y++)
      for (let x = Math.round(x0 + w * 0.2); x < x1 - w * 0.2; x++) {
        const i = y * N + x;
        if (map[i] > 0.3 && dist(wall, i) < Math.min(62, apart * 0.45) && dist(cloth, i) > apart * 0.5) map[i] = 0;
      }
    // Pixel-by-pixel decisions leave a ragged line; soften just this area.
    const raw = Float32Array.from(map);
    for (let y = Math.max(2, y0); y < y0 + h * 0.17; y++)
      for (let x = Math.round(x0 + w * 0.2); x < x1 - w * 0.2; x++) {
        let sum = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) sum += raw[(y + dy) * N + x + dx];
        map[y * N + x] = sum / 25;
      }
  }

  /**
   * The garment's bounding box. A hanger's hook is a thin wire sticking up out
   * of the top; including it would shrink the shirt to make room for it, so
   * leading rows far narrower than the garment are left out.
   */
  function boundsOf(alpha, w, h) {
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    const widths = new Int32Array(h);
    for (let y = 0; y < h; y++) {
      let n = 0;
      for (let x = 0; x < w; x++) {
        if (alpha[y * w + x] < 110) continue;
        n++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
      }
      widths[y] = n;
      if (n) { if (y < y0) y0 = y; y1 = y; }
    }
    if (x1 < 0) return null;

    // A hook stays thin for a while; a collar or the heel of a shoe is only
    // narrow for the first few rows, and must not lose its top.
    const widest = Math.max(...widths);
    const tall = y1 - y0;
    let top = y0;
    while (top < y1 && widths[top] < widest * 0.14) top++;
    if (top - y0 > tall * 0.035 && top - y0 < tall * 0.2) y0 = top;

    const pad = Math.round(Math.max(w, h) * 0.004);
    x0 = Math.max(0, x0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    return [x0 / w, y0 / h, (x1 - x0 + 1) / w, (y1 - y0 + 1) / h];
  }

  /** Turn an alpha canvas into the stored form. */
  function finish(c) {
    const { width: w, height: h } = c;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, w, h);
    const alpha = new Uint8ClampedArray(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = img.data[i * 4 + 3];
    const box = boundsOf(alpha, w, h);
    return box ? { mask: c.toDataURL('image/png'), box } : null;
  }

  function maskSize(w, h) {
    const k = Math.min(1, MASK_LONG_SIDE / Math.max(w, h));
    return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  }

  /* ---------------------- making a cutout ---------------------- */

  // What the model saw in a photo, so changing the category while adding a
  // piece can redo the finishing touches without running the model again.
  const seen = new WeakMap();

  /** Resolves to { mask, box }, or null when nothing in the photo stands out. */
  async function make(source, width, height, category) {
    if (!seen.has(source)) {
      const { input, rgb } = toInput(source);
      seen.set(source, { map: await infer(input), rgb });
    }
    const { rgb } = seen.get(source);
    const map = Float32Array.from(seen.get(source).map);

    let lo = Infinity, hi = -Infinity;
    for (const v of map) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (hi - lo < 0.2) return null;
    for (let i = 0; i < map.length; i++) map[i] = (map[i] - lo) / (hi - lo);

    if (category === 'shirt') openCollar(map, rgb);
    const { coverage } = keepMainPieces(map);
    if (coverage < 0.02 || coverage > 0.97) return null;

    // Enlarge the soft map first and sharpen it second: doing it the other way
    // round leaves 320-pixel stair-steps along every seam.
    const small = canvas(N, N);
    const sctx = small.getContext('2d');
    const sdata = sctx.createImageData(N, N);
    for (let i = 0; i < N * N; i++) sdata.data[i * 4 + 3] = map[i] * 255;
    sctx.putImageData(sdata, 0, 0);

    const [w, h] = maskSize(width, height);
    const big = canvas(w, h);
    const bctx = big.getContext('2d', { willReadFrequently: true });
    bctx.imageSmoothingEnabled = true;
    bctx.imageSmoothingQuality = 'high';
    bctx.drawImage(small, 0, 0, w, h);
    const out = bctx.getImageData(0, 0, w, h);
    // Cut slightly inside the edge, so no sliver of pale wall is left glowing
    // around dark clothes.
    for (let i = 3; i < out.data.length; i += 4) {
      out.data[i - 3] = out.data[i - 2] = out.data[i - 1] = 0;
      out.data[i] = 255 * smoothstep(0.5, 0.82, out.data[i] / 255);
    }
    bctx.putImageData(out, 0, 0);
    return finish(big);
  }

  /**
   * A photo that arrives already cut out (for example the iPhone's own "copy
   * subject") carries its stencil in its transparency; use that instead.
   */
  function fromTransparency(source, width, height) {
    const [w, h] = maskSize(width, height);
    const c = canvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    let clear = 0;
    for (let i = 3; i < img.data.length; i += 4) {
      if (img.data[i] < 20) clear++;
      img.data[i - 3] = img.data[i - 2] = img.data[i - 1] = 0;
    }
    if (clear < w * h * 0.03) return null;
    ctx.putImageData(img, 0, 0);
    return finish(c);
  }

  /* ---------------------- using a cutout ---------------------- */

  const loadImage = src => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image.'));
    img.src = src;
  });

  /** Paint the garment alone, cropped to its box, onto a transparent canvas. */
  async function paint(source, width, height, cut, longSide = 1200) {
    const mask = await loadImage(cut.mask);
    const [bx, by, bw, bh] = cut.box;
    const sw = bw * width, sh = bh * height;
    const k = Math.min(1, longSide / Math.max(sw, sh));
    const c = canvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)));
    const { width: w, height: hh } = c;
    const garment = ctx => ctx.drawImage(source, bx * width, by * height, sw, sh, 0, 0, w, hh);
    const stencil = (ctx, dx = 0, dy = 0) => ctx.drawImage(mask,
      bx * mask.width, by * mask.height, bw * mask.width, bh * mask.height, dx, dy, w, hh);
    const around = (r, fn) => {
      for (let i = 0; i < 12; i++) fn(Math.cos(i * Math.PI / 6) * r, Math.sin(i * Math.PI / 6) * r);
    };

    // The outermost few pixels of any garment are blended with the wall behind
    // it, which glows on a dark page. So take the garment's own color from
    // safely inside the edge and smear it outward over that rim.
    const rim = Math.max(2, Math.max(w, hh) * 0.0055);
    const inner = canvas(w, hh);
    const ictx = inner.getContext('2d');
    ictx.imageSmoothingQuality = 'high';
    garment(ictx);
    ictx.globalCompositeOperation = 'destination-in';
    around(rim, (dx, dy) => stencil(ictx, dx, dy));

    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    around(rim * 1.5, (dx, dy) => ctx.drawImage(inner, dx, dy));
    around(rim * 0.7, (dx, dy) => ctx.drawImage(inner, dx, dy));
    ctx.drawImage(inner, 0, 0);
    // Anything too thin to have an inside (laces, straps) keeps its real pixels.
    ctx.globalCompositeOperation = 'destination-over';
    garment(ctx);
    ctx.globalCompositeOperation = 'destination-in';
    stencil(ctx);
    return c;
  }

  /* ---------------------- shirt or pants? ---------------------- */

  // A logistic model over the outline alone: how tall it is for its width, then
  // how filled each cell of an 8x8 grid is (left half; the right is mirrored
  // onto it). Fitted on 450 labelled photos; on photos it had not seen, scoring
  // above 0.8 caught 88% of trousers and under 1% of tops.
  const BIAS = 0.84, TALL = 1.55;
  const CELLS = [
    -0.03, 0.49, 1.22, 0.24,
    -1.2, -0.46, 0.57, 0.31,
    -0.76, -0.16, 0.12, 0.32,
    -0.52, -0.1, -0.1, 0.16,
    -0.76, 0.08, -0.28, -0.6,
    -0.17, -0.09, -0.55, -1.49,
    0.54, 0.3, -0.38, -1.87,
    0.73, 0.82, 0.25, -1.73
  ];

  /** 0 = certainly a top, 1 = certainly trousers. Says nothing about shoes. */
  async function pantsLikelihood(cut) {
    const mask = await loadImage(cut.mask);
    const [bx, by, bw, bh] = cut.box;
    const S = 64;
    const c = canvas(S, S);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(mask, bx * mask.width, by * mask.height, bw * mask.width, bh * mask.height, 0, 0, S, S);
    const px = ctx.getImageData(0, 0, S, S).data;
    let sum = BIAS + TALL * 4 * Math.log((bh * mask.height) / (bw * mask.width));
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        if (px[(y * S + x) * 4 + 3] < 128) continue;
        const col = Math.min(x >> 3, 7 - (x >> 3));
        sum += CELLS[(y >> 3) * 4 + col] / 128;
      }
    return 1 / (1 + Math.exp(-sum));
  }

  return { make, fromTransparency, paint, loadImage, stop, pantsLikelihood };
})();
