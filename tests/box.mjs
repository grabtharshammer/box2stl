// Engine checks: every option combination gives closed, valid solids of the requested size, and
// the lid fits the box.   cd tests && npm install && node box.mjs
import Module from "manifold-3d";
import { buildBox } from "../web/js/core/box.js";

const manifold = await Module();
manifold.setup();

let failed = false;
const check = (ok, msg) => { console.log(ok ? "ok  " : "FAIL", msg); if (!ok) failed = true; };
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;

// closed: every edge used exactly twice, once each way (vertices merged by position, as a slicer does)
function openEdges(p) {
  const P = p.positions, I = p.indices, id = new Map(), vid = new Uint32Array(P.length / 3), edges = new Map();
  for (let v = 0; v < vid.length; v++) {
    const k = `${P[3 * v]},${P[3 * v + 1]},${P[3 * v + 2]}`;
    vid[v] = id.get(k) ?? id.set(k, id.size).get(k);
  }
  for (let t = 0; t < I.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const k = `${vid[I[t + e]]},${vid[I[t + (e + 1) % 3]]}`;
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  let open = 0;
  for (const [k, n] of edges) { const [a, b] = k.split(","); if (n !== 1 || edges.get(`${b},${a}`) !== 1) open++; }
  return open;
}
const zMin = (p) => { let z = Infinity; for (let i = 2; i < p.positions.length; i += 3) z = Math.min(z, p.positions[i]); return z; };

function build(opts, label) {
  const t0 = performance.now(), m = buildBox({ ...opts, check: true }, { manifold }), s = m.stats, ms = performance.now() - t0;
  console.log(`     ${label}: ${s.outside.map((v) => v.toFixed(2)).join(" x ")} outside, ${s.inside.map((v) => v.toFixed(2)).join(" x ")} inside, ` +
              `${s.capacity.toFixed(0)} ml, ${s.volume.toFixed(2)} cm³, ${s.triangles} tris, ${ms.toFixed(0)} ms${s.notes.length ? " · " + s.notes.join(" ") : ""}`);
  for (const p of m.parts) {
    check(openEdges(p) === 0, `${label}: ${p.name} is closed`);
    check(near(zMin(p), 0, 1e-4), `${label}: ${p.name} sits on z = 0`);
  }
  // a hinge's pin hole goes through each knuckle: one hole per knuckle, and none anywhere else
  const h = m.stats.hinge, want = h ? [(h.knuckles + 1) / 2, (h.knuckles - 1) / 2] : [0, 0];
  check(m.stats.genus.box === want[0], `${label}: box is one piece, holes only through hinge knuckles (genus ${m.stats.genus.box})`);
  if (m.stats.genus.lid !== null) check(m.stats.genus.lid === want[1], `${label}: lid is one piece, holes only through hinge knuckles (genus ${m.stats.genus.lid})`);
  const fit = m.stats.fit;
  if (fit) {
    check(fit.closed < 1e-3, `${label}: the closed lid doesn't run into the box (${fit.closed.toFixed(4)} mm³)`);
    if (fit.swing !== undefined) {
      if (m.stats.hinge?.latch) {
        // only the catch's bump may touch, riding over the groove's edge in the front wall
        check(fit.swingClear < 1e-3, `${label}: the lid swings open to 110° touching nothing but the catch (${fit.swingClear.toFixed(4)} mm³ elsewhere)`);
        check(fit.swing > 0.05 && fit.swing < 30, `${label}: the catch grips on the way out (${fit.swing.toFixed(2)} mm³ of overlap swept)`);
      } else check(fit.swing < 1e-3, `${label}: the lid swings open to 110° freely (${fit.swing.toFixed(4)} mm³)`);
    }
    if (fit.sliding !== undefined) check(fit.sliding < 1e-3, `${label}: the lid slides out freely (${fit.sliding.toFixed(4)} mm³)`);
  }
  return m;
}

const def = build({}, "defaults (lift-off lid)");
check(def.parts.length === 2, "defaults: box and lid");
check(near(def.stats.outside[0], 80) && near(def.stats.outside[1], 60) && near(def.stats.outside[2], 40), "defaults: 80 x 60 x 40 outside");
check(near(def.parts[0].size[2], 38), "defaults: box body is 40 less the 2 mm lid");
check(near(def.parts[1].size[2], 2 + 5), "defaults: lid prints 2 mm plate + 5 mm lip tall");
check(near(def.stats.inside[2], 40 - 2 - 1.6), "defaults: inside height is floor to lid");
check(near(def.stats.capacity, (76 * 56 - (4 - Math.PI) * 4) * 36.4 / 1000, 0.5), `defaults: capacity ${def.stats.capacity.toFixed(1)} ml`);

const none = build({ lid: "none" }, "no lid");
check(none.parts.length === 1 && near(none.parts[0].size[2], 40), "no lid: one part, 40 mm tall");

const inside = build({ measure: "inside", width: 50, depth: 30, height: 20, lid: "none" }, "inside sizes");
check(near(inside.stats.outside[0], 54) && near(inside.stats.outside[1], 34) && near(inside.stats.outside[2], 21.6), "inside: outside is inside + walls and floor");
const insideLid = build({ measure: "inside", width: 50, depth: 30, height: 20 }, "inside sizes, lift-off lid");
check(near(insideLid.stats.inside[2], 20) && near(insideLid.stats.outside[2], 23.6), "inside + lid: 20 mm inside, lid on top");

const sl = build({ lid: "slide" }, "sliding lid");
check(near(sl.stats.outside[2], 40) && near(sl.parts[0].size[2], 40), "slide: box is the full 40 mm, the lid sits inside it");
check(near(sl.parts[1].size[2], 40 - sl.stats.inside[2] - 1.6), "slide: lid is flush with the top when closed");
check(near(sl.parts[1].size[0], 76 + 2 - 0.4), "slide: lid is the groove's width less the clearance");
check(near(sl.parts[1].size[1], 60 / 2 + 28 + 1 - 0.2), "slide: lid runs from the front face to the back of the groove");
const thin = build({ lid: "slide", wall: 1.2, groove: 1 }, "sliding lid, thin walls");
check(thin.stats.notes.some((n) => /groove is 0.6 mm/.test(n)), "slide, thin walls: groove limited, with a note");
build({ lid: "slide", radius: 0 }, "sliding lid, square corners");
build({ lid: "slide", radius: 10, clearance: 0 }, "sliding lid, big corners, no clearance");
// closed, the sliding lid's front corners follow the box's rounded corners: no point outside its outline
for (const [opts, label] of [[{ lid: "slide" }, "4 mm corners"], [{ lid: "slide", radius: 12, wall: 3, groove: 1.5 }, "12 mm corners"]]) {
  const m = buildBox(opts, { manifold }), [W, D] = m.stats.outside, r = opts.radius ?? 4, lid = m.parts[1], P = lid.positions;
  let out = 0, front = 0;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i] + lid.closed.x, y = P[i + 1] + lid.closed.y;
    const dx = Math.max(Math.abs(x) - (W / 2 - r), 0), dy = Math.max(Math.abs(y) - (D / 2 - r), 0);
    out = Math.max(out, Math.hypot(dx, dy) - r);
    if (dx > 0.5 && y < 0 && Math.abs(Math.hypot(dx, dy) - r) < 1e-3) front++;   // points on the box's corner curve
  }
  check(out < 1e-3, `sliding lid, ${label}: nothing sticks out past the box's outline (${out.toFixed(4)} mm)`);
  check(front > 4, `sliding lid, ${label}: the front corners follow the box's curve (${front} points on it)`);
}

