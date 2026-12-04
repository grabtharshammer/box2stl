// 3MF writer: one file with every part as its own named object, placed where it's laid out on the
// bed, so a slicer shows them as separate objects on one plate. A 3MF is a zip of XML files; the
// entries here are stored uncompressed (allowed by the format), so no compression library is needed.

import { origin } from "./layout.js";

const enc = new TextEncoder();

/**
 * parts: [{ name, positions, indices, print: { x, y, rot } }] in mm, each centred on x = y = 0.
 * bed: the print bed's size; placements are moved to its centre, as slicers put the origin at a
 * corner. Returns a Uint8Array.
 */
export function write3mf(parts, { bed = 250, title = "box2stl" } = {}) {
  const objects = [], items = [];
  parts.forEach((p, i) => {
    const id = i + 1, P = p.positions, I = p.indices, v = [], t = [];
    for (let k = 0; k < P.length; k += 3) v.push(`<vertex x="${num(P[k])}" y="${num(P[k + 1])}" z="${num(P[k + 2])}"/>`);
    for (let k = 0; k < I.length; k += 3) t.push(`<triangle v1="${I[k]}" v2="${I[k + 1]}" v3="${I[k + 2]}"/>`);
    objects.push(`<object id="${id}" name="${xml(p.name)}" type="model"><mesh><vertices>${v.join("")}</vertices><triangles>${t.join("")}</triangles></mesh></object>`);
    // 3MF transforms are 3 x 4, applied to row vectors: x' = x m00 + y m10 + z m20 + m30, etc.
    // A quarter turn about z sends (x, y) to (-y, x)
    const { x, y, rot } = p.print ? origin(p) : { x: 0, y: 0, rot: 0 }, tx = num(x + bed / 2), ty = num(y + bed / 2);
    items.push(`<item objectid="${id}" transform="${rot ? "0 1 0 -1 0 0" : "1 0 0 0 1 0"} 0 0 1 ${tx} ${ty} 0"/>`);
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${xml(title)}</metadata>
<metadata name="Application">box2stl</metadata>
<resources>
${objects.join("\n")}
</resources>
<build>
${items.join("\n")}
</build>
</model>
`;
  return zip([
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>
`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`],
    ["3D/3dmodel.model", model],
  ]);
}

const num = (v) => String(+v.toFixed(5));
const xml = (s) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);

// ---- a minimal zip writer: stored (uncompressed) entries, no zip64 (fine below 4 GB)
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(entries) {
  const files = entries.map(([name, text]) => {
    const data = typeof text === "string" ? enc.encode(text) : text;
    return { name: enc.encode(name), data, crc: crc32(data) };
  });
  const size = files.reduce((s, f) => s + 30 + f.name.length + f.data.length + 46 + f.name.length, 0) + 22;
  const out = new Uint8Array(size), dv = new DataView(out.buffer);
  let o = 0;
  const u16 = (v) => { dv.setUint16(o, v, true); o += 2; }, u32 = (v) => { dv.setUint32(o, v, true); o += 4; };
  const bytes = (b) => { out.set(b, o); o += b.length; };
  // DOS date/time: 2026-01-01 00:00, so the same settings give the same file
  const time = 0, date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const f of files) {
    f.offset = o;
    u32(0x04034b50); u16(20); u16(0x0800); u16(0); u16(time); u16(date);   // 0x0800: names are UTF-8
    u32(f.crc); u32(f.data.length); u32(f.data.length); u16(f.name.length); u16(0);
    bytes(f.name); bytes(f.data);
  }
  const cd = o;
  for (const f of files) {
    u32(0x02014b50); u16(20); u16(20); u16(0x0800); u16(0); u16(time); u16(date);
    u32(f.crc); u32(f.data.length); u32(f.data.length); u16(f.name.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(f.offset);
    bytes(f.name);
  }
  const cdSize = o - cd;
  u32(0x06054b50); u16(0); u16(0); u16(files.length); u16(files.length); u32(cdSize); u32(cd); u16(0);
  return out;
}
