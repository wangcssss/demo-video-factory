#!/bin/sh
# demo-video-factory 依赖安装（幂等，可重复执行）
# 依赖装到用户级目录（默认 ~/.demo-video/deps，可用 DEMO_VIDEO_DEPS 覆盖），
# 技能升级不丢依赖；录屏复用本机 Chrome（playwright channel:'chrome'），不下载浏览器。
# 镜像源默认国内（npmmirror / 清华 pip），可用 NPM_REGISTRY / PIP_INDEX_URL 覆盖。
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
DEPS="${DEMO_VIDEO_DEPS:-$HOME/.demo-video/deps}"
NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}"
PIP_INDEX_URL="${PIP_INDEX_URL:-https://pypi.tuna.tsinghua.edu.cn/simple}"
mkdir -p "$DEPS"
cp "$DIR/package.json" "$DEPS/package.json"

if [ ! -d "$DEPS/node_modules/playwright" ] || [ ! -d "$DEPS/node_modules/@ffmpeg-installer" ]; then
  echo "[1/2] npm install playwright + ffmpeg（npmmirror）→ $DEPS"
  npm install --prefix "$DEPS" --registry="$NPM_REGISTRY"
else
  echo "[1/2] node 依赖已就绪（$DEPS）"
fi

if ! python3 -m edge_tts --version >/dev/null 2>&1; then
  echo "[2/2] pip install edge-tts（清华源）…"
  python3 -m pip install --user edge-tts -i "$PIP_INDEX_URL"
else
  echo "[2/2] edge-tts 已就绪"
fi

echo "完成。下一步: node \"$DIR/make.mjs\" <项目>/scenarios/<id>.mjs"
