// Page wiring: hero, exhibits (lazy), step guides, rail.
import { mountHero } from "./hero.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// ── hero ──
const heroStage = $("#eye");
if (heroStage) mountHero(heroStage, $("#eye-tip"), $("#eye-facts")).catch((e) => console.warn("hero", e));

// ── exhibits ──
for (const sec of $$(".ex")) {
  const stage = $(".ex-canvas", sec), hudEl = $(".ex-hud", sec);
  const steps = JSON.parse($("script.steps", sec).textContent);
  const gStep = $(".g-step", sec), gText = $(".g-text", sec), gBtn = $(".g-btn", sec), gReset = $(".g-reset", sec);
  let mod = null, loading = null, k = 0;

  const render = () => {
    if (k < steps.length) {
      gStep.innerHTML = `Step <b>${k + 1}</b> of ${steps.length}`;
      gText.textContent = steps[k].t;
      gBtn.innerHTML = `${steps[k].b} <span>→</span>`;
      gBtn.classList.remove("done");
    } else {
      gStep.innerHTML = `Done`;
      gText.textContent = sec.dataset.end || "";
      gBtn.innerHTML = `Replay <span>↺</span>`;
      gBtn.classList.add("done");
    }
  };
  const ensure = () => loading || (loading = import(`./ex/${sec.dataset.mod}.js`).then((m) => {
    mod = m.mount(stage, hudEl);
    return mod;
  }).catch((e) => { console.warn(sec.dataset.mod, e); stage.classList.add("failed"); }));

  gBtn.addEventListener("click", async () => {
    await ensure(); if (!mod) return;
    if (k >= steps.length) { mod.reset(); k = 0; render(); return; }
    mod.act(k); k++; render();
  });
  gReset?.addEventListener("click", async () => { await ensure(); if (mod) { mod.reset(); k = 0; render(); } });
  render();

  new IntersectionObserver(async ([en]) => {
    if (en.isIntersecting) { await ensure(); mod?.start(); } else mod?.stop();
  }, { rootMargin: "200px 0px" }).observe(stage);
}

// ── rail: highlight the exhibit in view ──
const rail = $$(".rail a");
if (rail.length) {
  const io = new IntersectionObserver((ens) => {
    for (const en of ens) if (en.isIntersecting) {
      rail.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === `#${en.target.id}`));
    }
  }, { rootMargin: "-45% 0px -50% 0px" });
  $$(".ex, #top").forEach((s) => io.observe(s));
}

// ── nav shadow once scrolled ──
const nav = $("nav");
addEventListener("scroll", () => nav.classList.toggle("scrolled", scrollY > 30), { passive: true });

// ?auto=<exhibit>:<clicks> plays an exhibit's steps on load (used for previews and checks).
const auto = new URLSearchParams(location.search).get("auto");
if (auto) {
  const [id, n] = auto.split(":"), sec = document.getElementById(`ex-${id}`);
  if (sec) {
    if (new URLSearchParams(location.search).has("solo")) {
      for (const el of document.body.children) if (el.tagName !== "MAIN" && el.tagName !== "SCRIPT") el.style.display = "none";
      for (const el of sec.parentElement.children) if (el !== sec) el.style.display = "none";
      sec.style.margin = "0";
    } else sec.scrollIntoView({ behavior: "instant", block: "start" });
    const btn = sec.querySelector(".g-btn");
    let i = 0; const step = () => { if (i++ < +n) { btn.click(); setTimeout(step, 2600); } };
    setTimeout(step, 900);
  }
}
