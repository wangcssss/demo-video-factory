#!/usr/bin/env node
// 配音驱动录屏流水线：node <skill>/scripts/make.mjs <scenario.mjs> [voice]
// ① 预合成全部解说拿到精确句长 ② 每步画面停留 = max(操作耗时, 音频+tail)，结构上杜绝人声重叠
// ③ 录制完成后调用 compose.mjs 复用 mp3 烧 ASS 字幕并混音 → out/<id>/final.mp4
// 场景文件里的 ops 见 templates/scenario.mjs；输出目录在当前工作目录的 out/<id>/
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { FF, getDur } from './ff.mjs'
import { loadChromium } from './deps.mjs'

const { chromium } = await loadChromium()

const here = path.dirname(fileURLToPath(import.meta.url))
const scenFile = process.argv[2]
const voice = process.argv[3] || 'zh-CN-YunxiNeural'
if (!scenFile) { console.error('用法: node make.mjs <scenario.mjs> [voice]'); process.exit(1) }
const scen = (await import(path.resolve(scenFile))).default
const outDir = path.resolve('out', scen.id)
// 登录态 profile 放系统临时目录，录制结束即删；不落项目、不进仓库
const profileDir = process.env.DVF_PROFILE_DIR || path.join(os.tmpdir(), 'demo-video', 'profiles', scen.id)
process.on('exit', () => { try { fs.rmSync(profileDir, { recursive: true, force: true }) } catch {} })

const gitignore = path.join(path.dirname(outDir), '.gitignore')
fs.mkdirSync(path.dirname(outDir), { recursive: true })
if (!fs.existsSync(gitignore)) fs.writeFileSync(gitignore, '*\n# demo-video-factory：录屏产物不入库，成片归档到 视频/\n')
fs.rmSync(profileDir, { recursive: true, force: true })

// 重录不删旧片：有成片就整体移入 旧版/<时间戳>/；没有成片（上次中断）则清掉半成品，避免新旧素材混录
if (fs.existsSync(outDir)) {
  const stale = fs.readdirSync(outDir).filter(f => f !== '旧版' && f !== '.gitignore')
  if (fs.existsSync(path.join(outDir, 'final.mp4'))) {
    const archive = path.join(outDir, '旧版', new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'))
    fs.mkdirSync(archive, { recursive: true })
    for (const f of stale) fs.renameSync(path.join(outDir, f), path.join(archive, f))
    console.log(`[${scen.id}] 上一版成片已归档 → ${archive}`)
  } else {
    for (const f of stale) fs.rmSync(path.join(outDir, f), { recursive: true, force: true })
  }
}
fs.mkdirSync(path.join(outDir, 'webm'), { recursive: true })
fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify({ id: scen.id, width: scen.width, height: scen.height, voice }))

// ① 预合成解说
const lines = scen.steps.filter(s => s.narration)
console.log(`[${scen.id}] 预合成 ${lines.length} 句解说（${voice}）`)
if (lines.length) {
  console.log(`  ↓ 以下旁白文本将发送到 Microsoft Edge TTS（仅文本出境；商用成片请自行确认音色授权）`)
  for (const step of lines) console.log(`    · ${step.narration}`)
  console.log(`  ↑ 旁白若引用屏幕上的真实客户名、单号、手机号，即为业务数据出境，先脱敏再录`)
}
let li = 0
for (const step of scen.steps) {
  if (!step.narration) continue
  const mp3 = path.join(outDir, `s${li}.mp3`)
  execFileSync('python3', ['-m', 'edge_tts', '--voice', voice, '--text', step.narration, '--write-media', mp3], { stdio: ['ignore', 'pipe', 'pipe'] })
  step._dur = getDur(mp3)
  console.log(`  s${li}: ${step._dur.toFixed(2)}s  ${step.narration.slice(0, 16)}…`)
  li++
}

// ② 配音驱动录制

// 画面聚焦：聚焦环/聚光遮罩画在 body 下的 fixed 覆盖层，不改目标元素样式、不受祖先 overflow:hidden 裁剪；
// 每 80ms 按选择器重新定位，元素重渲染或滚动后自动跟上
const focusTrackers = new Map()

