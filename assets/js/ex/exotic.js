// Pricing an exotic, the way a desk does it: Black-Scholes with rates and carry, the
// Reiner-Rubinstein up-and-out call, the Broadie-Glasserman-Kou shift for daily fixings,
// a survival-weighted vanna-volga smile adjustment, then the delta surface and its hedge.
import * as THREE from "three";
import { loop, hud, small, ease, fmt } from "../lib.js";
import { MKT, bs, upOut, bgk, noTouch, vannaVolga } from "./exotic_math.js";

const K = 100, H = 130, SIG = MKT.atm, HD = bgk(H, SIG);          // HD: daily-fixing barrier, continuous equivalent
const daily = (S, T) => (S >= H ? 0 : upOut(S, K, HD, T, SIG));
const smile = (S, T) => {
  if (S >= H) return 0;
  const vv = vannaVolga(S, T, (x, v) => upOut(x, K, HD, T, v), MKT, noTouch(S, HD, T, SIG));
  const cap = vannaVolga(S, T, (x, v) => bs(x, K, T, v).price, MKT).price;   // smile vanilla bounds it
  return Math.min(cap, Math.max(0, vv.price));
};
const delta = (fn, S, T) => (fn(S + 0.02, T) - fn(S - 0.02, T)) / 0.04;

