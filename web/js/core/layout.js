// Laying the parts out on the print bed. arrange() gives each part a place { x, y, rot }: where
// the middle of its footprint (p.center) goes, turned rot (0 or 90) degrees about z, so that the
// whole layout is centred and as compact as it can be. placed() applies that place to its points.

export const BED = 250;   // mm, square
export const GAP = 10;    // between parts

const footprint = (p, rot) => (rot ? [p.size[1], p.size[0]] : [p.size[0], p.size[1]]);

/**
 * Tries each part turned or not, side by side left to right or front to back, and keeps the
 * layout that fits the bed with the smallest square round it (unturned first, when it's a tie).
 * Sets p.print on every part; returns { fits, size: [w, d], notes }.
 */
export function arrange(parts, bed = BED, gap = GAP) {
  const notes = [];
  for (const p of parts) {
    const [w, d] = p.size;
    if (Math.max(w, d) > bed) notes.push(`The ${p.name} is ${Math.round(w)} × ${Math.round(d)} mm, bigger than a ${bed} × ${bed} mm print bed.`);
  }
  let best = null;
  const rots = parts.length === 1 ? [[0], [90]] : [[0, 0], [0, 90], [90, 0], [90, 90]];
  for (const rot of rots)
    for (const along of parts.length === 1 ? ["x"] : ["x", "y"]) {
      const fp = parts.map((p, i) => footprint(p, rot[i]));
      const size = along === "x"
        ? [fp.reduce((s, f) => s + f[0], 0) + gap * (fp.length - 1), Math.max(...fp.map((f) => f[1]))]
        : [Math.max(...fp.map((f) => f[0])), fp.reduce((s, f) => s + f[1], 0) + gap * (fp.length - 1)];
      const fits = size[0] <= bed + 1e-6 && size[1] <= bed + 1e-6, score = Math.max(...size);
      if (!best || (fits && !best.fits) || (fits === best.fits && score < best.score - 1e-6))
        best = { rot, along, fp, size, fits, score };
    }
  // place them in a row, the row centred; across the row each part is centred
  let at = -(best.along === "x" ? best.size[0] : best.size[1]) / 2;
  parts.forEach((p, i) => {
    const [w, d] = best.fp[i];
    if (best.along === "x") { p.print = { x: at + w / 2, y: 0, rot: best.rot[i] }; at += w + gap; }
    else { p.print = { x: 0, y: -(at + d / 2), rot: best.rot[i] }; at += d + gap; }   // first part at the back
  });
  if (!best.fits && !notes.length)
    notes.push(`The parts don't fit on a ${bed} × ${bed} mm print bed together (${Math.round(best.size[0])} × ${Math.round(best.size[1])} mm): print them one at a time, from the single-part downloads.`);
  return { fits: best.fits, size: best.size, notes };
}

/** Where the part's own origin goes: { x, y, rot }, so that its middle lands on its place. */
export function origin(p) {
  const { x, y, rot } = p.print, [cx, cy] = p.center ?? [0, 0];
  return { x: x - (rot ? -cy : cx), y: y - (rot ? cx : cy), rot };
}

/** The part's points moved to its place on the bed (plus an offset, e.g. to a bed corner origin). */
export function placed(p, dx = 0, dy = 0) {
  const P = p.positions, out = new Float32Array(P.length), { x, y, rot } = origin(p);
  for (let i = 0; i < P.length; i += 3) {
    const px = P[i], py = P[i + 1];
    out[i] = (rot ? -py : px) + x + dx;
    out[i + 1] = (rot ? px : py) + y + dy;
    out[i + 2] = P[i + 2];
  }
  return out;
}
