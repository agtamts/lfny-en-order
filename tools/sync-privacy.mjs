// 把 PRIVACY.md 同步到公开 gist（商店 Privacy 页用的 URL）
//   node tools/sync-privacy.mjs          推送
//   node tools/sync-privacy.mjs --check  只比对，不一致退出码 1
//
// 内容比对走 GitHub API（权威、不吃 CDN 缓存）；另做一次 raw 取样提示 CDN 是否已更新。
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ROOT } from "./lib.mjs";

const GIST_ID = process.env.SNL_GIST_ID || "b9b552818a2d8ae9dc7acd6d506abedc";
const FILE = "PRIVACY.md";
const LOCAL = readFileSync(path.join(ROOT, FILE), "utf8");
const CHECK = process.argv.includes("--check");

const norm = s => (s || "").replace(/\r\n/g, "\n").trim();
const apiContent = () => execFileSync("gh",
  ["api", `/gists/${GIST_ID}`, "--jq", `.files["${FILE}"].content`],
  { maxBuffer: 8 * 1024 * 1024 }).toString();
const rawContent = () => execFileSync("curl",
  ["-sL", `https://gist.githubusercontent.com/agtamts/${GIST_ID}/raw?t=${Date.now()}`],
  { maxBuffer: 8 * 1024 * 1024 }).toString();

const remote = apiContent();
if (norm(remote) === norm(LOCAL)) {
  const rawOk = norm(rawContent()) === norm(LOCAL);
  console.log("✓ gist 与 PRIVACY.md 一致" + (rawOk ? "" : "（raw CDN 可能还在缓存，几分钟后生效）"));
  process.exit(0);
}

if (CHECK) {
  console.log("✗ gist 与 PRIVACY.md 不一致 —— 跑 node tools/sync-privacy.mjs 同步");
  console.log(`  本地 ${LOCAL.length} 字节 / gist ${remote.length} 字节`);
  process.exit(1);
}

execFileSync("gh", ["api", "-X", "PATCH", `/gists/${GIST_ID}`, "--input", "-"],
  { input: JSON.stringify({ files: { [FILE]: { content: LOCAL } } }), stdio: ["pipe", "ignore", "inherit"] });

const after = apiContent();
if (norm(after) !== norm(LOCAL)) {
  console.log("✗ 推送后内容仍不一致，检查权限");
  process.exit(1);
}
const rawOk = norm(rawContent()) === norm(LOCAL);
console.log("✓ 已同步到 gist" + (rawOk ? "" : "（raw CDN 稍后生效）"));
