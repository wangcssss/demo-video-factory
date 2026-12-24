#!/usr/bin/env node
// 视频封面生成：node cover.mjs <scenario.mjs>
// 读取场景文件里的 cover 配置 → 用无头 Chrome 截取真实页面（或使用已有图片）→ 按内置 16:9 模板合成 out/<id>/cover.png
// cover 配置字段见 references/dsl.md「封面（cover）」。
import fs from 'node:fs'
import path from 'node:path'
import { loadChromium } from './deps.mjs'

const scenFile = process.argv[2]
if (!scenFile) { console.error('用法: node cover.mjs <scenario.mjs>'); process.exit(1) }
const scen = (await import('file://' + path.resolve(scenFile) + '?t=' + Date.now())).default
const cover = scen.cover
if (!cover) {
  console.error(`场景 ${scen.id} 没有 cover 配置。在 export default 里加 cover: { title, subtitle, tags, shots } 后再运行（见 references/dsl.md「封面（cover）」）。`)
  process.exit(1)
}

const outDir = path.resolve('out', scen.id)
const shotsDir = path.join(outDir, 'cover-shots')
fs.mkdirSync(shotsDir, { recursive: true })
const W = cover.width || 1920
const H = cover.height || 1080

function esc(t) {
  return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
function dataUrl(file) {
  const ext = path.extname(file).toLowerCase()
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png'
  return `data:${mime};base64,` + fs.readFileSync(file).toString('base64')
}

// ---------- ① 截取真实页面 ----------
async function runActions(page, actions = []) {
  for (const op of actions) {
    if (op.goto) await page.goto(op.goto, { waitUntil: 'domcontentloaded', timeout: 30000 })
    else if (op.waitFor) await page.waitForSelector(op.waitFor, { timeout: op.timeout || 15000 })
    else if (op.wait != null) await page.waitForTimeout(op.wait)
    else if (op.eval) await page.evaluate(op.eval)
    else if (op.click) await page.locator(op.click).first().click()
    else if (op.clickText) {
      const loc = page.getByText(op.clickText, { exact: op.exact !== false }).first()
      await loc.click({ timeout: op.timeout || 8000 })
    } else throw new Error('cover shot 未知操作: ' + JSON.stringify(op))
  }
}

const shots = []
for (const shot of cover.shots || []) {
  if (!shot.name) throw new Error('cover.shots 每项需要 name')
  let file
  if (shot.src) {
    file = path.resolve(shot.src)
  } else {
    file = path.join(shotsDir, `${shot.name}.png`)
  }
  shots.push({ name: shot.name, role: shot.role || '', file, needCapture: !shot.src })
}

const toCapture = shots.filter(s => s.needCapture)
if (toCapture.length) {
  const { chromium } = await loadChromium()
  const viewport = cover.viewport || { width: scen.width || 1600, height: scen.height || 900 }
  const profileKey = scen.profile || scen.id
  const profileDir = path.join(process.env.DEMO_VIDEO_PROFILE || path.join(process.env.HOME || '.', '.demo-video'), `profile-${profileKey}`)
  fs.mkdirSync(profileDir, { recursive: true })
  console.log(`[${scen.id}] 截取封面素材 ${toCapture.length} 张（${viewport.width}×${viewport.height} @2x）`)
  const ctx = await chromium.launchPersistentContext(profileDir, {
    headless: true, channel: 'chrome',
    viewport, deviceScaleFactor: 2,
  })
  const page = ctx.pages()[0] || await ctx.newPage()
  for (const shot of toCapture) {
    const spec = cover.shots.find(s => s.name === shot.name)
    console.log(`  截图 ${shot.name} …`)
    await runActions(page, spec.actions || [])
    if (spec.selector) {
      const loc = page.locator(spec.selector).first()
      await loc.scrollIntoViewIfNeeded().catch(() => {})
      await page.waitForTimeout(spec.settle ?? 250)
      await loc.screenshot({ path: shot.file })
    } else {
      await page.waitForTimeout(spec.settle ?? 150)
      await page.screenshot({ path: shot.file })
    }
  }
  await ctx.close()
}

for (const s of shots) {
  if (!fs.existsSync(s.file)) throw new Error(`封面素材缺失: ${s.file}`)
}

// ---------- ② 合成封面 HTML ----------
const theme = Object.assign({
  accent: '#5ee6ff', accentStrong: '#22d3ee', accent2: '#E4572E',
  ink: '#ffffff', sub: '#9fe6fa',
  bg: 'radial-gradient(900px 620px at 78% 14%, rgba(34,211,238,.22), transparent 65%),' +
      'radial-gradient(700px 520px at 8% 96%, rgba(228,87,46,.16), transparent 70%),' +
      'radial-gradient(1100px 800px at 50% 118%, rgba(8,145,178,.30), transparent 70%),' +
      'linear-gradient(135deg,#041325 0%,#07213f 48%,#0a2c55 100%)',
}, cover.theme || {})

const titleLines = String(cover.title || '').split('\n')
const maxTitleChars = Math.max(...titleLines.map(l => [...l].length), 1)
const colW = cover.columnWidth || 700
const autoTitleSize = Math.min(122, Math.max(64, Math.floor((colW - 8) / maxTitleChars / 1.04)))
const titleSize = cover.titleSize || autoTitleSize
const subSize = cover.subtitleSize || 42
const tagSize = cover.tagSize || 27

const tagHtml = (cover.tags || []).map(t =>
  `<span class="tag"><i class="dot"></i>${esc(t)}</span>`).join('')

// shots: main = 第一张（或 role:'main'）；panel = 第二张（或 role:'panel'）
const mainShot = shots.find(s => s.role === 'main') || shots[0]
const panelShot = shots.find(s => s.role === 'panel') || shots.find(s => s !== mainShot)

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box}
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:#04101f;
  font-family:"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC","Source Han Sans SC",sans-serif;
  -webkit-font-smoothing:antialiased}
