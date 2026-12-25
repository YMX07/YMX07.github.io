// Pricing an exotic. Vanilla call vs up-and-out call (closed form, zero rates), then its delta surface.
import * as THREE from "three";
import { loop, hud, small, ease, fmt } from "../lib.js";

const SIG = 0.25, K = 100, H = 130;
const erf = (x) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
const N = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
const call = (S, X, T) => { const v = SIG * Math.sqrt(T), d1 = (Math.log(S / X) + v * v / 2) / v; return S * N(d1) - X * N(d1 - v); };
const dig = (S, X, T) => { const v = SIG * Math.sqrt(T); return N((Math.log(S / X) - v * v / 2) / v); };
const capped = (S, T) => call(S, K, T) - call(S, H, T) - (H - K) * dig(S, H, T);
// Zero-rate GBM: method of images gives V(S) = f(S) - (S/H) f(H^2/S) below the barrier, 0 at or above it.
const upOut = (S, T) => (S >= H ? 0 : Math.max(0, capped(S, T) - (S / H) * capped(H * H / S, T)));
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
    grid((s, t) => call(s, K, t) * PV),
    grid((s, t) => upOut(s, t) * PV),
    grid((s, t) => Math.max(-3, delta(upOut, s, t)) * DV),
  ];
  const colorOf = (st, v) => {
    if (st < 2) { const k = Math.min(1, v / (45 * PV)); return [0.35 + 0.6 * k, 0.33 + 0.33 * k, 0.3 - 0.1 * k]; }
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

  const van = call(100, K, 1), bar = upOut(100, 1);
  let worst = 0; for (let s = 60; s < H; s += 0.25) worst = Math.min(worst, delta(upOut, s, 0.05));
  const setHud = (st) => {
    if (st === 0) hud(hudEl, [["product", "vanilla call"], ["strike · vol", "100 · 25%"], ["1y price, spot 100", fmt(van, 2)]]);
    if (st === 1) hud(hudEl, [["product", "up-and-out call"], ["knock-out", String(H)], ["1y price, spot 100", fmt(bar, 2)], ["cheaper", `${fmt((1 - bar / van) * 100)}%`, "pos"]]);
    if (st === 2) hud(hudEl, [["surface", "delta"], ["vanilla delta", "0 to 1"], ["barrier delta, 2.5 wk left", `down to ${fmt(worst, 1)}`, "neg"]]);
  };
  setHud(0);

  let ang = 0;
  const lp = loop((dt) => {
    if (tw < 1) { tw = Math.min(1, tw + dt * 0.8); place(); }
    if (sweep >= 0) {
      sweep = Math.min(1, sweep + dt * 0.18);
      const s = 70 + (H - 0.3 - 70) * ease(sweep), t = 0.05, d = Math.max(-3, delta(upOut, s, t));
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
      if (k === 0) { from = 0; to = 1; tw = 0; setHud(1); }
      if (k === 1) { from = 1; to = 2; tw = 0; setHud(2); }
      if (k === 2) { sweep = 0; }
    },
    reset() { from = 0; to = 0; tw = 0; sweep = -1; dot.visible = false; setHud(0); },
    dispose() { lp.stop(); ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); },
  };
}
