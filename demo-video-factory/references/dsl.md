# 场景 DSL 与旁白写作规则

## ops 操作清单（make.mjs applyOp）

| op | 参数 | 说明 |
|---|---|---|
| `goto` | URL | `waitUntil: domcontentloaded`，30s 超时；支持 `file://`（示例用） |
| `fill` | `{selector, value}` | 输入框赋值 |
| `click` | selector | 点第一个匹配（`.first()`） |
| `clickText` | 文本 + `{exact?, timeout?}` | 按可见文字点击；默认 exact=true，按钮带图标/前缀时传 `exact:false` |
| `selectOption` | `{selector, index? \| label?}` | index 按 `<option>` 序号；下拉 label 会随模板变，优先用 index |
| `waitFor` | selector + `{timeout?}` | 等元素出现 |
| `waitText` | 文本 + `{timeout?}` | 等关键结论字串出现（计算慢的按钮用 45000） |
| `wait` | 毫秒 | 固定停留 |
| `key` | 如 `'Enter'` | 键盘 |
| `scroll` | 像素 | 对 `main.main/.main/.content/scrollingElement` 里第一个真可滚容器平滑滚动 |
| `scrollTo` | selector | 元素滚入视区 |
| `eval` | JS 字符串 | 逃生口：注入登录态、改页面状态（如 `localStorage.setItem(...)`） |
| `focus` | `{selector, scale?, text?, fit?, maxScale?, fitMargin?, ms?, anchorY?, retreat?, ring?, ringColor?, label?, icon?, labelPos?, shade?, dimChrome?}` | **聚焦**：把目标中心搬到视口 `anchorY`（默认 0.44）并放大，默认 `scale:1.8`、`ms:900`。`text` 按文字片段定位（见「标注锚点」）；`fit` 按目标宽度自适应倍率；`ring` 默认 `'bracket'`（四角取景框），可传 `'box'` 或 `false`；`shade` 框外压暗+虚化；`label`/`icon` 贴说明标签 |
| `unfocus` | `{ms?, dimChrome?}` | 取消聚焦，复原缩放并恢复导航；框、标签、遮罩在 200ms 内淡出移除 |
| `spotlight` | `{selector, dim?, pad?, radius?}` | **聚光灯**：先滚到居中，再压暗四周（默认 `dim:0.62`） |
| `clearSpotlight` | — | 移除聚光灯 |
| `waitStable` | selector 或 `{selector, quiet?, timeout?}` | **等内容稳定**：innerText 连续 `quiet`ms 不变才继续（默认 450ms）。数据每秒刷新的页面用它代替固定 `wait` |
| `cursor` | 场景级布尔（非 op） | **显示虚拟光标**：白点 + 青色环，点击时打一圈涟漪。开启后所有 `click`/`clickText` 自动先移光标再点 |

**聚焦使用要点**：

- 只用于「讲述」，不要和 `click` 混用——变换后 Playwright 的点击坐标在动画期间可能点偏。要操作先 `unfocus`。
- 放大是 CSS transform，矢量渲染，750% 也不糊；但页面若在 `focus` 期间重排（响应式断点），画面会跳，别在聚焦中改窗口尺寸。
- 聚焦时导航会同时被放大，所以默认 `dimChrome` 把它们淡出；若旁白要点名“左侧导航”，传 `dimChrome:false` 保留。

**倍率怎么选（2026-12 实测，1480×860）**：

| 目标类型 | 例子 | 建议 scale | 理由 |
|---|---|---|---|
| 整行卡片 / 三列区块 | `.act-row`、`.chain` | 1.25~1.4 | 保住并排关系，观众能看出“这一行有四张” |
| 单张卡 | `.act`、`dev-card` | 2.0~2.4 | 卡片文字放大后仍留半张邻卡做上下文 |
| 表格中的一行 | `table tr:nth-child(n)` | 1.6~1.9 | 行高小，放大不够就读不清 |
| 单个数字 / 单个词 | `.kpi .value` | 2.6~3.4 | 元素本身小，放大后才有冲击力 |
| 句中的半句 | `focus.text` + `fit` | 2.6~3.2 | 只框一截文字，用 `fit` 按宽度自适应，避免句首句尾被裁 |

**超过 2.5 倍放大一张小卡片会只剩空白**——卡片只有三行字，放太大是放大留白。要“更聚焦”应该换更小的目标，不是加倍的 scale。

