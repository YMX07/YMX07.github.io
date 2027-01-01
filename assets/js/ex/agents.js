// 09 · A desk that never sleeps. Agents around one shared memory; a task passes hands, and a lesson is kept.
import * as THREE from "three";
import { loop, hud, small, ease } from "../lib.js";

const ROLES = ["Research", "Build", "Review", "Test", "Deploy", "Monitor", "Ops", "Risk", "Data", "Writer"];
const PIPE = [0, 1, 2, 3, 4];        // Research → Build → Review → Test → Deploy

export function mount(stage, hudEl) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small() ? 1.5 : 2));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  cam.position.set(0, 3.4, 8.6); cam.lookAt(0, 0, 0);
  const world = new THREE.Group(); scene.add(world);

  // memory core: a shell of points that pulses when written or read
  const M = 1400, mp = new Float32Array(M * 3);
  for (let i = 0; i < M; i++) {
    const y = 1 - (i / (M - 1)) * 2, rr = Math.sqrt(1 - y * y), th = i * 2.399963;
    const s = 0.85 + 0.08 * Math.sin(i * 0.37);
    mp.set([Math.cos(th) * rr * s, y * s, Math.sin(th) * rr * s], i * 3);
  }
  const cg = new THREE.BufferGeometry(); cg.setAttribute("position", new THREE.BufferAttribute(mp, 3));
  const coreMat = new THREE.PointsMaterial({ color: 0xf2a93b, size: 0.035, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
  const core = new THREE.Points(cg, coreMat); world.add(core);

  // agents on a ring
  const RAD = 3.1, nodes = [], labels = [];
  ROLES.forEach((name, i) => {
    const a = i / ROLES.length * Math.PI * 2;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), new THREE.MeshBasicMaterial({ color: 0xece8df }));
    m.position.set(Math.cos(a) * RAD, Math.sin(a * 2) * 0.25, Math.sin(a) * RAD); world.add(m); nodes.push(m);
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), m.position.clone()]);
    world.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x5ad1e6, transparent: true, opacity: 0.12 })));
    const d = document.createElement("div"); d.className = "node-label"; d.textContent = name; stage.appendChild(d); labels.push(d);
  });
  const packet = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), new THREE.MeshBasicMaterial({ color: 0x5fd38d }));
  packet.visible = false; world.add(packet);
  const gate = document.createElement("div"); gate.className = "node-gate"; gate.hidden = true; stage.appendChild(gate);

  let mode = "idle", t = 0, pulse = 0, reading = 0, lesson = false;
  const fit = () => { const rc = stage.getBoundingClientRect(); renderer.setSize(rc.width, rc.height, false); cam.aspect = rc.width / rc.height; cam.position.z = rc.width < 520 ? 11 : 8.6; cam.updateProjectionMatrix(); };
  fit(); const ro = new ResizeObserver(fit); ro.observe(stage);

  const setHud = (extra) => hud(hudEl, extra || [["agents", String(ROLES.length)], ["shared memory", "one"], ["before any deploy", "venue must be flat"]]);
  setHud();

  const v = new THREE.Vector3(), tmp = new THREE.Vector3();
  const lp = loop((dt, now) => {
    world.rotation.y += dt * 0.07;
    if (pulse > 0) pulse = Math.max(0, pulse - dt * 0.8);
    coreMat.size = 0.035 + pulse * 0.04; coreMat.opacity = 0.6 + pulse * 0.4;
    core.rotation.y -= dt * 0.15;
    nodes.forEach((n, i) => n.material.color.setHex(0xece8df));
    if (mode === "task") {
      t += dt * 0.42;
      const seg = Math.min(PIPE.length - 1.0001, t), i = Math.floor(seg), f = ease(seg - i);
      const a = nodes[PIPE[i]].position, b = nodes[PIPE[Math.min(i + 1, PIPE.length - 1)]].position;
      // travel via the core: each hand-off reads memory first
      const via = tmp.set(0, 0.2, 0);
      packet.position.copy(f < 0.5 ? a.clone().lerp(via, f * 2) : via.clone().lerp(b, (f - 0.5) * 2));
      packet.visible = true; nodes[PIPE[i]].material.color.setHex(0x5fd38d);
      if (Math.abs(f - 0.5) < 0.04) pulse = Math.max(pulse, 0.5);
      if (t >= PIPE.length - 1.0001) {
        // gate at Deploy: venue must be flat
        gate.hidden = false;
        const waited = t - (PIPE.length - 1);
        gate.innerHTML = waited < 1.6 ? "Deploy gate · venue flat? <b class='neg'>1 position open: wait</b>" : "Deploy gate · venue flat? <b class='pos'>yes: deploy</b>";
        packet.material.color.setHex(waited < 1.6 ? 0xff5d5d : 0x5fd38d);
        if (waited > 3.2) { mode = "idle"; packet.visible = false; }
      }
    }
    if (mode === "lesson") {
      t += dt * 0.6;
      const w = nodes[4].position, rd = nodes[1].position;
      packet.visible = true; packet.material.color.setHex(0xffd28a);
      if (t < 1) { packet.position.copy(w.clone().lerp(new THREE.Vector3(), ease(t))); }
      else if (t < 1.3) { pulse = 1; lesson = true; }
      else if (t < 2.3) { packet.position.copy(new THREE.Vector3().lerp(rd, ease(t - 1.3))); }
      else { packet.visible = false; nodes[1].material.color.setHex(0xffd28a); }
    }
    renderer.render(scene, cam);
    const rc = stage.getBoundingClientRect();
    nodes.forEach((n, i) => {
      v.copy(n.position).applyMatrix4(world.matrixWorld).project(cam);
      labels[i].style.transform = `translate(${(v.x + 1) / 2 * rc.width}px, ${(1 - v.y) / 2 * rc.height - 20}px) translate(-50%, -50%)`;
      labels[i].style.opacity = v.z < 0.97 ? 1 : 0.6;
    });
    if (!gate.hidden) { v.copy(nodes[4].position).applyMatrix4(world.matrixWorld).project(cam); gate.style.transform = `translate(${(v.x + 1) / 2 * rc.width}px, ${(1 - v.y) / 2 * rc.height + 26}px) translate(-50%, 0)`; }
  });

  return {
    start: lp.start, stop: lp.stop,
    act(k) {
      gate.hidden = true;
      if (k === 0) { mode = "task"; t = 0; packet.material.color.setHex(0x5fd38d); }
      if (k === 1) { mode = "lesson"; t = 0; setHud([["lesson", "no deploy if not flat"], ["read by", "all 10 agents"]]); }
      if (k === 2) { mode = "idle"; packet.visible = false; setHud([["tokens in 2026", "7 billion"], ["commits since 3 Apr 2026", "374"], ["automated tests passing", "242"], ["notes in the shared memory", "44"]]); }
    },
    reset() { mode = "idle"; t = 0; packet.visible = false; gate.hidden = true; lesson = false; setHud(); },
    dispose() { lp.stop(); ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); labels.forEach((d) => d.remove()); gate.remove(); },
  };
}
