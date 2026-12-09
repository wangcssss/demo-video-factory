#!/usr/bin/env node
// 探索模式：给一个链接，agent 循环「observe → act」自己把系统走一遍，
// 产出轨迹与事件草稿，交给 plan.mjs --events 出分镜。决策在会话里，本脚本只做执行原语。
//
// 用法:
//   node explore.mjs serve --base http://localhost:5174 [--port 8123] [--out out/explore]
//        [--max-steps 30] [--user ... --pass ...]      # 起守护进程（凭据走 --user/--pass 或 DEMO_USER/DEMO_PASS）
//   curl localhost:8123/observe                        # 观察当前页：结构摘要 + 可点候选 + 截图
//   curl -X POST localhost:8123/act -d '{"text":"刷新数据"}'   # 按文字点
//   curl -X POST localhost:8123/act -d '{"click":"#btn-refresh"}'   # 按选择器点
//   curl -X POST localhost:8123/act -d '{"fill":{"selector":"#kw","value":"xx"}}'
//   curl -X POST localhost:8123/act -d '{"key":"Enter"}' / '{"back":true}' / '{"goto":"/route"}'
//   curl localhost:8123/trail                          # 轨迹（JSON）
//   curl -X POST localhost:8123/events -d '{"system":"ems"}'   # 事件草稿骨架 → scenarios/<system>-events.json
//   curl -X POST localhost:8123/close                  # 关闭会话
//
// 安全围栏：黑名单操作（删除/支付/提交等）默认拦截，需 {"force":true} 显式放行；
// act 超过 --max-steps 拒绝执行。探索是真实点击，请只用测试环境。
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { loadChromium } from './deps.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => {
  const i = argv.indexOf('--' + k)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d
}
const cmd = argv[0] || ''
if (cmd !== 'serve') {
  console.error('用法: node explore.mjs serve --base http://localhost:5174 [--port 8123] [--out out/explore] [--max-steps 30]')
  process.exit(1)
}

const base = arg('base', 'http://localhost:5174').replace(/\/$/, '')
const port = Number(arg('port', 8123))
const outDir = path.resolve(arg('out', 'out/explore'))
const maxSteps = Number(arg('max-steps', 30))
const user = arg('user', process.env.DEMO_USER || 'admin')
const pass = arg('pass', process.env.DEMO_PASS || '')

// 黑名单：探索只看不破坏。命中这些词的按钮/链接默认不点。
const BLACKLIST = /删除|注销|退出|登出|支付|付款|审批|驳回|提交|下单|发单|派单|停用|启用|重置|清空|解绑|销毁|作废|退单|发货|确认收货|转账|扣款/
fs.mkdirSync(path.join(outDir, 'shots'), { recursive: true })
const trail = []
const routeDigests = new Map()   // route → 最近一次 digest
const visited = new Set()
let step = 0
let ctx, page

const shotPath = n => path.join(outDir, 'shots', `s${String(n).padStart(2, '0')}.png`)
const log = (...xs) => console.log(new Date().toISOString().slice(11, 19), ...xs)

async function start() {
  const { chromium } = await loadChromium()
  ctx = await chromium.launchPersistentContext(
    path.join(process.env.DEMO_VIDEO_PROFILE || path.join(process.env.HOME || '.', '.demo-video'), 'profile-explore'),
    { headless: true, channel: 'chrome', viewport: { width: 1480, height: 860 } }
  )
  page = ctx.pages()[0] || await ctx.newPage()

  // 登录探测：与 survey.mjs 同口径
  let loginRequired = false
  let pwd
  try {
    await page.goto(base + '/login', { waitUntil: 'domcontentloaded', timeout: 12000 })
    await page.waitForTimeout(1000)
    pwd = page.locator('input[type="password"]').first()
    loginRequired = (await pwd.count()) > 0
  } catch { loginRequired = false }
  if (loginRequired) {
    if (!pass) {
      console.error('该系统需要登录：用 --pass 或环境变量 DEMO_PASS 提供，或确认链接是否免登录')
      await ctx.close()
      process.exit(1)
    }
    const usr = page.locator('input[type="text"], input[type="email"]').first()
    if (await usr.count()) await usr.fill(user)
    await pwd.fill(pass)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(2500)
    if (page.url().includes('/login')) {
      console.error('登录失败：检查 --user / --pass')
      await ctx.close()
      process.exit(1)
    }
    log('已登录')
  }
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)
  log(`探索会话就绪 → :${port}  （base ${base}）`)
}

