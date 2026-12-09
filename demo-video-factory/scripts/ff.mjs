// 解析 ffmpeg 二进制：优先源码目录/用户级依赖目录的平台包，其次 PATH；并提供时长探测
import path from 'node:path'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { ffmpegCandidates } from './deps.mjs'

export const FF = ffmpegCandidates().find(p => fs.existsSync(p)) || 'ffmpeg'

export function getDur(file) {
  let s = ''
  try {
    execFileSync(FF, ['-i', file], { stdio: ['ignore', 'ignore', 'pipe'] })
  } catch (e) { s = e.stderr?.toString() || '' }
  const m = s.match(/Duration:\s+(\d+):(\d+):(\d+\.\d+)/)
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0
}