**连续运镜**：`focus` 检测到镜头已在放大状态时，会先花 `retreat`（默认 240ms）拉回全景，再推近新目标。这是必须的——直接在放大状态下读 `getBoundingClientRect` 拿到的是**变换后**的坐标，落点会偏到隔壁卡片（实测偏 2 张）。想更快可传 `retreat: 150`，想更柔用 300。

**缓动与时长**：默认 `cubic-bezier(.22,.61,.36,1)`（起步快、收尾缓，像镜头推进），700~900ms。录制是 25fps，动画短于 500ms 会有顿挫感。

## 标注锚点（标什么、怎么标）

**优先级：结论句 > 原因句 > 建议句 > 关键数字 > 整卡。** 框住一整张卡，观众还是不知道看哪；标注是给旁白配的“手指”，只指那句话。

选择器按三档找，从语义到几何逐级退化：

| 档 | 写法 | 适用 |
|---|---|---|
| 语义类名 | `.verdict` `.conclusion` `.summary` `.insight` `.reason` `.evidence` `.analysis` `.suggestion` `.recommend` | 系统有明确结论/原因/建议组件时，首选 |
| 文本定位 | `{ selector: '.evidence', text: '整体衰减，而非单台机组的谱线故障。' }` | 类名不语义化（`.el-card__body`）；片段取自源码固定文案 |
| 几何兜底 | `table tr:nth-child(3)`、`.table tr:has-text("待处理")` | 表格行、动态生成的卡片 |

`text` 是在 `selector` 子树里找**第一个包含该片段的文本节点**，框住这个 Range。两个约束：

- 片段必须落在**同一个文本节点**内，跨 `<b>`/`<span>` 会找不到；找不到直接报错，这比框错地方好。
- 片段要从**句子中间**起头，别从第一个字起头——框线贴着句首时，标签或外扩会切掉第一个字。实测把「策略整体衰减，而非单台机组的谱线故障。」改成「整体衰减，而非单台机组的谱线故障。」后，句首才干净。

**标签（label + icon）**：

- `label` 只写一个词：结论 / 原因 / 建议 / 阈值 / 首因 / 闭环。写成句子会挡住画面。
- `icon` 可选 `check`（结论）、`question`（原因/疑因）、`arrow`（下一步/处置）、`alert`（越限）、`search`（排查）。
- 默认贴框上方；框顶距视口小于 54px 时自动落到下方。拆句推近时若上方正好是句首，显式传 `labelPos: 'below'`。
- 标签整体按 `1/scale` 缩回，视觉大小恒定；颜色跟 `ringColor` 走，**必须与 UI 主色不同**——能源系统主色是青 `#0891B2`，标注用橙红 `#E4572E`，一眼能分出“这是视频加的”。
- 一镜最多两个标注。两个以上说明这一段想讲的太多，拆段。

**框外压暗（shade）**：四块遮罩围住框、`blur(2.8/scale)`、alpha 0.30。不用整屏 `backdrop-filter`——那会把框内也糊掉。

**拆句推近的推荐写法**：

```js
{ focus: { selector: '.evidence', text: '整体衰减，而非单台机组的谱线故障。', scale: 3.0,
           fit: true, maxScale: 3.2, label: '结论', icon: 'check', labelPos: 'below', shade: true } }
```

`fit` 按目标宽度铺满视口（左右各留 `fitMargin`，默认 18px），长句会自动降倍率、短句自动升，避免固定倍率把句首句尾裁掉。实测 3.0× 时这半句在画面里约 39px 高，是整套片子里最大的一档。

**fixed 元素（抽屉 / 浮层 / 面板）**：同样吃 `html` 的 transform，坐标公式一致，**不需要额外分支**。唯一约束是**目标高度不能超过视口**——800px 的面板乘 1.16 就会被上下裁，标签也会跑出画面。处理办法是改聚焦内部区块（如答案气泡），而不是给 fixed 元素写特殊逻辑。2026-12 在 1480×860 实测：预警抽屉整块 1.5× 不偏移；智言整面板 1.16× 被裁，改答案气泡 1.15× 完整入画。

**动态展示（cursor + waitStable）**

讲解视频最容易犯的错是「观众看不出在点什么」。开启 `cursor` 后，每次点击前会真实移动鼠标到元素中心、停 320ms、打一圈涟漪再点，画面里能看清操作落点。

```js
export default {
  cursor: true,          // 场景级开关
  steps: [...]
}
```

