
import { readFileSync } from "node:fs";
import { loadSNL, ROOT } from "./lib.mjs";
import path from "node:path";
const SNL = loadSNL();
for (const f of ["s51e17.json","s51e20.json","s52e5.json"]) {
  const fx = JSON.parse(readFileSync(path.join(ROOT,"tools/fixtures",f),"utf8"));
  const blocks = SNL.match(fx.rows, fx.videos);
  const row = blocks.map(b=>`${b.confidence===null?"-":b.confidence} ${b.src}`);
  console.log(`S${fx.season}E${fx.ep}:`, row.join(" | "));
}
