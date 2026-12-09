#!/usr/bin/env node
// 系统档案采集：登录后遍历侧边栏可达的路由，记录每页结构特征，供 AI 判断「哪些功能值得讲」。
// 只采事实，不做判断——判断交给 score.json（模型写，带理由）。
//
// 用法:
//   node survey.mjs --base http://localhost:5174   # 口令走 --pass 或环境变量 DEMO_USER / DEMO_PASS，不硬编码
//   node survey.mjs --base http://localhost:5174 --out scenarios/system.json --wait 2500
import fs from 'node:fs'
import path from 'node:path'
import { loadChromium } from './deps.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => {
  const i = argv.indexOf('--' + k)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d
}

const base = arg('base', 'http://localhost:5174').replace(/\/$/, '')
const user = arg('user', process.env.DEMO_USER || 'admin')
const pass = arg('pass', process.env.DEMO_PASS || '')
const wait = Number(arg('wait', 2600))
const outFile = arg('out', path.resolve('scenarios', 'system.json'))

const { chromium } = await loadChromium()
const ctx = await chromium.launchPersistentContext(
  path.join(process.env.HOME || '.', '.demo-video', 'profile-survey'),
  { headless: true, channel: 'chrome', viewport: { width: 1480, height: 860 } }
)
const page = ctx.pages()[0] || await ctx.newPage()

// ① 登录：先探测有没有登录页，没有就当免登录系统（很多内部系统走 SSO 或直接开放）
const noLogin = argv.includes('--no-login')
let loginRequired = false
let pwd
if (!noLogin) {
  try {
    await page.goto(base + '/login', { waitUntil: 'domcontentloaded', timeout: 12000 })
    await page.waitForTimeout(1000)
    pwd = page.locator('input[type="password"]').first()
    loginRequired = (await pwd.count()) > 0
  } catch {
    loginRequired = false
  }
}
if (noLogin) console.log('按免登录系统处理（--no-login）')
else if (!loginRequired) console.log('未检测到登录表单，按免登录系统继续')
else {
  if (!pass) {
    console.error('该系统需要登录，但未提供口令：用 --pass 或环境变量 DEMO_PASS 提供')
    await ctx.close()
    process.exit(1)
  }
  const usr = page.locator('input[type="text"], input[type="email"]').first()
  if (await usr.count()) await usr.fill(user)
  await pwd.fill(pass)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(2500)
  if (page.url().includes('/login')) {
    console.error('登录失败：检查 --user / --pass，或确认 /login 页面能正常登录')
    await ctx.close()
    process.exit(1)
  }
}
// 采集统一从首页起步
await page.goto(base + '/', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(Math.min(wait, 2000))

// ② 从侧边栏抓路由 + 链接文字（页面没写 .page-title 时用文字当标题）
const navList = await page.evaluate(() => {
  const seen = new Map()
  for (const a of document.querySelectorAll('a[href^="/"]')) {
    const href = a.getAttribute('href')
    const text = (a.innerText || '').trim().split('\n')[0]
    if (href && !href.startsWith('/login') && !href.startsWith('/device/') && !seen.has(href)) {
      seen.set(href, text)
    }
  }
  return [...seen.entries()].map(([href, text]) => ({ href, text }))
})
const extra = arg('extra', '').split(',').map(s => s.trim()).filter(Boolean)
let routes = navList.map(n => n.href)
const navTitle = new Map(navList.map(n => [n.href, n.text]))
for (const e of extra) if (!routes.includes(e)) routes.push(e)
if (!routes.length) routes.push('/')

// ③ 逐页采集
const pages = []
for (const route of routes) {
  await page.goto(base + route, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(wait)
  const feat = await page.evaluate((navTitle) => {
    const main = document.querySelector('.main') || document.body
    const q = (s) => document.querySelectorAll(s).length
    const titleEl = document.querySelector('.page-title, h1, .scr-title')
    let title = (titleEl?.innerText || '').split('\n')[0].trim()
    if (!title) title = navTitle || (document.title || '').split('·')[0].trim()
    title = title.slice(0, 20)
    const sub = (document.querySelector('.page-title .sub')?.innerText || '').trim().slice(0, 60)
    // 区块标题最能说明「这页有什么」，取前 6 个
    const sections = [...document.querySelectorAll('.card-title')]
      .map(e => e.innerText.split('\n')[0].trim())
      .filter(Boolean).slice(0, 6)
    // 屏幕上的数字（含单位），用于判断「有没有具体结论可讲」
    // 通用数字：任何带单位的短文本，不依赖具体类名
    const numRe = /^[¥$€]?\s?-?\d[\d,.]*\s*(%|℃|kW|kWh|m²|W\/m²|RT|A|V|分|台|条|单|项|元|小时|分钟)?$/
    const nums = [...main.querySelectorAll('*')]
      .filter(e => !e.children.length)
      .map(e => e.innerText.trim())
      .filter(t => t && t.length <= 14 && numRe.test(t))
      .slice(0, 10)
    // 页面大纲：标题 + 紧邻的说明文字，替代「读源码」来理解这页有什么
    const outline = []
    for (const el of main.querySelectorAll('h1,h2,h3,h4,.card-title,[class*=title],[class*=Title]')) {
      const h = el.innerText.trim().split('\n')[0]
      if (!h || h.length > 40) continue
      const sib = el.nextElementSibling
      const body = (sib && sib.innerText ? sib.innerText : '').replace(/\s+/g, ' ').trim().slice(0, 90)
      if (outline.some(o => o.h === h)) continue
      outline.push({ h, body })
      if (outline.length >= 10) break
    }
    // 能做什么：按钮/链接文字去重，说明这页支持哪些动作
    const actions = [...new Set([...main.querySelectorAll('button,a[role=button],[class*=btn]')]
      .map(e => e.innerText.trim().split('\n')[0])
      .filter(t => t && t.length <= 12))].slice(0, 10)
    return {
      title, sub,
      cards: q('.card'),
      charts: q('canvas'),
      rows: q('table tbody tr'),
      buttons: q('button'),
      textLen: main.innerText.replace(/\s+/g, '').length,
      sections, numbers: nums,
      outline, actions,
    }
  }, navTitle.get(route) || '')
  // 记录三个可聚焦区块，供编排时直接引用
  const anchors = await page.evaluate(() => {
    const pick = ['.act-row', '.attr-card', '.chain', '.dev', '.table', '.chart-wrap', '.card']
    return pick.filter(s => document.querySelector(s)).slice(0, 4)
  })
  pages.push({ route, ...feat, anchors })
  console.log(
    `${route.padEnd(14)} 卡${String(feat.cards).padStart(2)} 图${String(feat.charts).padStart(2)} ` +
    `行${String(feat.rows).padStart(3)} 字${String(feat.textLen).padStart(4)}  ${feat.title}`
  )
}

const result = {
  base,
  login: loginRequired,
  capturedAt: new Date().toISOString(),
  viewport: { width: 1480, height: 860 },
  pages,
}
fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify(result, null, 2))
console.log(`\n已写入 ${outFile}（${pages.length} 个页面）`)
await ctx.close()
