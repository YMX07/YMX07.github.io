// 03 · An options desk, built in-house. The opening chain is a real Deribit
// snapshot (BTC USDC options, one weekly expiry). The ticket is an example, and
// the week after it is a synthetic path: example purpose only.
import { canvas2d, loop, label, hud, C, rng, clamp, lerp, fmt, small } from "../lib.js";

const N = (x) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
};
const npdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
function bs(S, K, t, s, call) {
  if (t <= 1e-9) { const v = call ? Math.max(S - K, 0) : Math.max(K - S, 0); return { p: v, d: call ? (S > K ? 1 : 0) : (S < K ? -1 : 0), g: 0, v: 0, th: 0 }; }
  const st = s * Math.sqrt(t), d1 = (Math.log(S / K) + s * s * t / 2) / st, d2 = d1 - st;
  const p = call ? S * N(d1) - K * N(d2) : K * N(-d2) - S * N(-d1);
  return { p, d: call ? N(d1) : N(d1) - 1, g: npdf(d1) / (S * st), v: S * npdf(d1) * Math.sqrt(t), th: -S * npdf(d1) * s / (2 * Math.sqrt(t)) };
}

const OPT_FEE = 0.0003, CAP = 0.125, PERP_FEE = 0.0005, DLV_FEE = 0.00015, YEAR_H = 8760;

export function mount(stage, hudEl) {
  let inner = null, started = false;
  const queue = [];
  mountAsync(stage, hudEl).then((m) => { inner = m; queue.forEach((f) => f(m)); if (started) m.start(); })
    .catch((e) => console.warn("desk", e));
  const call = (f) => (inner ? f(inner) : queue.push(f));
  return {
    start() { started = true; inner && inner.start(); }, stop() { started = false; inner && inner.stop(); },
    act(k) { call((m) => m.act(k)); }, reset() { call((m) => m.reset()); }, dispose() { call((m) => m.dispose()); },
  };
}