export function mount(stage, hudEl) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small() ? 1.5 : 2));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 200);

  const NS = small() ? 44 : 72, NT = small() ? 28 : 44, S0 = 60, S1 = 145, T0 = 0.03, T1 = 1;
  const sx = (S) => ((S - 102.5) / (S1 - S0)) * 9, tz = (T) => ((T - 0.5) / (T1 - T0)) * 6;
  const S = (i) => S0 + (S1 - S0) * (i / (NS - 1)), T = (j) => T0 + (T1 - T0) * (j / (NT - 1));
  const grid = (fn) => { const a = new Float32Array(NS * NT); for (let j = 0; j < NT; j++) for (let i = 0; i < NS; i++) a[j * NS + i] = fn(S(i), T(j)); return a; };

  const PV = 0.065, DV = 1.25;                     // height scales: price, delta
  const states = [
    grid((s, t) => bs(s, K, t, SIG).price * PV),
    grid((s, t) => upOut(s, K, H, t, SIG) * PV),
    grid((s, t) => daily(s, t) * PV),
    grid((s, t) => smile(s, t) * PV),
    grid((s, t) => Math.max(-3, delta(daily, s, t)) * DV),
  ];
  const colorOf = (st, v) => {
    if (st < 4) { const k = Math.min(1, v / (45 * PV)); return [0.35 + 0.6 * k, 0.33 + 0.33 * k, 0.3 - 0.1 * k]; }
    const d = v / DV; return d >= 0 ? [0.35, 0.82 * Math.min(1, 0.4 + d), 0.9] : [0.95, 0.35 + 0.2 * (1 + d / 3), 0.32];
  };

  const geo = new THREE.PlaneGeometry(1, 1, NS - 1, NT - 1);
  const pos = geo.attributes.position, col = new Float32Array(NS * NT * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
  const wire = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: true, transparent: true, opacity: 0.55 }));
  scene.add(fill, wire);

  // floor axes + the barrier plane
  const axes = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(sx(S0), 0, tz(T0)), new THREE.Vector3(sx(S1), 0, tz(T0)),
    new THREE.Vector3(sx(S0), 0, tz(T0)), new THREE.Vector3(sx(S0), 0, tz(T1)),
    new THREE.Vector3(sx(K), 0, tz(T0)), new THREE.Vector3(sx(K), 0, tz(T1))]),
    new THREE.LineBasicMaterial({ color: 0xece8df, transparent: true, opacity: 0.22 }));
  scene.add(axes);
  const barrier = new THREE.Mesh(new THREE.PlaneGeometry(6, 5.4), new THREE.MeshBasicMaterial({ color: 0xe5484d, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  barrier.rotation.y = Math.PI / 2; barrier.position.set(sx(H), -0.2, 0); scene.add(barrier);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  dot.visible = false; scene.add(dot);

  let from = 0, to = 0, tw = 1, sweep = -1;
  const place = () => {
    const e = ease(Math.min(1, tw));
    for (let j = 0; j < NT; j++) for (let i = 0; i < NS; i++) {
      const k = j * NS + i, v = states[from][k] + (states[to][k] - states[from][k]) * e;
      pos.setXYZ(k, sx(S(i)), v, tz(T(j)));
      const c0 = colorOf(from, states[from][k]), c1 = colorOf(to, states[to][k]);
      col[k * 3] = c0[0] + (c1[0] - c0[0]) * e; col[k * 3 + 1] = c0[1] + (c1[1] - c0[1]) * e; col[k * 3 + 2] = c0[2] + (c1[2] - c0[2]) * e;
    }
    pos.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.computeBoundingSphere();
    barrier.material.opacity = (to >= 1 ? 0.13 : 0) * (from >= 1 ? 1 : e);
  };

  const fit = () => { const rc = stage.getBoundingClientRect(); renderer.setSize(rc.width, rc.height, false); cam.aspect = rc.width / rc.height; cam.updateProjectionMatrix(); };
  fit(); const ro = new ResizeObserver(fit); ro.observe(stage);

  const van = bs(100, K, 1, SIG).price, cont = upOut(100, K, H, 1, SIG), dly = daily(100, 1);
  const vv = vannaVolga(100, 1, (x, v) => upOut(x, K, HD, 1, v), MKT, noTouch(100, HD, 1, SIG));
  let worst = 0; for (let s = 60; s < H; s += 0.25) worst = Math.min(worst, delta(daily, s, 0.05));
  const pct = (a, b) => `${a >= b ? "+" : "−"}${fmt(Math.abs(a / b - 1) * 100, 1)}%`;
  const setHud = (st) => {
    if (st === 0) hud(hudEl, [["vanilla call, 1y", fmt(van, 2)], ["strike · vol", "100 · 25%"], ["rate · carry", "4% · 1%"]]);
    if (st === 1) hud(hudEl, [["up-and-out, 1y", fmt(cont, 2)], ["knock-out", String(H)], ["vs vanilla", `−${fmt((1 - cont / van) * 100)}%`, "pos"]]);
    if (st === 2) hud(hudEl, [["daily fixings", fmt(dly, 2)], ["effective barrier", fmt(HD, 2)], ["vs continuous", pct(dly, cont), "pos"]]);
    if (st === 3) hud(hudEl, [["smile price", fmt(vv.price, 2)], ["25Δ RR · BF", "−3% · +1%"], ["survival", `${fmt(noTouch(100, HD, 1, SIG) * 100)}%`], ["vs flat vol", pct(vv.price, dly), "pos"]]);
    if (st === 4) hud(hudEl, [["surface", "delta"], ["vanilla delta", "0 to 1"], ["barrier delta, 2.5 wk left", `down to ${fmt(worst, 1)}`, "neg"]]);
  };
  setHud(0);

  let ang = 0;
  const lp = loop((dt) => {
    if (tw < 1) { tw = Math.min(1, tw + dt * 0.8); place(); }
    if (sweep >= 0) {
      sweep = Math.min(1, sweep + dt * 0.18);
      const s = 70 + (H - 0.3 - 70) * ease(sweep), t = 0.05, d = Math.max(-3, delta(daily, s, t));
      dot.visible = true; dot.position.set(sx(s), d * DV, tz(t));
      hud(hudEl, [["spot", fmt(s, 1)], ["days left", "18"], ["delta", `${d >= 0 ? "+" : "−"}${fmt(Math.abs(d), 2)}`, d < -0.5 ? "neg" : d > 0 ? "pos" : ""], ["hedge, per option", `${d < 0 ? "buy" : "sell"} ${fmt(Math.abs(d), 2)}`]]);
    }
    ang += dt * 0.07;
    const a = -0.75 + Math.sin(ang) * 0.3, rad = small() ? 15.5 : 13;
    cam.position.set(Math.sin(a) * rad, 6.2, Math.cos(a) * rad);
    cam.lookAt(0, 0.6, 0);
    renderer.render(scene, cam);
  });
  place();
  return {
    start: lp.start, stop: lp.stop,
    act(k) {
      if (k < 4) { from = k; to = k + 1; tw = 0; setHud(k + 1); }
      if (k === 4) { sweep = 0; }
    },
    reset() { from = 0; to = 0; tw = 0; sweep = -1; dot.visible = false; setHud(0); },
    dispose() { lp.stop(); ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); },
  };
}
