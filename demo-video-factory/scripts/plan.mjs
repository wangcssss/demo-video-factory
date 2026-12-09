#!/usr/bin/env node
// 分镜规划：把「目标时长 + 讲哪些事件」变成一张分镜表，并生成场景脚本骨架。
//
// 三种模式：
//   事件模式（推荐）：--events scenarios/ems-events.json       按业务事件排，顺序即故事顺序
//   指令模式（你说了算）：--routes /,/sysdiagnosis,/efficiency  顺序即叙事顺序
//   页面自动（兜底）：--auto --score scenarios/score.json       按页面得分选段，按导航顺序排
//
// 用法:
//   node plan.mjs --system scenarios/system.json --events scenarios/ems-events.json --duration 180
//   node plan.mjs --system scenarios/system.json --duration 90 --auto --score scenarios/score.json
//   node plan.mjs --system scenarios/system.json --duration 60 --routes /,/sysdiagnosis
//   node plan.mjs ... --id ems-90s --cps 4.5 --out scenarios
import fs from 'node:fs'
import path from 'node:path'

const argv = process.argv.slice(2)
const arg = (k, d) => {
  const i = argv.indexOf('--' + k)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d
}
const flag = (k) => argv.includes('--' + k)

const systemFile = arg('system', path.resolve('scenarios', 'system.json'))
const duration = Number(arg('duration', 90))
const cps = Number(arg('cps', 4.5))          // 实测字/秒，换音色后需重校
const id = arg('id', `demo-${duration}s`)
const outDir = arg('out', path.resolve('scenarios'))
const scoreFile = arg('score', path.resolve('scenarios', 'score.json'))
const eventsFile = arg('events', '')
const routeArg = arg('routes', '')

if (!fs.existsSync(systemFile)) {
  console.error(`找不到档案 ${systemFile}，先跑：node survey.mjs --base http://localhost:5174`)
  process.exit(1)
}
const sys = JSON.parse(fs.readFileSync(systemFile, 'utf8'))
const byRoute = new Map(sys.pages.map(p => [p.route, p]))

// ① 选段：指令优先，没指令就按 AI 评分
// 段数不设档位：按「每段目标秒数」推导，可用 --segments 直接指定
const segArg = Number(arg('segments', 0))
const perSeg = Number(arg('seg', 18))
const pagesAvailable = sys.pages.length
let n = segArg > 0
  ? Math.min(segArg, pagesAvailable)
  : Math.max(2, Math.min(pagesAvailable, Math.round(duration / perSeg)))

let picked
let mode
if (eventsFile) {
  if (!fs.existsSync(eventsFile)) {
    console.error(`找不到事件表 ${eventsFile}：先按 templates/scene-map.md 写 scene-map，再把事件落成 events.json`)
    process.exit(1)
  }
  mode = 'events'
  const raw = JSON.parse(fs.readFileSync(eventsFile, 'utf8'))
  const list = Array.isArray(raw) ? raw : (raw.events || [])
  if (!list.length) {
    console.error('事件表为空：至少要有 3 个填满六格的事件')
    process.exit(1)
  }
  for (const e of list) {
    if (!e.id || !e.route) {
      console.error(`事件缺少 id 或 route：${JSON.stringify(e).slice(0, 140)}`)
      process.exit(1)
    }
    if (!byRoute.has(e.route)) console.error(`提示：事件 ${e.id} 的 route ${e.route} 不在档案里，录制时可能 404`)
    if (!e.stmt) console.error(`提示：事件 ${e.id} 没有说明句 stmt，旁白容易写成形容词`)
  }
  // 默认全部入镜；--segments N 时按分取前 N，再还原事件表里的故事顺序
  const scored = list.map((e, i) => ({ e, i, s: Number(e.score ?? 3) }))
  const take = segArg > 0 ? scored.slice().sort((a, b) => b.s - a.s).slice(0, segArg) : scored
  const chosen = take.slice().sort((a, b) => a.i - b.i)
  n = chosen.length
  picked = chosen.map(({ e }) => ({
    route: e.route,
    weight: Math.max(0.8, Number(e.score ?? 3)),
    why: e.why,
    event: e,
  }))
  console.log(`叙事单位：业务事件（${n} 个，来自 ${eventsFile}）`)
} else if (routeArg) {
  mode = 'explicit'
  const list = routeArg.split(',').map(s => s.trim()).filter(Boolean)
  const missing = list.filter(r => !byRoute.has(r))
  if (missing.length) {
    console.error(`档案里没有这些路由：${missing.join(' ')}\n可选：${[...byRoute.keys()].join(' ')}`)
    process.exit(1)
  }
  picked = list.map(r => ({ route: r, weight: 1 }))
} else {
  mode = 'auto'
  let score
  if (fs.existsSync(scoreFile)) {
    score = JSON.parse(fs.readFileSync(scoreFile, 'utf8'))
    console.log(`评分来源：${scoreFile}（模型判断，带理由）`)
  } else {
    // 无评分文件时退化为启发式：只看页面事实，不理解业务。适合「拿到 URL 先出一版」。
    console.log('评分来源：启发式（无 score.json，仅按页面结构判断，质量低于模型打分）')
    score = {}
    for (const pg of sys.pages) {
      let v = 3
      if (pg.charts > 0) v += 1.2
      if (pg.rows >= 3) v += 0.4
      if (pg.textLen >= 300 && pg.textLen <= 1600) v += 0.5
      if (pg.textLen < 120) v -= 1.5
      if (pg.textLen > 3000) v -= 0.4
      if (/设置|配置|规则|参数|管理项/.test(pg.title)) v -= 1.5
      if (/总览|首页|驾驶舱|大屏|概览|dashboard/i.test(pg.title)) v += 0.8
      if ((pg.actions || []).length) v += 0.3
      if (pg.route === '/') v += 0.5
      score[pg.route] = { score: Math.max(1, Math.round(v * 10) / 10), why: '按页面结构推断（启发式）' }
    }
  }
  const ranked = Object.entries(score)
    .filter(([r]) => byRoute.has(r))
    .sort((a, b) => (b[1].score ?? 0) - (a[1].score ?? 0))
    .slice(0, n)
  // 选中后按导航顺序排，而不是按分数——叙事要顺着系统走
  const navOrder = sys.pages.map(p => p.route)
  picked = ranked
    .map(([route, s]) => ({ route, weight: Math.max(0.8, s.score ?? 1), why: s.why }))
    .sort((a, b) => navOrder.indexOf(a.route) - navOrder.indexOf(b.route))
}

