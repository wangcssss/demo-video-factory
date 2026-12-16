#!/usr/bin/env node
// 配音+字幕合成器：node compose.mjs out/<id> [voice]
// 依赖：python3 -m edge_tts、@ffmpeg-installer ffmpeg（含 libass）
// timeline.json 已带 dur/t0/t1 时直接复用 make.mjs 预合成的 mp3
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { FF, getDur } from './ff.mjs'

const dir = process.argv[2]
if (!dir) { console.error('用法: node compose.mjs out/<id> [voice] [bgm] [bgmVolume]'); process.exit(1) }
const voice = process.argv[3] || 'zh-CN-YunxiNeural'
const bgm = process.argv[4] || ''
const bgmLufs = Number(process.argv[5] || -30)   // 音乐标准化目标响度，比人声低约 12dB
const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'))
if (!tl.length) { console.error('timeline.json 无解说句'); process.exit(1) }
let W = 1480, H = 860
try { const m = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); W = m.width || W; H = m.height || H } catch {}

// 逐句响度对齐目标：edge-tts 逐句合成的原生 mean_volume 有 ~1-3dB 波动，
// 不对齐的话整片人声一句大一句小。测量每句 mp3 后补增益，纯增益不改变时长。
const TARGET_MEAN = -24   // dB，实测云希音色旁白 mean 约 -25 ~ -27
console.log(`[${path.basename(dir)}] 逐句配音+响度对齐（${voice}，目标 mean ${TARGET_MEAN}dB，已存在的 mp3 直接复用）`)
for (let i = 0; i < tl.length; i++) {
  const mp3 = path.join(dir, `s${i}.mp3`)
  if (!fs.existsSync(mp3)) {
    execFileSync('python3', ['-m', 'edge_tts', '--voice', voice, '--text', tl[i].text, '--write-media', mp3], { stdio: ['ignore', 'pipe', 'pipe'] })
  }
  tl[i].dur = tl[i].dur || getDur(mp3)
  const det = spawnSync(FF, ['-i', mp3, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
  const mean = parseFloat((det.match(/mean_volume: ([\-\d.]+) dB/) || [])[1])
  const gain = Number.isFinite(mean) ? Math.max(-8, Math.min(8, TARGET_MEAN - mean)) : 0
  tl[i]._gain = gain
  const tag = Number.isFinite(mean) ? `${gain >= 0 ? '+' : ''}${gain.toFixed(1)}dB` : '跳过(测不到响度)'
  console.log(`  s${i}: ${tl[i].dur.toFixed(2)}s @${tl[i].t0.toFixed(1)}s  ${tag}  ${tl[i].text.slice(0, 18)}…`)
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
const fontSize = Math.round(H / 25.3)
// 字幕最多几行 → 暗带要多高。写死百分比会在长句上露馅（3 行字幕盖到画面内容）
const perLineGuess = Math.max(16, Math.round(W / 43))
const maxLines = Math.max(...tl.map(e => Math.ceil([...e.text].length / perLineGuess)))
const barH = Math.min(
  Math.round(H * 0.32),
  Math.max(Math.round(H * 0.13), Math.round(maxLines * fontSize * 1.28 + 56))
)
const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0
[V4 Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,PingFang SC,${fontSize},&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,-1,0,0,0,100,100,0,0,1,2,1,2,40,40,42,1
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
const bgmIdx = tl.length + 1
if (bgm) args.push('-stream_loop', '-1', '-i', bgm)

const fc = []
for (let i = 0; i < tl.length; i++) {
  const ms = Math.round(tl[i].t0 * 1000)
  const g = (tl[i]._gain ?? 0).toFixed(2)
  fc.push(`[${i + 1}:a]volume=${g}dB,adelay=${ms}|${ms}[a${i}]`)
}
const mixIn = tl.map((_, i) => `[a${i}]`).join('')
// normalize=0 必须加：adelay 错峰排布的流要到结尾才 EOF，amix 默认归一化会把
// 前面的句子压到 1/N 音量、随流结束逐渐恢复，成片表现为「旁白音量越播越大」
fc.push(`${mixIn}amix=inputs=${tl.length}:duration=longest:dropout_transition=0:normalize=0[voice]`)

if (bgm) {
  // 背景音乐：循环到视频长度 → 压到极低 → 首尾淡入淡出 → 人声出现时自动让位（ducking）
  const dur = getDur(path.join(dir, 'raw.webm')) || 60
  const fadeOutAt = Math.max(0, dur - 2.5)
  fc.push('[voice]asplit=2[vm][vk]')
  fc.push(
    `[${bgmIdx}:a]loudnorm=I=${bgmLufs}:TP=-3:LRA=11,` +
    `aresample=24000,aformat=sample_fmts=fltp:channel_layouts=mono,` +
    `afade=t=in:st=0:d=1.5,afade=t=out:st=${fadeOutAt.toFixed(2)}:d=2.5[bgmv]`
  )
  fc.push('[bgmv][vk]sidechaincompress=threshold=0.08:ratio=4:attack=20:release=350[bgmd]')
  fc.push('[vm][bgmd]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.9[aout]')
  console.log(`背景音乐：${path.basename(bgm)}  标准化 ${bgmLufs} LUFS  人声出现时自动让位`)
} else {
  fc.push('[voice]alimiter=limit=0.9[aout]')
}
args.push(
  '-filter_complex', fc.join(';'),
  '-vf', `drawbox=x=0:y=ih-${barH}:w=iw:h=${barH}:color=black@0.32:t=fill,ass=${assPath.replace(/([\\:,])/g, '\\$1')}`,
  '-map', '0:v', '-map', '[aout]',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
  '-c:a', 'aac', '-b:a', '160k',
  final
)
console.log('ffmpeg 烧字幕+混音 →', final)
execFileSync(FF, args, { stdio: ['ignore', 'ignore', 'inherit'] })
console.log('完成：', final, `(${getDur(final).toFixed(1)}s)`)
