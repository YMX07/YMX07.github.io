// Shared helpers for the exhibits. No network, no tracking: everything runs here.

export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const small = () => innerWidth < 760;

// Seeded RNG (mulberry32) so every visitor sees the same synthetic world.
export function rng(seed = 48213) {
  let a = seed >>> 0;
  const r = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.normal = () => {
    let u = 0, v = 0;
    while (u === 0) u = r();
    while (v === 0) v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return r;
}

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const fmt = (x, d = 0) => x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });

export const C = {
  bg: "#07090d", fg: "#ece8df", mut: "#8a8f98", dim: "#4a4f58", line: "rgba(236,232,223,0.08)",
  amber: "#f2a93b", amberHi: "#ffd28a", cyan: "#5ad1e6", red: "#ff5d5d", green: "#5fd38d", violet: "#a78bfa",
};

// A 2D canvas that tracks its container size and device pixel ratio.
export function canvas2d(el) {
  const cv = document.createElement("canvas");
  el.appendChild(cv);
  const ctx = cv.getContext("2d");
  const st = { w: 0, h: 0, dpr: 1 };
  const fit = () => {
    const r = el.getBoundingClientRect();
    st.dpr = Math.min(devicePixelRatio || 1, 2);
    st.w = Math.max(1, r.width); st.h = Math.max(1, r.height);
    cv.width = Math.round(st.w * st.dpr); cv.height = Math.round(st.h * st.dpr);
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
  };
  fit();
  const ro = new ResizeObserver(fit); ro.observe(el);
  return { cv, ctx, st, dispose() { ro.disconnect(); cv.remove(); } };
}

// requestAnimationFrame loop that only runs while `alive()` is true.
export function loop(draw) {
  let id = 0, last = performance.now(), running = false;
  const tick = (t) => {
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    draw(dt, t / 1000);
    if (running) id = requestAnimationFrame(tick);
  };
  return {
    start() { if (!running) { running = true; last = performance.now(); id = requestAnimationFrame(tick); } },
    stop() { running = false; cancelAnimationFrame(id); },
  };
}

// Tween helper: returns a function giving progress 0..1 since `start()`.
export function tween(dur) {
  let t0 = -1;
  return {
    start() { t0 = performance.now(); },
    reset() { t0 = -1; },
    get p() { return t0 < 0 ? 0 : clamp((performance.now() - t0) / (dur * 1000), 0, 1); },
    get on() { return t0 >= 0; },
  };
}

// Glow text / labels on 2D canvas.
export function label(ctx, txt, x, y, { color = C.mut, size = 11, align = "left", weight = 400, font = "mono" } = {}) {
  ctx.font = `${weight} ${size}px ${font === "mono" ? "'IBM Plex Mono', ui-monospace, monospace" : "Inter, system-ui, sans-serif"}`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.fillText(txt, x, y);
}

// HUD writer: big numbers over the stage.
export function hud(el, items) {
  el.innerHTML = items.map(([k, v, cls = ""]) =>
    `<div class="h-item"><div class="h-v ${cls}">${v}</div><div class="h-k">${k}</div></div>`).join("");
}