// ② 分时长：扣掉每段固定尾巴和开场准备，其余按权重分
const tail = 0.9
const prep = 2
const usable = Math.max(8, duration - picked.length * tail - prep)
const sumW = picked.reduce((a, p) => a + p.weight, 0)
const segments = picked.map(p => {
  const page = byRoute.get(p.route) || {}
  const ev = p.event || null
  const seconds = Math.round((usable * p.weight / sumW) * 10) / 10
  return {
    route: p.route,
    event: ev ? ev.id : undefined,
    routes: ev ? (ev.routes || [ev.route]) : undefined,
    title: ev ? (ev.name || ev.id) : (page.title || p.route),
    weight: p.weight,
    why: p.why,
    risk: ev ? ev.risk : undefined,
    stmt: ev ? ev.stmt : undefined,
    seconds,
    chars: Math.round(seconds * cps),
    sections: ev
      ? (ev.sections || [ev.trigger, ev.action, ev.result].filter(Boolean))
      : (page.sections || []),
    anchors: ev
      ? (ev.anchors || (ev.anchor ? [ev.anchor] : []))
      : (page.anchors || []),
  }
})

const totalChars = segments.reduce((a, s) => a + s.chars, 0)
const estTotal = Math.round(segments.reduce((a, s) => a + s.seconds + tail, 0) + prep)

// ③ 落盘：分镜表 + 场景骨架
fs.mkdirSync(outDir, { recursive: true })
const plan = { id, duration, mode, cps, viewport: sys.viewport, totalChars, estTotal, segments }
fs.writeFileSync(path.join(outDir, `${id}.plan.json`), JSON.stringify(plan, null, 2))