两个实现细节（都是踩过坑才定下来的）：

- 光标用 `addInitScript` 注入，**每个新文档创建前执行**。直接 `document.appendChild` 的话，一跳转就没了——观众会看到光标凭空消失。
- 光标位置**跟随真实 `mousemove` 事件**，不手动设坐标。手动同步会和 Playwright 的 `mouse.move` 脱节，出现过鼠标在菜单上、光标停在画面中间的情况。
- 跳转后光标默认 `opacity:0`，第一次移动才淡入。否则新页面一加载，光标会突然出现在画面正中。

`waitStable` 解决的是另一半：「动态」不只是看得见操作，还要**停在稳定帧上**。能源系统这类每秒推送的页面，固定 `wait: 2000` 可能正好卡在数字跳动中间，观众看到 5.53 而旁白说 5.55。用 `waitStable: '.main'` 会等到文字连续 450ms 不变才继续。

**对焦框（ring）**：聚焦时元素被放大，观众需要知道“镜头对准的是哪块”，所以默认画四角取景框。

- 框是 DOM 元素，和页面吃同一套 transform，**线宽与间距必须除以 scale**，否则 1.5px 的框在 2.2 倍下会粗成 3.3px、外扩也翻倍顶到邻卡。默认 `pad 5/scale`、`line 2/scale`、`arm 24/scale`。
- 选 `bracket` 不选 `box` 的原因：业务卡片往往自带彩色左边条（等级色）或边框，整圈描边会和它打架；四角 L 只压四个角，互不干扰。
- 颜色默认取 `var(--primary)`，页面没有该变量时回退 `#0891B2`；可用 `ringColor` 覆盖。
- 外扩 5px 是实测最优：再大（8px）会顶到相邻卡片，再小（2px）像贴膜。
- 框在 `unfocus` 时淡出 200ms 后移除，不会残留在下一镜。

任何 op 可加 `optional: true` + `timeout`：失败打印「跳过可选步骤」继续（用于运行时才存在的行，如 `tr.row:has-text("警告")`）。

step 级可选字段：`narration`（该步旁白）、`tail`（音频后额外停留秒数，默认 0.9）、`hold`（静默步最短停留秒，默认 2）。

## 时长预算（云希 zh-CN-YunxiNeural，本机实测 ≈ 4.5 字/秒）

| 目标时长 | 旁白总字数 | 建议段数 | 结构 |
|---|---|---|---|
| 60s | ≈150字 | 3~4 | 开场大屏 + 1~2 功能 + 收尾 |
| 90s | ≈230字 | 4~5 | 开场 + 2~3 功能 + 收尾 |
| 120s | ≈320字 | 6~7 | 开场 + 4 功能 + 收尾 |
| 180s | ≈500字 | 8~10 | 开场 + 6~7 功能 + 收尾 |

上表只是常见档位，**任意时长都按同一公式推算**：`字数 = (目标秒数 − 段数×0.9 − 2) × 4.5`，段数由 `plan.mjs` 按时长推导或 `--segments` 指定。

（总时长 = 旁白字数÷4.5 + 每段 tail 0.9s + 静默步耗时。2026-12 在 M 系列 Mac 上用云希实测 220 字合成 48.6s，即 4.53 字/秒，比旧表的 4.2 高约 8%。换机器或换音色请先跑一次预合成校准。）

**自适应回路**：make.mjs 第①步预合成会打印每句实测秒数；先只跑预合成估总长（或看日志），偏离目标 ±10% 时增删可选段/改写句式，再完整录制。画面时长由音频驱动，改旁白不需要重新编排 ops。

## 旁白写作铁律

1. **只说此刻画面上有的东西**。帧校验发现不符 = 返工重录，代价最高。
2. **每个数字先核实**：录制前 curl API / 打开页面确认卡片值；引用屏幕稳定字串（如绿色结论条的一句话）优于报会漂移的计数。
3. **规避多音字误读**：edge-tts 不能强制读音（「重排」读 zhòng）→ 改写措辞（「重新排产」永远 chóng）。屏幕按钮文字不变，op 照点原名。
4. **漂移免疫措辞**：随运行次数变化的量（未读条数、受影响订单数）用「亮起警戒色」「还在不断滚动」这类描述，不报死数字。
5. 场景故事化：有角色（值班工程师/质量工程师）、有业务事件（急单/夜班缺陷飙升），不是功能罗列。
6. 数字用中文读法书写（「二零二」「百分之九十九点九」），TTS 才读得顺。
7. **围绕说明句写，不自由发挥**：结论、原因、建议、阈值从源码或页面原文取；一个事件找不到说明句，说明它还没有“可讲的价值”，回 scene-map 换事件，不要用形容词硬填。

