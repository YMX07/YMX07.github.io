// The eye: every ray is one real day of Bitcoin, its length the day's high-low range.
import * as THREE from "three";
import { reduced, small, loop, fmt } from "./lib.js";

const VS = `
attribute float aT; attribute float aEnd; attribute float aLen; attribute float aAng; attribute vec3 aCol;
uniform float uGrow; uniform float uTime; uniform float uHi; uniform float uPt; uniform float uDim;
varying vec3 vC; varying float vA;
void main(){
  float show = smoothstep(aT - 0.015, aT, uGrow);
  float br = 1.0 + 0.012 * sin(uTime * 0.7 + aAng * 5.0);
  float r = (1.0 + aEnd * aLen * show) * br;
  vec3 p = vec3(cos(aAng) * r, sin(aAng) * r, aEnd * aLen * 0.2 * show);
  float hi = 1.0 - smoothstep(0.0, 0.0018, abs(aT - uHi));
  vC = mix(aCol, vec3(1.0, 0.95, 0.85), hi);
  vA = mix(0.08, 0.62, aEnd) * show * uDim + hi * 0.9;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPt * (1.0 + aLen * 2.5 + hi * 3.0) * (3.0 / -mv.z);
}`;
const FS_LINE = `varying vec3 vC; varying float vA; void main(){ gl_FragColor = vec4(vC, vA); }`;
const FS_PT = `varying vec3 vC; varying float vA;
void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(d)); gl_FragColor = vec4(vC, vA * a); }`;

