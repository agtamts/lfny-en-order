#!/bin/bash
# 打 Firefox (AMO) 上架包：从 Chrome 版 manifest 派生 Firefox 版
# 差异只有两处：1) 加 browser_specific_settings.gecko.id  2) background 用 event page (scripts) 而非 service_worker
set -e
cd "$(dirname "$0")"

echo "── 1/3 生成缓存版本号 + 回归测试"
node tools/stamp.mjs
node tools/test.mjs | tail -3

ROOT="$(pwd)"
VERSION=$(node -e "console.log(require('./extension/manifest.json').version)")
OUT="$ROOT/dist/lfny-en-order-v${VERSION}-firefox.zip"

echo "── 2/3 派生 Firefox manifest"
rm -rf /tmp/lfny-ff && mkdir -p /tmp/lfny-ff
cp -R "$ROOT"/extension/. /tmp/lfny-ff/
node -e '
const fs = require("fs");
const p = "/tmp/lfny-ff/manifest.json";
const m = JSON.parse(fs.readFileSync(p, "utf8"));
m.browser_specific_settings = {
  gecko: {
    id: "lfny-en-order@agtamts.github.io",
    strict_min_version: "140.0",
    data_collection_permissions: { required: ["none"] }
  }
};
m.background = { scripts: ["background.js"] };   // Firefox MV3 用 event page，不用 service_worker
fs.writeFileSync(p, JSON.stringify(m, null, 2));
console.log("  gecko id:", m.browser_specific_settings.gecko.id, "| background:", JSON.stringify(m.background));
'

echo "── 3/3 打包"
(cd /tmp/lfny-ff && zip -rq "$OUT" . -x '.*' -x '*/.DS_Store')
echo "built $OUT"
unzip -p "$OUT" manifest.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s);console.log("  version:",m.version,"| gecko:",m.browser_specific_settings.gecko.id,"| background:",JSON.stringify(m.background));})'

# 同时输出未打包目录，供 about:debugging 临时载入（Firefox 认 background.scripts，不认 service_worker）
rm -rf "$ROOT/dist/firefox" && cp -R /tmp/lfny-ff "$ROOT/dist/firefox"
echo "unpacked: $ROOT/dist/firefox/  ← about:debugging 载入这里的 manifest.json"
