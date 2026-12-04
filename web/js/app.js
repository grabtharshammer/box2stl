import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { writeStl } from "./core/stl.js";
import { write3mf } from "./core/threemf.js";
import { placed, origin } from "./core/layout.js";
import { DEFAULTS } from "./core/box.js";
import { readUrl, writeUrl, shareUrl, copyText } from "./urlstate.js";

const $ = (id) => document.getElementById(id);
const STORE = "box2stl-settings-v1";

// ------------------------------------------------------------------ settings
const SLIDERS = {
  "size-controls": [
    { key: "width", label: "Width", unit: "mm", min: 10, max: 300, step: 1, help: "Left to right" },
    { key: "depth", label: "Depth", unit: "mm", min: 10, max: 300, step: 1, help: "Front to back. A sliding lid comes out through the front" },
    { key: "height", label: "Height", unit: "mm", min: 5, max: 300, step: 1 },
  ],
  "wall-controls": [
    { key: "wall", label: "Wall thickness", unit: "mm", min: 0.8, max: 6, step: 0.1, help: "With a 0.4 mm nozzle, multiples of about 0.4 print best: 1.2, 1.6, 2" },
    { key: "floor", label: "Floor thickness", unit: "mm", min: 0.6, max: 6, step: 0.1 },
    { key: "radius", label: "Corner radius", unit: "mm", min: 0, max: 30, step: 0.5, help: "Rounds the upright corners, outside. Inside they're rounded by this less the wall" },
  ],
  "lidtop-controls": [
    { key: "lidTop", label: "Lid thickness", unit: "mm", min: 1, max: 6, step: 0.1 },
  ],
  "lift-controls": [
    { key: "lipDepth", label: "Lip depth", unit: "mm", min: 1, max: 20, step: 0.5, help: "How far the lip under the lid reaches into the box. Deeper holds the lid more firmly" },
    { key: "lipWall", label: "Lip wall", unit: "mm", min: 0.8, max: 4, step: 0.1 },
  ],
  "slide-controls": [
    { key: "slideThick", label: "Lid thickness", unit: "mm", min: 1, max: 5, step: 0.1, help: "The panel that runs in the grooves. Above it the lid fills the opening, flush with the top" },
    { key: "groove", label: "Groove depth", unit: "mm", min: 0.4, max: 3, step: 0.1, help: "How far the grooves go into the walls; at least 0.6 mm of wall is always left beside them" },
    { key: "rail", label: "Rail above the lid", unit: "mm", min: 0.8, max: 4, step: 0.1, help: "The strip of wall over the groove that holds the lid down" },
  ],
  "hinge-sliders": [
    { key: "knuckle", label: "Knuckle diameter", unit: "mm", min: 4, max: 14, step: 0.5, help: "The round parts the pin runs through. They're made bigger if the pin or lid needs it" },
    { key: "pinClear", label: "Pin hole clearance", unit: "mm", min: 0, max: 0.8, step: 0.05, help: "The hole is the filament's diameter plus this. Too tight to push the pin in? Add 0.05 at a time" },
    { key: "hingeGap", label: "Hinge gap", unit: "mm", min: 0.2, max: 1, step: 0.05, help: "Between neighbouring knuckles, and between the lid's back edge and the knuckles" },
  ],
  "ridge-controls": [
    { key: "ridgeH", label: "Ridge depth", unit: "mm", min: 1, max: 6, step: 0.5, help: "How far it reaches down inside the walls. The sides stop short of the back, so the lid can swing open" },
    { key: "ridgeT", label: "Ridge thickness", unit: "mm", min: 0.8, max: 3, step: 0.1, help: "Thinner flexes more, for an easier catch" },
  ],
  "latch-controls": [
    { key: "latchGrip", label: "Catch grip", unit: "mm", min: 0.1, max: 0.6, step: 0.05, help: "How far the catch's bump reaches into its groove in the front wall. More is firmer; 0.2–0.4 suits PLA" },
  ],
  "fit-controls": [
    { key: "clearance", label: "Fit clearance", unit: "mm", min: 0, max: 0.8, step: 0.05, help: "Gap between lid and box on each side. Bigger is looser; 0.15–0.3 suits most printers" },
  ],
  "grid-controls": [
    { key: "cols", label: "Across", unit: "", min: 1, max: 10, step: 1, help: "Compartments from left to right" },
    { key: "rows", label: "Front to back", unit: "", min: 1, max: 10, step: 1 },
  ],
  "divider-controls": [
    { key: "divider", label: "Divider thickness", unit: "mm", min: 0.8, max: 4, step: 0.1 },
    { key: "dividerHeight", label: "Divider height", unit: "%", min: 10, max: 100, step: 5, help: "Of the most there's room for under the lid" },
  ],
  "scoop-controls": [
    { key: "scoopRadius", label: "Scoop radius", unit: "mm", min: 2, max: 40, step: 1, help: "How far up the end walls the floor curves. It's kept below the dividers and within half a compartment" },
  ],
};
const UI_DEFAULTS = { ...DEFAULTS, view: "closed" };
const ENGINE_KEYS = Object.keys(DEFAULTS);