.stage{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:${theme.bg};color:${theme.ink}}
.grid{position:absolute;inset:0;background-image:
  linear-gradient(rgba(120,200,255,.06) 1px, transparent 1px),
  linear-gradient(90deg, rgba(120,200,255,.06) 1px, transparent 1px);
  background-size:64px 64px;
  -webkit-mask-image:linear-gradient(180deg, rgba(0,0,0,.95), rgba(0,0,0,.35));mask-image:linear-gradient(180deg, rgba(0,0,0,.95), rgba(0,0,0,.35))}
.ring{position:absolute;border-radius:50%;border:1px solid rgba(94,230,255,.12);pointer-events:none}
.ring.r1{width:980px;height:980px;right:-260px;top:-300px}
.ring.r2{width:1320px;height:1320px;right:-430px;top:-470px}
.col{position:absolute;left:92px;top:78px;width:${colW}px;z-index:5}
.brandrow{display:flex;align-items:center;gap:18px}
.mark{width:48px;height:48px;border-radius:13px;background:linear-gradient(135deg,${theme.accentStrong},#1b6fe0);
  box-shadow:0 6px 22px rgba(34,211,238,.45);display:flex;align-items:center;justify-content:center}
.mark svg{width:28px;height:28px;display:block}
.brand{font-size:30px;font-weight:600;letter-spacing:4px;color:#d7ecfb}
.badge{margin-left:4px;display:inline-flex;align-items:center;gap:10px;padding:9px 20px;border-radius:999px;
  font-size:25px;font-weight:700;color:#ffb08f;letter-spacing:1.5px;
  border:1.5px solid rgba(228,87,46,.75);background:rgba(228,87,46,.16);box-shadow:0 0 26px rgba(228,87,46,.18)}
.badge i{width:10px;height:10px;border-radius:50%;background:${theme.accent2};box-shadow:0 0 12px ${theme.accent2}}
h1{margin:52px 0 0;font-size:${titleSize}px;line-height:1.16;font-weight:900;letter-spacing:2px;color:${theme.ink};
  text-shadow:0 10px 34px rgba(0,0,0,.5);white-space:nowrap}
h1 .line2{color:#e9fbff}
.sub{margin-top:30px;font-size:${subSize}px;line-height:1.48;font-weight:600;color:${theme.sub};letter-spacing:1px;
  text-shadow:0 4px 20px rgba(0,0,0,.35);white-space:pre-line}
.tags{margin-top:46px;display:flex;flex-wrap:wrap;gap:18px 16px;max-width:${colW}px}
.tag{display:inline-flex;align-items:center;gap:12px;padding:12px 24px;border-radius:999px;
  font-size:${tagSize}px;font-weight:600;letter-spacing:.5px;color:#dcf6ff;
  border:1.5px solid rgba(94,230,255,.42);background:rgba(12,110,150,.24);
  box-shadow:inset 0 0 22px rgba(34,211,238,.08)}
.tag .dot{width:10px;height:10px;border-radius:50%;background:${theme.accentStrong};box-shadow:0 0 12px ${theme.accentStrong}}
.foot{position:absolute;left:92px;bottom:62px;z-index:5;font-size:24px;letter-spacing:2px;color:#8fc2e4;display:flex;align-items:center;gap:16px}
.foot::before{content:'';width:44px;height:3px;border-radius:2px;background:linear-gradient(90deg,${theme.accentStrong},transparent)}
.foot b{color:${theme.accent};font-weight:700}

.halo{position:absolute;right:60px;top:180px;width:1080px;height:760px;z-index:1;
  background:radial-gradient(closest-side, rgba(34,211,238,.28), rgba(34,211,238,.06) 55%, transparent 75%);filter:blur(10px)}
.main-card{position:absolute;right:-40px;top:${panelShot ? 250 : 240}px;width:${cover.mainWidth || 1120}px;z-index:2;
  border-radius:20px;overflow:hidden;background:#071c36;border:1px solid rgba(110,210,255,.40);
  box-shadow:0 44px 96px rgba(0,0,0,.68), 0 0 0 1px rgba(255,255,255,.05) inset, 0 0 96px rgba(34,211,238,.22);
  transform:perspective(2200px) rotateY(-9deg) rotateX(2deg) rotateZ(-.6deg);transform-origin:60% 40%}
.chrome{height:46px;display:flex;align-items:center;gap:10px;padding:0 20px;
  background:linear-gradient(180deg,#0f2e53,#0a203c);border-bottom:1px solid rgba(110,210,255,.22)}
.chrome .d{width:13px;height:13px;border-radius:50%;opacity:.9}
.chrome .d1{background:#ff5f57}.chrome .d2{background:#febc2e}.chrome .d3{background:#28c840}
.chrome .url{flex:1;margin-left:16px;height:27px;border-radius:8px;background:rgba(0,0,0,.30);color:#9fd3ea;
  font-size:16px;display:flex;align-items:center;justify-content:center;padding:0 14px;letter-spacing:.6px;white-space:nowrap;overflow:hidden}
.main-card img{display:block;width:100%;height:auto}

.panel-card{position:absolute;left:${cover.panelLeft ?? 800}px;top:${cover.panelTop ?? 286}px;width:${cover.panelWidth || 380}px;z-index:3;
  border-radius:22px;overflow:hidden;background:#071a33;
  border:1.5px solid rgba(94,230,255,.62);
  box-shadow:0 44px 96px rgba(0,0,0,.74), 0 0 68px rgba(34,211,238,.30);
  transform:rotate(-3deg);transform-origin:50% 60%}
.panel-card img{display:block;width:100%;height:auto}
.callout{position:absolute;right:${W - (cover.panelLeft ?? 800) - (cover.panelWidth || 380) - 16}px;top:${(cover.panelTop ?? 286) + 2}px;z-index:4;
  transform:translateY(-50%) rotate(-3deg);
  background:${theme.accent2};color:#fff;font-size:22px;font-weight:800;letter-spacing:1.5px;
  padding:9px 20px;border-radius:10px;box-shadow:0 10px 26px rgba(0,0,0,.5), 0 0 24px rgba(228,87,46,.4)}
</style></head><body><div class="stage">
<div class="grid"></div><div class="ring r1"></div><div class="ring r2"></div>
<div class="halo"></div>
<div class="col">
  <div class="brandrow">
    <div class="mark"><svg viewBox="0 0 24 24" fill="none"><path d="M12 2.6l2.2 6.3 6.3 2.2-6.3 2.2L12 19.6l-2.2-6.3L3.5 11.1l6.3-2.2L12 2.6z" fill="#fff"/><circle cx="18.6" cy="17.6" r="1.9" fill="#bff3ff"/></svg></div>
    ${cover.brand ? `<span class="brand">${esc(cover.brand)}</span>` : ''}
    ${cover.badge ? `<span class="badge"><i></i>${esc(cover.badge)}</span>` : ''}
  </div>
  <h1>${titleLines.map((l, i) => `<span class="${i === titleLines.length - 1 ? 'line2' : ''}">${esc(l)}</span>`).join('<br>')}</h1>
  ${cover.subtitle ? `<div class="sub">${esc(cover.subtitle)}</div>` : ''}
  <div class="tags">${tagHtml}</div>
</div>
${cover.footnote ? `<div class="foot">${esc(cover.footnote)}</div>` : ''}
<div class="main-card">
  <div class="chrome"><span class="d d1"></span><span class="d d2"></span><span class="d d3"></span>
    <span class="url">${esc(cover.urlText || cover.title || '').replace(/\n/g, ' ')}</span></div>
  <img src="${dataUrl(mainShot.file)}" alt="">
</div>
${panelShot ? `<div class="panel-card"><img src="${dataUrl(panelShot.file)}" alt=""></div>
  ${cover.callout ? `<div class="callout">${esc(cover.callout)}</div>` : ''}` : ''}
</div></body></html>`

// ---------- ③ 渲染成图 ----------
const { chromium } = await loadChromium()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: cover.scale || 1 })
await page.setContent(html, { waitUntil: 'load' })
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(200)
const outPng = path.join(outDir, 'cover.png')
await page.screenshot({ path: outPng })
await browser.close()

// 片头时长（秒）：compose.mjs 检测到 cover.json 且 duration>0 时，把 cover.png 拼在成片最前面
const duration = Math.max(0, Number(cover.duration ?? 2.5) || 0)
fs.writeFileSync(path.join(outDir, 'cover.json'), JSON.stringify({ duration, width: W, height: H }, null, 2))
console.log(`封面已生成：${outPng}（${W}×${H}${cover.scale && cover.scale !== 1 ? ` @${cover.scale}x` : ''}，片头 ${duration}s）`)
