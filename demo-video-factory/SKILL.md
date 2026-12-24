---
name: demo-video-factory
description: 为「已在本地跑起来的 Web 系统」一条龙制作录屏+口播解说+烧录字幕+封面的场景讲解视频。按目标时长（不限档位）写口播脚本，edge-tts 预合成实测句长，配音驱动无头 Chrome 录制，抽帧校验音画一致后才交付。当用户说：做讲解视频、录屏、口播、场景演示视频、把这套系统录成视频、做视频封面、重录某段旁白时使用。不适用于：剪辑实拍素材、纯动画/MG、PPT 视频、App 真机录屏、asciinema 终端幕，或不烧字幕交付。
metadata:
  author: "wangcs"
  version: "1.7.2"
  changelog: "1.7.2 封面 brand 可留空（不渲染品牌名，仅保留图形标 + badge；客户向封面不露甲方/厂商品牌名）；1.7.1 修复封面未进成片：默认作片头（2.5s，cover.duration 可配，0=不进片）拼在 final.mp4 最前，片头不压字幕暗带；自动裁掉录屏开头 about:blank/花屏帧（detectTrimStart → meta.trimStart）；timeline.json 对齐成片时间轴；make 改为先封面后合成；edge-tts 单句失败自动重试；1.7.0 新增封面生成（场景 cover 字段 + scripts/cover.mjs：实拍页面素材 + 16:9 深蓝模板 + 功能胶囊 + 叠层卡片，make 自动生成，旧封面随旧版归档）；1.6.0 聚焦铁律（含说明句的段落必配 focus/spotlight）+ timeline 记录聚焦状态 + qa-frames 按句标注并提醒未聚焦句；1.5.1 逐句响度对齐（compose 实测每句 mp3 补增益，人声句间差从 ~1.4dB 压到 <0.2dB）；1.5.0 探索模式(explore.mjs：observe/act 循环 + 黑名单围栏 + 事件草稿自动落盘)；1.4.1 修复旁白混音缺 normalize=0 导致的音量渐强、移除 survey 默认口令硬编码、重录成片移入旧版归档、probe 行号查询改二分；1.4.0 业务建模阶段(scene-map 强制产物 + probe 源码摘要)、事件优先分镜(--events)、标注锚点语义化(text/fit/labelPos/shade)、fixed 区域放大边界；1.3.0 虚拟光标+点击涟漪、waitStable、profile 复用、字幕暗带自适应；1.2.0 镜头语言、档案采集、分镜规划、背景音乐；1.1.0 原版管线"
---

# Demo Video Factory · 录屏口播视频工厂

**你是制片，不是录屏脚本的搬运工。** 流水线脚本已经解决声画同步；你的价值在故事线、旁白与画面的一致性、以及交付前的抽帧质检。换一套系统时，先交业务场景地图，再谈分镜。

## 适用条件（三条全中才接）

1. **系统能在本机或内网跑起来**，无头 Chrome 能访问到。
2. **有源码可读**。评分（哪页重要）和旁白（这页在说什么）依赖业务语义，只能从代码、页面结构和数据模型里读出来；只靠 DOM 结构推断，片子能出但选段和措辞会错。
3. **能登录**。有验证码、扫码、短信登录的，先用 `eval` 注入已有会话，跑不通就别硬上。

不接：只有线上 URL 且拿不到源码的黑盒系统、需要人工在浏览器里点才能进入的流程、纯移动端 App。

> 无源码时 `plan.mjs` 会退化为启发式打分（只看卡片数、图表数、文字量）。这条路留着是给「先出一版预览」用的，**不作为交付路径**——它分不清「三层归因」和「一个装饰性饼图」。

## 定位 skill 目录

下文命令里的 `$SKILL` 指**本 SKILL.md 所在目录的绝对路径**。

- 宿主加载 skill 时通常会给出该目录（例如 Claude Code 会输出 “Base directory for this skill: …”），直接采用；
- 手动执行时自行设置，例如本目录位于 `~/.claude/skills/demo-video-factory` 时：

```bash
SKILL="$HOME/.claude/skills/demo-video-factory"
```

## 首次使用：安装依赖

