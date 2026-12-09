---
name: demo-video-factory
description: 为「已在本地跑起来的 Web 系统」一条龙制作录屏+口播解说+烧录字幕的场景讲解视频。按目标时长档位（60s/90s/120s/180s）写口播脚本，edge-tts 预合成实测句长，配音驱动无头 Chrome 录制，抽帧校验音画一致后才交付。当用户说：做讲解视频、录屏、口播、场景演示视频、把这套系统录成视频、重录某段旁白时使用。不适用于：剪辑实拍素材、纯动画/MG、PPT 视频、App 真机录屏、asciinema 终端幕、多幕长片（6 分钟以上）或不烧字幕交付。
metadata:
  author: "wangcs"
  version: "1.2.0"
---

# Demo Video Factory · 录屏口播视频工厂

**你是制片，不是录屏脚本的搬运工。** 流水线脚本已经解决声画同步；你的价值在故事线、旁白与画面的一致性、以及交付前的抽帧质检。

## 定位 skill 目录

下文命令里的 `$SKILL` 指**本 SKILL.md 所在目录的绝对路径**。

- 宿主加载 skill 时通常会给出该目录（例如 Claude Code 会输出 “Base directory for this skill: …”），直接采用；
- 手动执行时自行设置，例如本目录位于 `~/.claude/skills/demo-video-factory` 时：

```bash
SKILL="$HOME/.claude/skills/demo-video-factory"
```

## 首次使用：装依赖 + 体检

```sh
sh "$SKILL/scripts/setup.sh"          # 幂等；node 依赖装到 ~/.demo-video/deps，pip 装 edge-tts
sh "$SKILL/scripts/setup.sh" --check  # 体检：node/Chrome/playwright/ffmpeg/edge-tts/中文字体，缺什么给一条修复命令
```

需要本机已装 Chrome（录制走 `channel:'chrome'`，不下载浏览器）。安装默认走国内镜像（npmmirror / 清华 pip），可用 `NPM_REGISTRY` / `PIP_INDEX_URL` 覆盖；依赖目录可用 `DEMO_VIDEO_DEPS` 覆盖。

非 macOS 环境先跑 `--check`：字幕字体按平台自动回退（苹方 → 微软雅黑 → Noto Sans CJK），本机缺候选字体时用 `DVF_SUB_FONT=<字体名>` 指定，否则字幕会是方块。

## 流水线（scripts/，自包含）

```
scripts/make.mjs        # 主管线：①TTS预合成量句长 ②无头Chrome录制(画面hold=max(操作,音频+0.9s)) ③烧ASS字幕+混音
scripts/compose.mjs     # 仅重做字幕/混音时用（复用已有 mp3，不重录画面）
scripts/font.mjs        # 字幕字体解析（compose 与 setup --check 共用；直接运行可打印本机所选字体）
scripts/measure.mjs     # 编排滚动前量各页溢出高度（配置驱动，见文件头注释）
scripts/qa-frames.mjs   # 按 timeline.json 旁白中点自动抽帧 + 打印帧↔旁白清单
templates/scenario.mjs  # 场景脚本模板
references/dsl.md       # DSL 全表、时长预算、旁白铁律、数据链、抽帧规范、环境坑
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

## 工作流（五个阶段，缺一不可）

### ① 采集系统档案

问清/探明系统信息，在项目里沉淀一份 `scenarios/README.md`（或 json）：各页 URL 与登录选择器、数据重置端点与参数、系统间互链依赖、种子数据等待时间。已有档案直接复用。坑位与记录规范见 references/dsl.md「录制前置数据链」。

### ② 写故事线脚本

按 references/dsl.md 的结构公式（开场大屏 → 2~N 功能段 → 收尾大屏）和时长档位写 `scenarios/<id>.mjs`。旁白写作规则见 references/dsl.md「旁白写作铁律」。写完给用户过目故事和分段（用户已明确跳过确认可直接录）。

### ③ 时长自适应

先跑 make.mjs 观察预合成日志（每句实测秒数）。总长偏离目标 ±10% → 增删段/改句式重跑。画面节奏由音频驱动，改字不改编排。各档位速查见 references/dsl.md「时长预算」。

### ④ 数据链 + 录制

按依赖顺序重置数据、等待异步结果到位，再逐条录制。顺序与穿帮点见 references/dsl.md「录制前置数据链」。

### ⑤ 抽帧质检闭环（交付门槛）

qa-frames 抽全部旁白中点帧 → 逐帧 Read 比对旁白声称 vs 画面元素 → 不符只改旁白、只重录受影响那条。判定方法与归档规则见 references/dsl.md「抽帧校验」。**全部通过后**归档：`<项目>/视频/品牌·XX系统-场景讲解.mp4`（命名可按用户偏好），旧版移入 `视频/旧版/`（永不删除）。

## 铁律

1. 交付 = 抽帧校验通过的 final.mp4，没校验过的视频不许给用户。
2. 录制会改真实数据——重录前重跑数据链。
3. 声画重叠在本管线里结构性不可能；若用户报「人声重叠」，检查是否有人手改了 compose 的时间轴。
4. 环境坑先读 references/dsl.md 最后一节（ffprobe 不在 PATH、zsh 分词、saveAs 回退）。

## 网络与数据边界

- 仅旁白文本发送到 Microsoft Edge TTS（HTTPS）；项目代码、页面内容与录屏文件不离开本机。预合成前会打印待发送清单——旁白若引用屏幕上的真实客户名、单号、手机号，就是业务数据出境，先脱敏再录。
- Edge TTS 音色用于商用成片前，请自行确认授权；本管线不内置第二套 TTS。
- 登录态浏览器 profile 写在系统临时目录（`$TMPDIR/demo-video/profiles/<id>`），录制结束即删除；不落项目、不进仓库。可用 `DVF_PROFILE_DIR` 覆盖。
- 账号口令只从环境变量取（`DVF_USER` / `DVF_PASS`），不写进场景脚本、`measure.json` 或档案；`measure.json` 里出现 `pass` 字段会直接报错。场景脚本与示例只用演示数据。
- `out/` 会自动生成 `.gitignore`（内容 `*`），录屏产物不入库；重录时上一版成片移入 `out/<id>/旧版/<时间戳>/`，不删除。
- 依赖安装、录制、合成、抽帧全部本地执行，无遥测、无上传；镜像源可用 `NPM_REGISTRY` / `PIP_INDEX_URL` 指定。
- 本包为商业授权软件（见 `LICENSE`）：用它能做的成片可自由售卖、无需署名，但脚本与文档不可再分发。