## 背景音乐

场景文件里加两个字段即可，不写就是纯人声：

```js
export default {
  id: 'ems-90s',
  bgm: './scenarios/assets/bgm.mp3',   // 相对项目根；建议放 scenarios/assets/
  bgmLufs: -30,                         // 标准化响度，比人声低约 10~14dB
  steps: [...]
}
```

处理链：**循环到视频长度 → 响度标准化 → 首尾淡入淡出（1.5s / 2.5s）→ 人声出现时自动让位（sidechain 压缩，阈值 0.08、压缩比 4、释放 350ms）**。

实测档位（同一段 60s 旁白，人声均值 −30.6 dB）：

| bgmLufs | 成片均值 | 听感 |
|---|---|---|
| −32 | −27.5 dB | 极轻，只填空白 |
| **−30（默认）** | ≈ −26 dB | 有氛围但不抢人声 |
| −24 | −21.9 dB | 明显，适合宣传片而非讲解片 |

素材要求：

- **必须无版权**或你自有授权。不要用网络热门曲目，成片一旦对外发布就是侵权。
- **不能有歌词**。有人声的 BGM 会和旁白抢频段，ducking 也救不了。
- 长度任意，短了会自动循环（用 `-stream_loop -1` 喂入）；循环接缝处若明显，换成 60s 以上的曲子。
- 节奏建议 60~90 BPM 的轻电子/氛围/钢琴，不要有强鼓点——鼓点会和画面切换打架。

## 封面（cover，v1.7.1）

场景文件加 `cover` 字段，make.mjs 会在录制后先调用 `cover.mjs` 生成 `out/<id>/cover.png` + `cover.json`，再合成成片时把封面作为片头插在 `final.mp4` 最前面（默认 2.5s，`duration: 0` 只出封面图不进片；失败只告警，不阻断成片，此时成片无片头封面）；也可单独运行：

```sh
node "$SKILL/scripts/cover.mjs" scenarios/<id>.mjs   # → out/<id>/cover.png（1920×1080）+ cover.json（片头时长）
```

```js
cover: {
  brand: '',                               // 可选：左上品牌名（自带图形标）；客户向封面留空，不渲染品牌名
  badge: 'AI 化改造',                      // 可选：品牌右侧强调色徽标
  title: '碳觅能碳\n综合管理平台',          // 主标题，\n 强制分行（2 行大字是最大钩子）
  subtitle: '碳小觅 AI 助手\n一句话完成能碳管理', // 可选：1~2 行副标题
  tags: ['语音控制设备', '批量关停确认', '用电分析', '一键生成报告', '一句话导航'], // 3~5 个功能胶囊
  urlText: '碳觅能碳综合管理平台 · 数据总览', // 可选：主图浏览器地址栏文字（居中）
  callout: 'AI 用电分析',                  // 可选：贴在叠放卡片右上角的强调色标签
  footnote: 'AI 化改造 · 让能碳管理一句话完成', // 可选：左下角小字标语
  duration: 2.5,                           // 可选：片头时长（秒），默认 2.5；0 = 只出封面图不进成片
  // theme: { accent, accentStrong, accent2, ink, sub, bg }, // 可选：不写用深蓝科技默认主题
  shots: [
    // 第一张 = 整页主图（放进浏览器 chrome 卡片）；actions 复用 make 的操作子集：goto/waitFor/wait/eval/click/clickText
    { name: 'main', actions: [{ goto: BASE }, { waitFor: '.ov-page' }, { wait: 700 }] },
    // 第二张 = 前景叠放卡片；selector 触发元素截图，不写 selector 则为整页截图；也可用 { name, src: '/abs/a.png' } 直接引用已有图片
    { name: 'panel', selector: '.panel-wrap', actions: [/* 点开助手 → 点快捷指令 → 等图表 → 滚到结果态 */] }
  ]
}
```

