// The box's geometry: a box with rounded corners, optional compartments, and a lift-off or sliding
// lid, each part one watertight solid made with manifold-3d (WASM). Parts come back as they print:
// flat side down on z = 0, centred on x = y = 0, with the move that puts them on the closed box.
//
// Geometry rule carried over from img2stl: never let two solids that are joined or cut share a face
// exactly. Cutting tools reach past what they cut (1 mm above the top, past the front face), and
// parts that are joined overlap (the lid's lip goes 0.5 mm into its plate).

import { arrange } from "./layout.js";

export const DEFAULTS = {
  measure: "outside",           // the sizes are the "outside" of the closed box, or its "inside"
  width: 80, depth: 60, height: 40,
  wall: 2, floor: 1.6, radius: 4,
  lid: "lift",                  // "none" | "lift" (a plate with a lip that fits inside) | "slide" | "hinge"
  lidTop: 2, lipDepth: 5, lipWall: 1.2,
  slideThick: 2, groove: 1, rail: 1.2,
  clearance: 0.2,               // gap between lid and box, per side
  pin: 1.75, pinClear: 0.3, knuckle: 7, hingeGap: 0.4,   // hinge: filament pin, hole = pin + pinClear, knuckle diameter, gaps
  ridge: true, ridgeH: 2, ridgeT: 1.2,   // hinged lid: a ridge under its front and sides, just inside the walls
  latch: true, latchGrip: 0.3,           // and a snap catch at the front: how far its bump reaches past the wall face
  cols: 1, rows: 1, divider: 1.2, dividerHeight: 100,   // dividerHeight: % of the most there's room for
  scoop: false, scoopRadius: 12,   // compartment floors that curve up into the end walls
  scoopAxis: "long",               // the curves run along the box's "long" side, or swapped: its "short" side
  segLen: 0.5,                  // longest straight piece on a curve, mm
  bed: 250,                     // print bed, mm square
};
const MIN_SKIN = 0.6;           // the least wall left outside a sliding lid's groove

const fmt = (v) => String(+v.toFixed(2));

