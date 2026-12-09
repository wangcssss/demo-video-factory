// 依赖解析：playwright 与 ffmpeg 装在用户级目录（默认 ~/.demo-video/deps），
// 与技能目录解耦：技能升级不丢依赖，技能目录内不带 node_modules。
// 优先级：scripts/node_modules（源码仓库开发态）→ DEPS_DIR → 正常模块解析。
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const DEPS_DIR = process.env.DEMO_VIDEO_DEPS || path.join(os.homedir(), '.demo-video', 'deps')

let cachedPlaywright = null
export async function loadChromium() {
  if (cachedPlaywright) return cachedPlaywright
  for (const from of [here, DEPS_DIR]) {
    try {
      cachedPlaywright = createRequire(path.join(from, 'noop.cjs'))('playwright')
      return cachedPlaywright
    } catch {}
  }
  try {
    cachedPlaywright = await import('playwright')
    return cachedPlaywright
  } catch {}
  throw new Error('未找到 playwright。请先运行: sh <skill目录>/scripts/setup.sh')
}

export function ffmpegCandidates() {
  const platforms = ['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64']
  return [here, DEPS_DIR].flatMap(root =>
    platforms.map(p => path.join(root, 'node_modules/@ffmpeg-installer', p, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')))
}