const comp = build({ cols: 3, rows: 2 }, "3 x 2 compartments");
check(comp.stats.compartments?.cols === 3 && near(comp.stats.compartments.width, (76 - 2 * 1.2) / 3), "compartments: widths split evenly");
check(near(comp.stats.compartments.height, 36.4 - 5 - 0.2), "compartments: dividers stop under the lid's lip");
check(comp.stats.capacity < def.stats.capacity, "compartments: dividers take up room");
const compNone = build({ cols: 4, rows: 1, lid: "none" }, "4 compartments, no lid, full height");
check(near(compNone.stats.compartments.height, 40 - 1.6), "compartments, no lid: dividers reach the top");
build({ cols: 2, rows: 3, dividerHeight: 50, lid: "slide" }, "half-height dividers, sliding lid");
build({ cols: 2, rows: 2, radius: 0, lid: "none", segLen: 0.25 }, "square, fine curves");

// hinged lid: knuckles behind the back wall, a filament pin through them
const hg = build({ lid: "hinge" }, "hinged lid, ridge and catch");
check(hg.stats.hinge.ridge && hg.stats.hinge.latch, "hinge: ridge and catch by default");
check(hg.stats.hinge.ridge.sides > 56 * 0.6, `hinge: the side ridges run ${hg.stats.hinge.ridge.sides.toFixed(1)} of the 56 mm inside depth`);
build({ lid: "hinge", latch: false }, "hinged lid, ridge, no catch");
build({ lid: "hinge", ridge: false }, "hinged lid, no ridge");
build({ lid: "hinge", ridgeH: 4, ridgeT: 2, latchGrip: 0.5, clearance: 0.3 }, "hinged lid, deep ridge, strong catch");
const shallow = build({ lid: "hinge", ridgeH: 1 }, "hinged lid, shallow ridge");
check(!shallow.stats.hinge.latch && shallow.stats.notes.some((n) => /No catch: the ridge needs/.test(n)), "hinge: no catch on a too-shallow ridge, with a note");
const comp2 = build({ lid: "hinge", cols: 2 }, "hinged lid, 2 compartments (a divider meets the catch's wall)");
check(near(comp2.stats.compartments.height, 40 - 2 - 1.6 - 2 - 0.2), "hinge: dividers stop under the ridge");
check(hg.stats.hinge.knuckles % 2 === 1 && hg.stats.hinge.knuckles >= 3, `hinge: an odd number of knuckles (${hg.stats.hinge.knuckles}), the box's at both ends`);
check(near(hg.stats.hinge.pinLength, 80 - 2 * 4 - 2) && near(hg.stats.hinge.hole, 2.05), `hinge: pin ${hg.stats.hinge.pinLength} mm long in a ${hg.stats.hinge.hole} mm hole`);
check(near(hg.parts[0].size[2], 40) && near(hg.parts[0].size[1], 60 + 0.4 + 7, 0.05), "hinge: box knuckles reach the top and stick out behind by gap + diameter");
check(near(hg.parts[1].size[2], 7), "hinge: the lid prints as tall as its knuckles");
build({ lid: "hinge", radius: 0, cols: 2, rows: 2, scoop: true }, "hinged lid, square, compartments, scooped");
build({ lid: "hinge", pin: 2.85, knuckle: 9, lidTop: 3, width: 150, depth: 100, height: 60 }, "hinged lid for 2.85 mm filament");
build({ lid: "hinge", measure: "inside", width: 40, depth: 30, height: 15, segLen: 0.25 }, "small hinged box, fine curves");
const bump = build({ lid: "hinge", knuckle: 4, lidTop: 4 }, "hinged lid, knuckles too small");
check(bump.stats.notes.some((n) => /knuckles are 10 mm across/.test(n)), "hinge: knuckles grown to fit round the lid and pin, with a note");
try { buildBox({ lid: "hinge", height: 10 }, { manifold }); check(false, "hinge on a 12 mm box: should fail"); }
catch (e) { check(/too short for the hinge/.test(e.message), `hinge, too short: "${e.message}"`); }

