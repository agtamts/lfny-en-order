#!/bin/bash
# 打包成可直接上传 Chrome 应用商店的 zip（manifest.json 位于压缩包根目录）
set -e
cd "$(dirname "$0")"

# ---- 预检：商店的硬性限制，提前拦住 ----
python3 - <<'PY'
import json, os, sys
ext = "extension"
m = json.load(open(f"{ext}/manifest.json"))
problems = []

for f in ("manifest.json",):
    json.load(open(f"{ext}/{f}"))                       # 语法
for loc in os.listdir(f"{ext}/_locales"):
    msgs = json.load(open(f"{ext}/_locales/{loc}/messages.json"))
    d = msgs.get("extDesc", {}).get("message", "")
    if len(d) > 132:
        problems.append(f"[{loc}] description {len(d)} chars > 132")

if len(m["name"]) > 45:
    problems.append(f"name {len(m['name'])} chars > 45")
if not m.get("default_locale"):
    problems.append("missing default_locale (needed for __MSG_*)")

need = set(m["content_scripts"][0]["js"]) | {m["background"]["service_worker"], *m["icons"].values()}
missing = [f for f in need if not os.path.exists(f"{ext}/{f}")]
if missing:
    problems.append(f"missing files: {missing}")

if problems:
    print("预检失败：")
    for p in problems: print("  -", p)
    sys.exit(1)
print("预检通过：manifest / locales / 图标 / 依赖文件")
PY

VERSION=$(python3 -c "import json;print(json.load(open('extension/manifest.json'))['version'])")
OUT="dist/snl-en-order-v${VERSION}.zip"
mkdir -p dist
rm -f "$OUT"
(cd extension && zip -rq "../$OUT" . -x '.*' -x '*/.DS_Store')
echo "built $OUT"
unzip -l "$OUT" | tail -3
