# 更新日志

版本号规则：`主.次.修订`。**次版本**＝新增 op / 新增能力 / 文档口径变化（不破坏已有场景脚本）；
**修订版本**＝修复与文档措辞；**主版本**＝DSL 破坏性变更（如字段改名、必填项调整）。
每次发布同步更新 `SKILL.md` 里的 `metadata.version`。

## 1.7.2

### 修复

- **封面 `brand` 可留空**：1.7.0/1.7.1 模板无论 `brand` 是否为空都会渲染品牌名占位；客户向封面不应露出甲方/厂商品牌名。
  现在 `cover.brand` 留空时只保留左侧图形标 + `badge`，不渲染品牌名（版式间距不变）；`brand` 仍可选填。
- **文档**：`references/dsl.md` 字段表/版式规则注明 `brand` 可留空、客户向封面不放品牌名；`SKILL.md` 铁律 8 补同口径要求。

## 1.7.1

### 修复

- **封面作为片头进入成片**：1.7.0 只产出独立 `cover.png`，成片最前面没有封面。现在 `cover.mjs` 额外写 `out/<id>/cover.json`
  （`duration` 默认 2.5s，`cover.duration: 0` 只出封面图不进片）；`compose.mjs` 检测到 `cover.json` 且 `duration > 0` 时，
  把 `cover.png` 拼在 `final.mp4` 最前面（前 0.4s 淡入后硬切正片），片头期间不画字幕暗带（`drawbox enable='gte(t,duration)'`）。
- **裁掉录屏开头空白/花屏帧**：Playwright 录的 `raw.webm` 开头约 0.76~0.8s 是 about:blank/加载前空白与花屏帧（此前成片直接以花屏开头）。
  新增 `ff.mjs#detectTrimStart`：用 ffmpeg `entropy` 逐帧算归一化 Y 熵，连续 2 帧 ≥ 0.16 判为内容开始（实测空白帧 0~0.12、界面 0.6+、浅色页约 0.24）。
  make.mjs 把探测值写入 `meta.json.trimStart`；compose.mjs 用 `trim=start=…,setpts=PTS-STARTPTS` 裁掉后再拼片头，BGM 时长与淡出同步扣除。
- **timeline.json 统一为成片时间轴**：make.mjs 生成封面后按 `shift = coverDur - trimStart` 平移每句 `t0/t1` 再写回，字幕、抽帧与成片一致；
  旧产物没有 `meta.trimStart` 按 0 处理，没有 `cover.json` 时只告警跳过片头（不破坏向后兼容）。
- **edge-tts 单句重试**：make / compose 预合成遇 `NoAudioReceived` 等瞬时失败自动重试 3 次（间隔 2s/4s），减少整轮重跑。

### 变更

- **make.mjs 顺序**：录制 → 探测 `trimStart` 写 `meta.json` → ② 生成封面（`cover.png` + `cover.json`）→ 平移 timeline → ③ compose（拼片头+裁开头+烧字幕+混音）。
  旧 `cover.json` 随旧版成片归档，重录时清理。
- **文档**：`references/dsl.md`「封面（cover）」补 `duration` 字段、片头合成/时间轴口径与开头空白说明；`examples/quickstart/scenario.mjs` 显式写 `duration: 2.5`。

## 1.7.0

### 新增

- **视频封面 `scripts/cover.mjs`**：场景文件新增 `cover` 配置（`brand / badge / title / subtitle / tags / urlText / callout / footnote / theme / shots`），
  用无头 Chrome 按 `shots[].actions` 截真实页面素材（整页主图 + `selector` 元素截图，2x DPR），
  再套内置 1920×1080 深蓝科技模板合成 `out/<id>/cover.png`：左侧品牌行 + 两行主标题 + 副标题 + 功能胶囊 + 标语，
  右侧浏览器窗口主图 + 前景叠放卡片 + 橙红 callout。没配 `cover` 的场景不受影响。
- **make.mjs 集成**：配置 `cover` 的场景在成片后自动生成封面（失败只告警，不阻断成片）；
  重录时旧 `cover.png` 随旧版成片归档到 `out/<id>/旧版/<时间戳>/`，并清理 `cover-shots/`。
- **文档**：`references/dsl.md` 新增「封面（cover）」章节（字段表、版式规则、小尺寸自检）；
  `SKILL.md` 工作流加 ⑥ 封面与铁律 8（封面与成片同口径）；`examples/quickstart` 加 cover 示例。

## 1.6.0

### 新增

- **聚焦铁律**（SKILL.md ③）：每个含说明句的段落，ops 里至少配一个 `focus` 或 `spotlight`，
  杜绝「有的片子全程全景巡游」。聚焦是显式 op，骨架默认不带，属于填旁白阶段的必做项。
- **聚焦状态贯穿质检**：make.mjs 在 timeline.json 每句记录 `focused` 标记；
  qa-frames 输出按句标注「聚焦/——」，结尾集中列出未标注的句子
  （说明句所在段必须补，开场与过渡句可豁免）。

## 1.5.1

### 修复

- **逐句响度对齐**：edge-tts 逐句合成的 mp3 原生响度有 ~1-3dB 波动（实测 5 句 -24.9 ~ -26.2dB），
  加上 1.4.1 修掉的 amix 归一化问题，人声仍可能听感不齐。compose.mjs 现在用 volumedetect
  实测每句 mean_volume，按目标 -24dB 补增益（±8dB 截断，纯增益不改时长），预合成日志
  直接打印每句的增益值。实测 5 句成片句间最大差 **0.10dB**。
- **旧片重混音**：修复前的成片不需要重录——mp3 都在 `out/<id>/` 里，
  直接 `node compose.mjs out/<id> <voice>` 即可用新链路重新烧字幕+混音，2 分钟出新片。

