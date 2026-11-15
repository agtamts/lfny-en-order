// 按 lib.js / content.js 的内容算缓存版本号，写进 extension/build.js
// 目的：改了匹配或分类逻辑，旧顺序缓存自动作废（不用记得手动 +1）
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const h = createHash("sha256");
for (const f of ["extension/lib.js", "extension/content.js"]) h.update(readFileSync(path.join(root, f)));
const id = h.digest("hex").slice(0, 12);

const out = path.join(root, "extension/build.js");
writeFileSync(out, `// 自动生成（tools/stamp.mjs），勿手改\nvar SNL_SCHEMA = "${id}";\n`);
console.log("schema", id);