```sh
sh "$SKILL/scripts/setup.sh"   # 幂等；node 依赖装到 ~/.demo-video/deps，pip 装 edge-tts
```

需要本机已装 Chrome（录制走 `channel:'chrome'`，不下载浏览器）。安装默认走国内镜像（npmmirror / 清华 pip），可用 `NPM_REGISTRY` / `PIP_INDEX_URL` 覆盖；依赖目录可用 `DEMO_VIDEO_DEPS` 覆盖。

## 流水线（scripts/，自包含）

```
scripts/make.mjs        # 主管线：①TTS预合成量句长 ②无头Chrome录制(hold=max(操作,音频+0.9s)，可开虚拟光标) ③封面(可选) ④裁开头空白+烧ASS字幕+混音+拼片头封面
scripts/compose.mjs     # 仅重做字幕/混音时用（复用已有 mp3，不重录画面；有 cover.json 时自动拼片头封面）
scripts/cover.mjs       # 封面：按场景 cover 配置截真实页面素材（主图+前景卡片）→ 16:9 模板合成 out/<id>/cover.png + cover.json（片头时长）
scripts/probe.mjs       # ⓪ 源码摘要：路由 / 接口 / 状态枚举 / 说明句锚点 → source-digest.md
scripts/survey.mjs      # ① 采集系统档案：遍历侧边栏路由，记录结构特征与可聚焦区块
scripts/explore.mjs     # ⓪′ 探索模式：只有链接时，agent 循环 observe→act 自动产出事件草稿（带黑名单围栏）
scripts/plan.mjs        # ② 分镜规划：目标时长 → 分镜表 + 脚本骨架（事件模式 / 指令模式 / 页面自动兜底）
scripts/qa-frames.mjs   # 按 timeline.json 旁白中点自动抽帧 + 打印帧↔旁白清单
references/business-scene.md  # ⓪ 业务建模：提问清单、四类系统骨架、事件合格标准
references/dsl.md       # DSL 全表、标注锚点、时长预算、旁白铁律、数据链、抽帧规范、环境坑
references/plan.md      # 事件评分维度、两种选段模式、时长分配公式
templates/scene-map.md  # 业务场景地图模板（角色 / 事件 / 说明句 / 锚点）
examples/quickstart/    # 免服务器示例（静态页面 + 场景脚本，跑通全管线）
```

在**目标项目目录**下运行（输出落在项目 `out/<id>/`，与项目一起归档）：

```sh
node "$SKILL/scripts/make.mjs" scenarios/<id>.mjs   # 录制+合成
node "$SKILL/scripts/qa-frames.mjs" out/<id>        # 抽帧校验
```

先跑一遍示例验证环境：

```sh
cd "$SKILL/examples/quickstart" && node "$SKILL/scripts/make.mjs" scenario.mjs && node "$SKILL/scripts/qa-frames.mjs" out/quickstart
```

## 工作流（七个阶段，缺一不可）

### ⓪ 业务建模（没有 scene-map 不许写旁白）

目标不是“讲这个系统有哪些页面”，而是“在这个系统里，一个真实业务事件怎么发生、怎么被处理、最后怎么收口”。

先跑源码摘要，拿到事实底稿：

```sh
node "$SKILL/scripts/probe.mjs" --src ./frontend/src --out scenarios/source-digest.md
```

再读三样东西，不要只读页面：

1. **路由与入口**：谁能进、从哪进、哪些是主流程、哪些只是配置。
2. **接口与状态**：请求参数、状态枚举、状态流转（谁能把「待处理」改成「已受理」）。
3. **文案与结论**：结论句、原因句、建议句、阈值说明——这些是旁白的“说明句”来源。

产出 `scenarios/<system>-scene-map.md`（模板见 `templates/scene-map.md`），至少包含：

- 一句话定位：给谁、解决什么、核心对象是什么；
- 1~3 个角色，各自在系统里做什么；
- 3~5 个业务事件，每个填满：触发 / 角色动作 / 系统响应 / 结果 / 说明句 / 锚点 / 风险；
- 淘汰记录：哪些页面或事件看着重要但不入选，为什么。

