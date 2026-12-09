#!/usr/bin/env node
// 源码摘要：把「一个陌生系统的源码」压成一页事实底稿，供 ⓪ 业务建模使用。
//
// 它不做判断，只回答四件事：
//   1. 有哪些路由（入口在哪、哪些是主流程）
//   2. 有哪些接口（动作是什么）
//   3. 有哪些状态/枚举（谁能把什么改成什么）
//   4. 有哪些说明句候选（结论 / 原因 / 建议 / 阈值）和它们的锚点
//
// 用法:
//   node probe.mjs --src ./frontend/src --out scenarios/source-digest.md
//   node probe.mjs --src ./src,./server --out scenarios/source-digest.md
//   node probe.mjs --src ./frontend/src            # 不传 --out 时打印到 stdout
//
// 摘要只用来「核对事实」，业务语义仍要人/模型读代码后写进 scene-map。
import fs from 'node:fs'
import path from 'node:path'

const argv = process.argv.slice(2)
const arg = (k, d) => {
  const i = argv.indexOf('--' + k)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d
}
const srcArg = arg('src', '')
const outArg = arg('out', '')
const maxFiles = Number(arg('max', 4000))

if (!srcArg) {
  console.error('用法：node probe.mjs --src ./frontend/src [--out scenarios/source-digest.md]')
  process.exit(1)
}

const CODE_EXT = new Set(['.vue', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.java', '.go', '.kt', '.rb', '.php', '.cs'])
const SKIP_DIR = /^(node_modules|dist|build|out|coverage|\.git|\.next|\.nuxt|\.output|target|vendor|__pycache__|venv|\.venv|assets)$/
const SKIP_FILE = /(\.min\.|\.bundle\.|\.map$|\.d\.ts$|package-lock\.json)/

const roots = srcArg.split(',').map(s => path.resolve(s.trim())).filter(Boolean)
const files = []
const walk = dir => {
  if (files.length >= maxFiles) return
  let ents
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of ents) {
    if (files.length >= maxFiles) return
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (!SKIP_DIR.test(e.name)) walk(p)
    } else if (CODE_EXT.has(path.extname(e.name).toLowerCase()) && !SKIP_FILE.test(e.name)) {
      files.push(p)
    }
  }
}
roots.forEach(walk)

