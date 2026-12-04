# box2stl — project notes

Browser app that makes a parametric box (optional compartments, lift-off or sliding lid) as STL.
Sister project of `../gpx2stl` and `../img2stl`, built the same way: static site in `web/`, no build
step, plain ES modules, three.js 0.186.1 and manifold-3d 3.5.4 (WASM) from jsDelivr at pinned
versions. UI, CSS, `urlstate.js` and `stl.js` come from img2stl; keep them in step.
This PC has no Node; tests run on mythpi1 (`/usr/bin/chromium`, Node 24 in ~/opt/node), in
`~/box2stl-test/repo` (synced with `tar cf - web tests/*.mjs | ssh mythpi1 'cd ~/box2stl-test/repo && tar xf -'`;
`tests/node_modules` is a symlink to the gpx2stl test deps).

## Geometry (core/box.js)
- `buildBox(options, { manifold })` -> `{ parts, stats }`. Each part is in print pose (on z = 0,
  centred), with `print` (x/y on the bed layout) and, for the lid, `closed` (flip about x, then
  move) to put it on the box. The app shows both views from these; the STL merges parts at `print`.
- Sizes: `measure` outside = closed box incl. lid; inside = wall to wall, floor to lid underside.
  Lift-off lid: body height = H - lidTop. Sliding: H = roof + slideThick + clearance + rail.
- Box = block - (inside - divider bars) - groove/rail cuts. Dividers are bars subtracted from the
  inside tool (they reach into the walls, from floor - 1); full-height bars go past the top so no
  face lies level with the box top. Divider top stops under the lid's lip / sliding lid.
- Sliding lid: groove outline = the outside moved in by (wall - g), so the wall beside it is uniform
  even at big corner radii; open through the front (-y). Rails' opening = inside outline + front
  slot. The lid = both shrunk by the clearance (Miter offset), intersected with the box's outer outline
  rr(W, D, r): flush with the front face, front corners on the box's corner curve (tested: no lid
  point outside the outline, points on the curve). Removing material can't hurt the slide check.
- Gotcha (found by the open-edge check): the inside prism and the rails' opening are the same
  outline, but the one via CrossSection.union is rounded a hair differently; where both became the
  wall, float32 merged points and left open edges. The inside now stops at roof + 0.75 slot and the
  opening starts at roof + 0.25 slot, so they only meet inside the groove.
- Scooped floors (`scoop`, `scoopRadius`, `scoopAxis` long|short): along the longer side (W >= D -> x),
  or the shorter with scoopAxis "short". Per compartment, two
  pieces (block less a circle, in the (along, z) plane, extruded across the compartment and stood
  up with rotate [90,0,0]; turned 90° about z and mirrored for y) are subtracted from the inside
  tool. They reach 0.5 into end walls and below the floor, half a divider into side dividers, so
  the radius is capped at divider height - 0.2 (or under the lid) and half the compartment length.
  The circle is R + 0.02: an exactly tangent circle touching the floor/wall left float32-merged
  duplicate points (open edges), so it crosses them at a shallow angle instead.
- Hinged lid: axis along x at y = D/2 + hingeGap + R, z = H - R (knuckle tops flush with the lid
  top). Odd knuckle count over the back wall's flat part (W - 2 max(r, wall) - 2), box knuckles at
  both ends, hingeGap apart. Box knuckle profile = hull(circle, two points 0.5 into the wall going
  down at 45°); lid profile = hull(circle, plate top edge, 0.414R behind the axis at the top) less
  the region in front of the knuckle below bodyH (else it dips into the wall). Profiles are
  extruded and stood along x with rotate([90, 0, 90]). Pin hole = pin + pinClear through all.
  hull() points are 0.001 specks placed just inside their point (a centred speck stuck 0.0005 past
  the lid top, so it didn't sit on z = 0). Genus = number of knuckles per part (tests expect it).
  `check` swings the closed lid open 5..110° about the axis (rotate x by -a) and intersects.
  Preview "Assembled" shows it 100° open via a matrix (matrixAutoUpdate off for that mesh).
- Hinged lid ridge: ring inside the walls (clearance c), cut at yStop on the hinge side. A point
  on it swings on a circle round the axis, moving up and back; it clears the back wall's top inner
  edge if its radius^2 >= dyW^2 + (dzW + 0.3)^2, so yStop = ya - sqrt(dyW^2 + (dzW+0.3)^2 - dzMin^2) - 0.3
  (dzMin = the ridge's z nearest the axis). Dividers stop at bodyH - ridgeH - c.
- Catch: 45° wedge on the front ridge (apex c + grip out from it), V-groove in the front wall (depth
  grip + 0.1, so the closed lid doesn't touch). Swinging, the wedge moves almost straight up (it's
  far from the axis) and lets go within ~1°, so the swing check samples 0.25..5° in 0.25° steps;
  fit.swingClear (away from the front wall) must be 0, fit.swing > 0 shows the catch engages.
- Parts can be off-centre (hinge): part.center = bbox middle; arrange places centres;
  layout.origin(p) gives where the part's own origin goes (used by placed(), the 3MF, the preview).
- Bed layout (core/layout.js): `arrange` tries each part turned 0/90° and the row along x or y,
  keeps the fitting layout with the smallest max side (so the default 80 × 60 box stacks front to
  back), centred; sets p.print = { x, y, rot }. Notes when a part alone or the pair won't fit the
  250 bed. `placed()` applies it (STL merge, tests); the preview sets rotation.z; the 3MF uses item
  transforms (row-vector 3x4: rot 90 = "0 1 0 -1 0 0 0 0 1 tx ty 0") moved to the bed centre (+125),
  as slicers put the origin at a corner. Box and lid are nearly the same size, so turning never
  actually helps today; it's there for future parts.
- 3MF (core/threemf.js): stored zip entries (CRC-32, fixed DOS date so output is reproducible).
  tests/layout.mjs validates it with python3 zipfile + ElementTree.
- `options.check` (tests only) fills `stats.fit`: closed lid ∩ box volume, and for a sliding lid
  the lid moved out in 1 mm steps ∩ box. Both must be ~0; negative clearance makes them > 0.

## Ideas
See README.
