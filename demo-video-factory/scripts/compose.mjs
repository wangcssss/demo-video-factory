#!/usr/bin/env node
// 配音+字幕合成器：node compose.mjs out/<id> [voice]
// 依赖：python3 -m edge_tts、@ffmpeg-installer ffmpeg（含 libass）
// timeline.json 已带 dur/t0/t1 时直接复用 make.mjs 预合成的 mp3
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { FF, getDur } from './ff.mjs'
import { pickSubtitleFont } from './font.mjs'

const dir = process.argv[2]
if (!dir) { console.error('用法: node compose.mjs out/<id> [voice]'); process.exit(1) }
const voice = process.argv[3] || 'zh-CN-YunxiNeural'
const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'))
if (!tl.length) { console.error('timeline.json 无解说句'); process.exit(1) }
let W = 1480, H = 860
try { const m = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); W = m.width || W; H = m.height || H } catch {}

console.log(`[${path.basename(dir)}] 逐句配音（${voice}，已存在的 mp3 直接复用）`)
for (let i = 0; i < tl.length; i++) {
  const mp3 = path.join(dir, `s${i}.mp3`)
  if (!fs.existsSync(mp3)) {
    execFileSync('python3', ['-m', 'edge_tts', '--voice', voice, '--text', tl[i].text, '--write-media', mp3], { stdio: ['ignore', 'pipe', 'pipe'] })
  }
  tl[i].dur = tl[i].dur || getDur(mp3)
  console.log(`  s${i}: ${tl[i].dur.toFixed(2)}s @${tl[i].t0.toFixed(1)}s  ${tl[i].text.slice(0, 18)}…`)
}

const assPath = path.join(dir, 'timeline.ass')
function esc(t) { return t.replace(/[{}]/g, '') }
function wrap(t) {
  const perLine = Math.max(16, Math.round(W / 43))
  const chars = [...t]
  const lines = []
  for (let i = 0; i < chars.length; i += perLine) lines.push(chars.slice(i, perLine + i).join(''))
  return lines.join('\\N')
}
function ts(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`
}
// 字幕字体按平台回退：不能假设本机有苹方，缺中文字体 = 满屏方块
const subFont = pickSubtitleFont()
console.log(`字幕字体: ${subFont.name}（${subFont.why}）`)

const fontSize = Math.round(H / 25.3)
const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0
[V4 Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,${subFont.name},${fontSize},&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,-1,0,0,0,100,100,0,0,1,2,1,2,40,40,42,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`
let body = ''
for (const e of tl) {
  const start = e.t0
  const end = Math.min(start + e.dur + 0.35, e.t1 + 0.35)
  body += `Dialogue: 0,${ts(start)},${ts(end)},Sub,,0,0,0,,${esc(wrap(e.text))}\n`
}
fs.writeFileSync(assPath, header + body)

const final = path.join(dir, 'final.mp4')
const args = ['-y', '-i', path.join(dir, 'raw.webm')]
for (let i = 0; i < tl.length; i++) args.push('-i', path.join(dir, `s${i}.mp3`))
const fc = []
for (let i = 0; i < tl.length; i++) {
  const ms = Math.round(tl[i].t0 * 1000)
  fc.push(`[${i + 1}:a]adelay=${ms}|${ms}[a${i}]`)
}
const mixIn = tl.map((_, i) => `[a${i}]`).join('')
fc.push(`${mixIn}amix=inputs=${tl.length}:duration=longest:dropout_transition=0,alimiter=limit=0.9[aout]`)
args.push(
  '-filter_complex', fc.join(';'),
  '-vf', `ass=${assPath.replace(/([\\:,])/g, '\\$1')}`,
  '-map', '0:v', '-map', '[aout]',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
  '-c:a', 'aac', '-b:a', '160k',
  final
)
console.log('ffmpeg 烧字幕+混音 →', final)
execFileSync(FF, args, { stdio: ['ignore', 'ignore', 'inherit'] })
console.log('完成：', final, `(${getDur(final).toFixed(1)}s)`)