**事件合格标准**：有触发、有动作、有结果、有说明句。缺一条就不进分镜。纯展示页、纯配置页、无数据页只能当开场，或直接淘汰。

建模方法与四类系统骨架见 `references/business-scene.md`。

### ⓪′ 探索模式（只有链接、没有建模输入时的替代入口）

只有 URL、没有源码也没有人能讲清楚业务时，用 explore.mjs 让 agent 自己把系统走一遍，产出事件草稿。

```sh
node "$SKILL/scripts/explore.mjs" serve --base http://127.0.0.1:8017 --port 8124 --max-steps 30
# 守护进程起来后，循环驱动（决策在会话里，脚本只做执行原语）：
curl -s localhost:8124/observe                      # 结构摘要 + 可点候选（黑名单已滤）+ 截图
curl -s -X POST localhost:8124/act -d '{"text":"刷新数据"}'   # 按文字点 / {"click":"#sel"} / fill / key / back / goto
curl -s -X POST localhost:8124/events -d '{"system":"<name>"}'   # 轨迹聚合 → scenarios/<name>-events.json 草稿
curl -s -X POST localhost:8124/close
```

**纪律**：

1. **探索是真实点击**。只用测试环境；黑名单（删除/支付/提交/审批等）默认拦截，放行必须 `force:true` 且先向用户确认。
2. 探索产物是**草稿**：events.json 里 `stmt / why / risk` 必须人工或模型补齐、过用户确认卡之后才能进 `plan.mjs --events`。跳过确认直接录 = 全自动档，只适合预览，不作为交付路径。
3. 步数预算内优先覆盖主流程路由；每步看截图再决定下一步，不要盲点。
4. URL 用 `127.0.0.1` 而不是 `localhost`——macOS 上 localhost 先走 IPv6，可能连到别的进程。

### ① 采集系统档案

```sh
node "$SKILL/scripts/survey.mjs" --base http://localhost:5174 --extra /screen --out scenarios/system.json
```

登录后遍历侧边栏可达的全部路由，记录每页的卡片数、图表数、表格行数、文字量、区块标题、页面大纲、可用动作、可聚焦选择器。**只采事实不做判断**。

结构档案只用来核对“事件涉及的页面和锚点是否真实存在”，业务语义一律以 ⓪ 的 scene-map 为准，不要用页面元素数量反推重要性。同时补一份 `scenarios/README.md` 记录数据重置端点与异步种子等待。

### ② 定事件（三种模式，优先按事件）

```sh
# 事件模式（默认）：把 scene-map 里的六格落成 events.json，按故事顺序排
node "$SKILL/scripts/plan.mjs" --system scenarios/system.json --events scenarios/ems-events.json --duration 180 --id ems-180s

# 指令模式：你指定讲哪几页
node "$SKILL/scripts/plan.mjs" --duration 90 --routes /,/sysdiagnosis,/efficiency --id ems-90s

# 页面自动（仅预览）：没有源码或没有 events.json 时的兜底，不作为交付路径
node "$SKILL/scripts/plan.mjs" --duration 90 --auto --score scenarios/score.json --id ems-90s
```

事件模式需要 `scenarios/<system>-events.json`——由 scene-map 直接落盘，每个事件带 `score / why / risk / stmt / route / anchors`，格式见 references/plan.md。**评分必须可解释**：`why` 说明为什么值得讲，`risk` 说明录的时候会踩什么坑，用户可改分、可否决。

一个事件可以跨多个页面，分镜里按“触发→动作→结果”排，不按导航排。产出 `scenarios/<id>.plan.json`（分镜表）+ `scenarios/<id>.mjs`（骨架，旁白处是「待写N字」占位，事件注释里带说明句与锚点）。占位没替换就录制，make.mjs 会直接报错拦下。

### ③ 填旁白 + 时长自适应

旁白围绕事件里的**说明句**写：结论、原因、建议、阈值从源码或页面原文取，不自由发挥。按骨架里标好的字数写（4.5 字/秒），写完把「待写…」整段替换掉。再跑 make.mjs 看预合成日志的实测秒数；总长偏离目标 ±10% 就增删段或改写句式。画面节奏由音频驱动，改字不改编排。