| 字段 | 默认 | 说明 |
|---|---|---|
| `title` | 必填 | 主标题，`\n` 分行；自动按列宽算字号（默认列宽 700px、上限 122px），可用 `titleSize` 指定 |
| `subtitle` / `tags` | 空 | 副标题（支持 `\n`）、功能胶囊数组（每个建议 ≤ 6 字） |
| `brand` / `badge` / `footnote` | 空 | 品牌行（`brand` 可留空：不渲染品牌名，只留图形标 + `badge`）、强调徽标、底部标语 |
| `urlText` / `callout` | 空 | 浏览器地址栏文字、叠放卡片标签 |
| `shots` | 必填 | `{ name, actions?, selector?, src?, role?, settle? }[]`；第一张为主图、第二张为前景卡片（可用 `role:'main'/'panel'` 指定） |
| `theme` | 深蓝科技 | `accent`（标签描边）、`accentStrong`（主青）、`accent2`（橙红强调）、`ink`、`sub`、`bg`（CSS 背景） |
| `width` / `height` / `scale` | 1920 / 1080 / 1 | `scale:2` 输出 3840×2160 |
| `duration` | 2.5 | 片头时长（秒）：`cover.json` 记录该值，compose 把封面拼在成片最前面 `duration` 秒；`0` = 只生成 `cover.png` 不进成片 |
| `viewport` | `scen.width×scen.height` | 截图视口；素材固定以 2x DPR 存到 `out/<id>/cover-shots/` |
| 版式微调 | — | `columnWidth`、`subtitleSize`、`tagSize`、`mainWidth`、`panelLeft`、`panelTop`、`panelWidth` |

模板布局：左侧 = 品牌行（图形标 + brand + badge）→ 两行主标题 → 副标题 → 功能胶囊 → 底部标语；右侧 = 浏览器窗口主图（微 3D 倾斜、向右出血）+ 前景叠放卡片（微旋转、青色描边）。截图复用 `profile-<scen.profile || scen.id>` 的登录态/本地存储。

**片头合成与时间轴口径（v1.7.1）**：

- 片头：`compose.mjs` 输入 `-loop 1 -t duration -i cover.png`，缩放到成片画幅（非 16:9 场景轻微裁边）、前 0.4s 淡入，然后硬切到幕布正片；字幕暗带（`drawbox`）只在 `t ≥ duration` 的正片显示，不会压暗封面。封面画幅默认 1920×1080，成片为场景 `width×height`（如 1600×900），会自动缩放/裁切。
- 开头空白裁剪：Playwright 录的 `raw.webm` 开头是 about:blank/加载前空白（实测约 0.76~0.80s，首帧可能花屏）。`ff.mjs#detectTrimStart` 用 ffmpeg `entropy` 逐帧归一化 Y 熵探测，连续 2 帧 ≥ 0.16 视为界面出现（实测空白 0~0.12、界面 0.6+、大面积白底浅色页约 0.24）；make.mjs 把结果写入 `meta.json.trimStart`，compose 用 `trim=start=…,setpts=PTS-STARTPTS` 裁掉，BGM 时长/淡出同步扣除（无 `meta.trimStart` 按 0 处理）。
- 时间轴：`timeline.json` 始终是**成片时间轴**——make.mjs 在生成封面后按 `shift = coverDuration − trimStart` 平移每句 `t0/t1` 再写回（首句 `t0` 原为录屏坐标，平移后 ≥ `duration`）。qa-frames 按它抽帧。用 `compose.mjs` 单独重烧字幕/混音时直接复用即可；手动改过 timeline.json 需自行保持成片坐标。
- `cover.json` 缺失但存在 `cover.png`（1.7.0 旧产物）：compose 告警并跳过片头，只出无片头成片。

**版式规则（参考市面 SaaS / 产品讲解视频封面惯例）**：

1. **一张封面只服务一个钩子**：主标题 2 行大字（每行 4~7 字），缩到 480px 宽仍能一眼读完，其余信息让位。
2. **真实产品界面占画面主体（约 60%）**：文字栏在左约 40%，界面截图在右叠层；不要用插画/图标撑封面。
3. **功能点 3~5 个短标签**，每个 ≤ 6 字，与视频里讲的能力一一对应，不要罗列页面名。
4. **配色克制**：白字压深色底，强调色只用一种（默认橙红 `#E4572E`，与录屏 `focus` 标注色一致）；胶囊用主色青。
5. **客户向口径**：文案与成片一致，不放「演示」「测试」「Demo」字样，不写页面上没有的数字，**不放甲方/厂商品牌名**（`brand` 留空，左上只留图形标 + `badge`）。
6. **素材必须是真实页面**：shot 里复用录制手势（点掉引导气泡、点开悬浮球、点 chip、滚到结果态、`selector` 截面板）；截图前用 `eval` 清除无关浮层。
7. **字体**：系统字体栈 PingFang SC / 微软雅黑 / Noto Sans CJK；Linux / Windows 缺中文字体时先装 Noto Sans CJK，否则字形会回退或出方块。
8. 小尺寸自检：`sips -Z 480 out/<id>/cover.png --out /tmp/cover-small.png`（macOS）后 Read，主标题与主界面仍可辨认才算过。

