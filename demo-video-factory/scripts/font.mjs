#!/usr/bin/env node
// 字幕字体解析：compose.mjs 与 setup.sh --check 共用，避免两处口径漂移。
// 策略：DVF_SUB_FONT > fontconfig 实际命中 > macOS 已知字体文件探测 > 平台候选链首项。
// 直接运行本文件可打印解析结果，供 shell 侧复用。
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'

const CHAINS = {
  darwin: ['PingFang SC', 'Hiragino Sans GB', 'STHeiti', 'Songti SC'],
  win32: ['Microsoft YaHei', 'Noto Sans CJK SC', 'SimHei'],
  linux: ['Noto Sans CJK SC', 'Source Han Sans CN', 'Microsoft YaHei', 'WenQuanYi Micro Hei'],
}
// macOS 常常没有 fontconfig，无法按族名查询；退化为探测已知安装路径
const DARWIN_PATHS = {
  'PingFang SC': ['/System/Library/Fonts/PingFang.ttc', '/System/Library/Fonts/Supplemental/PingFang.ttc'],
  'Hiragino Sans GB': ['/System/Library/Fonts/Hiragino Sans GB.ttc'],
  STHeiti: ['/System/Library/Fonts/STHeiti Medium.ttc', '/System/Library/Fonts/STHeiti Light.ttc'],
  'Songti SC': ['/System/Library/Fonts/Supplemental/Songti.ttc'],
}

export function pickSubtitleFont() {
  const chain = CHAINS[process.platform] || CHAINS.linux
  // status: ok=首选可用 / fallback=首选不在、用候选链次选 / missing=没校验到任何候选 / unknown=无法校验
  if (process.env.DVF_SUB_FONT) return { name: process.env.DVF_SUB_FONT, why: 'DVF_SUB_FONT 指定', status: 'ok' }

  let listed = null
  try { listed = execFileSync('fc-list', [':', 'family'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch {}
  if (listed !== null) {
    const hit = chain.find(f => listed.includes(f))
    if (hit === chain[0]) return { name: hit, why: 'fontconfig 命中首选', status: 'ok' }
    if (hit) return { name: hit, why: `本机没有 ${chain[0]}，改用 fontconfig 查到的 ${hit}`, status: 'fallback' }
    return { name: chain[0], why: 'fontconfig 里无候选中文字体，字幕可能是方块', status: 'missing' }
  }
  if (process.platform === 'darwin') {
    const hit = chain.find(f => (DARWIN_PATHS[f] || []).some(p => fs.existsSync(p)))
    if (hit === chain[0]) return { name: hit, why: '系统自带', status: 'ok' }
    if (hit) return { name: hit, why: `系统字体目录里没有 ${chain[0]}，回退 ${hit}`, status: 'fallback' }
    return { name: chain[0], why: '系统字体目录未命中候选，依赖 CoreText 兜底', status: 'missing' }
  }
  return { name: chain[0], why: '未装 fontconfig，字体可用性未校验', status: 'unknown' }
}

if (process.argv[1] && process.argv[1].endsWith('font.mjs')) {
  const r = pickSubtitleFont()
  console.log(process.argv[2] === '--name' ? r.name : JSON.stringify(r))
}
