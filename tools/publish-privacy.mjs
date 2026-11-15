// 把 docs/privacy.html 发布到公开的隐私政策仓库（GitHub Pages）
//   node tools/publish-privacy.mjs          推送并验证线上内容
//   node tools/publish-privacy.mjs --check  只比对线上与本地，不一致退出码 1
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ROOT } from "./lib.mjs";

const REPO = process.env.SNL_POLICY_REPO || "agtamts/lfny-en-order-policy";
const LIVE = process.env.SNL_POLICY_URL || "https://agtamts.github.io/lfny-en-order-policy/";
const FILE = "index.html";
const CHECK = process.argv.includes("--check");
const SENTINEL = "does not collect";

const local = readFileSync(path.join(ROOT, "docs/privacy.html"), "utf8");
const norm = s => (s || "").replace(/\r\n/g, "\n").trim();

function live() {
  try {
    return execFileSync("curl", ["-sL", "-H", "Cache-Control: no-cache", `${LIVE}?t=${Date.now()}`],
      { maxBuffer: 8 * 1024 * 1024 }).toString();
  } catch (e) { return ""; }
}

const online = live();
const upToDate = norm(online) === norm(local);

if (CHECK) {
  if (upToDate) { console.log("✓ 线上隐私政策与 docs/privacy.html 一致"); process.exit(0); }
  console.log(online.includes(SENTINEL)
    ? "✗ 线上内容与 docs/privacy.html 不一致 —— 跑 node tools/publish-privacy.mjs"
    : `✗ ${LIVE} 取不到政策正文（${online.length} 字节）`);
  process.exit(1);
}

if (upToDate) { console.log("✓ 线上已是最新，无需推送"); process.exit(0); }

const sha = execFileSync("gh", ["api", `/repos/${REPO}/contents/${FILE}`, "--jq", ".sha"]).toString().trim();
const body = JSON.stringify({
  message: "sync privacy policy from the extension repo",
  content: Buffer.from(local, "utf8").toString("base64"),
  sha,
});
execFileSync("gh", ["api", "-X", "PUT", `/repos/${REPO}/contents/${FILE}`, "--input", "-"],
  { input: body, stdio: ["pipe", "ignore", "inherit"] });

// Pages 构建通常 20–60 秒，轮询验证
for (let i = 0; i < 12; i++) {
  await new Promise(r => setTimeout(r, 10000));
  if (norm(live()) === norm(local)) {
    console.log("✓ 已发布并验证：" + LIVE);
    process.exit(0);
  }
  process.stdout.write(".");
}
console.log("\n✗ 已推送但线上还没更新，稍后再跑 --check 确认");
process.exit(1);
