// Fifteen order books, one view. Depth ribbons per venue, merged; tighter spread and lower impact.
import * as THREE from "three";
import { loop, hud, rng, small, ease, C } from "../lib.js";

export function mount(stage, hudEl) {
  const V = 15, P = 48;                       // venues, price levels per side
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small() ? 1.5 : 2));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  const r = rng(48213);

  // Synthetic books: each venue has its own mid (a few bps apart) and its own depth profile.
  const venues = Array.from({ length: V }, (_, v) => ({
    mid: (r.normal() * 0.22) * 1e-4, size: 0.4 + r() * 1.6, slope: 0.6 + r() * 0.9,
  }));
  const tick = 0.5e-4;                         // 0.5 bp per level
  const depth = (v, side, j) => venues[v].size * Math.pow(j + 1, venues[v].slope) * (0.8 + 0.4 * r());
  const cum = venues.map((_, v) => [0, 1].map((side) => { let s = 0; return Array.from({ length: P }, (_, j) => (s += depth(v, side, j))); }));
  const maxCum = Math.max(...cum.flat(2));
  let maxStack = 0;
  for (const side of [0, 1]) for (let j = 0; j < P; j++) { let t = 0; for (let v = 0; v < V; v++) t += cum[v][side][j]; maxStack = Math.max(maxStack, t); }

  const W = 9, Hs = 3.2, Z = 0.55;
  const mk = (v, side) => {
    const g = new THREE.PlaneGeometry(1, 1, P - 1, 1);
    const m = new THREE.MeshBasicMaterial({ color: side ? 0xf2a93b : 0x5ad1e6, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(g, m);
    const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P * 3), 3));
    const line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: side ? 0xffd28a : 0x9be7f3, transparent: true, opacity: 0.9 }));
    scene.add(mesh, line);
    return { mesh, line, v, side };
  };
  const ribbons = []; for (let v = 0; v < V; v++) for (const s of [0, 1]) ribbons.push(mk(v, s));
  const midLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -5), new THREE.Vector3(0, 0, 5)]),
    new THREE.LineBasicMaterial({ color: 0xece8df, transparent: true, opacity: 0.25 }));
  scene.add(midLine);

  let merge = 0, mergeT = 1, mergeTo = 0, best = 0, fill = 0, fillT = 0;
  const arcs = new THREE.Group(); scene.add(arcs);
  const spreadHalf = 0.6e-4;

  // Best bid / best ask across venues (synthetic mids a few bps apart).
  const bidV = venues.reduce((i, v, k) => (v.mid > venues[i].mid ? k : i), 0);
  const askV = venues.reduce((i, v, k) => (v.mid < venues[i].mid ? k : i), 0);
  const spreadOne = venues.reduce((s, v) => s + 2 * spreadHalf * 1e4, 0) / V;            // typical single-venue spread, bps
  const spreadAll = Math.max(0.1, (venues[askV].mid + spreadHalf - (venues[bidV].mid - spreadHalf)) * 1e4);

  // Impact of a buy order: walk the asks of one venue vs of the merged book.
  const big = 0.6 * Math.max(...cum.map((c) => c[1][P - 1]));                               // 60% of the deepest venue's whole side
  const walk = (levels) => { // levels: [{p, q}] sorted by price; returns avg price premium in bps vs the best level
    let left = big, cost = 0; for (const l of levels) { const q = Math.min(left, l.q); cost += q * l.p; left -= q; if (left <= 0) break; }
    return left > 0 ? null : (cost / big - levels[0].p) * 1e4;
  };
  const lv = (v) => Array.from({ length: P }, (_, j) => ({ p: venues[v].mid + spreadHalf + j * tick, q: depth(v, 1, j) }));
  const typical = venues.map((_, v) => v).sort((x, y) => cum[y][1][P - 1] - cum[x][1][P - 1])[Math.floor(V / 2)];
  const oneImp = walk(lv(typical)) ?? walk(lv(venues.map((_, v) => v).sort((x, y) => cum[y][1][P - 1] - cum[x][1][P - 1])[0]));
  const allImp = walk(venues.flatMap((_, v) => lv(v)).sort((x, y) => x.p - y.p));

  const place = () => {
    const e = ease(Math.min(1, mergeT));
    const m = merge + (mergeTo - merge) * e;
    for (const rb of ribbons) {
      const { v, side, mesh, line } = rb;
      const zv = (v - (V - 1) / 2) * Z * (1 - m);
      const pos = mesh.geometry.attributes.position, lp = line.geometry.attributes.position;
      for (let j = 0; j < P; j++) {
        const priceOff = (side ? 1 : -1) * (spreadHalf + j * tick) + venues[v].mid * (1 - m);
        const x = priceOff / (P * tick) * (W / 2);
        // when merged, stack depth: each venue sits on top of the previous ones
        let below = 0; if (m > 0) for (let u = 0; u < v; u++) below += cum[u][side][j];
        const D = maxCum * (1 - m) + maxStack * 0.8 * m;
        const y0 = below * m / D * Hs;
        const y1 = y0 + cum[v][side][j] / D * Hs;
        pos.setXYZ(j, x, y1, zv); pos.setXYZ(j + P, x, y0, zv);
        lp.setXYZ(j, x, y1, zv);
      }
      pos.needsUpdate = true; lp.needsUpdate = true;
      mesh.geometry.computeBoundingSphere(); line.geometry.computeBoundingSphere();
    }
  };

  const fit = () => { const rc = stage.getBoundingClientRect(); renderer.setSize(rc.width, rc.height, false); cam.aspect = rc.width / rc.height; cam.updateProjectionMatrix(); };
  fit(); const ro = new ResizeObserver(fit); ro.observe(stage);

  const drawArcs = () => {
    arcs.clear();
    if (!best) return;
    const za = (bidV - (V - 1) / 2) * Z * (1 - Math.min(1, mergeTo)), zb = (askV - (V - 1) / 2) * Z * (1 - Math.min(1, mergeTo));
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.05, za), new THREE.Vector3(0, 1.6, (za + zb) / 2), new THREE.Vector3(0, 0.05, zb));
    arcs.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(30)), new THREE.LineBasicMaterial({ color: 0x5fd38d, transparent: true, opacity: 0.95 })));
  };

  const setHud = () => {
    const f = ease(Math.min(1, fillT));
    hud(hudEl, [["venues", String(V)],
      ["spread, one venue", best ? `${spreadOne.toFixed(1)} bps` : "–"],
      ["spread, merged", best ? `${spreadAll.toFixed(1)} bps` : "–", best ? "pos" : ""],
      ["impact, one venue", fill ? `${oneImp.toFixed(1)} bps` : "–"],
      ["impact, merged", fill ? `${(oneImp * (1 - f) + allImp * f).toFixed(1)} bps` : "–", fill && f >= 1 ? "pos" : ""]]);
  };
  setHud();

  let ang = 0.0;
  const lp = loop((dt) => {
    if (mergeT < 1) mergeT = Math.min(1, mergeT + dt * 0.7);
    if (fill && fillT < 1) { fillT = Math.min(1, fillT + dt * 0.5); setHud(); }
    place();
    ang += dt * 0.06;
    const rad = 13.5;
    cam.position.set(Math.sin(0.9 + Math.sin(ang) * 0.35) * rad, 5.2, Math.cos(0.9 + Math.sin(ang) * 0.35) * rad);
    cam.lookAt(0, 1.1, 0);
    renderer.render(scene, cam);
  });
  return {
    start: lp.start, stop: lp.stop,
    act(k) {
      if (k === 0) { merge = 0; mergeTo = 1; mergeT = 0; }
      if (k === 1) { best = 1; drawArcs(); }
      if (k === 2) { fill = 1; fillT = 0; }
      setHud();
    },
    reset() { merge = 0; mergeTo = 0; mergeT = 1; best = 0; fill = 0; fillT = 0; drawArcs(); setHud(); },
    dispose() { lp.stop(); ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); },
  };
}
