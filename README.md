# box2stl

Make a 3D-printable box to your own sizes, with compartments and a lift-off or sliding lid, and
download it as an STL.

**Use it here: <https://grabtharshammer.github.io/box2stl/>**. Nothing to install.

Everything runs in your browser; nothing is uploaded. It's a static site in `web/` with nothing
to install: serve the folder (or open it from GitHub Pages). Sister project of
[gpx2stl](https://github.com/grabtharshammer/gpx2stl) and [img2stl](https://github.com/grabtharshammer/img2stl).

## What it does

- **Width, depth and height**, measured on the **outside** of the closed box (lid included) or as
  the **inside** space (wall to wall, floor to the underside of the lid).
- **Wall** and **floor thickness**, and rounded upright **corners**.
- **Lid**: none, **lift-off** (a plate with a lip underneath that fits just inside the walls), or
  **sliding** (a panel that runs in grooves in the side and back walls and comes out through the
  front, flush with the top and front when closed, its front corners rounded like the box's, with
  grip lines near the front), or **hinged** (knuckles
  along the back, alternately on the box and the lid, with a short length of **1.75 or 2.85 mm
  filament as the hinge pin**, a **ridge** under the lid that fits just inside the front and sides,
  and a **catch** at the front that clicks shut). A **fit clearance** sets how snug a lid is.
- **Compartments**: a grid of dividers, up to 10 × 10, of any thickness and height. They always stop
  short of the lid. **Scooped floors** curve each compartment's floor up into its end walls along
  the box's length (its longer side, or swapped to the shorter one), so small parts slide up and out
  with a fingertip.
- A 3D preview, **to print** (parts laid out on the bed) or **assembled**, with the outside and
  inside sizes, what it holds, and how much plastic it takes.
- Parts are **arranged for a 250 × 250 mm print bed**: side by side or one behind the other,
  whichever is most compact. If they can't fit together, or the box alone is too big, a warning
  says so.
- Downloads: one **STL** with every part laid out to print, each part on its own as an STL, or a
  **3MF** with the box and lid as separate objects on one plate. Every part is a watertight solid
  that prints as it comes, with no supports.
- Each settings panel **folds away** by clicking its title; which are folded is remembered in your
  browser (folded settings still apply).
- **Shareable settings**: the address bar always holds a link to the current settings (only the
  ones changed from the defaults); **Copy link** copies it.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| **Size** | | |
| The sizes are the | Outside | Outside of the closed box, or the space inside it |
| Width, Depth, Height | 80, 60, 40 mm | Depth is front to back; a sliding lid comes out at the front |
| **Walls** | | |
| Wall thickness | 2 mm | |
| Floor thickness | 1.6 mm | |
| Corner radius | 4 mm | Outside; the inside corners are rounded by this less the wall |
| **Lid** | Lift-off | None, Lift-off, Sliding, Hinged |
| Lid thickness (lift-off, hinged) | 2 mm | The plate on top |
| Lip depth | 5 mm | How far the lip reaches into the box |
| Lip wall | 1.2 mm | |
| Lid thickness (sliding) | 2 mm | The panel in the grooves |
| Groove depth | 1 mm | Into the walls; at least 0.6 mm of wall is always left beside it |
| Rail above the lid | 1.2 mm | The strip of wall over the groove |
| Fit clearance | 0.2 mm | Gap between lid (or a hinged lid's ridge) and box on each side |
| Hinge pin: filament | 1.75 mm | Or 2.85 mm. The stats say how long to cut it |
| Knuckle diameter | 7 mm | Made bigger if the pin or the lid's thickness needs it |
| Pin hole clearance | 0.3 mm | The hole is the filament's diameter plus this |
| Hinge gap | 0.4 mm | Between neighbouring knuckles, and between the lid's back edge and the knuckles |
| Ridge (hinged) | on | Under the lid's front and sides, inside the walls; the sides stop short of the back so the lid can swing |
| Ridge depth, thickness | 2, 1.2 mm | Thinner flexes more, for an easier catch |
| Catch (hinged, needs the ridge) | on | A 45° wedge on the front ridge snaps into a V-groove in the front wall, 20 mm long |
| Catch grip | 0.3 mm | How far the wedge reaches into the groove. More is firmer |
| **Compartments** | | |
| Across, Front to back | 1, 1 | |
| Divider thickness | 1.2 mm | |
| Divider height | 100 % | Of the most there's room for under the lid |
| Scooped floors | off | The floor curves up into the end walls along the longer side (left to right, or front to back when the box is deeper than wide); the sides stay upright. Works with one compartment too |
| The floors curve up along the | Long side | Or *short side*, to swap the direction |
| Scoop radius | 12 mm | Kept under the dividers' height (or the lid) and within half a compartment's length |
| **Advanced** | | |
| Curves | Standard | Straight pieces of 1, 0.5 or 0.25 mm on the rounded corners |

## Printing

Print the parts as they're laid out: the box open side up, a lift-off lid upside down (lip up), a
sliding lid flat. No supports; the sliding lid's grooves are short overhangs that print fine. If a
lid is too tight or loose, change the fit clearance by 0.05 mm at a time.

**Hinged lid**: the box prints upright and the lid upside down, both without supports (the knuckles'
webs slope at 45°). Cut a piece of filament to the length shown under *Hinge pin*, straighten it,
and push it through the knuckles with the lid closed. If it's loose, a dab of glue or a melted
end keeps it in; if it won't go in, raise the pin hole clearance by 0.05 mm. The lid opens to
about 180°. The catch clicks as it closes; if it's too stiff or too weak, change the catch grip by
0.05 mm (or make the ridge thinner to let it flex more).

## Development

- `web/js/core/box.js`: the geometry, with manifold-3d (WASM) loaded from jsDelivr.
- `web/js/core/layout.js`: arranging the parts on the bed; `web/js/core/threemf.js`: the 3MF (and a minimal zip writer).
- `web/js/app.js`: UI and the 3D preview; `web/js/worker.js` runs the build.
- `web/js/urlstate.js`: settings in the URL, shared unchanged with img2stl and gpx2stl.
- Tests (Node + Chromium): `cd tests && npm install && node box.mjs && node layout.mjs && node urlstate.mjs && node browser.mjs /usr/bin/chromium`.
  `box.mjs` checks every part is closed, sits on the bed, is the right size, that a closed lid
  doesn't run into the box, and that a sliding lid slides out without hitting anything.

`.github/workflows/pages.yml` deploys `web/` to GitHub Pages on pushes to `main`.

## Ideas

- A setting for the print bed's size (250 mm square now: `bed` in the engine).
- Text or a label embossed on the lid (opentype.js, like gpx2stl's label).
- A magnet pocket as another way to hold a hinged lid shut; snap-fit lids; stackable boxes (a foot that fits the box below).
- Removable divider inserts; uneven compartment widths.
