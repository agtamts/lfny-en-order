#!/bin/bash
# 打成可以直接上传 Chrome 应用商店的 zip（manifest.json 位于压缩包根目录）
set -e
cd "$(dirname "$0")"
VERSION=$(python3 -c "import json;print(json.load(open('extension/manifest.json'))['version'])")
OUT="dist/snl-en-order-v${VERSION}.zip"
mkdir -p dist
rm -f "$OUT"
(cd extension && zip -rq "../$OUT" . -x '.*')
echo "built $OUT"
unzip -l "$OUT" | tail -3
