// 10 · Is Bitcoin's volatility rough? Log-volatility as fractional Brownian motion with Hurst exponent H.
import { canvas2d, loop, label, hud, C, rng, ease } from "../lib.js";

function fft(re, im) {                       // in-place radix-2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
// Davies-Harte: exact fractional Gaussian noise of length n (power of two), cumulated into fBM.
function fbm(H, n, seed) {
  const r = rng(seed), m = 2 * n, g = (k) => 0.5 * (Math.abs(k + 1) ** (2 * H) - 2 * Math.abs(k) ** (2 * H) + Math.abs(k - 1) ** (2 * H));
  const re = new Float64Array(m), im = new Float64Array(m);
  for (let k = 0; k <= n; k++) re[k] = g(k);
  for (let k = n + 1; k < m; k++) re[k] = g(m - k);
  fft(re, im);
  const lam = Array.from(re, (x) => Math.max(0, x));
  const zr = new Float64Array(m), zi = new Float64Array(m);
  zr[0] = Math.sqrt(lam[0] / m) * r.normal(); zr[n] = Math.sqrt(lam[n] / m) * r.normal();
  for (let k = 1; k < n; k++) {
    const s = Math.sqrt(lam[k] / (2 * m)); zr[k] = s * r.normal(); zi[k] = s * r.normal();
    zr[m - k] = zr[k]; zi[m - k] = -zi[k];
  }
  fft(zr, zi);
  const out = new Float64Array(n); let acc = 0;
  for (let i = 0; i < n; i++) { acc += zr[i]; out[i] = acc; }
  return out;
}

export function mount(stage, hudEl) {
  const { ctx, st, dispose } = canvas2d(stage);
  const N = 2048;
  let H = 0.5, Hshow = 0.5, Hfrom = 0.5, ht = 1, zoom = 0, zt = 1, zTo = 0;
  const cache = new Map();
  const path = (h) => {
    const key = h.toFixed(2);
    if (!cache.has(key)) cache.set(key, fbm(h, N, 48213));
    return cache.get(key);
  };
  // slider
  const ui = document.createElement("label"); ui.className = "ex-slider";
  ui.innerHTML = `H <input type="range" min="0.05" max="0.95" step="0.01" value="0.5"><output>0.50</output>`;
  stage.appendChild(ui);
  const inp = ui.querySelector("input"), outp = ui.querySelector("output");
  inp.addEventListener("input", () => setH(parseFloat(inp.value)));
  const setH = (h) => { Hfrom = Hshow; H = h; ht = 0; inp.value = String(h); outp.textContent = h.toFixed(2); };

  const draw = (dt) => {
    const { w, h } = st; ctx.clearRect(0, 0, w, h);
    if (ht < 1) { ht = Math.min(1, ht + dt * 2.2); Hshow = Hfrom + (H - Hfrom) * ease(ht); }
    if (zt < 1) { zt = Math.min(1, zt + dt * 0.9); zoom = zoom + (zTo - zoom) * ease(zt); }
    const hs = Math.round(Hshow * 100) / 100;
    const a = path(hs);
    // window: full path, or 1/8 of it rescaled (self-similarity: the zoomed path is just as rough)
    const span = N * (1 - zoom * (7 / 8)), start = Math.floor((N - span) * 0.55);
    let lo = Infinity, hi = -Infinity;
    for (let i = start; i < start + span; i++) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); }
    const L = 30, R = w - 24, T = h * 0.14, B = h * 0.8;
    ctx.strokeStyle = hs < 0.3 ? C.amber : hs > 0.6 ? C.cyan : C.fg; ctx.lineWidth = 1.3; ctx.beginPath();
    const step = Math.max(1, Math.floor(span / (R - L) / 1.5));
    for (let i = 0; i < span; i += step) {
      const x = L + (R - L) * i / span, y = B - (B - T) * (a[start + i] - lo) / (hi - lo || 1);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke(); ctx.lineWidth = 1;
    label(ctx, zoom > 0.5 ? "zoomed in 8×, rescaled" : "log-volatility, synthetic path", L, h * 0.9, { color: C.mut, size: 10 });
    label(ctx, `H = ${hs.toFixed(2)}`, R, T - 14, { color: C.fg, size: 12, align: "right", weight: 500 });
    hud(hudEl, [["Hurst exponent H", hs.toFixed(2)], ["plain Brownian motion", "0.50"], ["Bitcoin, my estimate", "0.12 to 0.13", "pos"]]);
  };

  const lp = loop(draw);
  return {
    start: lp.start, stop: lp.stop,
    act(k) { if (k === 0) setH(0.12); if (k === 1) { zTo = 1; zt = 0; } if (k === 2) { zTo = 0; zt = 0; setH(0.8); } },
    reset() { zTo = 0; zt = 0; setH(0.5); },
    dispose() { lp.stop(); dispose(); ui.remove(); },
  };
}