// what may come in through the URL; choices are read from the buttons, so they can't drift apart
const choices = (id, parse = (v) => v) => [...$(id).querySelectorAll("button")].map((b) => parse(b.dataset.v));
const URL_SCHEMA = {
  ...Object.fromEntries(Object.values(SLIDERS).flat().map((d) => [d.key, { type: "number", min: d.min, max: d.max * 4 }])),
  measure: { type: "enum", values: choices("measure") }, lid: { type: "enum", values: choices("lid") },
  segLen: { type: "enum", values: choices("detail", parseFloat) }, view: { type: "enum", values: choices("view") },
  scoop: { type: "bool" }, ridge: { type: "bool" }, latch: { type: "bool" }, pin: { type: "enum", values: choices("pin", parseFloat) }, scoopAxis: { type: "enum", values: choices("scoop-axis") },
};

// a link's settings win over the ones saved in this browser; keys the link leaves out are defaults
let settings = { ...UI_DEFAULTS };
const fromUrl = readUrl(URL_SCHEMA);
if (fromUrl) Object.assign(settings, fromUrl);
else try { Object.assign(settings, JSON.parse(localStorage.getItem(STORE)) ?? {}); } catch {}
const save = () => {
  try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch {}
  writeUrl(URL_SCHEMA, settings, UI_DEFAULTS);
};
const engineOpts = () => Object.fromEntries(ENGINE_KEYS.map((k) => [k, settings[k]]));

// Touch screens: a native range input takes any touch that lands on it, so scrolling the page
// past a slider nudges it, and a tap on the track jumps the value. There, the input ignores
// pointers (CSS, .touch) and its wrapper (touch-action: pan-y, so vertical swipes scroll) moves
// it only when a drag starts on the knob and goes sideways, by how far the finger moves.
const TOUCH = matchMedia("(pointer: coarse)").matches;
document.documentElement.classList.toggle("touch", TOUCH);
const KNOB_REACH = 28;   // px either side of the knob's centre that count as grabbing it
function touchSlider(range) {
  if (!TOUCH) return;
  const wrap = range.parentElement;
  let drag = null;   // { id, x, y, v, active }
  const knobX = () => {
    const r = range.getBoundingClientRect(), knob = Math.min(r.height, 28);
    return r.left + knob / 2 + ((range.value - range.min) / (range.max - range.min)) * (r.width - knob);
  };
  wrap.addEventListener("pointerdown", (e) => {
    if (Math.abs(e.clientX - knobX()) > KNOB_REACH) return;   // taps on the track do nothing
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, v: +range.value, active: false };
  });
  wrap.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.active) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }   // a scroll
      if (Math.abs(dx) < 6) return;
      drag.active = true;
      wrap.setPointerCapture(e.pointerId);
    }
    const r = range.getBoundingClientRect(), min = +range.min, max = +range.max, step = +range.step;
    let v = drag.v + (dx / Math.max(1, r.width - Math.min(r.height, 28))) * (max - min);
    v = Math.min(max, Math.max(min, Math.round((v - min) / step) * step + min));
    v = +v.toFixed(6);
    if (v !== +range.value) { range.value = v; range.dispatchEvent(new Event("input")); }
  });
  for (const t of ["pointerup", "pointercancel"]) wrap.addEventListener(t, () => { drag = null; });
}