// 结构摘要：复用 survey.mjs 的采集口径，JSON 保持小
async function digest() {
  return page.evaluate(() => {
    // SVG 元素没有 innerText（undefined），元素可能不存在（null），统一兜底
    const txt = e => e ? (e.innerText || '').trim() : ''
    const main = document.querySelector('.main') || document.body
    const q = s => document.querySelectorAll(s).length
    const titleEl = document.querySelector('.page-title, h1, .scr-title')
    let title = txt(titleEl).split('\n')[0]
    if (!title) title = (document.title || '').split('·')[0].trim()
    const sections = [...document.querySelectorAll('.card-title,h2')]
      .map(e => txt(e).split('\n')[0]).filter(Boolean).slice(0, 6)
    const verdictEl = document.querySelector('.verdict,[class*=verdict],[class*=conclusion],[class*=summary]')
    const numRe = /^[¥$€]?\s?-?\d[\d,.]*\s*(%|℃|kW|kWh|台|条|单|项|元)?$/
    const nums = [...main.querySelectorAll('*')]
      .filter(e => !e.children.length && typeof e.innerText === 'string')
      .map(e => e.innerText.trim())
      .filter(t => t && t.length <= 14 && numRe.test(t)).slice(0, 8)
    return {
      title: title.slice(0, 20),
      cards: q('.card'), charts: q('canvas'), rows: q('table tbody tr'),
      textLen: main.innerText.replace(/\s+/g, '').length,
      sections,
      verdict: txt(verdictEl).replace(/\s+/g, ' ').slice(0, 60),
      numbers: nums,
    }
  })
}

// 可点候选：文字 + 稳定选择器，排除黑名单 / 已访问路由 / 装饰性元素
async function candidates() {
  return page.evaluate(({ blacklistSrc, visitedRoutes }) => {
    const blacklist = new RegExp(blacklistSrc)
    const visited = new Set(visitedRoutes)
    const sel4 = el => {
      if (el.id) return '#' + CSS.escape(el.id)
      const parts = []
      let cur = el, depth = 0
      while (cur && cur.nodeType === 1 && depth < 4) {
        if (cur.id) { parts.unshift('#' + CSS.escape(cur.id)); break }
        let s = cur.tagName.toLowerCase()
        const parent = cur.parentElement
        if (parent) {
          const same = [...parent.children].filter(c => c.tagName === cur.tagName)
          if (same.length > 1) s += `:nth-of-type(${same.indexOf(cur) + 1})`
        }
        parts.unshift(s)
        cur = cur.parentElement
        depth++
      }
      return parts.join(' > ')
    }
    const els = [...document.querySelectorAll('button,a[href],[role=button],input[type=button],input[type=submit],[onclick]')]
    const seen = new Set()
    const out = []
    for (const el of els) {
      if (!el.offsetParent) continue
      const text = (el.innerText || el.value || '').trim().split('\n')[0]
      const href = el.getAttribute('href') || ''
      if (!text || text.length > 16) continue
      if (href.startsWith('javascript') || href === '#') continue
      if (blacklist.test(text)) continue
      const key = text + (href ? '|' + href : '')
      if (seen.has(key)) continue
      seen.add(key)
      const route = href.startsWith('/') && !href.startsWith('//') ? href : null
      if (route && visited.has(route)) continue
      out.push({ text, sel: sel4(el), href: href || undefined })
      if (out.length >= 18) break
    }
    return out
  }, { blacklistSrc: BLACKLIST.source, visitedRoutes: [...visited] })
}

async function observe() {
  const url = page.url()
  const route = url.startsWith(base) ? url.slice(base.length) || '/' : url
  const d = await digest()
  routeDigests.set(route, d)
  const shot = shotPath(Math.min(step + 1, 999))
  await page.screenshot({ path: shot })
  return { step, url: route, title: d.title, digest: d, candidates: await candidates(), shot }
}