function focusCss() {
  let css = '#dvf-overlay{position:fixed;inset:0;pointer-events:none;z-index:2147483646}\n#dvf-overlay>div{position:absolute;inset:0}\n'
  const hl = focusTrackers.get('highlight')
  if (hl) {
    css += `.dvf-hl{position:absolute;box-sizing:border-box;border:3px solid ${hl.color}}\n`
    if (hl.pulse) {
      css += `.dvf-hl{animation:dvf-pulse 1.4s ease-in-out infinite}\n@keyframes dvf-pulse{0%,100%{box-shadow:0 0 0 4px color-mix(in srgb,${hl.color} 38%,transparent)}50%{box-shadow:0 0 0 12px color-mix(in srgb,${hl.color} 14%,transparent)}}\n`
    }
  }
  const sp = focusTrackers.get('spotlight')
  if (sp) css += `.dvf-spot{position:absolute;box-shadow:0 0 0 9999px rgba(15,23,42,${sp.dim})}\n`
  return css
}

function syncFocusInPage({ kind, boxes, css }) {
  if (!document.body) return
  let style = document.getElementById('dvf-focus-style')
  if (!style) { style = document.createElement('style'); style.id = 'dvf-focus-style'; document.head.appendChild(style) }
  if (style.textContent !== css) style.textContent = css
  let root = document.getElementById('dvf-overlay')
  if (!root) { root = document.createElement('div'); root.id = 'dvf-overlay'; document.body.appendChild(root) }
  let layer = document.getElementById(`dvf-layer-${kind}`)
  if (!layer) { layer = document.createElement('div'); layer.id = `dvf-layer-${kind}`; root.appendChild(layer) }
  while (layer.children.length > boxes.length) layer.lastChild.remove()
  while (layer.children.length < boxes.length) {
    const box = document.createElement('div')
    box.className = kind === 'highlight' ? 'dvf-hl' : 'dvf-spot'
    layer.appendChild(box)
  }
  boxes.forEach((b, i) => {
    layer.children[i].style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;border-radius:${b.r}px`
  })
}

async function syncFocus(page, kind) {
  const t = focusTrackers.get(kind)
  if (!t || t.busy) return
  t.busy = true
  try {
    const pad = kind === 'highlight' ? 4 : 0
    const boxes = []
    for (const s of t.selectors) {
      const rects = await page.locator(s).evaluateAll(els => els.map(el => {
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, w: r.width, h: r.height, r: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 }
      }))
      for (const b of rects) if (b.w > 0 && b.h > 0) boxes.push({ x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2, r: b.r + pad })
    }
    await page.evaluate(syncFocusInPage, { kind, boxes, css: focusCss() })
  } catch {} finally { t.busy = false }
}

function stopFocus(kind) {
  const t = focusTrackers.get(kind)
  if (!t) return
  clearInterval(t.timer)
  focusTrackers.delete(kind)
}

async function startFocus(page, kind, arg) {
  const cfg = arg && typeof arg === 'object' && !Array.isArray(arg) ? arg : { selector: arg }
  const selectors = [].concat(cfg.selector ?? [])
  if (!selectors.length || selectors.some(s => typeof s !== 'string' || !s.trim())) throw new Error(`${kind} 缺少 selector`)
  for (const s of selectors) if (!(await page.locator(s).count())) throw new Error(`${kind} 未匹配到元素: ${s}`)
  stopFocus(kind)
  focusTrackers.set(kind, {
    selectors,
    color: cfg.color ?? '#f59e0b',
    pulse: cfg.pulse ?? true,
    dim: cfg.dim ?? 0.55,
    busy: false,
    timer: setInterval(() => { syncFocus(page, kind) }, 80)
  })
  await syncFocus(page, kind)
}

// 假光标：CDP 录屏不渲染鼠标指针，用覆盖层画箭头 + 点击涟漪；开启后 click/clickText/fill/selectOption 自动移过去
const CURSOR_MOVE_MS = 350
const CURSOR_CSS = `#dvf-cursor-root{position:fixed;inset:0;pointer-events:none;z-index:2147483647}
#dvf-cursor-root>*{position:absolute;left:0;top:0}
.dvf-cursor{width:24px;height:24px;transition:transform ${CURSOR_MOVE_MS}ms ease-out;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M4 2l14 9.5-6.2 1.3 3.6 7-2.6 1.3-3.6-7L4 18z' fill='%23ffffff' stroke='%23111111' stroke-width='1.4' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat}
.dvf-cursor-ripple{width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:50%;border:2px solid rgba(37,99,235,.9);background:rgba(37,99,235,.15);opacity:0}
.dvf-cursor-ripple.go{animation:dvf-ripple 450ms ease-out}
@keyframes dvf-ripple{0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.5)}}
`
const cursor = { enabled: false, selectors: [], x: 0, y: 0, busy: false, timer: null }

function syncCursorInPage({ x, y, click, css }) {
  if (!document.body) return
  let style = document.getElementById('dvf-cursor-style')
  if (!style) { style = document.createElement('style'); style.id = 'dvf-cursor-style'; document.head.appendChild(style) }
  if (style.textContent !== css) style.textContent = css
  let root = document.getElementById('dvf-cursor-root')
  if (!root) {
    root = document.createElement('div')
    root.id = 'dvf-cursor-root'
    const ripple = document.createElement('div')
    ripple.className = 'dvf-cursor-ripple'
    const arrow = document.createElement('div')
    arrow.className = 'dvf-cursor'
    root.append(ripple, arrow)
    document.body.appendChild(root)
  }
  root.querySelector('.dvf-cursor').style.transform = `translate(${x - 4}px,${y - 2}px)`
  if (click) {
    const ripple = root.querySelector('.dvf-cursor-ripple')
    ripple.style.left = `${x}px`
    ripple.style.top = `${y}px`
    ripple.classList.remove('go')
    void ripple.offsetWidth
    ripple.classList.add('go')
  }
}

async function syncCursor(page, click = false) {
  if (cursor.busy) return
  cursor.busy = true
  try {
    if (cursor.selectors.length) {
      const pt = await page.locator(cursor.selectors[0]).evaluateAll(els => {
        if (!els.length) return null
        const r = els[0].getBoundingClientRect()
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      })
      if (pt) { cursor.x = pt.x; cursor.y = pt.y }
    }
    await page.evaluate(syncCursorInPage, { x: cursor.x, y: cursor.y, click, css: CURSOR_CSS })
  } catch {} finally { cursor.busy = false }
}

function stopCursor() {
  if (cursor.timer) { clearInterval(cursor.timer); cursor.timer = null }
  cursor.enabled = false
  cursor.selectors = []
}

async function startCursor(page, selectors) {
  cursor.enabled = true
  cursor.selectors = selectors
  if (!cursor.timer) cursor.timer = setInterval(() => { syncCursor(page) }, 80)
  await syncCursor(page)
}

async function pointCursor(page, loc) {
  if (!cursor.enabled) return
  try {
    const target = loc.first()
    await target.waitFor({ state: 'visible', timeout: 5000 })
    const box = await target.boundingBox()
    if (!box) return
    cursor.selectors = []
    cursor.x = box.x + box.width / 2
    cursor.y = box.y + box.height / 2
    await syncCursor(page)
    await page.waitForTimeout(CURSOR_MOVE_MS)
  } catch {}
}

async function clickRipple(page) {
  if (!cursor.enabled) return
  await syncCursor(page, true)
}

async function applyOp(page, op) {
  if (op.goto) {
    stopFocus('highlight'); stopFocus('spotlight')
    cursor.selectors = []
    await page.goto(op.goto, { waitUntil: 'domcontentloaded', timeout: 30000 })
    return
  }
  if (op.cursor !== undefined) {
    if (op.cursor === false) {
      stopCursor()
      await page.evaluate(() => { document.getElementById('dvf-cursor-root')?.remove(); document.getElementById('dvf-cursor-style')?.remove() })
      return
    }
    if (!cursor.enabled) { cursor.x = scen.width / 2; cursor.y = scen.height / 2 }
    if (op.cursor === true) { await startCursor(page, []); return }
    const selectors = [].concat(op.cursor.selector ?? [])
    if (!selectors.length || selectors.some(s => typeof s !== 'string' || !s.trim())) throw new Error('cursor 缺少 selector')
    for (const s of selectors) if (!(await page.locator(s).count())) throw new Error(`cursor 未匹配到元素: ${s}`)
    await startCursor(page, selectors)
    return
  }
  if (op.fill) {
    const loc = page.locator(op.fill.selector)
    await pointCursor(page, loc)
    await loc.fill(op.fill.value)
    return
  }
  if (op.click) {
    const loc = page.locator(op.click)
    await pointCursor(page, loc)
    await loc.first().click()
    await clickRipple(page)
    return
  }
  if (op.clickText) {
    const loc = page.getByText(op.clickText, { exact: op.exact ?? true })
    await pointCursor(page, loc)
    await loc.first().click({ timeout: op.timeout ?? 30000 })
    await clickRipple(page)
    return
  }
  if (op.selectOption) {
    const sel = page.locator(op.selectOption.selector).first()
    await pointCursor(page, sel)
    if (op.selectOption.index !== undefined) {
      const val = await sel.locator('option').nth(op.selectOption.index).getAttribute('value')
      await sel.selectOption({ value: val })
    } else { await sel.selectOption({ label: op.selectOption.label }) }
    await clickRipple(page)
    return
  }
  if (op.waitFor) { await page.locator(op.waitFor).first().waitFor({ timeout: op.timeout ?? 20000 }); return }
  if (op.waitText) { await page.getByText(op.waitText).first().waitFor({ timeout: op.timeout ?? 20000 }); return }
  if (op.wait) { await page.waitForTimeout(op.wait); return }
  if (op.key) { await page.keyboard.press(op.key); return }
  if (op.scroll) {
    await page.evaluate((amt) => {
      const cands = [document.querySelector('main.main'), document.querySelector('.main'), document.querySelector('.content'), document.scrollingElement]
      const el = cands.find(c => c && c.scrollHeight > c.clientHeight + 60) || document.scrollingElement
      el.scrollBy({ top: amt, behavior: 'smooth' })
    }, op.scroll)
    return
  }
  if (op.scrollTo) { await page.locator(op.scrollTo).first().scrollIntoViewIfNeeded(); return }
  if (op.highlight) { await startFocus(page, 'highlight', op.highlight); return }
  if (op.spotlight) { await startFocus(page, 'spotlight', op.spotlight); return }
  if (op.clearFocus) {
    stopFocus('highlight'); stopFocus('spotlight')
    await page.evaluate(() => { document.getElementById('dvf-overlay')?.remove(); document.getElementById('dvf-focus-style')?.remove() })
    return
  }
  throw new Error('未知操作: ' + JSON.stringify(op))
}

console.log(`[${scen.id}] 启动无头 Chrome 录制`)
const ctx = await chromium.launchPersistentContext(profileDir, {
  headless: true, channel: 'chrome',
  viewport: { width: scen.width, height: scen.height },
  recordVideo: { dir: path.join(outDir, 'webm'), size: { width: scen.width, height: scen.height } },
})
// 页面初始化脚本：在页面自己的 JS 之前跑，用来隐藏无关入口、固定主题/语言、替换演示数据。
// 只影响本次录制会话的渲染结果，不改被录系统的源码与数据。
if (scen.initScript) {
  const p = path.resolve(path.dirname(path.resolve(scenFile)), scen.initScript)
  const src = fs.readFileSync(p, 'utf8')
  await ctx.addInitScript({ content: src })
  // 已存在的页面不会再吃到 initScript，关掉重开一个干净页面
  for (const old of ctx.pages()) await old.close().catch(() => {})
  console.log(`[${scen.id}] 已注入页面初始化脚本：${p}`)
}
const page = ctx.pages()[0] || await ctx.newPage()
const video = page.video()
const timeline = []
const t0 = Date.now()
li = 0
await page.goto('about:blank')
await page.waitForTimeout(600)

for (let i = 0; i < scen.steps.length; i++) {
  const step = scen.steps[i]
  const stepStart = (Date.now() - t0) / 1000
  console.log(`  步骤 ${i + 1}/${scen.steps.length} @${stepStart.toFixed(1)}s  ${step.narration ? step.narration.slice(0, 20) + '…' : '(静默操作)'}`)
  for (const op of step.ops || []) {
    try { await applyOp(page, op) }
    catch (e) {
      if (op.optional) { console.log(`    (跳过可选步骤 — ${e.message.split('\n')[0]})`); continue }
      throw e
    }
  }
  const opEnd = (Date.now() - t0) / 1000
  if (step.narration) {
    const aStart = stepStart + 0.3
    const hold = aStart + step._dur + (step.tail ?? 0.9)
    timeline.push({ text: step.narration, t0: aStart, dur: step._dur, t1: Math.max(opEnd, hold) })
    if (opEnd < hold) await page.waitForTimeout((hold - opEnd) * 1000)
    li++
  } else {
    const minHold = step.hold ?? 2
    if (opEnd - stepStart < minHold) await page.waitForTimeout((minHold - (opEnd - stepStart)) * 1000)
  }
}

await page.waitForTimeout(1500)
stopFocus('highlight'); stopFocus('spotlight'); stopCursor()
fs.writeFileSync(path.join(outDir, 'timeline.json'), JSON.stringify(timeline, null, 2))
await ctx.close()
fs.rmSync(profileDir, { recursive: true, force: true })
try {
  await video.saveAs(path.join(outDir, 'raw.webm'))
} catch {
  const dir = path.join(outDir, 'webm')
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.webm'))
  if (!files.length) throw new Error('录制文件缺失')
  files.sort((a, b) => fs.statSync(path.join(dir, b)).mtimeMs - fs.statSync(path.join(dir, a)).mtimeMs)
  fs.renameSync(path.join(dir, files[0]), path.join(outDir, 'raw.webm'))
}

// ③ 烧字幕+混音（mp3 已存在，compose 直接复用）
execFileSync(process.execPath, [path.join(here, 'compose.mjs'), outDir, voice], { stdio: 'inherit' })