const inputs = {};
for (const [container, defs] of Object.entries(SLIDERS)) {
  for (const d of defs) {
    const el = document.createElement("div");
    el.className = "field";
    el.id = `f-${d.key}`;
    el.innerHTML = `
      <label class="label" for="r-${d.key}">${d.label}</label>
      <div class="slide"><span class="range"><input type="range" id="r-${d.key}" min="${d.min}" max="${d.max}" step="${d.step}"></span>
        <span class="val"><input type="number" min="${d.min}" max="${d.max}" step="${d.step}" aria-label="${d.label}">${d.unit}</span></div>
      ${d.help ? `<span class="help">${d.help}</span>` : ""}`;
    const [range, num] = el.querySelectorAll("input");
    const set = (v, from) => {
      v = parseFloat(v);
      if (!Number.isFinite(v)) return;
      if (d.step === 1) v = Math.round(v);
      if (from !== num || +num.value !== v) num.value = v;   // also show a clamped typed value
      if (from !== range) range.value = v;
      settings[d.key] = v;
      changed();
    };
    range.addEventListener("input", () => set(range.value, range));
    num.addEventListener("change", () => set(Math.min(d.max * 4, Math.max(d.min, num.value)), num));
    inputs[d.key] = (v) => { num.value = v; range.value = v; };
    touchSlider(range);
    $(container).append(el);
  }
}

function bindSeg(id, key, parse = (v) => v) {
  const btns = [...$(id).querySelectorAll("button")];
  const sync = () => btns.forEach((b) => b.setAttribute("aria-checked", parse(b.dataset.v) === settings[key]));
  btns.forEach((b) => {
    b.setAttribute("role", "radio");
    b.addEventListener("click", () => { settings[key] = parse(b.dataset.v); sync(); changed(); });
  });
  return sync;
}
function bindCheck(id, key) {
  $(id).addEventListener("change", () => { settings[key] = $(id).checked; changed(); });
  return () => { $(id).checked = settings[key]; };
}
const syncs = [bindSeg("measure", "measure"), bindSeg("lid", "lid"), bindSeg("detail", "segLen", parseFloat), bindSeg("view", "view"),
               bindCheck("scoop", "scoop"), bindSeg("pin", "pin", parseFloat), bindCheck("ridge", "ridge"), bindCheck("latch", "latch"), bindSeg("scoop-axis", "scoopAxis")];

function syncControls() {
  for (const [k, set] of Object.entries(inputs)) set(settings[k]);
  syncs.forEach((s) => s());
}
// collapsible panels: which are open is remembered in this browser (not in the link)
const PANELS = "box2stl-panels-v1";
{
  let open = {};
  try { open = JSON.parse(localStorage.getItem(PANELS)) ?? {}; } catch {}
  for (const d of document.querySelectorAll("details.fold")) {
    if (d.id in open) d.open = open[d.id];
    d.addEventListener("toggle", () => {
      open[d.id] = d.open;
      try { localStorage.setItem(PANELS, JSON.stringify(open)); } catch {}
    });
  }
}
$("copy-link").addEventListener("click", async () => {
  const btn = $("copy-link"), label = btn.querySelector("span"), url = shareUrl();
  if (!(await copyText(url))) { prompt("Copy this link:", url); return; }
  label.textContent = "Link copied";
  btn.classList.add("done");
  clearTimeout(btn.timer);
  btn.timer = setTimeout(() => { label.textContent = "Copy link"; btn.classList.remove("done"); }, 1800);
});
$("reset").addEventListener("click", () => {
  settings = { ...UI_DEFAULTS };
  syncControls();
  changed();
});

