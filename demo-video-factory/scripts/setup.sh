#!/bin/sh
# demo-video-factory 依赖安装 / 环境体检（幂等，可重复执行）
#   sh setup.sh          安装依赖
#   sh setup.sh --check  只体检不安装；缺什么给一条可复制的修复命令，缺必需项时退出码非 0
# 默认走国内镜像加速；海外环境用 NPM_REGISTRY / PIP_INDEX_URL 覆盖
DIR="$(cd "$(dirname "$0")" && pwd)"
DEPS="${DEMO_VIDEO_DEPS:-$HOME/.demo-video/deps}"
NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}"
PIP_INDEX_URL="${PIP_INDEX_URL:-https://pypi.tuna.tsinghua.edu.cn/simple}"

MODE="${1:-install}"
if [ "$MODE" != "--check" ] && [ "$MODE" != "install" ]; then
  echo "用法: sh setup.sh [--check]"; exit 2
fi

ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; MISSING="$MISSING\n       可选：$2"; }
bad()  { printf '  \033[31m✗\033[0m %s\n' "$1"; NEED="$NEED\n       修复：$2"; FAIL=$((FAIL + 1)); }

check_env() {
  # ---- 必需：跑通录制的硬依赖 ----
  if command -v node >/dev/null 2>&1; then
    if node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' 2>/dev/null; then
      ok "node $(node -v)"
    else
      bad "node $(node -v) 低于 20（管线用了 node: 前缀与顶层 await）" "升级 Node 到 20+：https://nodejs.org 或 brew install node@22"
    fi
  else
    bad "未找到 node" "brew install node   # 或从 https://nodejs.org 安装 LTS"
  fi

  if command -v python3 >/dev/null 2>&1; then
    ok "python3 $(python3 -V 2>&1 | sed 's/Python //')"
  else
    bad "未找到 python3（edge-tts 靠它跑）" "brew install python3   # 或 xcode-select --install"
  fi

  if command -v npm >/dev/null 2>&1; then
    ok "npm $(npm -v)"
  else
    bad "未找到 npm" "随 Node 一起安装：brew install node"
  fi

  # Chrome：make.mjs 用 channel:'chrome'，必须本机有真 Chrome（不能只有 Chromium）
  CHROME=""
  case "$(uname -s)" in
    Darwin) [ -d "/Applications/Google Chrome.app" ] && CHROME="/Applications/Google Chrome.app" ;;
    Linux)
      for c in google-chrome-stable google-chrome chromium chromium-browser; do
        command -v "$c" >/dev/null 2>&1 && { CHROME=$(command -v "$c"); break; }
      done ;;
    *) CHROME="skip" ;;
  esac
  if [ "$CHROME" = "skip" ]; then
    warn "未能自动确认本机 Chrome（非 mac/Linux）" "确认存在 Google Chrome；只有 Chromium 时需把 make.mjs 的 channel 改掉"
  elif [ -n "$CHROME" ]; then
    ok "Google Chrome $CHROME"
  else
    bad "未找到 Google Chrome（录制用 channel:'chrome'，Chromium 不行）" "brew install --cask google-chrome"
  fi

  if [ -f "$DEPS/node_modules/playwright/index.js" ] || [ -d "$DEPS/node_modules/playwright" ]; then
    ok "playwright（$DEPS）"
  else
    bad "playwright 未装到 $DEPS" "sh $DIR/setup.sh"
  fi

  FF=""
  for c in "$DEPS"/node_modules/@ffmpeg-installer/*/ffmpeg; do
    [ -x "$c" ] && { FF="$c"; break; }
  done
  [ -z "$FF" ] && command -v ffmpeg >/dev/null 2>&1 && FF=$(command -v ffmpeg)
  if [ -n "$FF" ]; then
    ok "ffmpeg $FF"
  else
    bad "未找到 ffmpeg 二进制（烧字幕与混音靠它）" "sh $DIR/setup.sh   # 装 @ffmpeg-installer；或 brew install ffmpeg"
  fi

  if command -v python3 >/dev/null 2>&1 && python3 -m edge_tts --help >/dev/null 2>&1; then
    ok "edge-tts（$(python3 -m edge_tts --version 2>&1 | head -1)）"
  else
    bad "edge-tts 未安装" "python3 -m pip install --user --break-system-packages edge-tts -i $PIP_INDEX_URL"
  fi

  # ---- 可选：影响成片质量但不阻断运行 ----
  FONTJSON=""
  command -v node >/dev/null 2>&1 && FONTJSON=$(node "$DIR/font.mjs" 2>/dev/null)
  if [ -z "$FONTJSON" ]; then
    warn "无法解析字幕字体（node 不可用？）" "修复后重跑体检，或设 DVF_SUB_FONT=<已装中文字体名>"
  else
    FNAME=$(printf '%s' "$FONTJSON" | sed -n 's/.*"name":"\([^"]*\)".*/\1/p')
    FSTATUS=$(printf '%s' "$FONTJSON" | sed -n 's/.*"status":"\([^"]*\)".*/\1/p')
    FWHY=$(printf '%s' "$FONTJSON" | sed -n 's/.*"why":"\([^"]*\)".*/\1/p')
    case "$FSTATUS" in
      ok)      ok "字幕字体：$FNAME（$FWHY）" ;;
      fallback) warn "字幕字体回退：$FNAME（$FWHY）" "观感与首选略有差异属正常；要统一观感就装该字体，或设 DVF_SUB_FONT=<已装中文字体名>" ;;
      unknown) warn "字幕字体 $FNAME 未校验：$FWHY" "安装 fontconfig 或确认系统已装中文字体" ;;
      *)       warn "字幕字体 $FNAME：$FWHY" "装中文字体：sudo apt install fonts-noto-cjk   # 或设 DVF_SUB_FONT=<已装字体名>" ;;
    esac
  fi

  printf '  · 正在试探 Edge TTS 连通性（只发一行探测文本）…\n'
  if command -v python3 >/dev/null 2>&1 && python3 -m edge_tts --text 测试 --write-media "${TMPDIR:-/tmp}/dvf-tts-probe.mp3" >/dev/null 2>&1; then
    rm -f "${TMPDIR:-/tmp}/dvf-tts-probe.mp3"
    ok "Edge TTS 可访问"
  else
    warn "Edge TTS 请求失败（网络受限？企业代理？端点变更？）" "先确认能访问 msedge 相关域名；配音不可用时录制会直接失败"
  fi

  printf '\n'
  if [ -n "$NEED" ]; then printf '缺必需项，按下面命令补齐：%b\n\n' "$NEED"; fi
  if [ -n "$MISSING" ]; then printf '建议处理：%b\n\n' "$MISSING"; fi
  if [ "$FAIL" -gt 0 ]; then
    printf '体检结果：%d 项必需依赖缺失。\n' "$FAIL"
    return 1
  fi
  printf '体检通过，可以开始录制。\n'
  return 0
}

if [ "$MODE" = "--check" ]; then
  FAIL=0; NEED=""; MISSING=""
  check_env
  exit $?
fi

set -e
mkdir -p "$DEPS"
if [ ! -d "$DEPS/node_modules/playwright" ]; then
  printf '==> 安装 playwright + ffmpeg 到 %s\n' "$DEPS"
  ( cd "$DEPS" && npm init -y >/dev/null 2>&1 || true )
  ( cd "$DEPS" && npm install playwright @ffmpeg-installer/ffmpeg --registry="$NPM_REGISTRY" )
fi
if ! python3 -m edge_tts --help >/dev/null 2>&1; then
  printf '==> 安装 edge-tts\n'
  python3 -m pip install --user --break-system-packages edge-tts -i "$PIP_INDEX_URL" \
    || python3 -m pip install --user edge-tts -i "$PIP_INDEX_URL"
fi
printf '==> 依赖就绪\n'
printf '    浏览器复用本机 Chrome（make.mjs 用 channel:chrome，无需下载）\n'
printf '    环境变量：NODE_PATH=%s\n' "$DEPS/node_modules"
printf '    建议顺手跑一次体检：sh %s/setup.sh --check\n' "$DIR"
