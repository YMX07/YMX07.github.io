// 01 · The deploy that forgot a position. Two lanes: what the exchange holds, what the bot believes.
import { canvas2d, loop, label, hud, C, rng, clamp } from "../lib.js";

export function mount(stage, hudEl) {
  const { ctx, st, dispose } = canvas2d(stage);
  let mode = "idle";      // idle | broken | fixed | many
  let t = 0;              // 0..1 scenario clock
  let many = null;
  const FILL = 0.40, DEPLOY = 0.42, BACK = 0.55;

  const state = () => {
    const filled = t >= FILL;
    if (mode === "broken") {
      const off = t >= DEPLOY && t < BACK;
      return { venue: filled ? 1 : 0, bot: off ? null : (t >= BACK ? 0 : filled ? 1 : 0), unprot: filled && t >= DEPLOY };
    }
    if (mode === "fixed") {
      // graceful shutdown waits for the fill, then the new version adopts what the venue holds
      const d = Math.max(DEPLOY, FILL + 0.03);
      const off = t >= d && t < d + 0.1;
      return { venue: filled ? 1 : 0, bot: off ? null : filled ? 1 : 0, unprot: false, d };
    }
    return { venue: 0, bot: 0, unprot: false };
  };

  const draw = (dt) => {
    const { w, h } = st;
    ctx.clearRect(0, 0, w, h);
    if (mode === "broken" || mode === "fixed") t = Math.min(1, t + dt / 7);
    const L = 110, R = w - 24, lanes = [h * 0.30, h * 0.56];
    const X = (u) => L + (R - L) * u;

    if (mode === "many") return drawMany(w, h);

    // grid + lane labels
    label(ctx, "EXCHANGE", 20, lanes[0], { color: C.mut, size: 10 });
    label(ctx, "holds", 20, lanes[0] + 14, { color: C.dim, size: 10 });
    label(ctx, "BOT", 20, lanes[1], { color: C.mut, size: 10 });
    label(ctx, "believes", 20, lanes[1] + 14, { color: C.dim, size: 10 });
    for (const y of lanes) { ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke(); }

    const s0 = mode === "idle" ? null : state();
    // resting order + fill
    ctx.fillStyle = C.mut; label(ctx, "entry order resting", X(0.05), lanes[0] - 30, { size: 10 });
    ctx.strokeStyle = C.dim; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(X(0.05), lanes[0] - 22); ctx.lineTo(X(FILL), lanes[0] - 22); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = C.amber; ctx.beginPath(); ctx.arc(X(FILL), lanes[0] - 22, 4, 0, 7); ctx.fill();
    label(ctx, "fills", X(FILL), lanes[0] - 36, { color: C.amber, size: 10, align: "center" });

    // deploy marker
    const dX = mode === "fixed" ? (s0?.d ?? DEPLOY) : DEPLOY;
    ctx.strokeStyle = C.violet; ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.moveTo(X(dX), h * 0.14); ctx.lineTo(X(dX), h * 0.74); ctx.stroke(); ctx.globalAlpha = 1;
    label(ctx, mode === "fixed" ? "deploy (after the fill)" : "deploy", X(dX) + 6, h * 0.14, { color: C.violet, size: 10 });

    // trace the two lanes up to t
    const steps = 240;
    for (let i = 0; i < steps; i++) {
      const u0 = i / steps, u1 = (i + 1) / steps;
      if (mode === "idle" || u0 > t) break;
      const save = t; t = u0; const s = state(); t = save;
      // exchange lane
      ctx.fillStyle = s.venue ? (s.unprot ? C.red : C.green) : C.dim;
      ctx.globalAlpha = s.venue ? 0.9 : 0.5;
      ctx.fillRect(X(u0), lanes[0] - (s.venue ? 7 : 1), X(u1) - X(u0) + 0.5, s.venue ? 14 : 2);
      // bot lane
      if (s.bot === null) { ctx.fillStyle = C.violet; ctx.globalAlpha = 0.25; ctx.fillRect(X(u0), lanes[1] - 10, X(u1) - X(u0) + 0.5, 20); }
      else { ctx.fillStyle = s.bot ? C.green : C.dim; ctx.globalAlpha = s.bot ? 0.9 : 0.5; ctx.fillRect(X(u0), lanes[1] - (s.bot ? 7 : 1), X(u1) - X(u0) + 0.5, s.bot ? 14 : 2); }
      ctx.globalAlpha = 1;
    }
    if (mode !== "idle") {
      ctx.strokeStyle = C.fg; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(X(t), h * 0.2); ctx.lineTo(X(t), h * 0.68); ctx.stroke(); ctx.globalAlpha = 1;
      const s = state();
      if (mode === "broken" && s.unprot && t > BACK) {
        ctx.fillStyle = "rgba(255,93,93,0.08)"; ctx.fillRect(X(DEPLOY), lanes[0] - 20, X(t) - X(DEPLOY), lanes[1] - lanes[0] + 40);
        label(ctx, "position at the exchange, unknown to the bot: no stop", L, h * 0.84, { color: C.red, size: 11 });
      }
      if (mode === "fixed" && t > (s.d ?? 0) + 0.1) label(ctx, "restart → reconcile → adopt, stop attached", L, h * 0.84, { color: C.green, size: 11 });
      hud(hudEl, [["exchange holds", s.venue ? "1 position" : "flat"],
        ["bot believes", s.bot === null ? "restarting" : s.bot ? "1 position" : "flat"],
        ["unprotected", s.unprot ? "YES" : "no", s.unprot ? "neg" : "pos"]]);
    } else hud(hudEl, [["exchange holds", "flat"], ["bot believes", "flat"], ["unprotected", "no"]]);
  };

  const drawMany = (w, h) => {
    const cols = 20, rows = 5, gx = (w - 60) / cols, gy = Math.min(46, (h * 0.5) / rows);
    const y0 = h * 0.2;
    many.p = Math.min(1, many.p + 0.012);
    const shown = Math.floor(many.p * 100);
    let bad0 = 0, bad1 = 0;
    for (let i = 0; i < shown; i++) { bad0 += many.a[i]; }
    for (let half = 0; half < 2; half++) {
      const ox = 30, oy = y0 + half * (rows * gy + 50);
      label(ctx, half ? "WITH THE GUARDS" : "WITHOUT GUARDS", ox, oy - 18, { color: half ? C.green : C.red, size: 10 });
      for (let i = 0; i < 100; i++) {
        const x = ox + (i % cols) * gx + gx / 2, y = oy + Math.floor(i / cols) * gy + gy / 2;
        const on = i < shown, bad = !half && many.a[i];
        ctx.beginPath(); ctx.arc(x, y, Math.min(7, gx / 3), 0, 7);
        ctx.fillStyle = !on ? "rgba(236,232,223,0.06)" : bad ? C.red : (half ? C.green : "rgba(95,211,141,0.45)");
        ctx.fill();
      }
    }
    hud(hudEl, [["deploys", String(shown)], ["orphaned, no guards", String(bad0), bad0 ? "neg" : ""], ["orphaned, with guards", String(bad1), "pos"]]);
  };

  const lp = loop(draw);
  return {
    start: lp.start, stop: lp.stop,
    act(k) {
      if (k === 0) { mode = "broken"; t = 0; }
      if (k === 1) { mode = "fixed"; t = 0; }
      if (k === 2) {
        // 100 deploys at random times; an order fills during the restart window ~6% of the time (synthetic rate).
        const r = rng(7); mode = "many"; many = { p: 0, a: Array.from({ length: 100 }, () => (r() < 0.06 ? 1 : 0)) };
      }
    },
    reset() { mode = "idle"; t = 0; many = null; },
    dispose() { lp.stop(); dispose(); },
  };
}