// ------------------------------------------------------------------ state
const LID_NOTES = {
  none: "",
  lift: "A plate with a lip underneath that fits just inside the walls. It prints upside down, lip up.",
  slide: "A panel that slides in grooves in the walls and out through the front, flush with the top when closed. It prints flat, as it sits.",
  hinge: "Hinged along the back: knuckles on the box and lid take a short length of filament as the pin. A ridge under the lid keeps it in place and a catch at the front clicks it shut. The lid prints upside down, the box upright, no supports.",
};
function changed() {
  save();
  const lid = settings.lid;
  $("measure-help").textContent = settings.measure === "outside"
    ? (lid === "none" ? "Measured on the outside" : "Measured on the outside of the closed box, lid included")
    : (lid === "none" ? "Wall to wall, and floor to the top" : "Wall to wall, and floor to the underside of the lid");
  $("lidtop-controls").hidden = lid !== "lift" && lid !== "hinge";
  $("lift-controls").hidden = lid !== "lift";
  $("hinge-controls").hidden = lid !== "hinge";
  $("ridge-body").hidden = !settings.ridge;
  $("latch-controls").hidden = !settings.latch;
  $("slide-controls").hidden = lid !== "slide";
  $("fit-controls").hidden = lid === "none" || (lid === "hinge" && !settings.ridge);   // a hinged lid's ridge uses it
  $("lid-note").textContent = LID_NOTES[lid];
  $("lid-note").hidden = lid === "none";
  $("divider-controls").hidden = settings.cols * settings.rows <= 1;
  $("scoop-body").hidden = !settings.scoop;
  // as the engine decides it: the longer side (the same inside or out), unless swapped to the shorter
  const [across, ends] = (settings.width >= settings.depth) === (settings.scoopAxis !== "short")
    ? ["left to right", "left and right"] : ["front to back", "front and back"];
  $("scoop-note").textContent = `${across[0].toUpperCase() + across.slice(1)} here: each compartment's floor curves up into its ${ends} walls, so small parts slide up and out. The other sides stay upright.`;
  if (model) applyView();
  scheduleBuild();
}

function showError(msg) {
  $("error").hidden = !msg;
  $("error").textContent = msg ?? "";
  viewerStatus();
}

// on phones the panel's status line is often scrolled away, so the viewer repeats it
function viewerStatus() {
  const el = $("viewer-status"), err = $("error").hidden ? "" : $("error").textContent, text = err || $("status").textContent;
  el.hidden = !text || text === "Model is up to date.";
  el.textContent = text;
  el.classList.toggle("bad", Boolean(err));
}

// ------------------------------------------------------------------ building (automatic)
const STAGES = { engine: ["Loading geometry engine…", 0.05], build: ["Making the box…", 0.6] };
let worker = null, busy = false, pending = false, reqId = 0, buildTimer = null;
let model = null, builtFor = null;

const buildKey = () => JSON.stringify(engineOpts());

function scheduleBuild() {
  clearTimeout(buildTimer);
  if (builtFor === buildKey()) return setStatus();
  setStatus("Waiting…");
  buildTimer = setTimeout(startBuild, model ? 120 : 0);
}

async function startBuild() {
  if (busy) { pending = true; return; }
  const k = buildKey(), opts = engineOpts();
  if (builtFor === k) return setStatus();
  busy = true;
  try {
    worker ??= new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    const id = ++reqId;
    const result = await new Promise((resolve) => {
      worker.onmessage = ({ data }) => {
        if (data.id !== id) return;
        if (data.type === "progress") return setProgress(data.stage);
        resolve(data);
      };
      worker.onerror = (e) => { worker = null; resolve({ type: "error", message: `Something went wrong: ${e.message || "the worker failed to start"}` }); };
      worker.postMessage({ id, opts });
    });
    builtFor = k;
    if (result.type === "error") { showError(result.message); clearModel(); }
    else { showError(null); model = result.model; showModel(model); }
  } catch (err) {
    showError(err.message || String(err));
  }
  busy = false;
  $("progress").hidden = true;
  setStatus();
  if (pending) { pending = false; startBuild(); }
}

function setProgress(stage) {
  const [label, frac] = STAGES[stage] ?? ["Working…", 0.5];
  // quick rebuilds don't flash a bar; the first one (loading the engine) does
  if (!model) $("progress").hidden = false;
  $("progress-bar").style.width = `${frac * 100}%`;
  setStatus(label);
}
function setStatus(text) {
  if (text === undefined) text = model && builtFor === buildKey() ? "Model is up to date." : "";
  $("status").textContent = text;
  viewerStatus();
}

// ------------------------------------------------------------------ 3D viewer
const canvas = $("canvas");
// without WebGL the app still builds and downloads models; only the preview is missing
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
} catch (err) {
  console.warn("3D preview unavailable:", err.message);
  $("no-gl").hidden = false;
}
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
camera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b6050, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(-1, 1.2, 1.4);
scene.add(sun);
// a 250 mm print bed with a 1 cm grid under the model, to judge its size by; just below z = 0 so
// the model's bottom doesn't flicker against it
const ground = new THREE.Mesh(new THREE.PlaneGeometry(250, 250), new THREE.MeshBasicMaterial({ color: 0x3a3a3a }));
ground.position.z = -0.2;
const grid = new THREE.GridHelper(240, 24, 0x5c5c5c, 0x5c5c5c);   // lines on the centre, 5 mm border
grid.rotation.x = Math.PI / 2;
grid.position.z = -0.1;
scene.add(ground, grid);
const meshes = {};   // part name -> mesh
let framedFor = null;

