#!/bin/bash
# 打 Chrome Web Store 上架包：先跑回归测试，再做格式预检
set -e
cd "$(dirname "$0")"

echo "── 1/4 生成缓存版本号（按 lib.js + content.js 内容）"
node tools/stamp.mjs
if ! git diff --quiet -- extension/build.js; then
  echo "✗ extension/build.js 变了：匹配/分类逻辑改动过，缓存会自动失效。"
  echo "  先 git commit 再打包，免得包里是未提交状态。"
  git --no-pager diff --stat -- extension/build.js
  exit 1
fi

echo "── 2/4 回归测试（fixtures）"
node tools/test.mjs

echo "── 3/4 上架格式预检"
python3 - <<'PY'
import json, os, sys
ext = "extension"
m = json.load(open(f"{ext}/manifest.json"))
problems = []
for loc in os.listdir(f"{ext}/_locales"):
    d = json.load(open(f"{ext}/_locales/{loc}/messages.json")).get("extDesc", {}).get("message", "")
    if len(d) > 132:
        problems.append(f"[{loc}] description {len(d)} chars > 132")
if len(m["name"]) > 45:
    problems.append(f"name {len(m['name'])} chars > 45")
if not m.get("default_locale"):
    problems.append("missing default_locale")
need = set(m["content_scripts"][0]["js"]) | {m["background"]["service_worker"], *m["icons"].values()}
missing = [f for f in need if not os.path.exists(f"{ext}/{f}")]
if missing:
    problems.append(f"missing files: {missing}")
if problems:
    print("预检失败：")
    for p in problems: print("  -", p)
    sys.exit(1)
print("  manifest / locales / 图标 / 依赖文件 都齐")
PY

# 隐私政策漂移检查：只警告不阻塞（无 gh / 离线时自然跳过）
if command -v gh >/dev/null 2>&1; then
  node tools/sync-privacy.mjs --check || echo "  ⚠ 商店用的隐私政策 gist 与 PRIVACY.md 不一致，跑 node tools/sync-privacy.mjs"
fi

echo "── 4/4 打包"
VERSION=$(python3 -c "import json;print(json.load(open('extension/manifest.json'))['version'])")
OUT="dist/snl-en-order-v${VERSION}.zip"
mkdir -p dist
rm -f "$OUT"
(cd extension && zip -rq "../$OUT" . -x '.*' -x '*/.DS_Store')
echo "built $OUT"
unzip -l "$OUT" | tail -3