export async function mountHero(stage, tip, facts) {
  const res = await fetch("assets/data/btc_daily.json");
  const { rows } = await res.json();
  const N = rows.length;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small() ? 1.5 : 2));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  const group = new THREE.Group(); scene.add(group);

  // Geometry: two vertices per day (inner root, outer tip).
  const pos = new Float32Array(N * 2 * 3), aT = new Float32Array(N * 2), aEnd = new Float32Array(N * 2),
    aLen = new Float32Array(N * 2), aAng = new Float32Array(N * 2), aCol = new Float32Array(N * 2 * 3);
  const up = new THREE.Color("#f2a93b"), dn = new THREE.Color("#6fb3c8");
  let widest = 0, wi = 0;
  for (let i = 0; i < N; i++) {
    const [, o, h, l, c] = rows[i];
    const range = (h - l) / o;
    if (range > widest) { widest = range; wi = i; }
    const len = 0.06 + 1.55 * Math.sqrt(range);
    const ang = Math.PI / 2 - (i / N) * Math.PI * 2;   // clockwise from the top
    const col = c >= o ? up : dn;
    for (let e = 0; e < 2; e++) {
      const k = i * 2 + e;
      aT[k] = i / N; aEnd[k] = e; aLen[k] = len; aAng[k] = ang;
      aCol[k * 3] = col.r; aCol[k * 3 + 1] = col.g; aCol[k * 3 + 2] = col.b;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  for (const [n, a, s] of [["aT", aT, 1], ["aEnd", aEnd, 1], ["aLen", aLen, 1], ["aAng", aAng, 1], ["aCol", aCol, 3]])
    geo.setAttribute(n, new THREE.BufferAttribute(a, s));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);
  const uni = { uGrow: { value: reduced || location.hash === "#still" ? 1.1 : 0 }, uTime: { value: 0 }, uHi: { value: -1 }, uPt: { value: small() ? 4 : 7 }, uDim: { value: small() ? 0.45 : 1 } };
  const common = { uniforms: uni, vertexShader: VS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  group.add(new THREE.LineSegments(geo, new THREE.ShaderMaterial({ ...common, fragmentShader: FS_LINE })));
  // Tips only, as glowing points.
  const tipIdx = []; for (let i = 0; i < N; i++) tipIdx.push(i * 2 + 1);
  const gPts = geo.clone(); gPts.setIndex(tipIdx);
  const pts = new THREE.Points(gPts, new THREE.ShaderMaterial({ ...common, fragmentShader: FS_PT }));
  pts.geometry.setDrawRange(0, N);
  group.add(pts);

  // Pupil: dark disc + a thin ring; year ticks on the rim.
  const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.97, 128), new THREE.MeshBasicMaterial({ color: 0x07090d }));
  pupil.position.z = -0.01; group.add(pupil);
  const ringG = new THREE.BufferGeometry().setFromPoints(
    Array.from({ length: 257 }, (_, i) => new THREE.Vector3(Math.cos(i / 256 * Math.PI * 2), Math.sin(i / 256 * Math.PI * 2), 0)));
  group.add(new THREE.Line(ringG, new THREE.LineBasicMaterial({ color: 0xf2a93b, transparent: true, opacity: 0.35 })));
  const yearTicks = [];
  rows.forEach((r, i) => { if (i > 0 && r[0].slice(0, 4) !== rows[i - 1][0].slice(0, 4)) yearTicks.push([i, r[0].slice(0, 4)]); });
  const tickPts = [];
  for (const [i] of yearTicks) {
    const a = Math.PI / 2 - (i / N) * Math.PI * 2;
    tickPts.push(new THREE.Vector3(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0), new THREE.Vector3(Math.cos(a) * 0.97, Math.sin(a) * 0.97, 0));
  }
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(tickPts),
    new THREE.LineBasicMaterial({ color: 0xece8df, transparent: true, opacity: 0.35 })));

  // Year labels as HTML (crisp at every size).
  const labels = yearTicks.map(([i, y]) => {
    const d = document.createElement("div"); d.className = "eye-year"; d.textContent = y; stage.appendChild(d);
    const a = Math.PI / 2 - (i / N) * Math.PI * 2;
    return { d, v: new THREE.Vector3(Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0) };
  });

  const fmtD = (s) => new Date(s + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  facts.innerHTML = `Real data · Bitcoin · <b>${fmt(N)}</b> days · ${fmtD(rows[0][0])} to ${fmtD(rows[N - 1][0])} · `
    + `widest day ${fmtD(rows[wi][0])}, range <b>${(widest * 100).toFixed(0)}%</b>`;

  let W = 1, H = 1, offX = 0;
  const fit = () => {
    const r = stage.getBoundingClientRect(); W = r.width; H = r.height;
    renderer.setSize(W, H, false); cam.aspect = W / H;
    const wide = W > 900;
    offX = wide ? 2.25 : 0;
    cam.position.set(0, wide ? 0 : -0.1, wide ? 7.6 : 6.4);
    cam.updateProjectionMatrix();
  };
  fit(); new ResizeObserver(fit).observe(stage);

  let mx = 0, my = 0, tmx = 0, tmy = 0;
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(), hit = new THREE.Vector3(), ndc = new THREE.Vector2();
  stage.addEventListener("pointermove", (e) => {
    const r = stage.getBoundingClientRect();
    tmx = (e.clientX - r.left) / r.width - 0.5; tmy = (e.clientY - r.top) / r.height - 0.5;
    ndc.set(tmx * 2, -tmy * 2);
    ray.setFromCamera(ndc, cam);
    group.updateMatrixWorld();
    plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1).applyQuaternion(group.quaternion), group.position);
    if (!ray.ray.intersectPlane(plane, hit)) return;
    const loc = group.worldToLocal(hit.clone());
    const rad = Math.hypot(loc.x, loc.y);
    if (rad < 0.95 || rad > 2.6) { uni.uHi.value = -1; tip.hidden = true; return; }
    let f = (Math.PI / 2 - Math.atan2(loc.y, loc.x)) / (Math.PI * 2); f = ((f % 1) + 1) % 1;
    const i = Math.min(N - 1, Math.round(f * N));
    uni.uHi.value = i / N;
    const [d, o, h, l, c] = rows[i];
    tip.hidden = false;
    tip.style.left = `${e.clientX - r.left + 14}px`; tip.style.top = `${e.clientY - r.top + 14}px`;
    tip.innerHTML = `<b>${fmtD(d)}</b><br>close $${fmt(c)} · day ${c >= o ? "+" : "−"}${Math.abs((c - o) / o * 100).toFixed(1)}%<br>range ${((h - l) / o * 100).toFixed(1)}%`;
  });
  stage.addEventListener("pointerleave", () => { uni.uHi.value = -1; tip.hidden = true; tmx = tmy = 0; });

  const v = new THREE.Vector3();
  const lp = loop((dt, t) => {
    uni.uTime.value = t;
    if (uni.uGrow.value < 1.1) uni.uGrow.value = Math.min(1.1, uni.uGrow.value + dt * 0.45);
    mx += (tmx - mx) * 0.05; my += (tmy - my) * 0.05;
    group.position.x = offX;
    group.rotation.x = -0.38 + my * 0.22;
    group.rotation.y = (offX ? -0.28 : 0) + mx * 0.3;
    if (!reduced) group.rotation.z += dt * 0.012;
    renderer.render(scene, cam);
    for (const L of labels) {
      v.copy(L.v).applyMatrix4(group.matrixWorld).project(cam);
      L.d.style.transform = `translate(${(v.x + 1) / 2 * W}px, ${(1 - v.y) / 2 * H}px) translate(-50%, -50%)`;
    }
  });
  new IntersectionObserver(([en]) => (en.isIntersecting ? lp.start() : lp.stop())).observe(stage);
}