async function act(op) {
  if (step >= maxSteps) throw new Error(`已达探索步数上限 ${maxSteps}，先消化轨迹或 --max-steps 调大`)
  const beforeUrl = page.url()
  const beforeShot = shotPath(step + 1)
  await page.screenshot({ path: beforeShot })
  const beforeDigest = await digest()
  let note = ''
  let blocked = false

  const targetText = op.text || (op.click ? '' : '')
  if (targetText) {
    const loc = page.getByText(targetText, { exact: true }).first()
    const t = (await loc.textContent().catch(() => '')) || ''
    if (!op.force && BLACKLIST.test(t)) { blocked = true; note = `黑名单操作「${t.trim().slice(0, 16)}」，确认是测试环境且要执行时加 force:true` }
  }
  if (op.click && !op.force && BLACKLIST.test(op.click)) { blocked = true; note = '黑名单关键词在选择器里，加 force:true 放行前请三思' }

  if (blocked) {
    return { ok: false, blocked: true, note, step, url: page.url() }
  }

  if (op.goto !== undefined) {
    const target = op.goto.startsWith('http') ? op.goto : base + op.goto
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 })
  } else if (op.back) {
    await page.goBack({ waitUntil: 'domcontentloaded' })
  } else if (op.fill) {
    await page.locator(op.fill.selector).first().fill(op.fill.value)
  } else if (op.key) {
    await page.keyboard.press(op.key)
  } else if (op.scroll !== undefined) {
    await page.evaluate(amt => {
      const el = document.querySelector('.main') || document.scrollingElement
      el.scrollBy({ top: amt, behavior: 'smooth' })
    }, op.scroll)
  } else if (op.click || op.text) {
    const loc = op.click ? page.locator(op.click).first() : page.getByText(op.text, { exact: true }).first()
    await loc.click({ timeout: op.timeout ?? 15000 })
  } else {
    throw new Error('未知操作，支持 click/text/fill/key/back/goto/scroll')
  }

  // 等画面稳一下（轻量 waitStable：innerText 连续 2 次采样不变即认为稳定，上限 4s）
  await page.waitForTimeout(500)
  await page.evaluate(async () => {
    const el = document.body
    let last = el.innerText, lastAt = Date.now()
    const start = Date.now()
    while (Date.now() - start < 4000) {
      await new Promise(r => setTimeout(r, 250))
      const cur = el.innerText
      if (cur !== last) { last = cur; lastAt = Date.now() }
      else if (Date.now() - lastAt >= 500) return
    }
  }).catch(() => {})

  const afterUrl = page.url()
  const afterShot = shotPath(step + 2)
  await page.screenshot({ path: afterShot })
  const afterDigest = await digest()
  const afterRoute = afterUrl.startsWith(base) ? afterUrl.slice(base.length) || '/' : afterUrl
  routeDigests.set(afterRoute, afterDigest)
  visited.add(afterRoute)

  step++
  const rec = {
    n: step,
    op: { ...op },
    from: beforeUrl.startsWith(base) ? beforeUrl.slice(base.length) || '/' : beforeUrl,
    to: afterRoute,
    changed: afterRoute !== (beforeUrl.startsWith(base) ? beforeUrl.slice(base.length) || '/' : beforeUrl) ||
      afterDigest.textLen !== beforeDigest.textLen,
    title: afterDigest.title,
    at: new Date().toISOString(),
  }
  trail.push(rec)
  fs.writeFileSync(path.join(outDir, 'trail.json'), JSON.stringify({ base, steps: step, trail }, null, 2))
  log(`step${step} ${JSON.stringify(op).slice(0, 60)} → ${afterRoute} (${afterDigest.title})`)
  return { ok: true, step, from: rec.from, to: afterRoute, changed: rec.changed, title: afterDigest.title, digest: afterDigest, shotBefore: beforeShot, shotAfter: afterShot }
}

// 事件草稿：按路由聚合探索事实，六格里能自动填的填上，stmt/why/risk 留白等人/模型写
function draftEvents(system) {
  const routes = [...routeDigests.keys()]
  if (!routes.length) throw new Error('还没有任何观察记录，先 observe / act')
  const events = routes.map((route, i) => {
    const d = routeDigests.get(route)
    return {
      id: `ev-${i + 1}`,
      route,
      name: d.title || route,
      score: 3,
      why: '',
      risk: '',
      trigger: `进入 ${route}（${d.sections[0] || d.title || '主页面'}）`,
      action: '',
      result: d.verdict || '',
      stmt: '',
      anchors: (d.sections || []).slice(0, 2),
      facts: { cards: d.cards, charts: d.charts, rows: d.rows, numbers: d.numbers, sections: d.sections },
    }
  })
  return {
    _note: '探索草稿：score/why/risk/stmt 需人工或模型补齐后再给 plan.mjs --events；facts 是探索时采集的页面事实，仅供写 stmt 参考',
    exploredAt: new Date().toISOString(),
    base,
    steps: step,
    events,
  }
}

const server = http.createServer(async (req, res) => {
  const json = v => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(v)) }
  try {
    if (req.method === 'GET' && req.url === '/observe') return json(await observe())
    if (req.method === 'GET' && req.url === '/trail') return json({ steps: step, trail, routes: [...routeDigests.keys()] })
    if (req.method === 'POST' && req.url === '/act') {
      const body = await new Promise((resolve, reject) => {
        let b = ''
        req.on('data', c => b += c)
        req.on('end', () => { try { resolve(JSON.parse(b || '{}')) } catch (e) { reject(e) } })
      })
      return json(await act(body))
    }
    if (req.method === 'POST' && req.url === '/events') {
      const body = await new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => r(JSON.parse(b || '{}'))) })
      const sys = body.system || 'system'
      const out = path.resolve(body.out || path.join('scenarios', `${sys}-events.json`))
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, JSON.stringify(draftEvents(sys), null, 2))
      log('事件草稿 →', out)
      return json({ ok: true, out, events: draftEvents(sys).events.length })
    }
    if (req.method === 'POST' && req.url === '/close') {
      json({ ok: true })
      setTimeout(async () => { await ctx.close(); server.close(); process.exit(0) }, 100)
      return
    }
    res.statusCode = 404
    json({ error: 'unknown endpoint' })
  } catch (e) {
    json({ ok: false, error: String(e.message || e).split('\n')[0] })
  }
})

await start()
fs.writeFileSync(path.join(outDir, 'trail.json'), JSON.stringify({ base, startedAt: new Date().toISOString(), trail: [] }, null, 2))
server.listen(port, '127.0.0.1')
process.on('SIGINT', async () => { await ctx.close(); process.exit(0) })
