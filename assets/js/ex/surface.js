// Bitcoin's implied-volatility surface, rebuilt from every Deribit BTC option trade
// since Nov 2024: one quadratic smile fit per expiry per hour, constant-maturity
// tenors by total-variance interpolation, a delta axis from 20Δ puts to 20Δ calls.
// Real market data, one surface a week (assets/data/btc_surface.json).
import * as THREE from "three";
import { loop, hud, small, ease, fmt, clamp } from "../lib.js";

const U = 4;                                              // visual upsampling of the 13 × 8 grid
const YS = 0.05, Y0 = 20;
const Y = (iv) => (Math.min(iv, 130) - Y0) * YS;          // IV → height

export function mount(stage, hudEl) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small() ? 1.5 : 2));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  const fit = () => { const rc = stage.getBoundingClientRect(); renderer.setSize(rc.width, rc.height, false); cam.aspect = rc.width / rc.height; cam.updateProjectionMatrix(); };
  fit(); const ro = new ResizeObserver(fit); ro.observe(stage);

  let D = null, NI = 0, NJ = 0, geo = null, pos = null, col = null, grids = [];
  let from = null, to = null, tw = 1, cur = 0, mode = "iv", play = -1, playT = 0;
  const pending = [];

  const sprite = (txt, x, y, z, color = "#8a8f98") => {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64;
    const g = c.getContext("2d"); g.font = "500 30px 'IBM Plex Mono', ui-monospace, monospace";
    g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(txt, 128, 32);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, depthTest: false }));
    s.scale.set(2.2, 0.55, 1); s.position.set(x, y, z); scene.add(s);
  };

  // nulls (cells outside the fitted strike range) take the nearest value in the same tenor
  const fill = (z) => {
    const out = z.map((r) => { const ok = r.map((v, i) => [v, i]).filter(([v]) => v != null); return ok.length ? r.map((v, i) => v ?? ok.reduce((b, q) => (Math.abs(q[1] - i) < Math.abs(b[1] - i) ? q : b))[0]) : null; });
    for (let j = 0; j < out.length; j++) if (!out[j]) out[j] = out[j - 1] || out.find(Boolean);
    return out;
  };
  const upsample = (z) => {
    const a = new Float32Array(NI * NJ);
    for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
      const fj = j / U, fi = i / U, j0 = Math.floor(fj), i0 = Math.floor(fi), j1 = Math.min(j0 + 1, z.length - 1), i1 = Math.min(i0 + 1, z[0].length - 1);
      const tj = fj - j0, ti = fi - i0;
      a[j * NI + i] = (z[j0][i0] * (1 - ti) + z[j0][i1] * ti) * (1 - tj) + (z[j1][i0] * (1 - ti) + z[j1][i1] * ti) * tj;
    }
    return a;
  };
  // cyan (calm) → amber → red (stress), on absolute IV so weeks compare
  const STOPS = [[30, [0.35, 0.82, 0.9]], [60, [0.95, 0.66, 0.23]], [100, [1, 0.36, 0.36]]];
  const colIV = (iv) => {
    if (iv <= STOPS[0][0]) return STOPS[0][1];
    for (let q = 1; q < STOPS.length; q++) if (iv <= STOPS[q][0]) {
      const [a, ca] = STOPS[q - 1], [b, cb] = STOPS[q], t = (iv - a) / (b - a);
      return ca.map((c, m) => c + (cb[m] - c) * t);
    }
    return STOPS[STOPS.length - 1][1];
  };
  const colVRP = (d) => { const k = clamp(Math.abs(d) / 18, 0.15, 1); return d >= 0 ? [0.2 + 0.17 * k, 0.35 + 0.48 * k, 0.3 + 0.25 * k] : [0.35 + 0.65 * k, 0.3 + 0.06 * k, 0.3 + 0.06 * k]; };

  const place = () => {
    const e = ease(Math.min(1, tw)), s = D.s[cur];
    for (let k = 0; k < NI * NJ; k++) {
      const v = from[k] + (to[k] - from[k]) * e, i = k % NI, j = (k / NI) | 0;
      pos.setXYZ(k, (i / (NI - 1) - 0.5) * 9, Y(v), (j / (NJ - 1) - 0.5) * 6);
      const c = mode === "vrp" && s.rv7 != null ? colVRP(v - s.rv7) : colIV(v);
      col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2];
    }
    pos.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.computeBoundingSphere();
  };
  const day = (ts) => new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const setHud = () => {
    const s = D.s[cur], w1 = D.s[cur].z[1][6];
    if (mode === "vrp") hud(hudEl, [["date", day(s.ts)], ["implied 30d", fmt(s.atm30, 1)], ["realized 7d", fmt(s.rv7, 1)], ["implied − realized", `${s.atm30 >= s.rv7 ? "+" : "−"}${fmt(Math.abs(s.atm30 - s.rv7), 1)}`, s.atm30 >= s.rv7 ? "pos" : "neg"]]);
    else hud(hudEl, [["date", day(s.ts)], ["BTC", fmt(s.spot)], ["vol 1w · 30d", `${w1 == null ? "–" : fmt(w1)} · ${fmt(s.atm30)}`, w1 > 90 ? "neg" : ""], ["25Δ skew", `${s.rr25 >= 0 ? "+" : "−"}${fmt(Math.abs(s.rr25), 1)}`]]);
  };
  const go = (idx, speed = 1) => { from = new Float32Array(NI * NJ); for (let k = 0; k < NI * NJ; k++) from[k] = pos.getY(k) / YS + Y0; to = grids[idx]; cur = idx; tw = 1 - speed; setHud(); };
  const at = (ts) => D.s.findIndex((s) => s.ts === ts);
  const calm = () => D.s.reduce((b, s, i) => (s.atm30 < D.s[b].atm30 ? i : b), 0);

  const ready = fetch(new URL("../../data/btc_surface.json", import.meta.url)).then((r) => r.json()).then((d) => {
    D = d; NI = (d.dg.length - 1) * U + 1; NJ = (d.ten.length - 1) * U + 1;
    grids = d.s.map((s) => upsample(fill(s.z)));
    geo = new THREE.PlaneGeometry(1, 1, NI - 1, NJ - 1);
    pos = geo.attributes.position; col = new Float32Array(NI * NJ * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })));
    scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: true, transparent: true, opacity: 0.6 })));
    const P = (x, z) => new THREE.Vector3(x, 0, z);
    scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([P(-4.5, -3), P(4.5, -3), P(-4.5, -3), P(-4.5, 3), P(0, -3), P(0, 3)]),
      new THREE.LineBasicMaterial({ color: 0xece8df, transparent: true, opacity: 0.22 })));
    sprite("puts", -4.5, -0.35, 3.6); sprite("calls", 4.5, -0.35, 3.6); sprite("ATM", 0, -0.35, 3.6);
    sprite(`${d.ten[0]} days`, 5.4, 0, -3.3); sprite(`${d.ten[d.ten.length - 1]} days`, 5.4, 0, 2.2);
    cur = d.s.length - 1; from = grids[cur]; to = grids[cur]; place(); setHud();
    pending.splice(0).forEach((f) => f());
  });
  ready.catch((e) => console.warn("surface data", e));
  const whenReady = (f) => (D ? f() : pending.push(f));

  let ang = 0;
  const lp = loop((dt) => {
    if (!D) { renderer.render(scene, cam); return; }
    if (play >= 0) {
      playT += dt;
      if (playT > 0.16) { playT = 0; play++; if (play >= D.s.length) play = -1; else go(play, 0.75); }
    }
    if (tw < 1) { tw = Math.min(1, tw + dt * (play >= 0 ? 6 : 0.9)); place(); }
    ang += dt * 0.07;
    const a = -0.42 + Math.sin(ang) * 0.22, rad = small() ? 22 : 16.5;
    cam.position.set(Math.sin(a) * rad, small() ? 10 : 8.2, Math.cos(a) * rad);
    cam.lookAt(0.4, 1.9, 0);
    renderer.render(scene, cam);
  });

  return {
    start: lp.start, stop: lp.stop,
    act(k) {
      whenReady(() => {
        if (k === 0) { mode = "iv"; play = 0; playT = 0; go(0, 1); }
        if (k === 1) { play = -1; mode = "iv"; go(calm()); }
        if (k === 2) { play = -1; mode = "iv"; go(at(D.stress)); }
        if (k === 3) { play = -1; mode = "vrp"; go(D.s.length - 1); }
      });
    },
    reset() { whenReady(() => { play = -1; mode = "iv"; go(D.s.length - 1); }); },
    dispose() { lp.stop(); ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); },
  };
}