export function simulate(D) {
  const S0 = D.spot, K = D.atm.K, Q = D.quotes;
  const H = Math.max(24, Math.round((D.exp_ms - Date.parse(D.asof)) / 3.6e6));   // hours to expiry at the snapshot
  const iv0 = (D.atm.C.iv + D.atm.P.iv) / 200;
  const halfVol = ((D.atm.C.ask_iv - D.atm.C.bid_iv) + (D.atm.P.ask_iv - D.atm.P.bid_iv)) / 4 / 100;

  // the ticket: buy 1 straddle at the asks
  const paid = D.atm.C.ask + D.atm.P.ask, markSum = D.atm.C.mark + D.atm.P.mark, bidSum = D.atm.C.bid + D.atm.P.bid;
  const fee0 = Math.min(OPT_FEE * S0, CAP * D.atm.C.ask) + Math.min(OPT_FEE * S0, CAP * D.atm.P.ask);
  const spread0 = paid - markSum;

  // synthetic week: hourly spot and ATM vol, seeded so everyone sees the same one
  let S, IV;
  for (let sd = 48213; ; sd++) {
    const r = rng(sd); S = [S0]; IV = [iv0];
    for (let i = 1; i <= H; i++) {
      S.push(S[i - 1] * Math.exp(r.normal() * iv0 / Math.sqrt(YEAR_H) - iv0 * iv0 / (2 * YEAR_H)));
      IV.push(clamp(IV[i - 1] + r.normal() * 0.004, iv0 - 0.08, iv0 + 0.08));
    }
    const mv = Math.abs(S[H] / S0 - 1), mx = Math.max(...S.map((x) => Math.abs(x / S0 - 1)));
    if (mv > 0.035 && mv < 0.06 && mx < 0.075) break;
  }
  // replay: greeks each hour, perp hedge rebalanced every 24 h, attribution per day
  const adj0 = markSum - (bs(S0, K, H / YEAR_H, iv0, true).p + bs(S0, K, H / YEAR_H, iv0, false).p);
  const rows = [];
  let hedge = 0, hcash = 0, hfees = 0, cash = -paid - fee0, lastS = S0;
  const days = [], feeDay = [fee0];
  for (let i = 0; i <= H; i++) {
    const t = (H - i) / YEAR_H, c = bs(S[i], K, t, IV[i], true), p = bs(S[i], K, t, IV[i], false);
    const V = c.p + p.p + adj0 * (H - i) / H, delta = c.d + p.d, vega = c.v + p.v, gamma = c.g + p.g, theta = c.th + p.th;
    hcash += hedge * (S[i] - lastS); lastS = S[i];
    const fd = Math.floor(Math.max(i - 1, 0) / 24);
    if (i < H && i % 24 === 0) { const x = Math.abs(-delta - hedge) * S[i] * PERP_FEE; hfees += x; feeDay[Math.floor(i / 24)] = (feeDay[Math.floor(i / 24)] || 0) + x; hedge = -delta; }
    if (i === H) { const pay = Math.max(S[i] - K, 0) + Math.max(K - S[i], 0); const x = pay > 0 ? Math.min(DLV_FEE * S[i], CAP * pay) : 0; hfees += x; feeDay[fd] = (feeDay[fd] || 0) + x; }
    const half = i === H ? 0 : halfVol * vega;               // the quoted half-spread in dollars
    const perpHalf = Math.abs(hedge) * S[i] * 0.00001;
    const mark = cash + V + hcash - hfees;
    rows.push({ S: S[i], iv: IV[i], V, delta, hedge, net: delta + hedge, vega, gamma, theta, mark, close: mark - half - perpHalf });
    if (i > 0) {
      const a = rows[i - 1], d = Math.floor((i - 1) / 24), dS = S[i] - S[i - 1];
      days[d] = days[d] || { theta: 0, gamma: 0, vega: 0, delta: 0, spread: 0, fees: 0, residual: 0 };
      const th = a.theta / YEAR_H, ga = 0.5 * a.gamma * dS * dS, ve = a.vega * (IV[i] - IV[i - 1]), de = (a.delta + a.hedge) * dS;
      const actual = (V - a.V) + a.hedge * dS;
      Object.assign(days[d], { theta: days[d].theta + th, gamma: days[d].gamma + ga, vega: days[d].vega + ve, delta: days[d].delta + de,
        residual: days[d].residual + actual - (th + ga + ve + de) });
    }
  }
  days[0].spread -= spread0;
  days.forEach((d, j) => { d.fees = -(feeDay[j] || 0); });

  return { S0, K, Q, H, paid, markSum, spread0, fee0, bidSum, S, IV, rows, days };
}

