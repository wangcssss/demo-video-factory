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

// 探测录屏开头空白/加载画面时长：返回第一个「有内容」帧的时间（秒），没有则 0。
// 原理：Playwright 录制的 raw.webm 开头是 about:blank/页面加载前的纯色空白（实测 0~0.76s，首帧还可能是花屏）；
// 用 ffmpeg entropy 逐帧算归一化熵，空白帧极低（实测 0~0.12），界面渲染后明显升高（0.2+）。
// 取连续 2 帧超过阈值的第一帧时间作为裁剪起点，避免把单帧闪烁当内容。
export function detectTrimStart(file, { maxScan = 6, threshold = 0.16 } = {}) {
  let out = ''
  try {
    out = execFileSync(FF, ['-hide_banner', '-i', file, '-t', String(maxScan),
      '-vf', 'entropy,metadata=print:file=-', '-f', 'null', '-'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 })
  } catch (e) { out = e.stdout?.toString() || '' }
  const frames = []
  let cur = null, val = null
  for (const line of out.split('\n')) {
    const m = line.match(/pts_time:([\d.]+)/)
    if (m) {
      if (cur !== null) frames.push({ t: cur, e: val ?? 0 })
      cur = parseFloat(m[1]); val = null; continue
    }
    const ey = line.match(/normalized_entropy\.normal\.Y=([\d.]+)/)
    if (ey) { val = parseFloat(ey[1]); continue }
    const er = line.match(/normalized_entropy\.normal\.R=([\d.]+)/)
    if (er && val === null) val = parseFloat(er[1])
  }
  if (cur !== null) frames.push({ t: cur, e: val ?? 0 })
  for (let i = 0; i < frames.length - 1; i++) {
    if (frames[i].e >= threshold && frames[i + 1].e >= threshold) return i === 0 ? 0 : frames[i].t
  }
  return 0
}