const rel = p => path.relative(process.cwd(), p) || p
// 行号查询：每文件预计算行首偏移数组 + 二分。朴素 slice+split 对每个匹配全文扫描，
// 大仓库（几千文件、数百个中文长句）会退化成近似平方复杂度
const makeLineFinder = (text) => {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1)
  return idx => {
    let lo = 0, hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= idx) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
}
const uniqBy = (arr, keyFn) => {
  const seen = new Set()
  return arr.filter(x => {
    const k = keyFn(x)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
const clean = s => s.replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim()

const routes = []
const endpoints = []
const enums = []
const anchors = []
const statements = []
const cjkAll = []

// 说明句的语义线索：类名 / 变量名 / 字段名
const SEM = {
  verdict: /(verdict|conclusion|outcome|judge|diagnosis|result)/i,
  reason: /(reason|cause|evidence|analysis|attribut|why|factor)/i,
  suggestion: /(suggest|recommend|action|advice|next|todo|处置|建议)/i,
  threshold: /(threshold|baseline|limit|rule|criteria|warn)/i,
}
const ANCHOR_CLASS = /class(?:Name)?\s*=\s*(?:"([^"]+)"|'([^']+)'|\{`([^`]+)`\})/g
const ANCHOR_CSS = /\.([a-zA-Z][\w-]*(?:verdict|conclusion|insight|summary|reason|evidence|analysis|suggest|recommend|threshold|baseline|limit|verdict|next-step)[\w-]*)\b/g

for (const f of files) {
  let text
  try { text = fs.readFileSync(f, 'utf8') } catch { continue }
  if (text.length > 600_000) continue
  const isVue = f.endsWith('.vue')
  const lineAt = makeLineFinder(text)

  // ① 路由
  const routeRe = /(?:path\s*:\s*|path\s*=\s*|<Route[^>]*\spath\s*=\s*|@(?:app|router|bp)\.(?:route|get|post)\(\s*)['"`]([^'"`]+)['"`]/g
  let m
  while ((m = routeRe.exec(text))) {
    const p = m[1]
    if (!p.startsWith('/')) continue
    if (/^\/(api|static|assets|public)\b/.test(p)) continue
    // 只看「本路由对象」的范围：从 path 往后 260 字符，避免抓到上一条路由的 component
    const ctx = text.slice(m.index, m.index + 260)
    const titleM = ctx.match(/(?:title|name)\s*:\s*['"`]([^'"`]{2,40})['"`]/)
    const compM = ctx.match(/component\s*:\s*(?:\(\)\s*=>\s*)?(?:import\(\s*['"`]([^'"`]+)['"`]|([A-Za-z_$][\w$]*))/)
    let comp = compM ? (compM[1] || compM[2] || '') : ''
    comp = comp.split('/').pop().replace(/\.vue$|\.jsx?$|\.tsx?$/, '')
    routes.push({
      route: p,
      title: titleM ? titleM[1] : comp,
      file: rel(f),
      line: lineAt(m.index),
    })
  }

  // ② 接口：不依赖调用写法，凡是以 /api 或 http 开头的字面量都记，方法从同一行取
  const epRe = /['"`]((?:\/api\/|\/v\d+\/|https?:\/\/)[^'"`\s]*)['"`]/g
  while ((m = epRe.exec(text))) {
    const u = m[1]
    if (/\.(png|jpe?g|svg|css|woff2?|ico|map)$/i.test(u)) continue
    const lineStart = text.lastIndexOf('\n', m.index) + 1
    const lineEnd = text.indexOf('\n', m.index)
    const lineText = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd)
    const method = (lineText.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/) || [])[1] || ''
    endpoints.push({ endpoint: u, method, file: rel(f), line: lineAt(m.index) })
  }
  const decorRe = /@(?:GetMapping|PostMapping|RequestMapping|PutMapping|DeleteMapping)\(\s*(?:value\s*=\s*)?["']([^"']+)["']/g
  while ((m = decorRe.exec(text))) {
    endpoints.push({ endpoint: m[1], file: rel(f), line: lineAt(m.index) })
  }

  // ③ 状态 / 枚举：const X = { A: '中文' } 或 枚举数组
  if (/(status|state|阶段|状态)/i.test(text)) {
    const objRe = /(?:const|let|var|export\s+const)\s+([A-Z][A-Z0-9_]{2,})\s*=\s*\{([\s\S]{0,900}?)\n\}/g
    while ((m = objRe.exec(text))) {
      const body = m[2]
      const pairs = [...body.matchAll(/([A-Za-z_][\w-]*)\s*:\s*['"`]([^'"`]{1,20})['"`]/g)]
        .map(x => `${x[1]} → ${x[2]}`)
      if (pairs.length >= 2 && /(status|state|阶段|状态)/i.test(m[1] + body)) {
        enums.push({ name: m[1], values: pairs.slice(0, 12), file: rel(f), line: lineAt(m.index) })
      }
    }
  }

  // ④ 锚点：类名 / 选择器线索
  if (isVue || /class=/.test(text)) {
    let am
    ANCHOR_CLASS.lastIndex = 0
    while ((am = ANCHOR_CLASS.exec(text))) {
      const cls = (am[1] || am[2] || am[3] || '').split(/\s+/).filter(Boolean)
      for (const c of cls) {
        for (const [kind, re] of Object.entries(SEM)) {
          if (re.test(c)) {
            anchors.push({ selector: '.' + c, kind, file: rel(f), line: lineAt(am.index) })
          }
        }
      }
    }
  }
  let cm
  ANCHOR_CSS.lastIndex = 0
  while ((cm = ANCHOR_CSS.exec(text))) {
    for (const [kind, re] of Object.entries(SEM)) {
      if (re.test(cm[1])) anchors.push({ selector: '.' + cm[1], kind, file: rel(f), line: lineAt(cm.index) })
    }
  }

  // ⑤ 中文长句：说明句的原材料
  const strRe = /['"`]([^'"`\n]{6,160})['"`]/g
  while ((m = strRe.exec(text))) {
    const s = clean(m[1])
    if (!/[\u4e00-\u9fa5]/.test(s)) continue
    if (/^[\s\d\W]+$/.test(s.replace(/[\u4e00-\u9fa5]/g, ''))) continue
    if (!/[\u4e00-\u9fa5]/.test(s)) continue
    if (/^(http|\/)/.test(s)) continue
    if (/[{}<>]/.test(s)) continue
    if (/\$\{/.test(s)) continue
    const cjk = (s.match(/[\u4e00-\u9fa5]/g) || []).length
    if (cjk < 8) continue
    cjkAll.push({ text: s, file: rel(f), line: lineAt(m.index) })
  }
}

// 分类说明句：按关键词粗分，仅供人工挑选
function classify(s) {
  if (/(建议|下一步|应当|需要|请|处置|安排|派单|转工单)/.test(s)) return 'suggestion'
  if (/(原因|因为|由于|归因|源于|来自|符合|说明|判断)/.test(s)) return 'reason'
  if (/(阈值|基线|上限|下限|超过|低于|高于|达到|越限|标准)/.test(s)) return 'threshold'
  if (/(结论|因此|总体|整体|可用|正常|异常|风险|健康|评分)/.test(s)) return 'verdict'
  return ''
}

const routeList = uniqBy(routes, r => r.route + r.file)
  .sort((a, b) => a.route.localeCompare(b.route))
const epList = uniqBy(endpoints, e => e.endpoint.replace(/\$\{[^}]*\}/g, ':x'))
const enumList = uniqBy(enums, e => e.name)
const anchorList = uniqBy(anchors, a => a.selector + a.kind)
const stmtList = uniqBy(cjkAll, s => s.text)
  .map(s => ({ ...s, kind: classify(s.text) }))
  .sort((a, b) => (a.kind === b.kind ? 0 : a.kind ? -1 : 1))
const statementList = stmtList.filter(s => s.kind)

const lines = []
const push = (...xs) => lines.push(...xs)
const now = new Date().toISOString().slice(0, 16).replace('T', ' ')

push(`# 源码摘要 · ${path.basename(path.resolve(roots[0]))}`)
push('')
push(`> 由 probe.mjs 生成（${now}），共扫描 ${files.length} 个源码文件。`)
push('> **只列事实，不做判断。** 业务语义请读代码后写进 \`scenarios/<system>-scene-map.md\`；')
push('> 这份摘要用来核对「事件涉及的页面、接口、状态、锚点是否真实存在」。')
push('')

push('## 一、路由表')
push('')
push('| 路由 | 页面标题线索 | 位置 |')
push('|---|---|---|')
for (const r of routeList.slice(0, 80)) {
  push(`| \`${r.route}\` | ${r.title || '—'} | ${r.file}:${r.line} |`)
}
if (!routeList.length) push('| — | 未识别到路由，可能是纯后端仓库或用了动态路由 | — |')
push('')

push('## 二、接口清单')
push('')
if (epList.length) {
  push('| 方法 | 接口 | 位置 |')
  push('|---|---|---|')
  for (const e of epList.slice(0, 120)) push(`| ${e.method || '—'} | \`${e.endpoint}\` | ${e.file}:${e.line} |`)
} else push('未识别到接口调用（可能封装在 request 层，手动补）')
push('')

push('## 三、状态与枚举')
push('')
if (enumList.length) {
  for (const e of enumList.slice(0, 30)) {
    push(`- **${e.name}**（${e.file}:${e.line}）：${e.values.join(' · ')}`)
  }
  push('')
  push('> 状态枚举决定「谁能把什么改成什么」，是事件里「系统响应 / 结果」两格的依据。')
} else push('未识别到状态枚举，手动搜 `status` / `state` 常量表。')
push('')

push('## 四、说明句候选')
push('')
push('旁白只能围绕这四类句子写。`kind` 是关键词粗分，最终由人选。')
push('')
if (statementList.length) {
  push('| 类型 | 原文 | 位置 |')
  push('|---|---|---|')
  for (const s of statementList.slice(0, 120)) {
    push(`| ${s.kind} | ${s.text.replace(/\|/g, '\\|')} | ${s.file}:${s.line} |`)
  }
} else push('未识别到说明句，可能是文案走了接口/配置，运行后从页面取。')
push('')

push('## 五、可标注锚点（类名线索）')
push('')
if (anchorList.length) {
  push('| 选择器 | 语义 | 位置 |')
  push('|---|---|---|')
  for (const a of anchorList.slice(0, 80)) push(`| \`${a.selector}\` | ${a.kind} | ${a.file}:${a.line} |`)
  push('')
  push('> 优先级：结论句 > 原因句 > 建议句 > 关键数字 > 整卡。命中不到就改用 `focus.text` 按原文定位。')
} else push('未识别到语义类名，改用 `focus.text` 按页面固定文案定位。')
push('')

push('## 六、下一步')
push('')
push('1. 按 `references/business-scene.md` 的四个问题，把上面的路由收敛成 3~5 个业务事件。')
push('2. 每个事件填满六格（触发 / 角色动作 / 系统响应 / 结果 / 说明句 / 锚点），写进 scene-map。')
push('3. 说明句只从第四节里挑，挑不到的事件说明它没有可讲的价值。')
push('4. 锚点先按第五节试，跑不通再在浏览器里核一遍 DOM。')
push('')

const md = lines.join('\n') + '\n'
if (outArg) {
  const out = path.resolve(outArg)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, md)
  console.error(`源码摘要 → ${out}`)
  console.error(`路由 ${routeList.length} · 接口 ${epList.length} · 枚举 ${enumList.length} · 说明句 ${statementList.length} · 锚点 ${anchorList.length}`)
} else {
  process.stdout.write(md)
}