// scooped floors: the floor curves up into the end walls along the longer side only
const lowest = (m, x, tol = 0.05) => {   // lowest inside point of the box within tol of this x (above its bottom)
  let z = Infinity;
  const P = m.parts[0].positions;
  for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i] - x) < tol && P[i + 2] > 1) z = Math.min(z, P[i + 2]);
  return z;
};
const sc = build({ cols: 3, rows: 2, scoop: true, scoopRadius: 10 }, "3 x 2 compartments, scooped floors");
check(sc.stats.scoop?.along === "width" && near(sc.stats.scoop.radius, 10), "scoop: along the width, the longer side, 10 mm");
check(sc.stats.capacity < comp.stats.capacity, "scoop: the curves take up a little room");
const insideFace = 76 / 2;   // the right-hand wall's inside face
check(lowest(sc, insideFace) > 1.6 + 9, `scoop: the floor has risen the full radius at the end wall (${lowest(sc, insideFace).toFixed(2)})`);
check(near(lowest(sc, insideFace - 9.6, 0.3), 1.6, 0.001), `scoop: and back down to the floor a radius away from it (${lowest(sc, insideFace - 9.6, 0.3).toFixed(3)})`);
const scLong = build({ width: 50, depth: 120, scoop: true, lid: "slide" }, "deep box, one compartment, scooped, sliding lid");
check(scLong.stats.scoop?.along === "depth", "scoop: along the depth when that's the longer side");
const swapped = build({ cols: 3, rows: 2, scoop: true, scoopRadius: 10, scoopAxis: "short" }, "3 x 2, scooped along the short side");
check(swapped.stats.scoop?.along === "depth" && near(swapped.stats.scoop.radius, 10), "scoop swapped: along the depth, the shorter side");
check(lowest(swapped, insideFace) < 1.6 + 1, "scoop swapped: no curve into the left and right walls");
const swappedDeep = build({ width: 50, depth: 120, scoop: true, scoopAxis: "short" }, "deep box, scooped along the short side");
check(swappedDeep.stats.scoop?.along === "width", "scoop swapped: along the width when the box is deeper than wide");
const tall = build({ cols: 4, scoop: true, scoopRadius: 30, dividerHeight: 40 }, "big scoop radius, low dividers");
check(tall.stats.scoop.radius < 30 && tall.stats.notes.some((n) => /scooped floors' radius/.test(n)), "scoop: radius limited to the dividers' height, with a note");

try { buildBox({ width: 5 }, { manifold }); check(false, "too small: should fail"); }
catch (e) { check(/no room inside/.test(e.message), `too small: "${e.message}"`); }
try { buildBox({ lid: "slide", wall: 0.8 }, { manifold }); check(false, "slide with 0.8 walls: should fail"); }
catch (e) { check(/sliding lid needs walls/.test(e.message), `slide, walls too thin: "${e.message}"`); }
try { buildBox({ cols: 30 }, { manifold }); check(false, "30 columns: should fail"); }
catch (e) { check(/compartments don't fit/.test(e.message), `too many compartments: "${e.message}"`); }

console.log(failed ? "\nSOME CHECKS FAILED" : "\nall checks passed");
process.exit(failed ? 1 : 0);