async function mountAsync(stage, hudEl) {
  const D = await (await fetch(new URL("../../data/desk_chain.json", import.meta.url))).json();
  const { ctx, st, dispose } = canvas2d(stage);
  const { S0, K, Q, H, paid, spread0, fee0, bidSum, S, rows, days } = simulate(D);

  let mode = "chain", prog = 0;
  const AK = [["theta", "#5fd38d"], ["gamma", "#ff5d5d"], ["vega", "#a78bfa"], ["delta", "#5ad1e6"], ["spread", "#e879f9"], ["fees", "#64748b"], ["residual", "#8a8f98"]];

  const frame = (w, h) => ({ L: small() ? 44 : 60, R: w - (small() ? 14 : 26), T: small() ? 116 : 104, B: h - (small() ? 46 : 52) });
  const axisY = (f, lo, hi, n, fmtY) => {
    for (let k = 0; k <= n; k++) {
      const v = lo + (hi - lo) * k / n, y = f.B - (f.B - f.T) * k / n;
      ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(f.L, y); ctx.lineTo(f.R, y); ctx.stroke();
      label(ctx, fmtY(v), f.L - 8, y, { color: C.dim, size: 10, align: "right" });
    }
  };
  const synth = (f) => label(ctx, "Synthetic path, example purpose only", f.R, f.B + 30, { color: C.dim, size: 9.5, align: "right" });
  const dayTicks = (f, X) => { for (let d = 0; d <= Math.floor(H / 24); d++) label(ctx, `day ${d}`, X(d * 24), f.B + 14, { color: C.dim, size: 9.5, align: "center" }); };

  function drawChain(w, h, fill) {
    const f = frame(w, h);
    const ks = Q.map((q) => q.K), lo = Math.min(...Q.map((q) => q.biv)) - 2, hi = Math.max(...Q.map((q) => q.aiv)) + 2;
    const X = (k) => f.L + (f.R - f.L) * (k - ks[0]) / (ks[ks.length - 1] - ks[0]), Y = (v) => f.B - (f.B - f.T) * (v - lo) / (hi - lo);
    axisY(f, lo, hi, 4, (v) => `${v.toFixed(0)}%`);
    for (const q of Q) if (q.K % 2000 === 0 || small() === false && q.K % 1000 === 0) label(ctx, `${fmt(q.K / 1000)}k`, X(q.K), f.B + 14, { color: C.dim, size: 9.5, align: "center" });
    // bid-ask band
    ctx.fillStyle = "rgba(242,169,59,0.16)"; ctx.beginPath();
    Q.forEach((q, i) => (i ? ctx.lineTo(X(q.K), Y(q.aiv)) : ctx.moveTo(X(q.K), Y(q.aiv))));
    [...Q].reverse().forEach((q) => ctx.lineTo(X(q.K), Y(q.biv))); ctx.closePath(); ctx.fill();
    for (const [key, col, lw] of [["aiv", C.amber, 1.2], ["biv", C.amber, 1.2], ["miv", C.fg, 1.6]]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.globalAlpha = key === "miv" ? 0.9 : 0.75; ctx.beginPath();
      Q.forEach((q, i) => (i ? ctx.lineTo(X(q.K), Y(q[key])) : ctx.moveTo(X(q.K), Y(q[key]))));
      ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 1;
    }
    const e = Q[Q.length - 1];
    label(ctx, "ask", X(e.K) - 4, Y(e.aiv) - 10, { color: C.amber, size: 10, align: "right" });
    label(ctx, "bid", X(e.K) - 4, Y(e.biv) + 12, { color: C.amber, size: 10, align: "right" });
    label(ctx, "mark", X(Q[0].K) + 4, Y(Q[0].miv) - 12, { color: C.fg, size: 10 });
    ctx.strokeStyle = C.dim; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(X(S0), f.T); ctx.lineTo(X(S0), f.B); ctx.stroke(); ctx.setLineDash([]);
    label(ctx, `BTC ${fmt(S0)}`, X(S0) + 5, f.T + 8, { color: C.mut, size: 10 });
    label(ctx, `Deribit BTC USDC options · ${D.expiry} · ${D.asof.slice(0, 10)} ${D.asof.slice(11, 16)} UTC · implied vol by strike`, f.L, f.B + 30, { color: C.dim, size: 9.5 });
    if (fill) {
      const k = clamp(fill * 1.4, 0, 1), y = Y(lerp((D.atm.C.iv + D.atm.P.iv) / 2, (D.atm.C.ask_iv + D.atm.P.ask_iv) / 2, k));
      ctx.fillStyle = C.cyan; ctx.beginPath(); ctx.arc(X(K), y, 6, 0, 7); ctx.fill();
      label(ctx, "filled at the ask", X(K) + 10, y - 12, { color: C.cyan, size: 10.5, weight: 600 });
      // ticket card
      const cw = small() ? 188 : 230, cx = f.R - cw, cy = f.T + (small() ? 24 : 30), lh = small() ? 17 : 19;
      ctx.fillStyle = "rgba(7,9,13,0.88)"; ctx.strokeStyle = "rgba(90,209,230,0.45)"; ctx.fillRect(cx, cy, cw, lh * 6.6); ctx.strokeRect(cx, cy, cw, lh * 6.6);
      const L = [["TICKET · example", `buy 1 straddle ${fmt(K)}`, C.cyan],
        ["call at the ask", fmt(D.atm.C.ask), C.fg], ["put at the ask", fmt(D.atm.P.ask), C.fg],
        ["vs mark", `−${fmt(spread0, 2)}`, "#e879f9"], ["Deribit fees", `−${fmt(fee0, 2)}`, C.mut], ["then", "hedge on the perp", C.amber]];
      L.forEach(([a, b, col], j) => { const yy = cy + lh * (j + 0.8); label(ctx, a, cx + 10, yy, { color: C.mut, size: small() ? 9.5 : 10.5 });
        label(ctx, b, cx + cw - 10, yy, { color: col, size: small() ? 9.5 : 10.5, align: "right", weight: j === 0 ? 600 : 400 }); });
    }
  }

  function drawHedge(w, h) {
    const f = frame(w, h), n = Math.floor(prog), mid = lerp(f.T, f.B, 0.46);
    const X = (i) => f.L + (f.R - f.L) * i / H;
    const sLo = Math.min(...S), sHi = Math.max(...S), Ys = (v) => f.T + (mid - 18 - f.T) * (1 - (v - sLo) / (sHi - sLo));
    const Yd = (v) => lerp(mid + 14, f.B, (1 - v) / 2);
    label(ctx, "BTC", f.L - 8, f.T + 6, { color: C.mut, size: 10, align: "right" });
    ctx.strokeStyle = C.fg; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i <= n; i++) (i ? ctx.lineTo(X(i), Ys(S[i])) : ctx.moveTo(X(i), Ys(S[i]))); ctx.stroke(); ctx.lineWidth = 1;
    for (const v of [-1, 0, 1]) { ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(f.L, Yd(v)); ctx.lineTo(f.R, Yd(v)); ctx.stroke();
      label(ctx, v === 0 ? "0" : `${v > 0 ? "+" : "−"}1`, f.L - 8, Yd(v), { color: C.dim, size: 10, align: "right" }); }
    label(ctx, "delta, in BTC", f.L + 4, mid + 2, { color: C.mut, size: 10 });
    for (const [k, col, lw] of [["delta", C.cyan, 1.4], ["hedge", C.amber, 1.4], ["net", C.fg, 2]]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
      for (let i = 0; i <= n; i++) (i ? ctx.lineTo(X(i), Yd(rows[i][k])) : ctx.moveTo(X(i), Yd(rows[i][k]))); ctx.stroke();
    }
    ctx.lineWidth = 1;
    const lx = f.L + 6, ly = f.B - 8;
    [["straddle delta", C.cyan], ["perp hedge", C.amber], ["net", C.fg]].forEach(([t, col], j) => label(ctx, "▬ " + t, lx + j * (small() ? 108 : 118), ly, { color: col, size: 10 }));
    dayTicks(f, X); synth(f);
    const r = rows[n];
    hud(hudEl, [["BTC", fmt(r.S)], ["straddle delta", (r.delta >= 0 ? "+" : "−") + Math.abs(r.delta).toFixed(2)],
      ["perp hedge", (r.hedge >= 0 ? "+" : "−") + Math.abs(r.hedge).toFixed(2)], ["net", (r.net >= 0 ? "+" : "−") + Math.abs(r.net).toFixed(2)]]);
  }

  function drawAttr(w, h) {
    const f = frame(w, h), nd = days.length, k = clamp(prog / H, 0, 1);
    const pos = days.map((d) => AK.reduce((s, [a]) => s + Math.max(d[a], 0), 0)), neg = days.map((d) => AK.reduce((s, [a]) => s + Math.min(d[a], 0), 0));
    const top = Math.max(...pos) * 1.15, bot = Math.min(...neg) * 1.15, Y = (v) => f.B - (f.B - f.T - 24) * (v - bot) / (top - bot);
    axisY({ ...f, T: f.T + 24 }, bot, top, 4, (v) => `${v < 0 ? "−" : ""}$${fmt(Math.abs(v))}`);
    const bw = (f.R - f.L) / nd * 0.56;
    days.forEach((d, j) => {
      const x = f.L + (f.R - f.L) * (j + 0.5) / nd - bw / 2; let up = 0, dn = 0;
      for (const [a, col] of AK) {
        const v = d[a] * k; if (!v) continue;
        ctx.fillStyle = col; ctx.globalAlpha = 0.85;
        if (v > 0) { ctx.fillRect(x, Y(up + v), bw, Y(up) - Y(up + v)); up += v; } else { ctx.fillRect(x, Y(dn), bw, Y(dn + v) - Y(dn)); dn += v; }
        ctx.globalAlpha = 1;
      }
      const tot = AK.reduce((s, [a]) => s + d[a], 0) * k;
      ctx.fillStyle = C.fg; ctx.fillRect(x - 3, Y(tot) - 1, bw + 6, 2);
      label(ctx, `day ${j + 1}`, x + bw / 2, f.B + 14, { color: C.dim, size: 9.5, align: "center" });
    });
    AK.forEach(([a, col], j) => label(ctx, "■ " + a, f.L + (j % (small() ? 4 : 7)) * (small() ? 70 : 76), f.T + 4 + Math.floor(j / (small() ? 4 : 7)) * 15, { color: col, size: 10 }));
    synth(f);
    const sum = (a) => days.reduce((s, d) => s + d[a], 0);
    const total = AK.reduce((s, [a]) => s + sum(a), 0);
    const m = (v) => `${v < 0 ? "−" : "+"}$${fmt(Math.abs(v))}`;
    hud(hudEl, [["week P&L", m(total), total >= 0 ? "pos" : "neg"], ["theta", m(sum("theta"))], ["gamma", m(sum("gamma"))], ["unexplained", m(sum("residual"))]]);
  }

  function drawEq(w, h) {
    const f = frame(w, h), n = Math.floor(prog), X = (i) => f.L + (f.R - f.L) * i / H;
    const all = rows.flatMap((r) => [r.mark, r.close]), lo = Math.min(...all, 0), hi = Math.max(...all, 0), pad = (hi - lo) * 0.12;
    const Y = (v) => f.B - (f.B - f.T) * (v - lo + pad) / (hi - lo + 2 * pad);
    axisY(f, lo - pad, hi + pad, 4, (v) => `${v < 0 ? "−" : ""}$${fmt(Math.abs(v))}`);
    ctx.strokeStyle = C.dim; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(f.L, Y(0)); ctx.lineTo(f.R, Y(0)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = "rgba(255,93,93,0.14)"; ctx.beginPath();
    for (let i = 0; i <= n; i++) (i ? ctx.lineTo(X(i), Y(rows[i].mark)) : ctx.moveTo(X(i), Y(rows[i].mark)));
    for (let i = n; i >= 0; i--) ctx.lineTo(X(i), Y(rows[i].close)); ctx.closePath(); ctx.fill();
    for (const [k, col] of [["mark", C.cyan], ["close", C.red]]) {
      ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.beginPath();
      for (let i = 0; i <= n; i++) (i ? ctx.lineTo(X(i), Y(rows[i][k])) : ctx.moveTo(X(i), Y(rows[i][k]))); ctx.stroke();
    }
    ctx.lineWidth = 1;
    label(ctx, "▬ at the mark", f.L + 6, f.T + 4, { color: C.cyan, size: 10 });
    label(ctx, "▬ at the bid / ask (close it now)", f.L + (small() ? 100 : 116), f.T + 4, { color: C.red, size: 10 });
    dayTicks(f, X); synth(f);
    const r = rows[n], m = (v) => `${v < 0 ? "−" : "+"}$${fmt(Math.abs(v))}`;
    hud(hudEl, [["P&L at mark", m(r.mark)], ["P&L at bid/ask", m(r.close), r.close < 0 ? "neg" : "pos"], ["gap", `$${fmt(r.mark - r.close)}`]]);
  }

  const draw = (dt) => {
    const { w, h } = st;
    ctx.clearRect(0, 0, w, h);
    if (mode === "chain" || mode === "fill") {
      if (mode === "fill") prog = Math.min(1, prog + dt * 1.2);
      drawChain(w, h, mode === "fill" ? prog : 0);
      const a = D.atm;
      if (mode === "chain") hud(hudEl, [["BTC", fmt(S0)], ["expiry", D.expiry], ["strikes quoted", String(Q.length)], ["ATM bid / ask", `${a.C.bid_iv.toFixed(1)} / ${a.C.ask_iv.toFixed(1)}`]]);
      else hud(hudEl, [["premium paid", `$${fmt(paid)}`], ["vs mark", `−$${fmt(spread0, 2)}`, "neg"], ["fees", `−$${fmt(fee0, 2)}`], ["close it now", `$${fmt(bidSum)}`]]);
      return;
    }
    prog = Math.min(H, prog + dt * H / 7);
    if (mode === "hedge") drawHedge(w, h);
    else if (mode === "attr") drawAttr(w, h);
    else drawEq(w, h);
  };

  const lp = loop(draw);
  return {
    start: lp.start, stop: lp.stop,
    act(k) { mode = ["fill", "hedge", "attr", "eq"][k] || "eq"; prog = 0; },
    reset() { mode = "chain"; prog = 0; },
    dispose() { lp.stop(); dispose(); },
  };
}
