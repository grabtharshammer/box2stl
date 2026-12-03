// Runs the box build off the main thread, so the page stays responsive while sliders move.
import { buildBox } from "./core/box.js";

const MANIFOLD_URL = "https://cdn.jsdelivr.net/npm/manifold-3d@3.5.4/manifold.js";

let manifold;
async function getManifold() {
  if (!manifold) {
    manifold = import(MANIFOLD_URL)
      .then((m) => m.default())
      .then((wasm) => (wasm.setup(), wasm));
    manifold.catch(() => (manifold = null));
  }
  return manifold;
}

self.onmessage = async ({ data: { id, opts } }) => {
  try {
    self.postMessage({ id, type: "progress", stage: "engine" });
    const wasm = await getManifold();
    self.postMessage({ id, type: "progress", stage: "build" });
    const m = buildBox(opts, { manifold: wasm });
    const buffers = m.parts.flatMap((p) => [p.positions.buffer, p.indices.buffer]);
    self.postMessage({ id, type: "done", model: m }, buffers);
  } catch (err) {
    self.postMessage({ id, type: "error", message: err?.message ?? String(err) });
  }
};
