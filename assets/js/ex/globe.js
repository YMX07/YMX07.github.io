// 08 · Where to put the server. Fifteen venues by hosting region; round trips estimated through fibre.
import * as THREE from "three";
import { loop, hud, small, ease } from "../lib.js";

// Approximate hosting regions of the 15 venues I collected (counts per region).
const REGIONS = [
  ["Tokyo", 35.68, 139.69, 5], ["Singapore", 1.35, 103.82, 3], ["Hong Kong", 22.32, 114.17, 2], ["Seoul", 37.57, 126.98, 1],
  ["London", 51.51, -0.13, 1], ["Frankfurt", 50.11, 8.68, 1], ["N. Virginia", 38.95, -77.45, 2],
];
const SERVERS = { London: [51.51, -0.13], Singapore: [1.35, 103.82], Tokyo: [35.68, 139.69] };
const R = 2.2;
const v3 = (lat, lon, r = R) => {
  const p = (90 - lat) * Math.PI / 180, t = (lon + 180) * Math.PI / 180;
  return new THREE.Vector3(-r * Math.sin(p) * Math.cos(t), r * Math.cos(p), r * Math.sin(p) * Math.sin(t));
};
const km = (a, b) => {
  const [la1, lo1] = a.map((x) => x * Math.PI / 180), [la2, lo2] = b.map((x) => x * Math.PI / 180);
  const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};
const rtt = (d) => 2 * d * 1.4 / 200 + 0.3;          // ms: light in fibre ~200 km/ms, routes ~1.4x the great circle

export function mount(stage, hudEl) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small() ? 1.5 : 2));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  cam.position.set(0, 1.2, 8.2); cam.lookAt(0, 0, 0);
  const globe = new THREE.Group(); scene.add(globe);

  // dotted sphere
  const M = small() ? 1600 : 3200, pts = new Float32Array(M * 3);
  for (let i = 0; i < M; i++) {
    const y = 1 - (i / (M - 1)) * 2, rr = Math.sqrt(1 - y * y), th = i * Math.PI * (3 - Math.sqrt(5));
    pts.set([Math.cos(th) * rr * R, y * R, Math.sin(th) * rr * R], i * 3);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(pts, 3));
  globe.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x8a8f98, size: 0.018, transparent: true, opacity: 0.55 })));
  globe.add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.995, 48, 32), new THREE.MeshBasicMaterial({ color: 0x07090d })));
  // equator + meridians, faint
  for (let k = 0; k < 6; k++) {
    const g = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 97 }, (_, i) => v3(i / 96 * 180 - 90, k * 30, R * 1.001)));
    globe.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x5ad1e6, transparent: true, opacity: 0.06 })));
  }

  const venues = [];
  REGIONS.forEach(([name, la, lo, n]) => {
    for (let i = 0; i < n; i++) {
      const jitter = [la + (i - (n - 1) / 2) * 1.6, lo + (i % 2 ? 1.2 : -1.2) * (n > 1 ? 1 : 0)];
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), new THREE.MeshBasicMaterial({ color: 0xf2a93b }));
      m.position.copy(v3(...jitter, R * 1.01)); globe.add(m);
      venues.push({ name, ll: jitter, m });
    }
  });
  const srv = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), new THREE.MeshBasicMaterial({ color: 0x5fd38d }));
  srv.visible = false; globe.add(srv);
  const arcs = new THREE.Group(); globe.add(arcs);

  let server = null, rotFrom = 0, rotTo = 0, rt = 1, grow = 1;
  const face = (lon) => -((lon + 180) * Math.PI / 180) - Math.PI / 2 + Math.PI; // bring longitude to the front

  const build = () => {
    arcs.clear(); if (!server) return;
    const s = SERVERS[server];
    srv.position.copy(v3(...s, R * 1.02)); srv.visible = true;
    for (const v of venues) {
      const a = v3(...s, R * 1.01), b = v.m.position.clone();
      const d = km(s, v.ll), mid = a.clone().add(b).multiplyScalar(0.5);
      const lift = Math.min(0.75, 0.04 + d / 16000);
      mid.normalize().multiplyScalar(R + lift);
      const g = new THREE.BufferGeometry().setFromPoints(new THREE.QuadraticBezierCurve3(a, mid, b).getPoints(48));
      const ms = rtt(d);
      const col = ms < 20 ? 0x5fd38d : ms < 90 ? 0xf2a93b : 0xff5d5d;
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.85 }));
      g.setDrawRange(0, 0); line.userData.n = 49; arcs.add(line);
    }
    grow = 0;
  };
  const stats = () => {
    if (!server) return null;
    const ms = venues.map((v) => rtt(km(SERVERS[server], v.ll))).sort((a, b) => a - b);
    return { med: ms[Math.floor(ms.length / 2)], near: ms.filter((x) => x < 20).length };
  };
  const setHud = () => {
    const s = stats();
    hud(hudEl, [["server", server || "–"], ["median round trip", s ? `${Math.round(s.med)} ms` : "–"], ["venues under 20 ms", s ? `${s.near} of 15` : "–", s && s.near >= 8 ? "pos" : ""]]);
  };
  setHud();

  const fit = () => { const rc = stage.getBoundingClientRect(); renderer.setSize(rc.width, rc.height, false); cam.aspect = rc.width / rc.height; cam.position.z = rc.width < 520 ? 10 : 8.2; cam.updateProjectionMatrix(); };
  fit(); const ro = new ResizeObserver(fit); ro.observe(stage);

  globe.rotation.y = face(60); rotFrom = rotTo = globe.rotation.y;
  const lp = loop((dt) => {
    if (rt < 1) { rt = Math.min(1, rt + dt * 0.8); globe.rotation.y = rotFrom + (rotTo - rotFrom) * ease(rt); }
    else if (!server) globe.rotation.y += dt * 0.08;
    globe.rotation.x = 0.35;
    if (grow < 1) { grow = Math.min(1, grow + dt * 0.9); for (const l of arcs.children) l.geometry.setDrawRange(0, Math.floor(l.userData.n * ease(grow))); }
    renderer.render(scene, cam);
  });
  const go = (name) => {
    server = name; rotFrom = globe.rotation.y;
    let target = face(SERVERS[name][1]);
    while (target - rotFrom > Math.PI) target -= Math.PI * 2;
    while (target - rotFrom < -Math.PI) target += Math.PI * 2;
    rotTo = target; rt = 0; build(); setHud();
  };
  return {
    start: lp.start, stop: lp.stop,
    act(k) { go(["London", "Singapore", "Tokyo"][k]); },
    reset() { server = null; srv.visible = false; arcs.clear(); setHud(); },
    dispose() { lp.stop(); ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); },
  };
}
