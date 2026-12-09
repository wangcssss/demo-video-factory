#!/usr/bin/env node
// 量取各页面可滚动容器的超出高度，用于编排滚动动作
// 用法: node measure.mjs <measure.json>
// measure.json 形如: { "系统名": { "base": "http://localhost:5173", "userPh": "请输入用户名", "routes": ["/", "/compare"] } }
// 账号口令只从环境变量取：DVF_USER / DVF_PASS（配置文件里不接受 pass 字段）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadChromium } from './deps.mjs'

const { chromium } = await loadChromium()

const cfgFile = process.argv[2]
if (!cfgFile) { console.error('用法: node measure.mjs <measure.json>'); process.exit(1) }
const targets = JSON.parse(fs.readFileSync(path.resolve(cfgFile), 'utf8'))
if (Object.values(targets).some(t => t.pass !== undefined)) throw new Error('measure.json 不接受 pass 字段：口令请用环境变量 DVF_PASS 传入')
const user = process.env.DVF_USER ?? 'admin'
const pass = process.env.DVF_PASS ?? (console.log('(未设 DVF_PASS，用默认口令 admin123)'), 'admin123')
const profileDir = path.join(os.tmpdir(), 'demo-video', 'profiles', '_measure')
fs.rmSync(profileDir, { recursive: true, force: true })

const ctx = await chromium.launchPersistentContext(profileDir, { headless: true, channel: 'chrome', viewport: { width: 1480, height: 860 } })
const page = ctx.pages()[0] || await ctx.newPage()

for (const [id, t] of Object.entries(targets)) {
  await page.goto(t.base + '/', { waitUntil: 'domcontentloaded' })
  await page.locator(`input[placeholder="${t.userPh || '请输入账号'}"]`).fill(user)
  await page.locator(`input[placeholder="${t.passPh || '请输入密码'}"]`).fill(pass)
  await page.click(t.submit || 'button[type="submit"]')
  await page.waitForTimeout(3000)
  for (const r of t.routes) {
    await page.goto(t.base + r, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(2500)
    const m = await page.evaluate(() => {
      const cands = [document.querySelector('main.main'), document.querySelector('.main'), document.querySelector('.content'), document.scrollingElement]
      const el = cands.find(c => c && c.scrollHeight > c.clientHeight + 60) || document.scrollingElement
      return { over: Math.max(0, el.scrollHeight - el.clientHeight), tag: el.tagName + '.' + (el.className || '').split(' ')[0] }
    })
    console.log(`${id.padEnd(9)} ${r.padEnd(28)} 超出 ${String(m.over).padStart(5)}px  (容器 ${m.tag})`)
  }
}
await ctx.close()
fs.rmSync(profileDir, { recursive: true, force: true })
