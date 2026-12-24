#!/usr/bin/env node
// 配音驱动录屏流水线：node <skill>/scripts/make.mjs <scenario.mjs> [voice]
// ① 预合成全部解说拿到精确句长 ② 每步画面停留 = max(操作耗时, 音频+tail)，结构上杜绝人声重叠
// ③ 场景配置了 cover 时先调用 cover.mjs 生成封面 → out/<id>/cover.png + cover.json
// ④ 录制完成后调用 compose.mjs 复用 mp3 烧 ASS 字幕并混音 → out/<id>/final.mp4（cover.json 有 duration 时把封面作片头拼在最前）
// 场景文件里的 ops 见 templates/scenario.mjs；输出目录在当前工作目录的 out/<id>/
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { FF, getDur, detectTrimStart } from './ff.mjs'
import { loadChromium } from './deps.mjs'

const { chromium } = await loadChromium()

const here = path.dirname(fileURLToPath(import.meta.url))
const scenFile = process.argv[2]
const voice = process.argv[3] || 'zh-CN-YunxiNeural'
if (!scenFile) { console.error('用法: node make.mjs <scenario.mjs> [voice]'); process.exit(1) }
const scen = (await import(path.resolve(scenFile))).default
const outDir = path.resolve('out', scen.id)
// 只清产物，不整体删目录：Chrome profile 有几百个文件，整目录 rm 会被沙箱的
// 批量删除保护拦下。profile 另外放用户级目录并复用，重录更快。
fs.mkdirSync(outDir, { recursive: true })
// 重录不丢上一版：已有成片先移入 out/<id>/旧版/<时间戳>/，再清理产物
const finalPath = path.join(outDir, 'final.mp4')
if (fs.existsSync(finalPath)) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const oldDir = path.join(outDir, '旧版', stamp)
  fs.mkdirSync(oldDir, { recursive: true })
  fs.renameSync(finalPath, path.join(oldDir, 'final.mp4'))
  if (fs.existsSync(path.join(outDir, 'cover.png'))) fs.renameSync(path.join(outDir, 'cover.png'), path.join(oldDir, 'cover.png'))
  if (fs.existsSync(path.join(outDir, 'cover.json'))) fs.renameSync(path.join(outDir, 'cover.json'), path.join(oldDir, 'cover.json'))
  console.log(`上一版成片 → ${oldDir}/final.mp4`)
}
for (const f of ['raw.webm', 'timeline.json', 'timeline.ass', 'meta.json', 'cover.png', 'cover.json']) {
  fs.rmSync(path.join(outDir, f), { force: true })
}
for (const d of ['webm', 'qa', 'cover-shots']) {
  fs.rmSync(path.join(outDir, d), { recursive: true, force: true })
}
fs.mkdirSync(path.join(outDir, 'webm'), { recursive: true })
// 场景可用 profile:'已有场景id' 复用登录态，省去每支片重新注入凭据
const profileKey = scen.profile || scen.id
const profileDir = path.join(process.env.DEMO_VIDEO_PROFILE || path.join(process.env.HOME || '.', '.demo-video'), `profile-${profileKey}`)
fs.mkdirSync(profileDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify({ id: scen.id, width: scen.width, height: scen.height, voice }))

// ① 预合成解说（先拦下未填写的占位旁白，避免把「待写80字」念进成片）
const pending = scen.steps.filter(s => s.narration && /^「待写/.test(s.narration))
if (pending.length) {
  console.error(`\n有 ${pending.length} 段旁白还是占位文本，先填完再录：`)
  for (const p of pending) console.error('  - ' + p.narration)
  console.error('\n提示：每段字数已在占位里标好，按 4.5 字/秒折算。')
  process.exit(1)
}
const lines = scen.steps.filter(s => s.narration)
console.log(`[${scen.id}] 预合成 ${lines.length} 句解说（${voice}）`)
// edge-tts 偶发 NoAudioReceived / 网络抖动：单句重试 3 次，仍失败才中止
function tts(text, mp3) {
  for (let k = 1; k <= 3; k++) {
    try {
      execFileSync('python3', ['-m', 'edge_tts', '--voice', voice, '--text', text, '--write-media', mp3], { stdio: ['ignore', 'pipe', 'pipe'] })
      if (fs.existsSync(mp3) && fs.statSync(mp3).size > 1000) return
      throw new Error('edge-tts 没有产出音频')
    } catch (e) {
      if (k === 3) throw e
      console.log(`    TTS 第 ${k} 次失败，重试… (${(e.stderr?.toString() || e.message).trim().split('\n').pop()})`)
      execFileSync('sleep', [String(k * 2)])
    }
  }
}
let li = 0
for (const step of scen.steps) {
  if (!step.narration) continue
  const mp3 = path.join(outDir, `s${li}.mp3`)
  fs.rmSync(mp3, { force: true })
  tts(step.narration, mp3)
  step._dur = getDur(mp3)
  console.log(`  s${li}: ${step._dur.toFixed(2)}s  ${step.narration.slice(0, 16)}…`)
  li++
}