/** Returns { parts: [{ name, positions, indices, size: [x, y, z], closed: { flip, x, y, z } }], stats }. */
export function buildBox(options, { manifold }) {
  const o = { ...DEFAULTS, ...options };
  const { CrossSection, Manifold } = manifold;
  const trash = [];
  const keep = (x) => (trash.push(x), x);
  try {
    const segs = (r) => Math.min(256, Math.max(8, Math.ceil((2 * Math.PI * r) / o.segLen / 4) * 4));
    // a rounded rectangle centred on the origin (the radius is clamped to what fits)
    const rr = (w, d, r) => {
      r = Math.min(Math.max(0, r), Math.min(w, d) / 2 - 0.001);
      if (r < 0.01) return keep(CrossSection.square([w, d], true));
      return keep(keep(CrossSection.square([w - 2 * r, d - 2 * r], true)).offset(r, "Round", 2, segs(r)));
    };
    const rect = (x0, x1, y0, y1) => keep(keep(CrossSection.square([x1 - x0, y1 - y0])).translate([x0, y0]));
    const prism = (cs, z0, z1) => keep(keep(cs.extrude(z1 - z0)).translate([0, 0, z0]));
    const notes = [];

    const lift = o.lid === "lift", slide = o.lid === "slide", hinge = o.lid === "hinge", c = o.clearance, wall = o.wall;
    // a sliding lid runs in a groove cut into the walls; it may not cut them thinner than MIN_SKIN
    let g = 0;
    if (slide) {
      g = Math.min(o.groove, wall - MIN_SKIN);
      if (g < 0.3) throw new Error(`A sliding lid needs walls of at least ${fmt(MIN_SKIN + 0.3)} mm, for the groove it runs in.`);
      if (g < o.groove - 1e-6) notes.push(`The lid's groove is ${fmt(g)} mm deep, not ${fmt(o.groove)}, so ${MIN_SKIN} mm of wall is left beside it.`);
    }
    const slot = slide ? o.slideThick + c : 0;                  // the groove's height
    const above = lift || hinge ? o.lidTop : slide ? slot + o.rail : 0;   // closed box: lid and rails over the inside

    let W, D, H;   // outside, closed
    if (o.measure === "inside") { W = o.width + 2 * wall; D = o.depth + 2 * wall; H = o.floor + o.height + above; }
    else { W = o.width; D = o.depth; H = o.height; }
    const iw = W - 2 * wall, id = D - 2 * wall;
    const bodyH = lift || hinge ? H - o.lidTop : H;   // top of the box's walls
    const roof = slide ? H - o.rail - slot : bodyH;   // underside of the lid
    const innerH = roof - o.floor;
    if (iw < 2 || id < 2) throw new Error("The walls leave no room inside. Make the box bigger or the walls thinner.");
    if (innerH < 1) throw new Error("No room inside: the floor and the lid take up the whole height. Make the box taller.");
    const r = Math.min(o.radius, W / 2, D / 2), ri = Math.max(0, r - wall);
    if (r < o.radius - 1e-6) notes.push(`Corner radius limited to ${fmt(r)} mm by the box's size.`);
    if (wall < 1.2) notes.push("Walls under 1.2 mm are only two lines thick with a 0.4 mm nozzle, so they'll be flexible.");

    // the lift-off lid's lip: a ring that fits just inside the walls
    let lipDepth = 0;
    if (lift) {
      lipDepth = Math.min(o.lipDepth, innerH - 0.5);
      if (lipDepth < o.lipDepth - 1e-6) notes.push(`The lid's lip is ${fmt(lipDepth)} mm deep, as the box isn't deep enough for ${fmt(o.lipDepth)}.`);
      if (iw - 2 * (c + o.lipWall) < 1 || id - 2 * (c + o.lipWall) < 1) throw new Error("The lid's lip doesn't fit inside the box. Make the lip wall thinner or the box bigger.");
    }

    // compartments: dividers stop short of the lid (its lip, or the sliding lid's underside)
    const cols = Math.max(1, Math.round(o.cols)), rows = Math.max(1, Math.round(o.rows)), t = o.divider;
    const cw = (iw - (cols - 1) * t) / cols, ch = (id - (rows - 1) * t) / rows;
    if (cw < 2 || ch < 2) throw new Error("The compartments don't fit. Use fewer of them, or thinner dividers.");
    // a hinged lid's ridge reaches down inside the walls
    const ridgeH = hinge && o.ridge ? Math.min(o.ridgeH, innerH - 0.5) : 0;
    const maxTop = lift ? bodyH - lipDepth - c : slide ? roof - c : ridgeH > 0 ? bodyH - ridgeH - c : bodyH;
    const dTop = o.floor + Math.max(0, maxTop - o.floor) * Math.min(1, Math.max(0, o.dividerHeight / 100));
    const dividers = cols * rows > 1 && dTop > o.floor + 0.5;
    if (cols * rows > 1 && !dividers) notes.push("There's no room for dividers under the lid's lip.");

    // ---- the box: a solid block, less the inside
    const top = H + 1;   // cutting tools reach past the top
    // with a sliding lid the rails' opening takes over from the inside halfway up the groove: the
    // same outline made twice (once via a union, which rounds it a hair differently) must not both
    // end up as the wall, or float32 points merge and leave open edges
    let inside = prism(rr(iw, id, ri), o.floor, slide ? roof + slot * 0.75 : top);
    if (dividers) {
      // dividers are left standing: bars taken out of the inside, reaching into the walls. Full
      // height ones go past the top, so the cut doesn't leave a face level with the box's top
      const barTop = dTop >= bodyH - 1e-6 ? top + 1 : dTop, bars = [];
      for (let i = 1; i < cols; i++) {
        const x = -iw / 2 + i * (cw + t) - t / 2;
        bars.push(prism(rect(x - t / 2, x + t / 2, -D / 2 - 1, D / 2 + 1), o.floor - 1, barTop));
      }
      for (let j = 1; j < rows; j++) {
        const y = -id / 2 + j * (ch + t) - t / 2;
        bars.push(prism(rect(-W / 2 - 1, W / 2 + 1, y - t / 2, y + t / 2), o.floor - 1, barTop));
      }
      inside = keep(inside.subtract(keep(Manifold.union(bars))));
    }
    // scooped floors: in each compartment the floor curves up into the two end walls along the
    // box's length (its longer side; scoopAxis "short" swaps it), so small parts slide up and out; the sides stay upright.
    // Each curve is a block less a cylinder, taken out of the inside tool. It reaches 0.5 mm into
    // the end walls and below the floor, and half a divider into the side dividers, which it can't
    // rise above: its radius stays under the dividers' height
    let scoop = null;
    if (o.scoop) {
      const alongX = (W >= D) === (o.scoopAxis !== "short"), n = dividers ? (alongX ? cols : rows) : 1, m = dividers ? (alongX ? rows : cols) : 1;
      const len = alongX ? (dividers ? cw : iw) : (dividers ? ch : id), span = alongX ? (dividers ? ch : id) : (dividers ? cw : iw);
      const L = alongX ? iw : id, S = alongX ? id : iw;
      const room = (dividers ? dTop : maxTop) - o.floor - 0.2;
      const R = Math.min(o.scoopRadius, len / 2, room);
      if (R < 1) notes.push("There's no room for scooped floors: the compartments are too small or too shallow.");
      else {
        if (R < o.scoopRadius - 1e-6) notes.push(`The scooped floors' radius is ${fmt(R)} mm, as that's all the compartments have room for.`);
        // the profile in (along, up), for a wall at along = 0 with the compartment at along < 0. The
        // circle is 0.02 mm bigger than the curve, so it crosses the floor and the wall at a slight
        // angle: touching them exactly left points that float32 merged into open edges
        const profile = keep(keep(rect(-R - 0.5, 0.5, o.floor - 0.5, o.floor + R)).subtract(keep(keep(CrossSection.circle(R + 0.02, segs(R))).translate([-R, o.floor + R]))));
        const mirrored = keep(profile.mirror([1, 0]));
        const e = dividers ? Math.min(0.5, t / 2) : 0.5, pieces = [];
        for (let i = 0; i < n; i++) {
          const a0 = -L / 2 + i * (len + t), a1 = a0 + len;
          for (let j = 0; j < m; j++) {
            const c0 = -S / 2 + j * (span + t) - e, c1 = c0 + span + 2 * e;
            for (const [cs, at] of [[profile, a1], [mirrored, a0]]) {
              // extruded along z over the compartment's width, then stood up: profile y -> z
              let p = keep(keep(keep(cs.extrude(c1 - c0)).translate([0, 0, -c1])).rotate([90, 0, 0]));   // spans y = c0..c1
              p = keep(p.translate([at, 0, 0]));
              pieces.push(alongX ? p : keep(p.rotate([0, 0, 90]).mirror([1, 0, 0])));
            }
          }
        }
        inside = keep(inside.subtract(keep(Manifold.union(pieces))));
        scoop = { along: alongX ? "width" : "depth", radius: R };
      }
    }
    const cuts = [inside];
    let grooveCS, topCS;
    if (slide) {
      // the groove: the outside moved in by (wall - g) all round, open through the front (-y)
      const k = wall - g;
      grooveCS = keep(CrossSection.union([rr(W - 2 * k, D - 2 * k, r - k), rect(-iw / 2 - g, iw / 2 + g, -D / 2 - 1, 0)]));
      // above it the rails: the opening is the inside, open at the front for the lid's top to pass
      topCS = keep(CrossSection.union([rr(iw, id, ri), rect(-iw / 2, iw / 2, -D / 2 - 2, 0)]));
      cuts.push(prism(grooveCS, roof, roof + slot), prism(topCS, roof + slot * 0.25, top));
    }
    let box = keep(keep(prism(rr(W, D, r), 0, bodyH)).subtract(keep(Manifold.union(cuts))));

    // ---- the hinge: knuckles behind the back wall (+y), alternately on the box (both ends) and the
    // lid, with a hole through them all for a length of filament as the pin. The axis runs along x,
    // one knuckle radius below the top, so the knuckles' tops are flush with the lid's top. Each
    // knuckle's web slopes at 45° or steeper, so the box (upright) and the lid (upside down) print
    // without supports. The lid's back edge stays hingeGap clear of the knuckles, and neighbouring
    // knuckles hingeGap apart, so it swings freely (tests swing it to 110°)
    let hingeInfo = null, lidKnuckles = null, pinHole = null;
    if (hinge) {
      const gap = o.hingeGap, hole = (o.pin + o.pinClear) / 2;
      let R = o.knuckle / 2;
      if (R < hole + 1.2) R = hole + 1.2;
      if (R < o.lidTop + 1) R = o.lidTop + 1;
      if (R > o.knuckle / 2 + 1e-6) notes.push(`The hinge knuckles are ${fmt(2 * R)} mm across, to fit round the pin and the lid's thickness.`);
      const ya = D / 2 + gap + R, za = H - R, wallY = D / 2 - 0.5;   // the axis; wallY: knuckles reach into the wall
      const low = za - R - (ya - wallY);                              // the bottom of the box knuckles' web
      if (low < 0.5) throw new Error(`The box is too short for the hinge. Make it at least ${Math.ceil(H - low + 0.5)} mm tall, or the knuckles smaller.`);
      const flat = W - 2 * Math.max(r, wall) - 2;   // the straight part of the back wall
      let n = Math.max(3, Math.round((flat + gap) / (10 + gap)));
      if (n % 2 === 0) n--;
      const k = (flat - (n - 1) * gap) / n;
      if (n < 3 || k < 3) throw new Error("The box is too narrow for a hinge. Make it wider, or the corner radius smaller.");
      const circle = keep(keep(CrossSection.circle(R, segs(R))).translate([ya, za]));
      // a point for hull(): a speck just inside (y, z), so nothing reaches past the lid's top face
      const pt = (y, z) => keep(keep(CrossSection.square([0.001, 0.001])).translate([y, z - 0.001]));
      // profiles in (y, z): the box's knuckle hangs from the wall on a 45° web; the lid's is joined
      // to its plate and filled to its top face at 45° at the back, and kept clear of the wall
      const boxProfile = keep(CrossSection.hull([circle, pt(wallY, za), pt(wallY, low)]));
      const lidProfile = keep(keep(CrossSection.hull([circle, pt(D / 2 - 0.5, H), pt(ya + 0.414 * R, H)]))
        .subtract(rect(-D, D / 2 + gap / 2, -1, bodyH)));
      // a profile stood along x, from x0 to x1: extruded along z, then (y, z, x) -> (x, y, z)
      const along = (cs, x0, x1) => keep(keep(keep(cs.extrude(x1 - x0)).rotate([90, 0, 90])).translate([x0, 0, 0]));
      const boxK = [], lidK = [];
      for (let i = 0; i < n; i++) {
        const x0 = -flat / 2 + i * (k + gap);
        (i % 2 ? lidK : boxK).push(along(i % 2 ? lidProfile : boxProfile, x0, x0 + k));
      }
      pinHole = keep(keep(keep(Manifold.cylinder(flat + 2, hole, hole, segs(hole))).rotate([0, 90, 0])).translate([-flat / 2 - 1, ya, za]));
      box = keep(keep(Manifold.union([box, ...boxK])).subtract(pinHole));
      lidKnuckles = lidK;
      hingeInfo = { knuckles: n, pinLength: flat, pin: o.pin, hole: 2 * hole, diameter: 2 * R, axis: { y: ya, z: za } };

      // the ridge under the lid: front and sides, a clearance inside the walls. Swinging open, a
      // point on it moves up and back on a circle round the axis; the sides stop where that circle
      // still clears the back wall's top inside edge (plus 0.3 mm)
      if (ridgeH > 0) {
        const rt = o.ridgeT, dyW = id / 2 - ya, dzW = bodyH - za, dzB = bodyH - ridgeH - za, dzT = dzW + 0.5;
        const dzMin = dzB <= 0 && dzT >= 0 ? 0 : Math.min(Math.abs(dzB), Math.abs(dzT));
        const yStop = Math.min(id / 2 - c - rt, ya - Math.sqrt(Math.max(0, dyW ** 2 + (dzW + 0.3) ** 2 - dzMin ** 2)) - 0.3);
        if (iw - 2 * (c + rt) < 2 || yStop < -id / 2 + 2 * rt) throw new Error("The lid's ridge doesn't fit inside the box. Make the ridge thinner or the box bigger.");
        const ring = keep(keep(rr(iw - 2 * c, id - 2 * c, ri - c).subtract(rr(iw - 2 * (c + rt), id - 2 * (c + rt), ri - c - rt))).intersect(rect(-W, W, -D, yStop)));
        lidKnuckles.push(prism(ring, bodyH - ridgeH, bodyH + 0.5));
        hingeInfo.ridge = { height: ridgeH, sides: yStop + id / 2 };
        if (ridgeH < o.ridgeH - 1e-6) notes.push(`The lid's ridge is ${fmt(ridgeH)} mm deep, as the box isn't deep enough for ${fmt(o.ridgeH)}.`);

        // the catch: a 45° wedge on the front ridge's outside snaps into a V-groove in the front wall,
        // a little bigger than the wedge so the closed lid doesn't press on it
        if (o.latch) {
          const p = c + o.latchGrip, q = o.latchGrip + 0.1, zc = bodyH - ridgeH / 2, yo = -(id / 2 - c), len = Math.min(20, iw / 3);
          if (ridgeH < 2 * (p + 0.3) + 0.2) notes.push(`No catch: the ridge needs to be at least ${fmt(2 * (p + 0.3) + 0.2)} mm deep for it.`);
          else if (wall - q < 0.6) notes.push(`No catch: the walls need to be at least ${fmt(q + 0.6)} mm thick for its groove.`);
          else {
            const tri = (pts) => keep(new CrossSection([pts], "EvenOdd"));
            const bump = tri([[yo + 0.3, zc - p - 0.3], [yo + 0.3, zc + p + 0.3], [yo - p, zc]]);
            const groove = tri([[-id / 2 + 0.5, zc - q - 0.5], [-id / 2 + 0.5, zc + q + 0.5], [-id / 2 - q, zc]]);
            lidKnuckles.push(along(bump, -len / 2, len / 2));
            box = keep(box.subtract(along(groove, -len / 2 - 0.5, len / 2 + 0.5)));
            hingeInfo.latch = { length: len, grip: o.latchGrip, z: zc };
          }
        }
      }
    }

    // ---- the lid, made where it sits on the closed box, then turned and moved to print
    let lid = null, closed = null;
    if (lift) {
      const plate = prism(rr(W, D, r), bodyH, H);
      const ring = keep(rr(iw - 2 * c, id - 2 * c, ri - c).subtract(rr(iw - 2 * (c + o.lipWall), id - 2 * (c + o.lipWall), ri - c - o.lipWall)));
      const raw = keep(Manifold.union([plate, prism(ring, bodyH - lipDepth, bodyH + 0.5)]));
      // printed top down: turned over (about x), so the lip points up
      lid = keep(keep(raw.rotate([180, 0, 0])).translate([0, 0, H]));
      closed = { flip: true, x: 0, y: 0, z: H };
    } else if (hinge) {
      // a flat plate and its knuckles; printed top down like the lift-off lid
      // (lidKnuckles also holds the ridge and the catch's bump)
      const raw = keep(keep(Manifold.union([prism(rr(W, D, r), bodyH, H), ...lidKnuckles])).subtract(pinHole));
      lid = keep(keep(raw.rotate([180, 0, 0])).translate([0, 0, H]));
      closed = { flip: true, x: 0, y: 0, z: H, hinge: hingeInfo.axis };
    } else if (slide) {
      // the plate runs in the groove and the top fills the rails' opening, both a clearance smaller
      // and cut to the box's own outline: flush with its front face, its front corners following the
      // box's rounded corners. The top is flush with the box's top when it's closed
      const front = rr(W, D, r);
      const shrink = (cs) => (c > 0 ? keep(cs.offset(-c, "Miter", 2)) : cs);
      const plate = prism(keep(shrink(grooveCS).intersect(front)), roof, roof + o.slideThick);
      const cap = prism(keep(shrink(topCS).intersect(front)), roof + o.slideThick - 0.5, H);
      let raw = keep(Manifold.union([plate, cap]));
      // finger grip: three shallow grooves across the top, near the front
      const capH = H - roof - o.slideThick, gd = Math.min(0.6, capH - 0.3);
      if (gd >= 0.3 && id > 20) {
        const grips = [0, 1, 2].map((n) => prism(rect(-W, W, -D / 2 + wall + 2 + 2 * n, -D / 2 + wall + 3 + 2 * n), H - gd, top));
        raw = keep(raw.subtract(keep(Manifold.union(grips))));
      }
      const bb = raw.boundingBox(), cy = (bb.min[1] + bb.max[1]) / 2;
      lid = keep(raw.translate([0, -cy, -roof]));
      closed = { flip: false, x: 0, y: cy, z: roof, slide: -1 };   // slides out towards -y
    }

    for (const m of [box, lid]) if (m && m.status() !== "NoError") throw new Error(`Geometry error: ${m.status()}`);

    // tests only (options.check): how much of the closed lid is inside the box's plastic, and, for a
    // sliding lid, how much it hits on the way out (moved out in 1 mm steps)
    let fit;
    if (o.check && lid) {
      const onBox = keep(keep(closed.flip ? lid.rotate([180, 0, 0]) : lid).translate([closed.x, closed.y, closed.z]));
      fit = { closed: keep(onBox.intersect(box)).volume() };
      if (hinge) {
        // swung open about the pin: 0.25° steps to 5° (the catch lets go in the first fraction of a
        // degree, far from the axis), then 5° steps to 110°
        const { y, z } = hingeInfo.axis, steps = [];
        for (const a of [...Array.from({ length: 20 }, (_, i) => 0.25 * (i + 1)), ...Array.from({ length: 21 }, (_, i) => 10 + 5 * i)]) steps.push(keep(keep(keep(onBox.translate([0, -y, -z])).rotate([-a, 0, 0])).translate([0, y, z])));
        const swept = keep(Manifold.union(steps));
        fit.swing = keep(swept.intersect(box)).volume();
        // the catch is meant to catch: apart from the front wall, the lid must swing clear
        const notFront = prism(rect(-W, W, -D / 2 + wall + 1, D), -1, H + 10);
        fit.swingClear = keep(keep(swept.intersect(box)).intersect(notFront)).volume();
      }
      if (slide) {
        const steps = [];
        for (let s = 1; s <= D + 1; s++) steps.push(keep(onBox.translate([0, -s, 0])));
        fit.sliding = keep(keep(Manifold.union(steps)).intersect(box)).volume();
      }
    }

    // what the box holds: the inside up to the lid, less the dividers
    const capacity = keep(prism(rr(iw, id, ri), o.floor, roof).subtract(box)).volume() / 1000;
    const parts = [part("box", box)];
    if (lid) parts.push({ ...part("lid", lid), closed });
    // laid out to print, as compactly as fits the bed (or a note says why it doesn't)
    const bed = arrange(parts, o.bed);
    notes.push(...bed.notes);

    return {
      parts,
      stats: {
        outside: [W, D, H], inside: [iw, id, innerH], body: bodyH,
        compartments: dividers ? { cols, rows, width: cw, depth: ch, height: dTop - o.floor } : null, scoop,
        capacity, volume: (box.volume() + (lid?.volume() ?? 0)) / 1000,
        triangles: box.numTri() + (lid?.numTri() ?? 0), genus: { box: box.genus(), lid: lid?.genus() ?? null },
        lid: o.lid, hinge: hingeInfo, notes, fit, bed: { fits: bed.fits, size: bed.size },
      },
    };
  } finally {
    for (const x of new Set(trash)) x.delete();
  }
}

function part(name, m) {
  const g = m.getMesh(), np = g.numProp, v = g.vertProperties;
  const positions = new Float32Array((v.length / np) * 3);
  for (let i = 0, k = 0; i < v.length; i += np, k += 3) { positions[k] = v[i]; positions[k + 1] = v[i + 1]; positions[k + 2] = v[i + 2]; }
  const bb = m.boundingBox();
  return { name, positions, indices: new Uint32Array(g.triVerts), size: [0, 1, 2].map((i) => bb.max[i] - bb.min[i]),
           center: [0, 1].map((i) => (bb.min[i] + bb.max[i]) / 2) };   // a hinge makes parts off-centre
}