const dark = matchMedia("(prefers-color-scheme: dark)");
const cssVar = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const COLOURS = { box: "--model", lid: "--lid-3d" };
function applyTheme() {
  scene.background = new THREE.Color(cssVar("--viewer"));
  for (const [name, m] of Object.entries(meshes)) m.material.color.set(cssVar(COLOURS[name]));
  requestRender();
}
dark.addEventListener("change", applyTheme);

new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = canvas.parentElement;
  if (!w || !h) return;
  renderer?.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  requestRender();
}).observe(canvas.parentElement);
// render on demand only: redrawing every frame drains batteries (and stalls software GL)
let renderQueued = false;
function requestRender() {
  if (renderQueued || !renderer) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (controls.update()) requestRender();   // still easing (damping)
    renderer.render(scene, camera);
  });
}
controls.addEventListener("change", requestRender);

function fitCamera() {
  const parts = Object.values(meshes);
  if (!parts.length) return;
  const bb = new THREE.Box3();
  parts.forEach((m) => bb.expandByObject(m));
  const c = bb.getCenter(new THREE.Vector3()), r = bb.getSize(new THREE.Vector3()).length() / 2;
  const vfov = (camera.fov * Math.PI) / 360, hfov = Math.atan(Math.tan(vfov) * camera.aspect);
  const d = (r / Math.sin(Math.min(vfov, hfov))) * 0.95;
  controls.target.copy(c);
  camera.position.set(c.x + d * 0.35, c.y - d * 0.7, c.z + d * 0.62);
  camera.near = d / 50; camera.far = d * 10;
  camera.updateProjectionMatrix();
  controls.update();
  requestRender();
}
$("reset-view").addEventListener("click", fitCamera);

// where each part is shown: laid out on the bed as it prints, or put together. A lift-off lid
// hovers over the box so the inside shows; a sliding lid is part way out
function applyView() {
  const closed = settings.view === "closed";
  for (const p of model.parts) {
    const m = meshes[p.name];
    m.rotation.set(0, 0, 0);
    m.matrixAutoUpdate = true;
    if (!closed) { const at = origin(p); m.position.set(at.x, at.y, 0); m.rotation.z = at.rot ? Math.PI / 2 : 0; continue; }
    if (!p.closed) { m.position.set(0, 0, 0); continue; }
    const c = p.closed;
    if (c.hinge) {
      // swung open about the pin: turned over and onto the box, then 100° about the hinge's axis
      const { y, z } = c.hinge, M = new THREE.Matrix4(), step = new THREE.Matrix4();
      M.makeRotationX(Math.PI).premultiply(step.makeTranslation(0, 0, c.z));
      M.premultiply(step.makeTranslation(0, -y, -z)).premultiply(step.makeRotationX((-100 * Math.PI) / 180)).premultiply(step.makeTranslation(0, y, z));
      m.matrixAutoUpdate = false;
      m.matrix.copy(M);
      m.matrixWorldNeedsUpdate = true;
      continue;
    }
    m.rotation.x = c.flip ? Math.PI : 0;
    m.position.set(c.x, c.y + (c.slide ? c.slide * p.size[1] * 0.45 : 0), c.z + (c.flip ? Math.max(8, model.stats.outside[2] * 0.45) : 0));
  }
  const o = model.stats.outside, frame = `${settings.view} ${model.stats.lid} ${o.map((v) => Math.round(v / 5)).join()}`;
  if (framedFor !== frame) { framedFor = frame; fitCamera(); }
  $("legend").textContent = closed ? "Put together · drag to rotate, scroll to zoom" : "As it prints · drag to rotate, scroll to zoom";
  requestRender();
}