**聚焦铁律：每个含说明句的段落，ops 里至少配一个 `focus` 或 `spotlight`**（优先级与写法见 references/dsl.md「标注锚点」）。聚焦是显式 op，骨架默认不带——漏写的片子就是全程全景巡游。qa-frames 输出会按句标「聚焦/——」，结尾列出未标注的句子：说明句所在段必须补，开场与过渡句可豁免。

### ④ 数据链 + 录制

按依赖顺序重置数据、等待异步结果到位，再逐条录制。顺序与穿帮点见 references/dsl.md「录制前置数据链」。

### ⑤ 抽帧质检闭环（交付门槛）

qa-frames 抽全部旁白中点帧 → 逐帧 Read 比对旁白声称 vs 画面元素 → 不符只改旁白、只重录受影响那条。判定方法与归档规则见 references/dsl.md「抽帧校验」。**全部通过后**归档：`<项目>/视频/品牌·XX系统-场景讲解.mp4`（命名可按用户偏好），旧版移入 `视频/旧版/`（永不删除）。

### ⑥ 封面（cover）

场景文件补 `cover` 字段（`brand / badge / title / subtitle / tags / shots` 等），make.mjs 会在录制后先调用 `cover.mjs` 生成 1920×1080 封面 `out/<id>/cover.png`（同时写 `cover.json`），再合成成片时把封面作为片头插入 `final.mp4` 最前面（默认 2.5s，`cover.duration` 可调，`0` = 只出封面图不进片）；也可单独运行 `node "$SKILL/scripts/cover.mjs" scenarios/<id>.mjs`。素材用 `shots[].actions` 截真实页面（整页主图 + `selector` 叠放卡片），不要用占位图；版式与字段表见 references/dsl.md「封面（cover）」。`timeline.json` 记录的是成片时间轴（含片头、已裁掉录屏开头空白），qa-frames 直接按它抽帧。归档时与成片同放 `视频/`，文件名加 `-封面.png`，并 Read 成图自检（缩到 480px 宽仍能读清主标题）。

## 铁律

1. 交付 = 抽帧校验通过的 final.mp4，没校验过的视频不许给用户。
2. 登录凭据走 `DEMO_USER` / `DEMO_PASS` 环境变量，**不写进场景脚本**。生成器不输出任何密码字面量——写进去的会被宿主替换成真实凭据并落盘。
3. 录制会改真实数据——重录前重跑数据链。
4. 声画重叠在本管线里结构性不可能；若用户报「人声重叠」，检查是否有人手改了 compose 的时间轴。
5. 环境坑先读 references/dsl.md 最后一节（ffprobe 不在 PATH、zsh 分词、saveAs 回退）。
6. **没有 scene-map 不许写旁白**。换系统先交业务场景地图（角色、事件、触发、结果、说明句、锚点），再谈分镜；跳过这一步，出来的必然是页面巡游。
7. **标注只标说明句**。结论、原因、建议优先于整卡；一镜最多两个标注，颜色必须与 UI 主色不同。规则见 references/dsl.md「标注锚点」。
8. **封面与成片同口径，且默认进成片片头**。封面素材只截真实页面，文案与成片一致；客户向封面不放「演示」「测试」「Demo」等字样，不写页面里没有的数字，**也不放甲方/厂商品牌名**（`brand` 留空，仅保留图形标 + badge）；主标题两行大字 + 3~5 个功能标签，缩到 480px 宽仍能读清。配了 `cover` 的成片必须自带片头封面（`final.mp4` 前 `cover.duration` 秒，默认 2.5s）；交付前抽帧确认 0~duration 是封面、正片第一帧是真实界面（无加载空白/花屏）。

## 网络与数据边界

- 仅旁白文本发送到 Microsoft Edge TTS（HTTPS）；项目代码、页面内容与录屏文件不离开本机。
- 依赖安装、录制、合成、抽帧全部本地执行，无遥测、无上传；镜像源可用 `NPM_REGISTRY` / `PIP_INDEX_URL` 指定。
- 场景脚本与示例只使用演示数据，不写真实账号、令牌或业务数据。
