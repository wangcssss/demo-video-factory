#!/usr/bin/env node
// 音画抽帧校验：node qa-frames.mjs out/<id>
// 按 timeline.json 每句旁白的中点从 final.mp4 抽帧到 out/<id>/qa/，并打印 帧↔旁白 对照清单
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { FF } from './ff.mjs'

const dir = process.argv[2]
if (!dir) { console.error('用法: node qa-frames.mjs out/<id>'); process.exit(1) }
const final = path.join(dir, 'final.mp4')
if (!fs.existsSync(final)) { console.error('缺少 final.mp4，请先跑 make.mjs'); process.exit(1) }
const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'))
const qa = path.join(dir, 'qa')
fs.mkdirSync(qa, { recursive: true })
for (let i = 0; i < tl.length; i++) {
  const mid = (tl[i].t0 + Math.max(tl[i].t1, tl[i].t0 + tl[i].dur)) / 2
  const png = path.join(qa, `qa${String(i + 1).padStart(2, '0')}.png`)
  execFileSync(FF, ['-y', '-ss', mid.toFixed(2), '-i', final, '-frames:v', '1', png], { stdio: ['ignore', 'ignore', 'ignore'] })
  console.log(`${png} | t=${mid.toFixed(1)}s | ${tl[i].text}`)
}
console.log(`\n共 ${tl.length} 帧。逐帧 Read 图片，核对旁白声称 vs 画面元素。`)
