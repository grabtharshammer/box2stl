// Headless browser smoke test: load the page, build boxes with each kind of lid and with
// compartments, switch views, download the STLs, and check errors, the URL and reset.
//   cd tests && npm install && node browser.mjs [chromium path] [screenshot dir]
// Set BASE_URL to test a deployed copy instead of serving ../web locally.
import http from "node:http";
import { readFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { join, extname, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "../web");
const chrome = process.argv[2] ?? "/usr/bin/chromium";
const shots = process.argv[3] ?? ".";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

const server = http.createServer(async (req, res) => {
  const path = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  try {
    const body = await readFile(path);
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const url = process.env.BASE_URL ?? `http://127.0.0.1:${server.address().port}/`;

const browser = await puppeteer.launch({
  executablePath: chrome, headless: true,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
let failed = false;
const fail = (msg) => { failed = true; console.log("FAIL", msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(name, { width, height, dark }) {
  const ctx = await browser.createBrowserContext();   // fresh localStorage per run
  const page = await ctx.newPage();
  await page.setViewport({ width, height });
  if (dark) await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  page.on("console", (m) => m.type() === "error" && fail(`${name} console: ${m.text()}`));
  page.on("pageerror", (e) => fail(`${name} page error: ${e.message}`));
  const dl = await mkdtemp(join(tmpdir(), "box2stl-"));
  const cdp = await browser.target().createCDPSession();
  await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dl, browserContextId: ctx.id });

  const click = async (sel) => {
    await page.$eval(sel, (b) => b.scrollIntoView({ block: "center" }));
    await page.click(sel);
  };
  // the model rebuilds by itself; wait until it's current (or an error shows)
  const settle = async (what, { error = false } = {}) => {
    const t0 = Date.now();
    await sleep(300);
    await page.waitForFunction(() => document.getElementById("status").textContent === "Model is up to date." ||
                                     !document.getElementById("error").hidden, { timeout: 60000 });
    const err = await page.$eval("#error", (e) => (e.hidden ? null : e.textContent));
    if (err && !error) throw new Error(`${name} build error (${what}): ${err}`);
    if (error) return err;
    // textContent, as the labels are upper-cased by CSS
    const stats = await page.$eval("#stats", (e) => [...e.children].map((d) => `${d.children[0].textContent} ${d.children[1].textContent}`).join(" · "));
    const notes = await page.$eval("#notes", (e) => (e.hidden ? "" : ` · notes: ${e.innerText.replace(/\n/g, " ")}`));
    console.log(`${name}: ${what} in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${stats}${notes}`);
    await sleep(300);
    return stats;
  };
  const setSlider = (key, v) => page.$eval(`#r-${key}`, (r, v) => { r.value = v; r.dispatchEvent(new Event("input")); }, v);
  const fetchStl = async (button) => {
    for (const f of await readdir(dl)) await rm(join(dl, f));
    await click(button);
    let file;
    for (let i = 0; i < 40 && !(file = (await readdir(dl)).find((f) => f.endsWith(".stl"))); i++) await sleep(250);
    if (!file) { fail(`${name}: no STL downloaded from ${button}`); return null; }
    const buf = await readFile(join(dl, file)), n = buf.readUInt32LE(80);
    if (buf.length !== 84 + 50 * n || n < 12) fail(`${name}: bad STL ${file}: ${n} triangles, ${buf.length} bytes`);
    else console.log(`${name}: downloaded ${file}, ${n} triangles`);
    return { file, n };
  };

  await page.goto(url, { waitUntil: "networkidle0" });
  let stats = await settle("defaults");
  if (!/Outside 80 × 60 × 40 mm/.test(stats)) fail(`${name}: default box should be 80 × 60 × 40 outside: ${stats}`);
  if (!/Inside 76 × 56 × 36\.4 mm/.test(stats)) fail(`${name}: default inside should be 76 × 56 × 36.4: ${stats}`);
  await page.screenshot({ path: join(shots, `${name}-default.png`) });
  if (width <= 860) {
    // phones: the viewer stays pinned to the bottom of the screen while the settings scroll
    for (const y of [0, 500, 1000]) {
      await page.evaluate((y) => window.scrollTo(0, y), y);
      await sleep(200);
      const r = await page.$eval("#viewer", (v) => { const b = v.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, vh: innerHeight }; });
      if (Math.abs(r.bottom - r.vh) > 1 || r.top < r.vh * 0.4) fail(`${name}: viewer not pinned at scroll ${y}: ${JSON.stringify(r)}`);
    }
  }

  await click('#view [data-v="print"]');
  await sleep(300);
  await page.screenshot({ path: join(shots, `${name}-print.png`) });
  const both = await fetchStl("#download");
  const box = await fetchStl("#download-box"), lid = await fetchStl("#download-lid");
  if (both && box && lid && both.n !== box.n + lid.n) fail(`${name}: the combined STL should hold both parts: ${both.n} != ${box.n} + ${lid.n}`);
  if (both && !/_with_lift-off_lid\.stl$/.test(both.file)) fail(`${name}: combined file name: ${both.file}`);
  {
    for (const f of await readdir(dl)) await rm(join(dl, f));
    await click("#download-3mf");
    let file;
    for (let i = 0; i < 40 && !(file = (await readdir(dl)).find((f) => f.endsWith(".3mf"))); i++) await sleep(250);
    const buf = file && await readFile(join(dl, file));
    if (!buf || buf.readUInt32LE(0) !== 0x04034b50 || !buf.includes("3D/3dmodel.model") || !buf.includes('name="lid"')) fail(`${name}: bad or missing 3MF: ${file}`);
    else console.log(`${name}: downloaded ${file}, ${buf.length} bytes`);
  }
  await click('#view [data-v="closed"]');

  await click('#lid [data-v="slide"]');
  stats = await settle("sliding lid");
  if (!/Outside 80 × 60 × 40 mm/.test(stats)) fail(`${name}: sliding lid keeps the outside size: ${stats}`);
  if (await page.$eval("#slide-controls", (e) => e.hidden)) fail(`${name}: sliding lid controls should show`);
  if (!(await page.$eval("#lift-controls", (e) => e.hidden))) fail(`${name}: lift-off lid controls should hide`);
  await page.screenshot({ path: join(shots, `${name}-slide.png`) });

  await click('#lid [data-v="hinge"]');
  stats = await settle("hinged lid");
  if (!/Hinge pin 1\.75 mm filament, cut to 70 mm/.test(stats)) fail(`${name}: hinge pin should be 1.75 × 70 mm: ${stats}`);
  if (await page.$eval("#hinge-controls", (e) => e.hidden)) fail(`${name}: hinge controls should show`);
  if (!/Catch 20 mm at the front, 0\.3 mm grip/.test(stats)) fail(`${name}: hinged lid should have a catch: ${stats}`);
  if (await page.$eval("#fit-controls", (e) => e.hidden)) fail(`${name}: fit clearance should show for the hinged lid's ridge`);
  await click("#latch");
  stats = await settle("hinged lid, no catch");
  if (/Catch/.test(stats) || !(await page.$eval("#latch-controls", (e) => e.hidden))) fail(`${name}: catch should be off: ${stats}`);
  await click("#latch");
  await page.screenshot({ path: join(shots, `${name}-hinge.png`) });
  await click('#view [data-v="print"]');
  await sleep(300);
  await page.screenshot({ path: join(shots, `${name}-hinge-print.png`) });
  await click('#view [data-v="closed"]');
  await click('#pin [data-v="2.85"]');
  stats = await settle("hinged lid, 2.85 mm pin");
  if (!/Hinge pin 2\.85 mm filament/.test(stats)) fail(`${name}: hinge pin should be 2.85 mm: ${stats}`);
  if (!/lid=hinge/.test(await page.evaluate(() => location.search)) || !/pin=2\.85/.test(await page.evaluate(() => location.search))) fail(`${name}: hinge settings not in the URL`);
  await click('#pin [data-v="1.75"]');
  await click('#lid [data-v="slide"]');

  await setSlider("cols", 3);
  await setSlider("rows", 2);
  stats = await settle("3 × 2 compartments");
  if (!/Compartments 3 × 2/.test(stats)) fail(`${name}: should have 3 × 2 compartments: ${stats}`);
  await page.screenshot({ path: join(shots, `${name}-compartments.png`) });
  await click("#scoop");
  stats = await settle("scooped floors");
  if (!/Scooped floors 12 mm, left to right/.test(stats)) fail(`${name}: scooped floors should run left to right, 12 mm: ${stats}`);
  if (await page.$eval("#scoop-body", (e) => e.hidden)) fail(`${name}: scoop radius should show`);
  await click('#scoop-axis [data-v="short"]');
  stats = await settle("scooped floors, swapped");
  if (!/Scooped floors 12 mm, front to back/.test(stats)) fail(`${name}: swapped scoops should run front to back: ${stats}`);
  if (!/^Front to back here/.test(await page.$eval("#scoop-note", (e) => e.textContent))) fail(`${name}: scoop note should say front to back`);
  if (!/scoopAxis=short/.test(await page.evaluate(() => location.search))) fail(`${name}: scoopAxis not in the URL`);
  await click('#scoop-axis [data-v="long"]');
  await page.screenshot({ path: join(shots, `${name}-scoop.png`) });
  const search = await page.evaluate(() => location.search);
  if (!/lid=slide/.test(search) || !/cols=3/.test(search) || !/scoop=1/.test(search)) fail(`${name}: settings not in the URL: ${search}`);

  await click('#measure [data-v="inside"]');
  await click('#lid [data-v="none"]');
  stats = await settle("inside sizes, no lid");
  if (!/Inside 80 × 60 × 40 mm/.test(stats) || !/Outside 84 × 64 × 41\.6 mm/.test(stats)) fail(`${name}: inside sizes: ${stats}`);
  if (!(await page.$eval("#part-links", (e) => e.hidden))) fail(`${name}: no part links without a lid`);
  const one = await fetchStl("#download");
  if (one && one.file !== "box_84x64x41.6.stl") fail(`${name}: file name without a lid: ${one.file}`);

  // too big for the bed together: a warning, and the parts still build
  await click('#measure [data-v="outside"]');
  await click('#lid [data-v="lift"]');
  await setSlider("width", 240);
  await setSlider("depth", 240);
  await settle("240 × 240");
  const notes = await page.$eval("#notes", (e) => (e.hidden ? "" : e.textContent));
  if (!/don't fit on a 250 × 250 mm print bed together/.test(notes)) fail(`${name}: expected a bed warning, got "${notes}"`);
  await setSlider("depth", 60);
  await click('#lid [data-v="none"]');

  // walls too thick for the size: a clear message, no crash
  await click('#measure [data-v="outside"]');
  await setSlider("width", 10);
  await setSlider("wall", 6);
  const err = await settle("walls too thick", { error: true });
  if (!err) fail(`${name}: expected a "no room" error`);
  else console.log(`${name}: no-room message: ${err}`);

  // reset: every setting back to its default
  await click("#reset");
  stats = await settle("after reset");
  if (!/Outside 80 × 60 × 40 mm/.test(stats)) fail(`${name}: reset should give the default box: ${stats}`);
  if (await page.evaluate(() => location.search)) fail(`${name}: reset should clear the URL`);

  // a shared link opens with its settings
  await page.goto(`${url}?width=120&lid=slide&cols=2`, { waitUntil: "networkidle0" });
  stats = await settle("from a link");
  if (!/Outside 120 × 60 × 40 mm/.test(stats) || !/Compartments 2 × 1/.test(stats)) fail(`${name}: link settings not used: ${stats}`);

  // panels fold away, and stay folded after a reload (the settings in them still apply)
  await click("#p-walls > summary");
  await sleep(200);
  const folded = () => page.evaluate(() => [document.getElementById("p-walls").open, document.getElementById("r-wall").checkVisibility()]);
  if ((await folded()).join() !== "false,false") fail(`${name}: walls panel should fold: ${await folded()}`);
  await page.screenshot({ path: join(shots, `${name}-folded.png`) });
  await page.reload({ waitUntil: "networkidle0" });
  await settle("reloaded with a folded panel");
  if ((await folded()).join() !== "false,false") fail(`${name}: walls panel should stay folded after a reload: ${await folded()}`);
  if (!(await page.evaluate(() => document.getElementById("p-size").open))) fail(`${name}: other panels should stay open`);
  await click("#p-walls > summary");
  await sleep(200);
  if ((await folded()).join() !== "true,true") fail(`${name}: walls panel should open again: ${await folded()}`);
  await ctx.close();
}

try {
  await run("desktop", { width: 1360, height: 860 });
  await run("mobile-dark", { width: 390, height: 844, dark: true });
} catch (err) {
  fail(err.message);
}
await browser.close();
server.close();
console.log(failed ? "\nSOME CHECKS FAILED" : "\nall browser checks passed");
process.exit(failed ? 1 : 0);