## 1.5.0

### 新增

- **探索模式 `explore.mjs`**：只有链接、没有建模输入时的替代入口。守护进程提供
  `observe`（结构摘要 + 可点候选 + 截图）/ `act`（点击/填表/导航，决策由会话内 agent 循环驱动）/
  `trail`（轨迹）/ `events`（按路由聚合探索事实 → `scenarios/<system>-events.json` 草稿）/ `close`。
- **安全围栏**：黑名单操作（删除/支付/提交/审批等）默认拦截，放行需显式 `force:true`；
  `--max-steps` 步数预算，超出拒绝执行；登录凭据只走 `--user/--pass` 或环境变量。
- **交付口径**：探索产物是草稿，`stmt / why / risk` 补齐并过用户确认卡后才进 `plan.mjs --events`；
  跳过确认的全自动档只适合预览，不作为交付路径。
- 已知局限：页面变化检测基于路由 + 文本长度，等长数字变化会被判为未变（见 trail 的 `changed`）；
  复杂交互（日期选择器、拖拽、canvas）点击成功率有限，失败时降级为页面巡游。

## 1.4.1

### 修复

- **旁白音量渐强（实测确认）**：compose.mjs 人声 `amix` 缺 `normalize=0`——adelay 错峰排布的
  音频流要到结尾才 EOF，默认归一化把前面的句子压到 1/N 音量并随流结束逐渐恢复，
  成片表现为「旁白越播越大声」（3 段实测：-30.6dB → -27.1dB → -21.1dB）。现与 BGM 路径
  一致加上 `normalize=0`，全程响度均匀。
- **移除硬编码默认口令**：survey.mjs 的 `--pass` 默认值与注释示例不再包含真实口令，
  改从 `--pass` 或环境变量 `DEMO_USER` / `DEMO_PASS` 取；需要登录但未提供口令时直接报错退出。
- **重录不再覆盖上一版成片**：已有 `final.mp4` 先移入 `out/<id>/旧版/<时间戳>/` 再清理产物。
- **probe.mjs 行号查询改二分**：每文件预计算行首偏移数组，替代对每个匹配全文 `split`
  的朴素实现（大仓库近似平方复杂度）；`SKIP_DIR` 修正永远命不中的 `static/assets` 规则。
- **README 口径修正**：删除不存在的 `setup.sh --check` 引用；隐私声明如实描述
  profile 持久保存在 `~/.demo-video/profile-<场景id>`（含登录凭据，勿分享，可删）；
  凭据环境变量口径统一为 `DEMO_USER` / `DEMO_PASS`。

## 1.4.0

### 新增

- **业务建模阶段成为强制前置**：换系统先产出业务场景地图（`scenarios/<system>-scene-map.md`，
  模板见 `templates/scene-map.md`）——角色、事件、触发、结果、说明句、锚点。没有 scene-map 不许写旁白，
  杜绝「页面巡游式」讲解视频。
- **`probe.mjs` 源码摘要**：把陌生系统的源码压成一页事实底稿——路由、接口、状态枚举、
  说明句候选及其锚点，供业务建模使用。只取事实，不做判断。
- **事件优先分镜**：`plan.mjs --events` 按业务事件排分镜，顺序即故事顺序；每个事件带
  `score / why / risk / stmt / route / anchors`，评分必须可解释（`why` 说明为什么值得讲，
  `risk` 说明录制时会踩的坑），用户可改分、可否决。格式见 `references/plan.md`。
- **标注锚点语义化**：`text / fit / labelPos / shade` 四个语义维度替代像素级定位描述。
- **fixed 区域放大边界**修正。

## 1.3.0

### 新增

- **虚拟光标 + 点击涟漪**：CDP 录屏不渲染系统鼠标指针，覆盖层绘制箭头，`click` / `fill` 等操作
  自动先移过去并放涟漪；定位失败静默跳过，不影响录制。
- **`waitStable`**：等待页面视觉稳定后再继续，减少半渲染画面入镜。
- **浏览器 profile 复用**：登录态可跨次录制复用，profile 落在系统临时目录，录制结束即删除，
  不落项目、不进仓库。
- **字幕暗带自适应**：字幕底带亮度根据画面自适应，浅色画面自动加深。

## 1.2.0

### 新增

- **镜头语言**：`highlight` 描边呼吸环 / `spotlight` 聚光压暗 / `clearFocus`，聚焦层画在页面
  顶层覆盖层而非修改目标元素样式，不受祖先 `overflow:hidden` 裁剪，滚动与重渲染自动跟随。
- **档案采集 `survey.mjs`**：登录后遍历侧边栏可达路由，记录每页结构特征，只采事实；
  判断交给模型写的 `score.json`（必须带理由）。
- **分镜规划 `plan.mjs`**：目标时长 → 分镜表 + 场景脚本骨架，三种模式（事件 / 指令 / 页面自动兜底）。
- **背景音乐**：混音阶段支持 BGM。

## 1.1.0

### 新增

- **原版管线**：预合成实测每句旁白秒数 → 配音驱动录制（画面停留 = max(操作耗时, 音频 + 0.9s)，
  结构上杜绝人声重叠）→ ffmpeg 烧 ASS 字幕混音 → 按句中点抽帧质检「旁白声称 vs 画面元素」。
- 时长自适应（60s / 90s / 120s / 180s 字数预算），预合成日志直接给出偏离。
- 旁白写作规则：只说此刻画面上有的东西、数字先核实、多音字改写规避、会漂移的量用描述性措辞。
- 本地执行，无遥测、无上传；只有旁白文本发送到 Edge TTS。
