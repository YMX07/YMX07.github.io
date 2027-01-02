// Bitcoin's implied-volatility surface, rebuilt from every Deribit BTC option trade
// since Nov 2024: one quadratic smile fit per expiry per hour, constant-maturity
// tenors by total-variance interpolation, a delta axis from 20Δ puts to 20Δ calls.
// Real market data: a surface every two days (assets/data/btc_surface.json),
// a two-year timeline to scrub, drag to turn the surface.
import * as THREE from "three";
import { loop, hud, small, ease, fmt, canvas2d, label, C } from "../lib.js";

const YK = 0.04, Y0 = 20, VMAX = 130, WX = 9, WZ = 6;
const Y = (iv) => (Math.min(iv, VMAX) - Y0) * YK;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const IVS = [[25, hex("#3b2a8f")], [40, hex("#6f2ca6")], [55, hex("#c2407f")], [75, hex("#f2703a")], [105, hex("#fcd34d")]];
const VRP = [[-15, hex("#ff5d5d")], [0, hex("#434a55")], [15, hex("#5fd38d")]];
const ramp = (stops, v) => {
  if (v <= stops[0][0]) return stops[0][1];
  for (let q = 1; q < stops.length; q++) if (v <= stops[q][0]) {
    const [a, ca] = stops[q - 1], [b, cb] = stops[q], t = (v - a) / (b - a);
    return ca.map((c, m) => c + (cb[m] - c) * t);
  }
  return stops[stops.length - 1][1];
};
const day = (ts) => new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function mount(stage, hudEl) {
  const mob = small(), U = mob ? 3 : 4, TLH = mob ? 76 : 96;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mob ? 1.5 : 2));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x20232c, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-4, 10, 6); scene.add(sun);

  const tlEl = document.createElement("div");
  tlEl.style.cssText = `position:absolute;left:0;right:0;bottom:0;height:${TLH}px;cursor:ew-resize;touch-action:none`;
  stage.appendChild(tlEl);
  const tl = canvas2d(tlEl);

  const fit = () => {
    const rc = stage.getBoundingClientRect();
    renderer.setSize(rc.width, rc.height, false);
    cam.aspect = rc.width / rc.height;
    cam.setViewOffset(rc.width, rc.height, 0, TLH * 0.35, rc.width, rc.height);   // lift the surface above the timeline
    cam.updateProjectionMatrix();
  };
  fit(); const ro = new ResizeObserver(fit); ro.observe(stage);

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const segs = (pts, color, op) => scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false })));
  const sprite = (txt, x, y, z, color = "#8a8f98", s = 1) => {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64;
    const g = c.getContext("2d"); g.font = "500 28px 'IBM Plex Mono', ui-monospace, monospace";
    g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(txt, 128, 32);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, depthTest: false }));
    sp.scale.set(1.75 * s, 0.44 * s, 1); sp.position.set(x, y, z); sp.renderOrder = 10; scene.add(sp);
  };

  let D = null, NI = 0, NJ = 0, geo, pos, colA, grids = [], shown, fromG, toG, lineBuf, lineGeo, pairs, skirt, skirtBuf, skirtKs;
  const hi = [];
  let tw = 1, spd = 1, cur = 0, mode = "iv", play = -1, hudAt = -1, yaw = 0, drag = null, scrub = false, pmin = 0, pmax = 1, vmax = 1;
  const pending = [];

  const fill = (z) => {
    const out = z.map((r) => {
      const ok = r.map((v, i) => [v, i]).filter(([v]) => v != null);
      return ok.length ? r.map((v, i) => v ?? ok.reduce((b, q) => (Math.abs(q[1] - i) < Math.abs(b[1] - i) ? q : b))[0]) : null;
    });
    for (let j = 0; j < out.length; j++) if (!out[j]) out[j] = out[j - 1] || out.find(Boolean);
    return out;
  };
  const upsample = (z) => {
    const a = new Float32Array(NI * NJ);
    for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
      const fj = j / U, fi = i / U, j0 = Math.floor(fj), i0 = Math.floor(fi);
      const j1 = Math.min(j0 + 1, z.length - 1), i1 = Math.min(i0 + 1, z[0].length - 1), tj = fj - j0, ti = fi - i0;
      a[j * NI + i] = (z[j0][i0] * (1 - ti) + z[j0][i1] * ti) * (1 - tj) + (z[j1][i0] * (1 - ti) + z[j1][i1] * ti) * tj;
    }
    return a;
  };
  const xOf = (i) => (i / (NI - 1) - 0.5) * WX, zOf = (j) => (j / (NJ - 1) - 0.5) * WZ;

  const write = () => {
    const rv = D.s[cur].rv7;
    for (let k = 0; k < NI * NJ; k++) {
      const v = shown[k];
      pos.setXYZ(k, xOf(k % NI), Y(v), zOf((k / NI) | 0));
      const c = mode === "vrp" && rv != null ? ramp(VRP, v - rv) : ramp(IVS, v);
      colA[k * 3] = c[0] ** 2.2; colA[k * 3 + 1] = c[1] ** 2.2; colA[k * 3 + 2] = c[2] ** 2.2;
    }
    pos.needsUpdate = true; geo.attributes.color.needsUpdate = true;
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    for (let q = 0; q < pairs.length; q++) { const k = pairs[q]; lineBuf[q * 3] = pos.getX(k); lineBuf[q * 3 + 1] = pos.getY(k) + 0.012; lineBuf[q * 3 + 2] = pos.getZ(k); }
    lineGeo.attributes.position.needsUpdate = true;
    skirtKs.forEach((k, n) => skirtBuf.set([pos.getX(k), pos.getY(k), pos.getZ(k), pos.getX(k), 0, pos.getZ(k)], n * 6));
    skirt.attributes.position.needsUpdate = true;
    for (const h of hi) {
      h.ks.forEach((k, n) => h.buf.set([pos.getX(k), pos.getY(k) + 0.03, pos.getZ(k)], n * 3));
      h.geo.attributes.position.needsUpdate = true;
      h.dots.forEach((d, n) => d.position.set(h.buf[h.step * n * 3], h.buf[h.step * n * 3 + 1], h.buf[h.step * n * 3 + 2]));
    }
  };
  const setHud = () => {
    if (hudAt === cur) return; hudAt = cur;
    const s = D.s[cur], w1 = s.z[1][6];
    if (mode === "vrp") hud(hudEl, [["date", day(s.ts)], ["implied 30d", fmt(s.atm30, 1)], ["realized 7d", fmt(s.rv7, 1)],
      ["implied − realized", `${s.atm30 >= s.rv7 ? "+" : "−"}${fmt(Math.abs(s.atm30 - s.rv7), 1)}`, s.atm30 >= s.rv7 ? "pos" : "neg"]]);
    else hud(hudEl, [["date", day(s.ts)], ["BTC", fmt(s.spot)], ["vol 1w · 30d", `${w1 == null ? "–" : fmt(w1)} · ${fmt(s.atm30)}`, w1 > 90 ? "neg" : ""],
      ["25Δ skew", `${s.rr25 >= 0 ? "+" : "−"}${fmt(Math.abs(s.rr25), 1)}`]]);
  };
  const go = (idx, speed = 0.9) => { play = -1; fromG = shown.slice(); toG = grids[idx]; cur = idx; tw = 0; spd = speed; setHud(); };
  const nearest = (ts) => {
    let lo = 0, up = D.s.length - 1;
    while (lo < up) { const m = (lo + up) >> 1; if (D.s[m].ts < ts) lo = m + 1; else up = m; }
    return lo > 0 && ts - D.s[lo - 1].ts < D.s[lo].ts - ts ? lo - 1 : lo;
  };

  // ── timeline strip ──
  const TL = { L: 16, R: 16 };
  const tX = (t) => { const w = tl.st.w, t0 = D.d[0][0], t1 = D.d[D.d.length - 1][0]; return TL.L + ((t - t0) / (t1 - t0)) * (w - TL.L - TL.R); };
  const drawTL = () => {
    const { ctx, st } = tl, w = st.w, h = st.h, top = 24, bot = h - 20;
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "rgba(7,9,13,0)"); g.addColorStop(0.3, "rgba(7,9,13,0.8)"); g.addColorStop(1, "rgba(7,9,13,0.95)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const VY = (v) => bot - (v / vmax) * (bot - top), PY = (p) => bot - ((p - pmin) / (pmax - pmin)) * (bot - top);
    ctx.beginPath(); ctx.moveTo(tX(D.d[0][0]), bot);
    for (const r of D.d) ctx.lineTo(tX(r[0]), VY(r[2]));
    ctx.lineTo(tX(D.d[D.d.length - 1][0]), bot); ctx.closePath(); ctx.fillStyle = "rgba(242,169,59,0.14)"; ctx.fill();
    ctx.lineWidth = 1.3; ctx.strokeStyle = C.amber; ctx.beginPath();
    D.d.forEach((r, k) => (k ? ctx.lineTo(tX(r[0]), VY(r[2])) : ctx.moveTo(tX(r[0]), VY(r[2])))); ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = "rgba(236,232,223,0.5)"; ctx.beginPath();
    D.d.forEach((r, k) => (k ? ctx.lineTo(tX(r[0]), PY(r[1])) : ctx.moveTo(tX(r[0]), PY(r[1])))); ctx.stroke();
    ctx.setLineDash([2, 4]); ctx.strokeStyle = "rgba(236,232,223,0.14)";
    for (const y of [2025, 2026, 2027]) {
      const t = Date.UTC(y, 0, 1); if (t < D.d[0][0] || t > D.d[D.d.length - 1][0]) continue;
      const x = tX(t); ctx.beginPath(); ctx.moveTo(x, top - 4); ctx.lineTo(x, bot); ctx.stroke();
      label(ctx, String(y), x + 4, h - 9, { size: 10, color: C.dim });
    }
    ctx.setLineDash([]);
    label(ctx, "30-day vol", TL.L, 11, { size: 10, color: C.amber });
    label(ctx, "BTC", TL.L + 80, 11, { size: 10, color: "rgba(236,232,223,0.7)" });
    const mark = (ts, color, txt) => {
      const s = D.s[nearest(ts)], x = tX(s.ts), y = VY(s.atm30);
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 7); ctx.fill();
      label(ctx, txt, x, y - 10, { size: 10, color, align: "center" });
    };
    mark(D.calm, C.cyan, "calmest"); mark(D.stress, C.red, "crash");
    const s = D.s[cur], x = tX(s.ts);
    ctx.strokeStyle = C.fg; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, top - 6); ctx.lineTo(x, bot); ctx.stroke();
    ctx.fillStyle = C.fg; ctx.beginPath(); ctx.arc(x, VY(s.atm30), 3.6, 0, 7); ctx.fill();
  };
  const scrubTo = (e) => {
    const r = tlEl.getBoundingClientRect(), w = r.width, t0 = D.d[0][0], t1 = D.d[D.d.length - 1][0];
    const f = Math.max(0, Math.min(1, (e.clientX - r.left - TL.L) / (w - TL.L - TL.R)));
    const idx = nearest(t0 + f * (t1 - t0)); if (idx !== cur || play >= 0) go(idx, 9);
  };
  tlEl.addEventListener("pointerdown", (e) => { if (!D) return; scrub = true; tlEl.setPointerCapture(e.pointerId); scrubTo(e); });
  tlEl.addEventListener("pointermove", (e) => { if (scrub) scrubTo(e); });
  tlEl.addEventListener("pointerup", () => { scrub = false; });
  const cv = renderer.domElement;
  cv.style.cursor = "grab"; cv.style.touchAction = "pan-y";
  cv.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, yaw }; cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing"; });
  cv.addEventListener("pointermove", (e) => { if (drag) yaw = Math.max(-1.1, Math.min(1.1, drag.yaw + (e.clientX - drag.x) * 0.006)); });
  cv.addEventListener("pointerup", () => { drag = null; cv.style.cursor = "grab"; });

  fetch(new URL("../../data/btc_surface.json", import.meta.url)).then((r) => r.json()).then((d) => {
    D = d; NI = (d.dg.length - 1) * U + 1; NJ = (d.ten.length - 1) * U + 1;
    grids = d.s.map((s) => upsample(fill(s.z)));
    pmin = Math.min(...d.d.map((r) => r[1])); pmax = Math.max(...d.d.map((r) => r[1])); vmax = Math.max(...d.d.map((r) => r[2])) * 1.12;
    const nd = d.dg.length, nt = d.ten.length;

    // box: floor grid, back and right walls with vol levels
    const fl = [];
    for (let i = 0; i < nd; i++) { const x = (i / (nd - 1) - 0.5) * WX; fl.push(V(x, 0, -WZ / 2), V(x, 0, WZ / 2)); }
    for (let j = 0; j < nt; j++) { const z = (j / (nt - 1) - 0.5) * WZ; fl.push(V(-WX / 2, 0, z), V(WX / 2, 0, z)); }
    segs(fl, 0xece8df, 0.07);
    const wall = [V(WX / 2, 0, -WZ / 2), V(WX / 2, Y(120), -WZ / 2)];
    for (const v of [40, 60, 80, 100, 120]) wall.push(V(-WX / 2, Y(v), -WZ / 2), V(WX / 2, Y(v), -WZ / 2), V(WX / 2, Y(v), -WZ / 2), V(WX / 2, Y(v), WZ / 2));
    segs(wall, 0xece8df, 0.07);
    for (const v of [40, 80]) sprite(`${v}%`, WX / 2 + 0.75, Y(v), -WZ / 2, "#8a8f98", 0.8);
    sprite("20Δ put", -WX / 2, 0, WZ / 2 + 0.6); sprite("ATM", 0, 0, WZ / 2 + 0.6); sprite("20Δ call", WX / 2, 0, WZ / 2 + 0.6);
    for (const T of [3, 7, 14, 30, 90]) { const j = d.ten.indexOf(T); if (j >= 0) sprite(`${T}d`, WX / 2 + 0.85, 0, (j / (nt - 1) - 0.5) * WZ, "#8a8f98", 0.85); }

    // the surface, engraved with its native grid
    geo = new THREE.PlaneGeometry(1, 1, NI - 1, NJ - 1);
    pos = geo.attributes.position; colA = new Float32Array(NI * NJ * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(colA, 3));
    scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide })));
    pairs = [];
    for (let i = 0; i < NI; i += U) for (let j = 0; j < NJ - 1; j++) pairs.push(j * NI + i, (j + 1) * NI + i);
    for (let j = 0; j < NJ; j += U) for (let i = 0; i < NI - 1; i++) pairs.push(j * NI + i, j * NI + i + 1);
    lineBuf = new Float32Array(pairs.length * 3); lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute("position", new THREE.BufferAttribute(lineBuf, 3));
    scene.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x07090d, transparent: true, opacity: 0.35 })));

    // drop lines from the front and left edges to the floor, so the surface stands on the box
    skirtKs = [];
    for (let i = 0; i < NI; i += U) skirtKs.push((NJ - 1) * NI + i);
    for (let j = 0; j < NJ - 1; j += U) skirtKs.push(j * NI);
    skirtBuf = new Float32Array(skirtKs.length * 6); skirt = new THREE.BufferGeometry();
    skirt.setAttribute("position", new THREE.BufferAttribute(skirtBuf, 3));
    scene.add(new THREE.LineSegments(skirt, new THREE.LineBasicMaterial({ color: 0xece8df, transparent: true, opacity: 0.16, depthWrite: false })));

    // highlights: the at-the-money term structure (cyan) and the 30-day smile (white)
    const iATM = d.dg.indexOf(0.5) * U, j30 = d.ten.indexOf(30) * U;
    const mkHi = (ks, color, step) => {
      const buf = new Float32Array(ks.length * 3), g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(buf, 3));
      scene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color })));
      const dots = [];
      for (let n = 0; n * step < ks.length; n++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), new THREE.MeshBasicMaterial({ color })); scene.add(m); dots.push(m); }
      hi.push({ ks, buf, geo: g, dots, step });
    };
    mkHi(Array.from({ length: NJ }, (_, j) => j * NI + iATM), 0x5ad1e6, U);
    mkHi(Array.from({ length: NI }, (_, i) => j30 * NI + i), 0xffffff, U);

    cur = d.s.length - 1; shown = grids[cur].slice(); fromG = shown; toG = shown;
    write(); setHud();
    pending.splice(0).forEach((f) => f());
  }).catch((e) => console.warn("surface data", e));
  const whenReady = (f) => (D ? f() : pending.push(f));

  let ang = 0;
  const lp = loop((dt) => {
    if (D) {
      if (play >= 0) {
        play = Math.min(D.s.length - 1, play + dt * (D.s.length / 14));
        const i0 = Math.floor(play), i1 = Math.min(i0 + 1, D.s.length - 1), t = play - i0, a = grids[i0], b = grids[i1];
        for (let k = 0; k < shown.length; k++) shown[k] = a[k] + (b[k] - a[k]) * t;
        cur = Math.round(play); setHud(); write();
        if (play >= D.s.length - 1) play = -1;
      } else if (tw < 1) {
        tw = Math.min(1, tw + dt * spd); const e = ease(tw);
        for (let k = 0; k < shown.length; k++) shown[k] = fromG[k] + (toG[k] - fromG[k]) * e;
        write();
      }
      drawTL();
    }
    if (!drag) ang += dt * 0.06;
    const a = -0.5 + Math.sin(ang) * 0.16 + yaw, rad = mob ? 23.5 : 16.2;
    cam.position.set(Math.sin(a) * rad, mob ? 9 : 7.2, Math.cos(a) * rad);
    cam.lookAt(0.3, 1.2, 0);
    renderer.render(scene, cam);
  });

  return {
    start: lp.start, stop: lp.stop,
    act(k) {
      whenReady(() => {
        if (k === 0) { mode = "iv"; hudAt = -1; go(0, 3); play = 0; }
        if (k === 1) { mode = "iv"; hudAt = -1; go(nearest(D.calm)); }
        if (k === 2) { mode = "iv"; hudAt = -1; go(nearest(D.stress)); }
        if (k === 3) { mode = "vrp"; hudAt = -1; go(D.s.length - 1); write(); }
      });
    },
    reset() { whenReady(() => { mode = "iv"; hudAt = -1; go(D.s.length - 1); }); },
    dispose() { lp.stop(); ro.disconnect(); tl.dispose(); tlEl.remove(); renderer.dispose(); renderer.domElement.remove(); },
  };
}
