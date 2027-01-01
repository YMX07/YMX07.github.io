// 07 · Python against C. Three collectors drink from the same market feed; the slow ones drown.
import { canvas2d, loop, label, hud, C, fmt } from "../lib.js";

// Throughput relative to my first collector (measured ratios: C = 1,100x it and 76x tuned Python).
const LANES = [
  { n: "My first Python collector", x: 1, col: "#6fb3c8" },
  { n: "Tuned Python", x: 1100 / 76, col: C.amber },
  { n: "C", x: 1100, col: C.green },
];
const BASE = 260;        // messages/s the first collector can handle (illustrative unit)

export function mount(stage, hudEl) {
  const { ctx, st, dispose } = canvas2d(stage);
  let mode = "idle", rate = 150, q = [0, 0, 0], tt = 0, bars = 0;
  const dots = [];

  const draw = (dt) => {
    const { w, h } = st; ctx.clearRect(0, 0, w, h);
    if (mode === "bars") return drawBars(w, h, dt);
    tt += dt;
    let target = 150;
    if (mode === "hose") target = 900;
    if (mode === "burst") target = tt % 6 < 1.4 ? 9000 : 1100;
    rate += (target - rate) * Math.min(1, dt * 3);
    const L = Math.min(200, w * 0.3), R = w - 120, ys = LANES.map((_, i) => h * (0.25 + i * 0.25));
    LANES.forEach((ln, i) => {
      const cap = BASE * ln.x;
      q[i] = Math.max(0, q[i] + (rate - cap) * dt);
      const y = ys[i];
      label(ctx, ln.n, L - 14, y, { color: C.fg, size: 11.5, align: "right", font: "sans" });
      ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke();
      // queue bar (backlog)
      const qw = Math.min(R - L, Math.sqrt(q[i]) * 3.2);
      ctx.fillStyle = ln.col; ctx.globalAlpha = 0.22; ctx.fillRect(R - qw, y - 9, qw, 18); ctx.globalAlpha = 1;
      // processor
      ctx.beginPath(); ctx.arc(R + 18, y, 9, 0, 7); ctx.fillStyle = ln.col; ctx.fill();
      const lag = q[i] / cap;
      label(ctx, lag < 0.01 ? "live" : `${lag < 10 ? lag.toFixed(1) : fmt(lag)} s behind`, R + 34, y, { color: lag > 1 ? C.red : C.mut, size: 10.5 });
    });
    // incoming messages: dots flowing right at the market rate
    const spawn = Math.min(400, rate * dt * 0.25);
    for (let s = 0; s < spawn; s++) dots.push({ x: L, lane: Math.floor(Math.random() * 3), v: 260 + Math.random() * 200, j: (Math.random() - 0.5) * 10 });
    for (let i = dots.length - 1; i >= 0; i--) {
      const d = dots[i]; d.x += d.v * dt;
      const qw = Math.min(R - L, Math.sqrt(q[d.lane]) * 3.2);
      if (d.x > R - qw) { dots.splice(i, 1); continue; }
      ctx.fillStyle = "rgba(236,232,223,0.65)"; ctx.fillRect(d.x, ys[d.lane] + d.j, 2, 2);
    }
    if (dots.length > 3000) dots.splice(0, dots.length - 3000);
    hud(hudEl, [["market feed", `${fmt(rate)} msg/s`], ["first collector", q[0] / BASE < 0.01 ? "live" : `${(q[0] / BASE).toFixed(1)} s late`, q[0] / BASE > 1 ? "neg" : ""], ["tuned Python", q[1] / (BASE * LANES[1].x) < 0.01 ? "live" : `${(q[1] / (BASE * LANES[1].x)).toFixed(1)} s late`, q[1] / (BASE * LANES[1].x) > 0.5 ? "neg" : "pos"]]);
  };

  const drawBars = (w, h, dt) => {
    bars = Math.min(1, bars + dt * 0.8);
    const L = Math.min(200, w * 0.3), R = w - 90, lg = (x) => Math.log10(x) / Math.log10(1100);
    LANES.forEach((ln, i) => {
      const y = h * (0.28 + i * 0.22);
      label(ctx, ln.n, L - 14, y, { color: C.fg, size: 11.5, align: "right", font: "sans" });
      const bw = Math.max(4, (R - L) * lg(Math.max(1.0001, ln.x)) * bars);
      ctx.fillStyle = ln.col; ctx.fillRect(L, y - 10, i === 0 ? 4 : bw, 20);
      label(ctx, `${ln.x < 100 ? ln.x.toFixed(1) : fmt(ln.x)}×`, L + (i === 0 ? 4 : bw) + 10, y, { color: ln.col, size: 12, weight: 500 });
    });
    label(ctx, "throughput vs my first collector · log scale", L, h * 0.9, { color: C.mut, size: 10 });
    hud(hudEl, [["first Python, per message", "3,654 µs"], ["tuned Python", "251 µs"], ["C, Clang -O3", "3.3 µs", "pos"], ["C vs first", "1,100×", "pos"]]);
  };

  const lp = loop(draw);
  return {
    start: lp.start, stop: lp.stop,
    act(k) { if (k === 0) mode = "hose"; if (k === 1) { mode = "burst"; tt = 0; } if (k === 2) { mode = "bars"; bars = 0; } },
    reset() { mode = "idle"; rate = 150; q = [0, 0, 0]; dots.length = 0; },
    dispose() { lp.stop(); dispose(); },
  };
}