## 录制前置数据链（每次录制前执行）

- 在项目 `scenarios/README.md` 沉淀档案：登录端点与测试账号获取方式（只记方式不记口令）、数据重置端点与参数取值（大小写/中英文都要试）、异步种子数据的等待时间（如劣化曲线要跑几分钟才到位，不等就开录，旁白里「已进入危险区」不成立）。
- 多系统互链时按依赖排序录制（如跨系统转单要求两边行业/租户参数一致），顺序错了会当场 404 红 toast 穿帮。
- 录制本身会改真实数据（注入工况、插单），录后库即「脏」；重录前先 reset。
- 跨运行残留：录制产生的案例/工单会留在库里并出现在「历史列表」，写旁白时别引用会撞车的字串。

## 抽帧校验（交付前必做）

1. `node "$SKILL/scripts/qa-frames.mjs" out/<id>` —— 按 timeline.json 每句旁白中点抽帧，打印 帧↔旁白 清单。
2. 逐帧 Read 图片，核对旁白每个声称（数字、颜色、高亮、徽标、字串）vs 画面。
3. 注意：ASS 整行渲染——帧在句子中段也会显示整行字幕，别误判为「旁白超前」。
4. 不符 → 只改旁白 → 只重录受影响那条视频（其数据链重跑）。
5. 归档：`<项目>/视频/<成片名>.mp4`，旧版移入 `视频/旧版/`，不删除。

## 环境坑（macOS 实测）

- ffprobe 通常不在 PATH：一切时长/抽帧都用 `scripts/ff.mjs` 导出的 FF（优先 `~/.demo-video/deps` 内的 ffmpeg 平台包，其次 PATH）。
- edge-tts 偶发网络瞬断（`NoAudioReceived`）：make / compose 已对单句失败自动重试 3 次（2s/4s），仍失败再重跑。
- **录屏开头空白/花屏**：Playwright `raw.webm` 开头约 0.7~0.8s 是 about:blank/加载前画面，v1.7.1 起 make 自动探测写入 `meta.json.trimStart` 并由 compose 裁掉；若某个页面首屏熵低于阈值 0.16（极浅色纯白页）可能裁过头/裁不到，先抽 t=0~1s 帧核对，必要时调 `ff.mjs#detectTrimStart` 的 `threshold`。
- zsh 下 `===` 触发 glob、`set -- $var` 不分词：批处理脚本用 `bash -c` 包。
- launchPersistentContext 下 `video.saveAs` 可能抛错：make.mjs 已回退为取 webm 目录里最新文件。
- PingFangUI 字体告警无害。
- **沙箱里不能整目录 rm**：`out/<id>` 里的 Chrome profile 有数百个文件，`fs.rmSync(outDir,{recursive:true})` 会被批量删除保护拦下（报 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`）。make.mjs 已改为只清产物文件，profile 移到 `~/.demo-video/profile-<id>` 复用，重录也更快。
- **聚焦时字幕会压内容**：放大后画面没有空白区，compose.mjs 已在烧字幕前加 `drawbox` 底部暗带（高度 16% 画幅、alpha 0.38）。若某段聚焦内容特别满，把 `anchorY` 调到 0.4 以下让主体再上移。
- **聚焦可以连用，但每次会先拉回全景**：第二次 `focus` 会先花 `retreat`（默认 240ms）把镜头退回全景，再推近新目标——这 240ms 会出现在成片里，观感是「退一步、再进」。同一段里要换目标，能合并成一次运镜就别连推两次；确实要拆（整卡 → 半句），这个回拉反而帮观众重新建立位置感。
- **聚焦目标别高过视口**：fixed 抽屉/浮层也吃同一套 transform，没有坐标偏移问题；但 800px 的面板乘 1.16 就会被上下裁。超高的面板改聚焦内部区块。
- 聚光灯自带 `border:1.5px var(--primary)` 选中框；若页面没有 `--primary` 变量，回退到硬编码青色。