// ② 配音驱动录制
// 点击前先移动光标 + 打一圈涟漪，让观众看得见「点了哪里」
async function pointAt(page, locator) {
  if (!cursorOn) return
  const box = await locator.boundingBox().catch(() => null)
  if (!box) return
  const x = Math.round(box.x + box.width / 2)
  const y = Math.round(box.y + box.height / 2)
  await page.mouse.move(x, y, { steps: 10 })
  await page.waitForTimeout(320)
  await page.evaluate(({ x, y }) => window.__dvRipple?.(x, y), { x, y })
  await page.waitForTimeout(130)
}

async function applyOp(page, op) {
  if (op.goto) { await page.goto(op.goto, { waitUntil: 'domcontentloaded', timeout: 30000 }); return }
  if (op.fill) { await page.locator(op.fill.selector).fill(op.fill.value); return }
  if (op.click) {
    const loc = page.locator(op.click).first()
    await pointAt(page, loc)
    await loc.click()
    return
  }
  if (op.clickText) {
    const loc = page.getByText(op.clickText, { exact: op.exact ?? true }).first()
    await pointAt(page, loc)
    await loc.click({ timeout: op.timeout ?? 30000 })
    return
  }
  // 等内容稳定：比固定 wait 可靠，数据还在跳就一直等（每秒刷新的指标页尤其需要）
  if (op.waitStable) {
    const cfg = typeof op.waitStable === 'string' ? { selector: op.waitStable } : op.waitStable
    await page.evaluate(async ({ sel, quiet, timeout }) => {
      const el = document.querySelector(sel) || document.body
      const start = Date.now()
      let last = el.innerText
      let lastAt = Date.now()
      while (Date.now() - start < timeout) {
        await new Promise(r => setTimeout(r, 120))
        const cur = el.innerText
        if (cur !== last) { last = cur; lastAt = Date.now() }
        else if (Date.now() - lastAt >= quiet) return
      }
    }, { sel: cfg.selector || 'body', quiet: cfg.quiet ?? 450, timeout: cfg.timeout ?? 10000 })
    return
  }
  if (op.selectOption) {
    const sel = page.locator(op.selectOption.selector).first()
    if (op.selectOption.index !== undefined) {
      const val = await sel.locator('option').nth(op.selectOption.index).getAttribute('value')
      await sel.selectOption({ value: val })
    } else { await sel.selectOption({ label: op.selectOption.label }) }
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
  if (op.eval) { await page.evaluate(op.eval); return }
  // 聚焦：把元素中心搬到视口中心再放大。必须以「元素中心 → 视口中心」的平移为准，
  // 不能用 transform-origin + scale（rect 是视口坐标，origin 是文档坐标，会对不准）。
  if (op.focus) {
    const f = op.focus
    const dim = f.dimChrome === false ? '' : (typeof f.dimChrome === 'string' ? f.dimChrome : '.sidebar,.topbar,.nav,.top-bar')
    await page.evaluate(async ({ selector, scale, ms, dim, anchorY, retreat, ring, ringColor, label, icon, shade, fit, maxScale, fitMargin, text, labelPos }) => {
      const root = document.documentElement
      const sleep = (t) => new Promise(r => setTimeout(r, t))
      // 若镜头已在放大状态，先快速拉回全景再推近：读到的 rect 才是真实坐标。
      // 直接在放大状态下读 rect 会拿到变换后的值，落点会偏到隔壁卡片。
      if (root.style.transform && root.style.transform !== 'none') {
        document.getElementById('__dv_focus_label')?.remove()
        document.getElementById('__dv_shade')?.remove()
        root.style.transition = `transform ${retreat}ms ease`
        root.style.transform = 'none'
        await sleep(retreat + 40)
      }
      const el = document.querySelector(selector)
      if (!el) throw new Error('聚焦目标不存在: ' + selector)
      let r
      if (text) {
        // 按文字片段定位：把一句话里的半句单独框出来，适合拆句再推近。
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        let n
        let found = null
        while ((n = walker.nextNode())) {
          const i = n.nodeValue.indexOf(text)
          if (i >= 0) { found = { n, i }; break }
        }
        if (!found) throw new Error('未找到文本片段: ' + text)
        const range = document.createRange()
        range.setStart(found.n, found.i)
        range.setEnd(found.n, found.i + text.length)
        r = range.getBoundingClientRect()
      } else {
        r = el.getBoundingClientRect()
      }
      // 自适应倍率：按目标宽度铺满视口，左右各留 fitMargin，避免固定倍率把句首句尾裁掉。
      if (fit) {
        const margin = fitMargin ?? 18
        const byWidth = (innerWidth - margin * 2) / r.width
        scale = Math.min(maxScale ?? 2.2, Math.max(1.05, byWidth))
      }
      const cx = r.left + r.width / 2 + scrollX
      const cy = r.top + r.height / 2 + scrollY
      const tx = scrollX + innerWidth / 2 - scale * cx
      const ty = scrollY + innerHeight * anchorY - scale * cy
      root.style.transition = `transform ${ms}ms cubic-bezier(.22,.61,.36,1)`
      root.style.transformOrigin = '0 0'
      root.style.transform = `translate(${tx}px,${ty}px) scale(${scale})`

      // 对焦框：放在 html 坐标系里，会被同一套 transform 放大，所以线宽和间距都要除以 scale，
      // 否则 1.5px 的框在 2.2 倍下会粗成 3.3px。四角 L 形不遮挡元素自身的边框/等级色条。
      const ringKind = ring === undefined ? 'bracket' : ring
      document.getElementById('__dv_focus')?.remove()
      if (ringKind) {
        const pad = 5 / scale
        const box = document.createElement('div')
        box.id = '__dv_focus'
        box.style.cssText = `position:fixed;left:${r.left + scrollX - pad}px;top:${r.top + scrollY - pad}px;` +
          `width:${r.width + pad * 2}px;height:${r.height + pad * 2}px;pointer-events:none;z-index:99997;` +
          `opacity:0;transition:opacity 260ms ease;`
        const color = ringColor || 'var(--primary, #0891B2)'
        if (ringKind === 'box') {
          box.style.boxSizing = 'border-box'
          box.style.border = `${Math.max(2, 3 / scale)}px solid ${color}`
          const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 6
          box.style.borderRadius = `${(rad + 6) / scale}px`
          box.style.background = 'rgba(255,255,255,.46)'
          box.style.boxShadow = `0 0 0 ${Math.max(1, 1.2 / scale)}px rgba(255,255,255,.95) inset, ` +
            `0 0 0 ${Math.max(1, 1.2 / scale)}px rgba(255,255,255,.9)`
        } else {
          const arm = 24 / scale
          const lw = Math.max(1, 2 / scale)
          const spots = [
            ['left:0;top:0', ['borderLeft', 'borderTop']],
            ['right:0;top:0', ['borderRight', 'borderTop']],
            ['left:0;bottom:0', ['borderLeft', 'borderBottom']],
            ['right:0;bottom:0', ['borderRight', 'borderBottom']]
          ]
          for (const [pos, sides] of spots) {
            const c = document.createElement('span')
            c.style.cssText = `position:absolute;${pos};width:${arm}px;height:${arm}px;`
            for (const side of sides) {
              c.style[side] = `${lw}px solid ${color}`
            }
            box.appendChild(c)
          }
        }
        document.body.appendChild(box)
        requestAnimationFrame(() => { box.style.opacity = '1' })
      }

      // 框外压暗 + 背景虚化：四块遮罩围住框，避免整屏 backdrop-filter 把框内也糊掉。
      document.getElementById('__dv_shade')?.remove()
      if (shade) {
        const pad = 9 / scale
        const L = r.left + scrollX - pad
        const T = r.top + scrollY - pad
        const R = L + r.width + pad * 2
        const B = T + r.height + pad * 2
        const sx = scrollX
        const sy = scrollY
        const wrap = document.createElement('div')
        wrap.id = '__dv_shade'
        const parts = [
          [sx, sy, innerWidth, T - sy],
          [sx, B, innerWidth, sy + innerHeight - B],
          [sx, T, L - sx, B - T],
          [R, T, sx + innerWidth - R, B - T]
        ]
        parts.forEach(([x, y, w, h]) => {
          if (w <= 1 || h <= 1) return
          const d = document.createElement('div')
          const blur = Math.max(1, 2.8 / scale)
          d.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${w}px;height:${h}px;` +
            `background:rgba(15,23,42,.30);` +
            `-webkit-backdrop-filter:blur(${blur}px) saturate(.82);` +
            `backdrop-filter:blur(${blur}px) saturate(.82);` +
            `pointer-events:none;z-index:99996;opacity:0;transition:opacity 280ms ease;`
          wrap.appendChild(d)
        })
        document.body.appendChild(wrap)
        requestAnimationFrame(() => {
          wrap.querySelectorAll('div').forEach(d => { d.style.opacity = '1' })
        })
      }

      // 说明段标签：图标 + 短词，贴在框左上角外侧；整体按 1/scale 缩回，视觉大小恒定。
      document.getElementById('__dv_focus_label')?.remove()
      if (label) {
        const ICONS = {
          search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.4-3.4"/></svg>',
          alert: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2.4 20.6h19.2L12 3Z"/><path d="M12 9.6v4.8M12 17.4h.01"/></svg>',
          check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 4.6 4.6L19.5 6.5"/></svg>',
          arrow: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>',
          question: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.4 9.2a2.7 2.7 0 1 1 3.8 2.4c-.8.4-1.2 1-1.2 1.9M12 17.2h.01"/></svg>'
        }
        const tag = document.createElement('div')
        tag.id = '__dv_focus_label'
        const above = (labelPos || 'above') !== 'below' && r.top > 54
        const tagTop = above
          ? r.top + scrollY - 36 / scale
          : r.top + scrollY + r.height + 9 / scale
        tag.style.cssText = `position:fixed;left:${r.left + scrollX}px;` +
          `top:${tagTop}px;` +
          `transform:scale(${1 / scale});transform-origin:left ${above ? 'bottom' : 'top'};` +
          `display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:5px;` +
          `background:${ringColor || 'var(--primary, #0891B2)'};color:#fff;` +
          `font:600 13px/1.2 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;` +
          `white-space:nowrap;pointer-events:none;z-index:99998;opacity:0;` +
          `transition:opacity 240ms ease;box-shadow:0 3px 10px rgba(0,0,0,.28);`
        tag.innerHTML = ICONS[icon] || ''
        const sp = document.createElement('span')
        sp.textContent = label
        tag.appendChild(sp)
        document.body.appendChild(tag)
        requestAnimationFrame(() => { tag.style.opacity = '1' })
      }
      if (dim) {
        document.querySelectorAll(dim).forEach(c => {
          c.style.transition = `opacity ${Math.max(ms, retreat)}ms ease`
          c.style.opacity = '0'
        })
      }
    }, { selector: f.selector, scale: f.scale ?? 1.8, ms: f.ms ?? 900, dim, anchorY: f.anchorY ?? 0.44, retreat: f.retreat ?? 240, ring: f.ring, ringColor: f.ringColor, label: f.label, icon: f.icon, shade: f.shade, fit: f.fit, maxScale: f.maxScale ?? 2.2, fitMargin: f.fitMargin ?? 18, text: f.text, labelPos: f.labelPos })
    return
  }
  if (op.unfocus) {
    const ms = op.unfocus.ms ?? 900
    const dim = op.unfocus.dimChrome === false ? '' : (typeof op.unfocus.dimChrome === 'string' ? op.unfocus.dimChrome : '.sidebar,.topbar,.nav,.top-bar')
    await page.evaluate(({ ms, dim }) => {
      const root = document.documentElement
      root.style.transition = `transform ${ms}ms cubic-bezier(.4,0,.2,1)`
      root.style.transform = 'none'
      const ring = document.getElementById('__dv_focus')
      if (ring) {
        ring.style.transition = 'opacity 200ms ease'
        ring.style.opacity = '0'
        setTimeout(() => ring.remove(), 220)
      }
      const tag = document.getElementById('__dv_focus_label')
      if (tag) {
        tag.style.transition = 'opacity 160ms ease'
        tag.style.opacity = '0'
        setTimeout(() => tag.remove(), 180)
      }
      const shadeEl = document.getElementById('__dv_shade')
      if (shadeEl) {
        shadeEl.querySelectorAll('div').forEach(d => { d.style.transition = 'opacity 200ms ease'; d.style.opacity = '0' })
        setTimeout(() => shadeEl.remove(), 220)
      }
      if (dim) {
        document.querySelectorAll(dim).forEach(c => {
          c.style.transition = `opacity ${ms}ms ease`
          c.style.opacity = ''
        })
      }
    }, { ms, dim })
    return
  }
  // 聚光灯：box-shadow 挖洞压暗四周，先滚动到居中再计算，避免位置偏移
  if (op.spotlight) {
    const s = op.spotlight
    await page.evaluate((sel) => {
      const el = document.querySelector(sel)
      if (!el) throw new Error('聚光灯目标不存在: ' + sel)
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
    }, s.selector)
    await page.waitForTimeout(450)
    await page.evaluate(({ selector, dim, pad, radius }) => {
      document.getElementById('__dv_spot')?.remove()
      const r = document.querySelector(selector).getBoundingClientRect()
      const m = document.createElement('div')
      m.id = '__dv_spot'
      m.style.cssText = `position:fixed;left:${r.left - pad}px;top:${r.top - pad}px;` +
        `width:${r.width + pad * 2}px;height:${r.height + pad * 2}px;z-index:99998;` +
        `pointer-events:none;border-radius:${radius}px;` +
        `border:1.5px solid var(--primary, #0891B2);` +
        `box-shadow:0 0 0 9999px rgba(6,20,26,${dim});`
      document.body.appendChild(m)
    }, { selector: s.selector, dim: s.dim ?? 0.62, pad: s.pad ?? 6, radius: s.radius ?? 6 })
    return
  }
  if (op.clearSpotlight) {
    await page.evaluate(() => document.getElementById('__dv_spot')?.remove())
    return
  }
  throw new Error('未知操作: ' + JSON.stringify(op))
}

const cursorOn = scen.cursor === true

// 虚拟光标：用 addInitScript 注入，每个新文档创建前执行一次，导航后不会丢
const CURSOR_INIT = () => {
  const boot = () => {
    if (document.getElementById('__dv_cur')) return
    const c = document.createElement('div')
    c.id = '__dv_cur'
    c.style.cssText = 'position:fixed;left:-40px;top:-40px;width:16px;height:16px;border-radius:50%;' +
      'background:rgba(255,255,255,.96);border:2px solid #0891B2;' +
      'box-shadow:0 2px 10px rgba(6,40,50,.35),0 0 0 4px rgba(8,145,178,.16);' +
      'pointer-events:none;z-index:999999;transform:translate(-50%,-50%);opacity:0;' +
      'transition:left .3s cubic-bezier(.33,.02,.24,1),top .3s cubic-bezier(.33,.02,.24,1),opacity .2s'
    document.body.appendChild(c)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
  // 跟随真实鼠标事件：位置永远和 Playwright 的 mouse.move 一致，不会脱节
  document.addEventListener('mousemove', (e) => {
    const c = document.getElementById('__dv_cur')
    if (c) {
      c.style.left = e.clientX + 'px'
      c.style.top = e.clientY + 'px'
      c.style.opacity = '1'   // 跳转后默认隐藏，第一次移动才出现，避免光标凭空出现在画面中央
    }
  }, true)
  window.__dvRipple = (x, y) => {
    const r = document.createElement('div')
    r.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:14px;height:14px;border-radius:50%;` +
      'border:2px solid #0891B2;transform:translate(-50%,-50%) scale(.4);opacity:.95;' +
      'pointer-events:none;z-index:999998;transition:transform .5s ease-out,opacity .5s'
    document.body.appendChild(r)
    requestAnimationFrame(() => { r.style.transform = 'translate(-50%,-50%) scale(3.4)'; r.style.opacity = '0' })
    setTimeout(() => r.remove(), 620)
  }
}

console.log(`[${scen.id}] 启动无头 Chrome 录制${cursorOn ? '（显示光标）' : ''}`)
const ctx = await chromium.launchPersistentContext(profileDir, {
  headless: true, channel: 'chrome',
  viewport: { width: scen.width, height: scen.height },
  recordVideo: { dir: path.join(outDir, 'webm'), size: { width: scen.width, height: scen.height } },
})
const page = ctx.pages()[0] || await ctx.newPage()
if (cursorOn) await page.addInitScript(CURSOR_INIT)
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
    const focused = (step.ops || []).some(op => op.focus || op.spotlight)
    timeline.push({ text: step.narration, t0: aStart, dur: step._dur, t1: Math.max(opEnd, hold), focused })
    if (opEnd < hold) await page.waitForTimeout((hold - opEnd) * 1000)
    li++
  } else {
    const minHold = step.hold ?? 2
    if (opEnd - stepStart < minHold) await page.waitForTimeout((minHold - (opEnd - stepStart)) * 1000)
  }
}

await page.waitForTimeout(1500)
fs.writeFileSync(path.join(outDir, 'timeline.json'), JSON.stringify(timeline, null, 2))
await ctx.close()
try {
  await video.saveAs(path.join(outDir, 'raw.webm'))
} catch {
  const dir = path.join(outDir, 'webm')
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.webm'))
  if (!files.length) throw new Error('录制文件缺失')
  files.sort((a, b) => fs.statSync(path.join(dir, b)).mtimeMs - fs.statSync(path.join(dir, a)).mtimeMs)
  fs.renameSync(path.join(dir, files[0]), path.join(outDir, 'raw.webm'))
}

// Playwright 录屏开头是 about:blank/加载前的空白画面（可能还有花屏帧），探测并裁掉
const rawTrim = detectTrimStart(path.join(outDir, 'raw.webm'))
const trimStart = Math.min(rawTrim, Math.min(...timeline.map(e => e.t0)))
if (trimStart > 0) {
  const metaPath = path.join(outDir, 'meta.json')
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
  meta.trimStart = trimStart
  fs.writeFileSync(metaPath, JSON.stringify(meta))
  console.log(`裁掉录屏开头空白 ${trimStart.toFixed(2)}s${rawTrim > trimStart ? `（原始 ${rawTrim.toFixed(2)}s，受首句时间限制）` : ''}`)
}

// ③ 封面（可选）：先生成 cover.png + cover.json；compose 会把封面插在成片最前面作片头
let coverDur = 0
if (scen.cover) {
  try {
    execFileSync(process.execPath, [path.join(here, 'cover.mjs'), path.resolve(scenFile)], { stdio: 'inherit' })
    try {
      coverDur = Math.max(0, Number(JSON.parse(fs.readFileSync(path.join(outDir, 'cover.json'), 'utf8')).duration) || 0)
    } catch {}
  } catch (e) {
    console.warn(`封面生成失败（成片不受影响，仅无片头封面）：${e.message}\n可单独重跑：node "${path.join(here, 'cover.mjs')}" ${scenFile}`)
  }
}

// timeline.json 统一记录成片时间轴：裁掉开头 trimStart 秒、片头封面再占 coverDur 秒
const shift = coverDur - trimStart
if (shift !== 0) {
  for (const e of timeline) { e.t0 += shift; e.t1 += shift }
  fs.writeFileSync(path.join(outDir, 'timeline.json'), JSON.stringify(timeline, null, 2))
  console.log(`时间轴对齐成片：封面片头 +${coverDur}s，裁掉开头 -${trimStart.toFixed(2)}s，共平移 ${shift >= 0 ? '+' : ''}${shift.toFixed(2)}s`)
}

// ④ 烧字幕+混音（mp3 已存在，compose 直接复用；按 meta.trimStart 裁开头，有 cover.json 时拼片头封面）
execFileSync(process.execPath, [path.join(here, 'compose.mjs'), outDir, voice, scen.bgm || '', String(scen.bgmLufs ?? -30)], { stdio: 'inherit' })
