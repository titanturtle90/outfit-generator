/* =============================================================
   smooth.js: presses the wrinkles out of a cut-out garment.

   A wrinkle on plain cloth is only light and shadow, so this works
   out how light the cloth would be if it lay flat and moves each
   area most of the way there. The change is a soft brightness map:
   weave, stitching and color come from the photo untouched.

   On patterned cloth light and dark ARE the garment, so `look()`
   decides first whether a piece is plain, and apply() isn't meant
   for the rest. No DOM in here; it also runs as its own worker.
   ============================================================= */
const Smooth = (function () {
  const LONG = 560;            // working size; the map is enlarged afterwards

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  /* ---------------------- small image tools ---------------------- */

  /** Shrink to working size: lightness 0-100, coverage 0-1, and two color axes. */
  function shrink({ data, width, height }) {
    const k = Math.min(1, LONG / Math.max(width, height));
    const w = Math.max(8, Math.round(width * k)), h = Math.max(8, Math.round(height * k));
    const n = w * h, L = new Float32Array(n), A = new Float32Array(n);
    const U = new Float32Array(n), V = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor(y * height / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * height / h));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor(x * width / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * width / w));
        let r = 0, g = 0, b = 0, a = 0, c = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
          const i = (yy * width + xx) * 4, al = data[i + 3];
          r += data[i] * al; g += data[i + 1] * al; b += data[i + 2] * al; a += al; c++;
        }
        const i = y * w + x;
        A[i] = a / c / 255;
        if (a) { r /= a; g /= a; b /= a; }
        L[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 2.55;
        const sum = r + g + b + 24;      // the 24 keeps near-black noise from reading as color
        U[i] = 100 * (r - g) / sum;
        V[i] = 100 * (b - g) / sum;
      }
    }
    return { w, h, L, A, U, V };
  }

  /** Three box passes: near enough a Gaussian, at a cost that ignores its size. */
  function blur(src, w, h, sigma) {
    const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
    let a = Float32Array.from(src), b = new Float32Array(src.length);
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < h; y++) {
        let s = 0; const o = y * w;
        for (let x = -r; x < w; x++) {
          if (x + r < w) s += a[o + x + r];
          if (x - r - 1 >= 0) s -= a[o + x - r - 1];
          if (x >= 0) b[o + x] = s / (2 * r + 1);
        }
      }
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let y = -r; y < h; y++) {
          if (y + r < h) s += b[(y + r) * w + x];
          if (y - r - 1 >= 0) s -= b[(y - r - 1) * w + x];
          if (y >= 0) a[y * w + x] = s / (2 * r + 1);
        }
      }
    }
    return a;
  }

  /** Blur that only averages where `weight` says the cloth is. */
  function blurIn(src, weight, w, h, sigma) {
    const n = src.length, p = new Float32Array(n);
    for (let i = 0; i < n; i++) p[i] = src[i] * weight[i];
    const top = blur(p, w, h, sigma), bottom = blur(weight, w, h, sigma);
    for (let i = 0; i < n; i++) top[i] = bottom[i] > 1e-4 ? top[i] / bottom[i] : src[i];
    return top;
  }

  const percentile = (values, q) => {
    const s = Float32Array.from(values).sort();
    return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
  };

  /** Coverage pulled in from the edge, where cloth and background mix. */
  function inside(A, w, h) {
    const soft = blur(A, w, h, 3), out = new Float32Array(A.length);
    for (let i = 0; i < out.length; i++) out[i] = soft[i] > 0.93 ? 1 : 0;
    return out;
  }

  /* ---------------------- plain or patterned? ---------------------- */

  /**
   * Three signs of a pattern, all measured on the body of the garment:
   *  hue    colors that differ from each other (shadows don't change color much)
   *  busy   how much of it is crisp light/dark edges (folds are soft)
   *  spread how far lightness strays from its surroundings
   */
  function look(image, category) {
    const { w, h, L, A, U, V } = shrink(image);
    const inn = inside(A, w, h), D = Math.min(w, h);
    const from = category === 'pants' ? 0.16 : 0.22;   // below collar or waistband
    const smoothU = blurIn(U, inn, w, h, 1.6), smoothV = blurIn(V, inn, w, h, 1.6);
    const near = blurIn(L, inn, w, h, 1), wide = blurIn(L, inn, w, h, D * 0.06);
    const us = [], vs = [], ids = [];
    for (let y = Math.round(h * from); y < h * 0.95; y++)
      for (let x = 0; x < w; x++) if (inn[y * w + x]) { const i = y * w + x; ids.push(i); us.push(smoothU[i]); vs.push(smoothV[i]); }
    if (ids.length < 400) return { plain: false, hue: 0, busy: 0, spread: 0 };
    const mu = percentile(us, 0.5), mv = percentile(vs, 0.5);
    // Vivid cloth shifts more between light and shade, so judge it against itself.
    const hue = percentile(ids.map(i => Math.hypot(smoothU[i] - mu, smoothV[i] - mv)), 0.88) /
      (1 + Math.hypot(mu, mv) / 25);
    let crisp = 0;
    const dev = [];
    for (const i of ids) {
      if (Math.hypot(near[i + 1] - near[i - 1], near[i + w] - near[i - w]) > 9) crisp++;
      dev.push(Math.abs(near[i] - wide[i]));
    }
    const busy = 100 * crisp / ids.length, spread = percentile(dev, 0.85);
    // Heavy creasing is both strong and busy. Strong but not busy means large
    // areas of different cloth, such as a grey panel on a white shirt.
    const blocks = spread > 17 && busy < 8;
    return { hue, busy, spread, plain: hue < 5.5 && busy < 30 && !blocks };
  }

  /* ---------------------- what must stay ---------------------- */

  /** 0 = just cloth, 1 = part of the garment's construction. */
  function structure(s, inn, category) {
    const { w, h, L, A, U, V } = s, n = w * h, D = Math.min(w, h);
    // Dark, narrow lines: how sharply lightness bends, at two widths.
    const ridge = new Float32Array(n);
    for (const sigma of [1.1, 1.8]) {
      const g = blurIn(L, inn, w, h, sigma);
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        if (!inn[i]) continue;
        const xx = g[i + 2] - 2 * g[i] + g[i - 2], yy = g[i + 2 * w] - 2 * g[i] + g[i - 2 * w];
        const xy = (g[i + 2 * w + 2] - g[i + 2 * w - 2] - g[i - 2 * w + 2] + g[i - 2 * w - 2]) / 4;
        const bend = (xx + yy) / 2 + Math.hypot((xx - yy) / 2, xy);
        if (bend > ridge[i]) ridge[i] = bend;
      }
    }

    // The middle of the neck or waistband; buttons and flies line up under it.
    let cx = 0, cn = 0, first = 0;
    while (first < h && !A.subarray(first * w, first * w + w).some(v => v > 0.5)) first++;
    for (let y = first; y < first + h * 0.07 && y < h; y++)
      for (let x = 0; x < w; x++) if (A[y * w + x] > 0.5) { cx += x; cn++; }
    cx = cn ? cx / cn : w / 2;

    // Follow each line, then keep the long central ones and columns of buttons.
    const label = new Int32Array(n), parts = [], stack = [];
    for (let start = 0; start < n; start++) {
      if (label[start] || ridge[start] < 3) continue;
      const p = { id: parts.length + 1, x0: w, x1: 0, y0: h, y1: 0, peak: 0 };
      stack.push(start); label[start] = p.id;
      while (stack.length) {
        const i = stack.pop(), x = i % w, y = (i / w) | 0;
        p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y);
        p.peak = Math.max(p.peak, ridge[i]);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const q = i + dy * w + dx;
          if (q >= 0 && q < n && !label[q] && ridge[q] >= 3) { label[q] = p.id; stack.push(q); }
        }
      }
      parts.push(p);
    }
    const keep = new Uint8Array(parts.length + 1);
    const mid = p => (p.x0 + p.x1) / 2;
    for (const p of parts) {
      if (p.y1 - p.y0 > h * 0.3 && p.x1 - p.x0 < w * 0.22 && p.peak > 6 && Math.abs(mid(p) - cx) < w * 0.16) keep[p.id] = 1;
    }
    if (category === 'shirt') {
      const dots = parts.filter(p => {
        const a = p.x1 - p.x0 + 1, b = p.y1 - p.y0 + 1;
        return Math.max(a, b) > D * 0.008 && Math.max(a, b) < D * 0.05 && Math.max(a, b) / Math.min(a, b) < 2.2 &&
          p.peak > 7 && Math.abs(mid(p) - cx) < w * 0.14;
      });
      const column = percentile(dots.map(mid), 0.5);
      const lined = dots.filter(p => Math.abs(mid(p) - column) < w * 0.05);
      if (lined.length >= 3) lined.forEach(p => { keep[p.id] = 1; });
    }
    let P = new Float32Array(n);
    for (let i = 0; i < n; i++) if (label[i] && keep[label[i]]) P[i] = 1;
    P = blur(P, w, h, 2);
    for (let i = 0; i < n; i++) P[i] = clamp(P[i] * 2.4, 0, 1);

    // Collar, or waistband with its pockets and fly. And anything of another
    // color, or far brighter than the cloth around it: labels, logos, trim.
    const u = blurIn(U, inn, w, h, 1.4), v = blurIn(V, inn, w, h, 1.4);
    const cloth = [];
    for (let i = Math.round(h * 0.3) * w; i < n * 0.9; i += 3) if (inn[i]) cloth.push(i);
    const mu = percentile(cloth.map(i => u[i]), 0.5), mv = percentile(cloth.map(i => v[i]), 0.5);
    const around = blurIn(L, inn, w, h, D * 0.09), near = blurIn(L, inn, w, h, 1);
    const other = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const top = category === 'pants'
        ? clamp((first + h * 0.2 - y) / (h * 0.07), 0, 1)
        : clamp((first + h * 0.17 - y) / (h * 0.04), 0, 1) * clamp((w * 0.2 - Math.abs(x - cx)) / (w * 0.05), 0, 1);
      if (top > P[i]) P[i] = top;
      if (!inn[i]) continue;
      other[i] = Math.max(clamp((Math.hypot(u[i] - mu, v[i] - mv) - 9 - 0.7 * Math.max(0, around[i] - near[i] - 3)) / 5, 0, 1),
        clamp((near[i] - around[i] - 17) / 8, 0, 1));
    }
    const wide = blur(other, w, h, 2);
    for (let i = 0; i < n; i++) P[i] = Math.max(P[i], clamp(wide[i] * 1.6, 0, 1));
    return P;
  }

  /* ---------------------- pressing ---------------------- */

  /** Changes `image` ({ data, width, height }) in place. */
  function apply(image, category, strength = 0.85) {
    const s = shrink(image), { w, h, L, A } = s, n = w * h, D = Math.min(w, h);
    const inn = inside(A, w, h);
    const P = structure(s, inn, category);
    const near = blurIn(L, A, w, h, 1);

    // The flat cloth: a broad average that keeps discounting whatever sticks
    // out from it, so creases can't drag it up or down.
    const calm = new Float32Array(n), wt = new Float32Array(n);
    for (let i = 0; i < n; i++) calm[i] = inn[i] * (1 - P[i]) + 0.004 * A[i];
    let flat = blurIn(L, calm, w, h, D * 0.075);
    for (let k = 0; k < 4; k++) {
      for (let i = 0; i < n; i++) { const d = (L[i] - flat[i]) / 7; wt[i] = calm[i] * (Math.exp(-d * d) + 0.02); }
      flat = blurIn(L, wt, w, h, D * 0.075);
    }
    const broad = blurIn(flat, calm, w, h, D * 0.24);

    const gain = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const target = broad[i] + 0.62 * (flat[i] - broad[i]);
      const free = strength * (1 - P[i]);
      const now = Math.max(near[i], 1.5);
      gain[i] = clamp((now + free * (target - now) + 1) / (now + 1), 0.6, 1.9);
    }
    // Shade is tinted by whatever light bounces into it, and brightening it
    // would bring that tint out as streaks. So shade that gets lifted also moves
    // toward the cloth's own color. From U and V: r/g and b/g relative to g.
    const cloth = [];
    for (let i = 0; i < n; i += 3) if (inn[i] && P[i] < 0.2 && Math.abs(near[i] - flat[i]) < 6) cloth.push(i);
    const mu = percentile(cloth.map(i => s.U[i]), 0.5) / 100, mv = percentile(cloth.map(i => s.V[i]), 0.5) / 100;
    const u = blurIn(s.U, A, w, h, 1.2), v = blurIn(s.V, A, w, h, 1.2);
    const parts = (a, b) => { const g = (1 - a - b) / 3; return [Math.max(0.03, g + a), Math.max(0.03, g), Math.max(0.03, g + b)]; };
    const own = parts(mu, mv);
    const cover = A.map(v => v + 1e-3);
    const map = [0, 1, 2].map(c => {
      const m = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const has = parts(u[i] / 100, v[i] / 100);
        // A real color difference is a print, not a tint.
        const print = clamp((Math.hypot(u[i] / 100 - mu, v[i] / 100 - mv) - 0.13) / 0.07, 0, 1);
        const t = 0.85 * (1 - P[i]) * (1 - print) * clamp((gain[i] - 1.02) * 5, 0, 1);
        const want = has.map((q, j) => q + t * (own[j] - q));
        const light = 0.299 * want[0] + 0.587 * want[1] + 0.114 * want[2];
        const was = 0.299 * has[0] + 0.587 * has[1] + 0.114 * has[2];
        m[i] = gain[i] * clamp(want[c] / has[c] * was / light, 0.6, 1.6);
      }
      return blurIn(m, cover, w, h, 0.8);
    });

    const { data, width, height } = image;
    for (let y = 0; y < height; y++) {
      const fy = clamp((y + 0.5) * h / height - 0.5, 0, h - 1.001), y0 = fy | 0, ty = fy - y0;
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        if (!data[o + 3]) continue;
        const fx = clamp((x + 0.5) * w / width - 0.5, 0, w - 1.001), x0 = fx | 0, tx = fx - x0, i = y0 * w + x0;
        for (let c = 0; c < 3; c++) {
          const m = map[c];
          data[o + c] *= (m[i] * (1 - tx) + m[i + 1] * tx) * (1 - ty) + (m[i + w] * (1 - tx) + m[i + w + 1] * tx) * ty;
        }
      }
    }
    return image;
  }

  return { look, apply };
})();

/* Loaded as a worker, it answers messages; loaded any other way, it doesn't. */
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = e => {
    const { id, job, image, category } = e.data;
    if (job === 'look') return self.postMessage({ id, result: Smooth.look(image, category) });
    Smooth.apply(image, category);
    self.postMessage({ id, result: image }, [image.data.buffer]);
  };
}
if (typeof module !== 'undefined') module.exports = Smooth;