const L = []
const modeLabel = { events: '按事件', auto: 'AI 选段', explicit: '按指令' }[mode] || mode
L.push(`// 由 plan.mjs 生成 · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`)
L.push(`// 目标 ${duration}s · ${modeLabel} · 共 ${totalChars} 字（≈${estTotal}s）`)
L.push('//')
L.push('// 叙事单位是事件，不是页面：一段可以跨页，跨页用动作衔接（点开、下钻、生成），不要念导航。')
L.push('// 下一步：把每段 narration 里的「待写N字」换成真实旁白（围绕该段说明句写，N 字上下，4.5 字/秒）。')
L.push('// 没替换就直接录制，make.mjs 会报错拦下，不会产出带占位音的废片。')
L.push('//')
L.push('// 需要推近时，在对应 step 的 ops 末尾加一行（倍率见 references/dsl.md）：')
L.push("//   { focus: { selector: '.attr-card', scale: 1.5 } }")
L.push("//   或按原文定位：{ focus: { selector: '.evidence', text: '策略整体衰减', scale: 3 } }")
L.push('// 需要指某一行时：{ spotlight: { selector: \'table tr:nth-child(3)\' } }')
for (const s of segments) {
  const tag = s.event ? s.event.padEnd(4) : ''
  L.push(`//   ${tag} ${s.route.padEnd(14)} ${String(s.seconds).padStart(5)}s ${String(s.chars).padStart(4)}字  ${s.title}`)
}
L.push(`const BASE = ${JSON.stringify(sys.base)}`)
L.push('')
if (sys.login) {
  L.push('// ↓ 登录适配段：接口路径、字段名、storage key 因系统而异，换系统时改这里')
  L.push("const auth = await fetch(BASE + '/api/login', {")
  L.push("  method: 'POST',")
  L.push("  headers: { 'Content-Type': 'application/json' },")
  L.push("  body: JSON.stringify({ username: process.env.DEMO_USER || 'admin', password: process.env.DEMO_PASS })")
  L.push('}).then(r => r.json())')
  L.push("if (!auth.token) throw new Error('登录失败：检查 DEMO_USER / DEMO_PASS，或确认登录接口路径')")
  L.push(`const AUTH = 'localStorage.setItem("ems-token",' + JSON.stringify(auth.token) + ');' +`)
  L.push(`  'localStorage.setItem("ems-user",' + JSON.stringify(JSON.stringify({ username: auth.username, display_name: auth.display_name, role: auth.role })) + ');'`)
  L.push('')
} else {
  L.push('// 免登录系统：直接导航即可，无需注入凭据')
  L.push('')
}
L.push('export default {')
L.push(`  id: ${JSON.stringify(id)},`)
L.push(`  width: ${sys.viewport?.width || 1480},`)
L.push(`  height: ${sys.viewport?.height || 860},`)
L.push('  steps: [')
segments.forEach((s, i) => {
  const hints = s.sections.length ? s.sections.join(' / ') : '（无区块标题）'
  const head = s.event ? `${s.event} ${s.title}` : s.title
  if (s.event && (s.stmt || s.risk)) {
    L.push('    // ' + s.event + (s.why ? ` · ${s.why}` : ''))
    if (s.stmt) L.push('    // 说明句：' + s.stmt)
    if (s.risk) L.push('    // 风险：' + s.risk)
    if (s.anchors.length) L.push('    // 可标注锚点：' + s.anchors.slice(0, 3).join(' | '))
  }
  L.push('    {')
  L.push(`      narration: ${JSON.stringify(`「待写${s.chars}字」${head}｜${hints}`)},`)
  L.push('      ops: [')
  if (i === 0 && sys.login) {
    L.push("        { goto: BASE + '/login' },")
    L.push('        { eval: AUTH },')
  }
  const routes = s.routes && s.routes.length ? s.routes : [s.route]
  routes.forEach((rt, ri) => {
    L.push(`        { goto: BASE + ${JSON.stringify(rt)} },`)
    if (ri === 0 && s.anchors[0]) L.push(`        { waitFor: ${JSON.stringify(s.anchors[0])}, timeout: 20000 },`)
    L.push(`        { wait: ${ri === 0 ? (i === 0 ? 2600 : 2400) : 1800} }`)
  })
  L.push('      ]')
  L.push(i === segments.length - 1 ? '    }' : '    },')
})
L.push('  ]')
L.push('}')
fs.writeFileSync(path.join(outDir, `${id}.mjs`), L.join('\n') + '\n')

// ④ 控制台分镜表
console.log(`\n${id}  ${duration}s  ${modeLabel}(${n}段)  共 ${totalChars} 字 ≈ ${estTotal}s\n`)
console.log('  事件  秒数  字数  路由            标题 / 要说到的事')
console.log('  ' + '-'.repeat(80))
for (const s of segments) {
  const tag = (s.event || '—').padEnd(4)
  console.log(`  ${tag}  ${String(s.seconds).padStart(4)}  ${String(s.chars).padStart(4)}  ${s.route.padEnd(15)} ${(s.title || '').slice(0, 16).padEnd(17)} ${s.sections.slice(0, 2).join(' / ')}`)
}
const short = segments.filter(s => s.seconds < 5)
if (short.length) console.log(`\n提示：${short.map(s => s.event || s.route).join(' ')} 短于 5 秒，旁白大概只有一两句。`)
const thin = mode === 'events' ? segments.filter(s => !s.stmt) : []
if (thin.length) console.log(`提示：${thin.map(s => s.event || s.route).join(' ')} 没有说明句，旁白容易写成功能描述。`)
console.log(`\n分镜表 → ${path.join(outDir, `${id}.plan.json`)}\n脚本骨架 → ${path.join(outDir, `${id}.mjs`)}`)
console.log('填写旁白后：node <skill>/scripts/make.mjs ' + path.join(outDir, `${id}.mjs`))
