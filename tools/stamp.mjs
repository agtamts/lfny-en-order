// 按 lib.js / content.js 的内容算缓存版本号，写进 extension/build.js
// 目的：改了匹配或分类逻辑，旧顺序缓存自动作废（不用记得手动 +1）
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const h = createHash("sha256");
for (const f of ["extension/lib.js", "extension/content.js"]) h.update(readFileSync(path.join(root, f)));
const id = h.digest("hex").slice(0, 12);

const out = path.join(root, "extension/build.js");
const next = `// 自动生成（tools/stamp.mjs），勿手改\nvar SNL_SCHEMA = "${id}";\n`;

// --check：CI 用。改了 lib/content 却忘了重新 stamp，就不让过
if (process.argv.includes("--check")) {
  const cur = existsSync(out) ? readFileSync(out, "utf8") : "";
  const m = cur.match(/SNL_SCHEMA = "([^"]+)"/);
  if (m && m[1] === id) { console.log("✓ schema", id); process.exit(0); }
  console.error(`✗ build.js 里的 schema 是 ${m ? m[1] : "(缺失)"}，代码算出来是 ${id}`);
  console.error("  跑 node tools/stamp.mjs 并提交 extension/build.js");
  process.exit(1);
}

writeFileSync(out, next);
console.log("schema", id);