const fmtMB = (bytes) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB`
  : `${bytes / 1e6 < 10 ? (bytes / 1e6).toFixed(1) : Math.round(bytes / 1e6)} MB`);
const num = (v) => String(+v.toFixed(1));
const dims = (a) => `${a.map(num).join(" × ")} mm`;

function showModel(m) {
  for (const name of Object.keys(meshes)) dropMesh(name);
  for (const p of m.parts) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p.positions, 3));
    g.setIndex(new THREE.BufferAttribute(p.indices, 1));
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: cssVar(COLOURS[p.name]), flatShading: true, roughness: 0.8 }));
    meshes[p.name] = mesh;
    scene.add(mesh);
  }
  $("viewer").classList.add("has-model");
  applyView();

  const s = m.stats, c = s.compartments;
  const stats = [["Outside", dims(s.outside)], ["Inside", dims(s.inside)]];
  if (c) stats.push(["Compartments", `${c.cols} × ${c.rows}, each ${num(c.width)} × ${num(c.depth)} mm`]);
  if (s.hinge) stats.push(["Hinge pin", `${s.hinge.pin} mm filament, cut to ${num(s.hinge.pinLength)} mm`]);
  if (s.hinge?.latch) stats.push(["Catch", `${num(s.hinge.latch.length)} mm at the front, ${s.hinge.latch.grip} mm grip`]);
  if (s.scoop) stats.push(["Scooped floors", `${num(s.scoop.radius)} mm, ${s.scoop.along === "width" ? "left to right" : "front to back"}`]);
  stats.push(["Holds", `${s.capacity < 1000 ? Math.round(s.capacity) + " ml" : (s.capacity / 1000).toFixed(2) + " l"}`],
             ["Plastic", `${s.volume.toFixed(1)} cm³ (~${Math.round(s.volume * 1.24)} g PLA)`], ["Triangles", s.triangles.toLocaleString()]);
  $("stats").innerHTML = stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  $("download-size").textContent = `(${fmtMB(84 + 50 * s.triangles)})`;
  $("download-3mf").title = m.parts.length > 1 ? "The box and the lid as separate objects on one plate" : "The box as a 3MF";
  $("part-links").hidden = m.parts.length < 2;
  $("notes").innerHTML = s.notes.map((n) => `<li>${n}</li>`).join("");
  $("notes").hidden = !s.notes.length;
  $("result").hidden = false;
}

function dropMesh(name) {
  const m = meshes[name];
  scene.remove(m); m.geometry.dispose(); m.material.dispose();
  delete meshes[name];
}
function clearModel() {
  for (const name of Object.keys(meshes)) dropMesh(name);
  model = null;
  framedFor = null;
  $("viewer").classList.remove("has-model");
  $("empty").querySelector("p").textContent = "Change the settings to make a box that fits.";
  $("result").hidden = true;
  requestRender();
}

// ------------------------------------------------------------------ downloads
function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
// the parts in one mesh, moved to where they're laid out on the bed (a part on its own stays centred)
function merged(parts) {
  const n = parts.reduce((s, p) => s + p.positions.length, 0), positions = new Float32Array(n);
  const indices = new Uint32Array(parts.reduce((s, p) => s + p.indices.length, 0));
  let v = 0, t = 0;
  for (const p of parts) {
    positions.set(parts.length > 1 ? placed(p) : p.positions, v);
    for (let i = 0; i < p.indices.length; i++) indices[t + i] = p.indices[i] + v / 3;
    v += p.positions.length; t += p.indices.length;
  }
  return { positions, indices };
}
const fileName = (which, ext) => `box_${model.stats.outside.map((x) => num(x)).join("x")}${which ? `_${which}`
  : settings.lid === "none" ? "" : `_with_${{ lift: "lift-off", slide: "sliding", hinge: "hinged" }[settings.lid]}_lid`}.${ext}`;
function download(which) {
  if (!model) return;
  const parts = which ? model.parts.filter((p) => p.name === which) : model.parts, name = fileName(which, "stl");
  const { positions, indices } = merged(parts);
  saveBlob(new Blob([writeStl(positions, indices, name)], { type: "model/stl" }), name);
}
// 3MF: every part its own object, laid out on one plate
$("download-3mf").addEventListener("click", () => {
  if (!model) return;
  const name = fileName(null, "3mf");
  saveBlob(new Blob([write3mf(model.parts, { title: name.replace(/\.3mf$/, "") })], { type: "model/3mf" }), name);
});
$("download").addEventListener("click", () => download(null));
$("download-box").addEventListener("click", () => download("box"));
$("download-lid").addEventListener("click", () => download("lid"));

syncControls();
applyTheme();
changed();
