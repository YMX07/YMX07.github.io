// 02 · The exchange that goes dark. A stop cannot fire while the venue is down.
import { canvas2d, loop, label, hud, C, rng } from "../lib.js";

export function mount(stage, hudEl) {
  const { ctx, st, dispose } = canvas2d(stage);
  const N = 300, O0 = 120, O1 = 175;
  // Synthetic price path: crosses the stop inside the outage, exits just past it on reconnect, then keeps falling.
  let px, ENTRY, STOP;
  for (let sd = 48213; ; sd++) {
    const r = rng(sd); px = [100];
    for (let i = 1; i < N; i++) px.push(px[i - 1] * (1 + r.normal() * 0.0007 + (i < 110 ? 0.00008 : i < O1 ? -0.00035 : -0.0009)));
    ENTRY = px[40]; STOP = ENTRY * 0.985;
    const cross = px.findIndex((p, i) => i > 40 && p < STOP), ret = px[O1] / ENTRY - 1;
    if (cross > 135 && cross < 165 && ret > -0.022 && ret < -0.016 && Math.min(...px.slice(O1)) / ENTRY - 1 < -0.07) break;
  }
  let mode = "idle", t = 0, cal = 0;

  const exitAt = () => {
    if (mode === "broken") return null;             // gave up after the failed request
    if (mode === "fixed") return O1;                // retried every few seconds, filled on reconnect
    return null;
  };

  const draw = (dt) => {
    const { w, h } = st;
    ctx.clearRect(0, 0, w, h);
    if (mode === "cal") return drawCal(w, h, dt);
    if (mode !== "idle") t = Math.min(N - 1, t + dt * 42);
    const L = 30, R = w - 70, T = h * 0.12, B = h * 0.72;
    const lo = Math.min(...px) * 0.995, hi = Math.max(...px) * 1.005;
    const X = (i) => L + (R - L) * (i / (N - 1)), Y = (p) => B - (B - T) * ((p - lo) / (hi - lo));

    // outage band
    const shown = mode === "idle" ? 40 : Math.floor(t);
    if (mode !== "idle" && shown > O0) {
      ctx.fillStyle = "rgba(138,143,152,0.13)"; ctx.fillRect(X(O0), T - 10, X(Math.min(shown, O1)) - X(O0), B - T + 10);
      label(ctx, "exchange dark", X(O0) + 6, T - 2, { color: C.mut, size: 10 });
    }
    // stop + entry
    ctx.setLineDash([5, 5]); ctx.strokeStyle = C.red; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.moveTo(X(40), Y(STOP)); ctx.lineTo(R, Y(STOP)); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    label(ctx, "stop", R + 6, Y(STOP), { color: C.red, size: 10 });
    label(ctx, "entry", X(40), Y(ENTRY) - 14, { color: C.mut, size: 10, align: "center" });
    // price
    ctx.strokeStyle = C.fg; ctx.lineWidth = 1.6; ctx.beginPath();
    for (let i = 0; i <= shown; i++) (i ? ctx.lineTo(X(i), Y(px[i])) : ctx.moveTo(X(i), Y(px[i])));
    ctx.stroke(); ctx.lineWidth = 1;
    // position shading
    const ex = exitAt();
    const end = ex !== null && shown >= ex ? ex : shown;
    if (shown > 40) {
      ctx.fillStyle = "rgba(242,169,59,0.10)"; ctx.fillRect(X(40), B + 4, X(end) - X(40), 3);
      label(ctx, "position open", X(40), B + 16, { color: C.amber, size: 9.5 });
    }
    // the cross of the stop inside the outage
    const cross = px.findIndex((p, i) => i > 40 && p < STOP);
    if (cross > 0 && shown >= cross) {
      ctx.fillStyle = C.red; ctx.beginPath(); ctx.arc(X(cross), Y(px[cross]), 4, 0, 7); ctx.fill();
      label(ctx, "stop hit · no answer", X(cross) - 8, Y(px[cross]) - 14, { color: C.red, size: 10, align: "right" });
    }
    if (ex !== null && shown >= ex) {
      ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(X(ex), Y(px[ex]), 5, 0, 7); ctx.fill();
      label(ctx, "reconnect → exit filled", X(ex) + 10, Y(px[ex]) + 18, { color: C.green, size: 10 });
    }
    // venue status bar
    const sy = h * 0.84;
    label(ctx, "EXCHANGE", L, sy - 14, { color: C.mut, size: 10 });
    for (let i = 0; i < shown; i++) {
      const dark = mode !== "idle" && i >= O0 && i < O1;
      ctx.fillStyle = dark ? "#2a2e35" : "rgba(95,211,141,0.55)";
      ctx.fillRect(X(i), sy, X(i + 1) - X(i) + 0.5, 8);
    }
    if (mode === "fixed" && shown > O0 && shown < O1)
      for (let i = O0; i < Math.min(shown, O1); i += 9) { ctx.fillStyle = C.amber; ctx.fillRect(X(i), sy + 12, 2, 6); }
    if (mode === "fixed") label(ctx, "exit retried every few seconds · new entries paused", X(O0), sy + 28, { color: C.amber, size: 10 });

    const now = px[Math.min(shown, N - 1)];
    const pnl = (mode === "idle" ? 0 : ((ex !== null && shown >= ex ? px[ex] : now) / ENTRY - 1) * 100);
    hud(hudEl, [["exchange", mode !== "idle" && shown >= O0 && shown < O1 ? "dark" : "online", shown >= O0 && shown < O1 && mode !== "idle" ? "neg" : ""],
      ["position", ex !== null && shown >= ex ? "flat" : shown > 40 ? "long" : "flat"],
      ["trade", `${pnl >= 0 ? "+" : "−"}${Math.abs(pnl).toFixed(2)}%`, mode === "broken" && pnl < -1.5 ? "neg" : ""],
      ...(mode === "fixed" && shown >= O1 ? [["saved vs holding", `+${((px[O1] - now) / ENTRY * 100).toFixed(2)}%`, "pos"]] : [])]);
  };

  // A month of real counts: testnet about 15 outages a month; mainnet 11 in 90 days.
  const drawCal = (w, h, dt) => {
    cal = Math.min(1, cal + dt * 0.6);
    const rr = rng(11);
    const days = 30, cw = (w - 80) / days;
    const rowsY = [h * 0.32, h * 0.62];
    const sets = [["TESTNET · one month", 15, C.red], ["MAINNET · same month at its 90-day rate", Math.round(11 / 3), C.amber]];
    sets.forEach(([name, n, col], k) => {
      label(ctx, name, 40, rowsY[k] - 30, { color: col, size: 10 });
      const hits = new Set(); while (hits.size < n) hits.add(Math.floor(rr() * days));
      for (let d = 0; d < days; d++) {
        const x = 40 + d * cw, on = d / days < cal;
        ctx.fillStyle = !on ? "rgba(236,232,223,0.04)" : hits.has(d) ? col : "rgba(236,232,223,0.10)";
        ctx.fillRect(x + 1, rowsY[k] - 14, cw - 3, 28);
      }
    });
    hud(hudEl, [["testnet", "~15 a month"], ["mainnet", "11 in 90 days"], ["stops that can fire during one", "0", "neg"]]);
  };

  const lp = loop(draw);
  return {
    start: lp.start, stop: lp.stop,
    act(k) { if (k === 0) { mode = "broken"; t = 40; } if (k === 1) { mode = "fixed"; t = 40; } if (k === 2) { mode = "cal"; cal = 0; } },
    reset() { mode = "idle"; t = 0; },
    dispose() { lp.stop(); dispose(); },
  };
}
