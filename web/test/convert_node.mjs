#!/usr/bin/env node
// Headless run of the web converter: node web/test/convert_node.mjs <DragonQuest.apk> <DQ5.apk> <main.105....obb> <outdir> [--jobs N] [--zip file.zip]
// Exit code 0 only if every file is byte-identical (SHA-256) to the reference build.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
execFileSync("node", [join(here, "..", "build.mjs")], { stdio: "inherit" });
const { runNode } = await import("./.dist/node-run.mjs");
const args = process.argv.slice(2), pos = [];
let jobs = 3, zip, peak = 0, last = "";
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--jobs") jobs = +args[++i];
  else if (args[i] === "--zip") zip = args[++i];
  else pos.push(args[i]);
}
if (pos.length !== 4) { console.error("usage: convert_node.mjs <DragonQuest.apk> <DQ5.apk> <obb> <outdir> [--jobs N] [--zip file.zip]"); process.exit(2); }
setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 50).unref();
const t0 = performance.now();
try {
  const rep = await runNode(pos[0], pos[1], pos[2], join(here, "..", "..", "dq1.patch"), pos[3], jobs, p => {
    const s = `${p.phase} ${Math.floor(p.frac * 4) * 25}%`;
    if (s !== last) { console.log(`[${((performance.now() - t0) / 1000).toFixed(1)}s] ${s}`); last = s; }
  }, zip);
  for (const f of rep.files) console.log(`${f.ok ? "ok " : "BAD"} ${f.sha256}  ${f.name}  (${f.size} bytes)`);
  console.log(`${rep.identical ? "identical to the reference build" : "DIFFERENT from the reference build"}; ${rep.seconds.toFixed(1)} s, peak ${(peak / 1048576).toFixed(0)} MB`);
  process.exit(rep.identical ? 0 : 1);
} catch (e) { console.error(`ERROR${e.code ? ` (${e.code}, ${e.which})` : ""}: ${e.stack}`); process.exit(2); }
