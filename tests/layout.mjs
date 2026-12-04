// Bed layout and 3MF checks.   cd tests && npm install && node layout.mjs   (needs python3 for the zip check)
import Module from "manifold-3d";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildBox } from "../web/js/core/box.js";
import { placed, BED } from "../web/js/core/layout.js";
import { write3mf } from "../web/js/core/threemf.js";

const manifold = await Module();
manifold.setup();
let failed = false;
const check = (ok, msg) => { console.log(ok ? "ok  " : "FAIL", msg); if (!ok) failed = true; };

// every part's placed points: inside the bed, and no two parts' footprints overlapping
function bounds(p) {
  const P = placed(p), b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) { b[0] = Math.min(b[0], P[i]); b[1] = Math.min(b[1], P[i + 1]); b[2] = Math.max(b[2], P[i]); b[3] = Math.max(b[3], P[i + 1]); }
  return b;
}
function layout(opts, label) {
  const m = buildBox(opts, { manifold }), bs = m.parts.map(bounds), s = m.stats.bed;
  console.log(`     ${label}: ${m.parts.map((p, i) => `${p.name} ${p.print.rot ? "turned " : ""}at ${p.print.x.toFixed(1)}, ${p.print.y.toFixed(1)}`).join("; ")}` +
              ` -> ${s.size.map((v) => v.toFixed(1)).join(" × ")} mm, fits ${s.fits}${m.stats.notes.length ? " · " + m.stats.notes.join(" ") : ""}`);
  if (s.fits) check(bs.every((b) => b[0] >= -BED / 2 - 1e-3 && b[1] >= -BED / 2 - 1e-3 && b[2] <= BED / 2 + 1e-3 && b[3] <= BED / 2 + 1e-3), `${label}: everything on the bed`);
  if (bs.length === 2) {
    const [a, b] = bs, gap = Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]);
    check(gap > 9.99, `${label}: parts ${gap.toFixed(1)} mm apart`);
  }
  return m;
}

const def = layout({}, "defaults");
check(def.stats.bed.fits && def.parts.every((p) => !p.print.rot), "defaults: fits, nothing turned");
const long = layout({ width: 200, depth: 100 }, "200 × 100 with a lift-off lid");
check(long.stats.bed.fits, "200 × 100: box and lid fit, one behind the other");
const wide = layout({ width: 140, depth: 230, lid: "slide" }, "140 × 230 with a sliding lid");
check(!wide.stats.bed.fits && wide.stats.notes.some((n) => /together \(288 × 230 mm\)/.test(n)), "140 × 230: warns, as neither way round fits");
// box and lid are near enough the same size that turning one never helps; turn the lid by hand to
// check a turned part's 3MF transform
const turn = buildBox({ lid: "slide" }, { manifold });
turn.parts[1].print = { ...turn.parts[1].print, rot: 90 };
const tight = layout({ width: 160, depth: 120 }, "160 × 120");
check(tight.stats.bed.fits && tight.stats.bed.size[1] <= 250, "160 × 120: fits front to back (120 + 10 + 120)");
const big = layout({ width: 240, depth: 240 }, "240 × 240");
check(!big.stats.bed.fits && big.stats.notes.some((n) => /don't fit on a 250 × 250 mm print bed together/.test(n)), "240 × 240: warns the parts don't fit together");
const huge = layout({ width: 260, depth: 100, lid: "none" }, "260 wide, no lid");
check(!huge.stats.bed.fits && huge.stats.notes.some((n) => /box is 260 × 100 mm, bigger than/.test(n)), "260 wide: warns the box is bigger than the bed");
const hinged = layout({ lid: "hinge" }, "hinged lid (off-centre parts)");
check(hinged.stats.bed.fits, "hinged: fits");
const one = layout({ lid: "none" }, "no lid");
check(one.stats.bed.fits && one.parts[0].print.x === 0 && one.parts[0].print.y === 0, "no lid: the box in the middle");

// 3MF: a valid zip, the model with one named object per part and a build item each
const dir = mkdtempSync(join(tmpdir(), "box2stl-3mf-"));
const hingedTurned = buildBox({ lid: "hinge" }, { manifold });
hingedTurned.parts[0].print = { ...hingedTurned.parts[0].print, rot: 90 };
for (const [label, m] of [["defaults", def], ["turned sliding lid", turn], ["hinged", hinged], ["hinged, box turned", hingedTurned]]) {
  const file = join(dir, `${label.replace(/ /g, "_")}.3mf`);
  writeFileSync(file, write3mf(m.parts));
  const out = JSON.parse(execFileSync("python3", ["-I", "-c", `
import json, sys, zipfile, xml.etree.ElementTree as ET
z = zipfile.ZipFile(sys.argv[1]); bad = z.testzip()
ns = {"m": "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"}
root = ET.fromstring(z.read("3D/3dmodel.model"))
objs = [{"name": o.get("name"), "v": len(o.findall(".//m:vertex", ns)), "t": len(o.findall(".//m:triangle", ns))} for o in root.findall(".//m:object", ns)]
items = [i.get("transform") for i in root.findall(".//m:item", ns)]
print(json.dumps({"names": z.namelist(), "bad": bad, "unit": root.get("unit"), "objs": objs, "items": items}))
`, file], { encoding: "utf8" }));
  check(out.bad === null && ["[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"].every((n) => out.names.includes(n)), `3MF ${label}: a valid zip with the 3MF parts`);
  check(out.unit === "millimeter" && out.objs.map((o) => o.name).join() === m.parts.map((p) => p.name).join(), `3MF ${label}: objects ${out.objs.map((o) => o.name)}`);
  check(out.objs.every((o, i) => o.v === m.parts[i].positions.length / 3 && o.t === m.parts[i].indices.length / 3), `3MF ${label}: every vertex and triangle`);
  // the transform puts each part where placed() does, moved to the bed's centre
  const ok = m.parts.every((p, i) => {
    const t = out.items[i].split(" ").map(Number), P = p.positions, Q = placed(p, BED / 2, BED / 2);
    for (let k = 0; k < P.length; k += 3) {
      const x = P[k] * t[0] + P[k + 1] * t[3] + P[k + 2] * t[6] + t[9], y = P[k] * t[1] + P[k + 1] * t[4] + P[k + 2] * t[7] + t[10];
      if (Math.abs(x - Q[k]) > 1e-3 || Math.abs(y - Q[k + 1]) > 1e-3) return false;
    }
    return true;
  });
  check(ok, `3MF ${label}: parts placed as laid out (${out.items.join(" | ")})`);
}

console.log(failed ? "\nSOME CHECKS FAILED" : "\nall checks passed");
process.exit(failed ? 1 : 0);
