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
| `highlight` | `{selector, color?, pulse?}` | 在覆盖层画描边聚焦环（默认琥珀 #f59e0b + 呼吸脉冲）；selector 可为数组；替换上一次 highlight |
| `spotlight` | `{selector, dim?}` | 在覆盖层画聚光遮罩，压暗其余区域只留目标；dim 0~1，默认 0.55；替换上一次 spotlight |
| `clearFocus` | — | 清除全部聚焦覆盖层 |
| `cursor` | `true` \| `false` \| `{selector}` | 假光标：true 开启（后续点击类 op 自动移过去并出涟漪），false 关闭，`{selector}` 粘在元素上跟随 |

任何 op 可加 `optional: true` + `timeout`：失败打印「跳过可选步骤」继续（用于运行时才存在的行，如 `tr.row:has-text("警告")`）。

step 级可选字段：`narration`（该步旁白）、`tail`（音频后额外停留秒数，默认 0.9）、`hold`（静默步最短停留秒，默认 2）。

## 画面聚焦（覆盖层）

`highlight` / `spotlight` / `clearFocus` 把聚焦环与聚光遮罩画在 `body` 下的 fixed 覆盖层里，与系统真实渲染一起录进成片，不做后期：

```js
{ ops: [{ waitFor: '.card.warn' }, { highlight: { selector: '.card.warn' } }, { wait: 600 }] }
```

- **不改目标元素样式**，也不受祖先 `overflow:hidden` 裁剪（圆角表格里的 `tr` 也能画出完整四边环）。
- **选择器**走 Playwright 定位，`tr:has-text("警告")` 这类非 CSS 选择器同样可用。
- **跟随**：每 80ms 按选择器重新定位，滚动、元素被框架重渲染后自动跟上；目标消失则聚焦自动消失。
- **生命周期**：一直有效，直到 `clearFocus` 或 `goto`（整页跳转会停掉）。跨步骤不自动清除，收尾步记得清。
- **同类互斥、异类共存**：新的 highlight 替换旧的 highlight；highlight 与 spotlight 可同时作用于同一元素。
- **抽帧质检要把聚焦层一起核**：旁白说「这一行亮起」时，帧上必须真有那道环，且不能残留上一幕的聚焦。

## 假光标

CDP 录屏不渲染鼠标指针，需要在成片里看见「点了哪里」就开假光标：

```js
{ ops: [{ cursor: true }, { clickText: '插单' }, { wait: 800 }] }
```

- `cursor: true` 开启后，`click` / `clickText` / `fill` / `selectOption` 先把箭头移到目标中心（350ms 缓动），操作完再放一圈点击涟漪。
- `cursor: { selector }` 把箭头粘在元素上，滚动或元素重渲染时自动跟随，适合「旁白指向某处」。
- `cursor: false` 关闭并移除；`goto` 只解除粘连，光标留在原位。
- 开启后每个点击类 op 多花约 0.35s，时长预算要留出来。
- 箭头与涟漪画在最上层覆盖层，不受聚光压暗影响，也不挡点击（`pointer-events: none`）。

## 时长预算（云希 zh-CN-YunxiNeural ≈ 4.2 字/秒）

| 目标时长 | 旁白总字数 | 建议段数 | 结构 |
|---|---|---|---|
| 60s | ≈150字 | 3~4 | 开场大屏 + 1~2 功能 + 收尾 |
| 90s | ≈230字 | 4~5 | 开场 + 2~3 功能 + 收尾 |
| 120s | ≈320字 | 6~7 | 开场 + 4 功能 + 收尾 |
| 180s | ≈500字 | 8~10 | 开场 + 6~7 功能 + 收尾 |

（总时长 = 旁白字数÷4.2 + 每段 tail 0.9s + 静默步耗时，估算偏小 10~15%，以 TTS 实测为准。）

**自适应回路**：make.mjs 第①步预合成会打印每句实测秒数；先只跑预合成估总长（或看日志），偏离目标 ±10% 时增删可选段/改写句式，再完整录制。画面时长由音频驱动，改旁白不需要重新编排 ops。

## 旁白写作铁律

1. **只说此刻画面上有的东西**。帧校验发现不符 = 返工重录，代价最高。
2. **每个数字先核实**：录制前 curl API / 打开页面确认卡片值；引用屏幕稳定字串（如绿色结论条的一句话）优于报会漂移的计数。
3. **规避多音字误读**：edge-tts 不能强制读音（「重排」读 zhòng）→ 改写措辞（「重新排产」永远 chóng）。屏幕按钮文字不变，op 照点原名。
4. **漂移免疫措辞**：随运行次数变化的量（未读条数、受影响订单数）用「亮起警戒色」「还在不断滚动」这类描述，不报死数字。
5. 场景故事化：有角色（值班工程师/质量工程师）、有业务事件（急单/夜班缺陷飙升），不是功能罗列。
6. 数字用中文读法书写（「二零二」「百分之九十九点九」），TTS 才读得顺。

## 录制前置数据链（每次录制前执行）

- 在项目 `scenarios/README.md` 沉淀档案：登录端点与测试账号获取方式（只记方式不记口令，口令走 `DVF_USER`/`DVF_PASS` 环境变量）、数据重置端点与参数取值（大小写/中英文都要试）、异步种子数据的等待时间（如劣化曲线要跑几分钟才到位，不等就开录，旁白里「已进入危险区」不成立）。
- 多系统互链时按依赖排序录制（如跨系统转单要求两边行业/租户参数一致），顺序错了会当场 404 红 toast 穿帮。
- 录制本身会改真实数据（注入工况、插单），录后库即「脏」；重录前先 reset。
- 跨运行残留：录制产生的案例/工单会留在库里并出现在「历史列表」，写旁白时别引用会撞车的字串。

## 抽帧校验（交付前必做）

1. `node "$SKILL/scripts/qa-frames.mjs" out/<id>` —— 按 timeline.json 每句旁白中点抽帧，打印 帧↔旁白 清单。
2. 逐帧 Read 图片，核对旁白每个声称（数字、颜色、高亮、徽标、字串）vs 画面。
3. 注意：ASS 整行渲染——帧在句子中段也会显示整行字幕，别误判为「旁白超前」。
4. 不符 → 只改旁白 → 只重录受影响那条视频（其数据链重跑）。
5. 归档：`<项目>/视频/<成片名>.mp4`，旧版移入 `视频/旧版/`，不删除。

## 环境坑（macOS 实测，其余平台先跑体检）

开工前 `sh "$SKILL/scripts/setup.sh" --check`，缺什么它会给一条可复制的命令。以下是仍需人工判断的：

- ffprobe 通常不在 PATH：一切时长/抽帧都用 `scripts/ff.mjs` 导出的 FF（优先 `~/.demo-video/deps` 内的 ffmpeg 平台包，其次 PATH）。
- 字幕字体：由 `scripts/font.mjs` 解析，优先级 `DVF_SUB_FONT` > fontconfig 实际命中 > macOS 已知字体文件探测 > 平台候选链首项。macOS 首选苹方，但**苹方并非一定存在**（新版系统可能只带 Hiragino Sans GB / STHeiti / Songti），此时会自动回退。字幕观感随字体变化，抽帧时一并核对。
- 确认字幕到底用了哪个字体：合成日志里搜 `fontselect:`，那行会打印实际加载的字体文件路径。方块（tofu）只会在该行指向的字体不含中文时出现。
- 非 macOS 的 Chrome 路径与 `ERR_UNSAFE_PORT` 行为可能有差异；录不出来先确认 `channel:'chrome'` 能否找到浏览器。
- edge-tts 偶发网络瞬断：重试即可。
- zsh 下 `===` 触发 glob、`set -- $var` 不分词：批处理脚本用 `bash -c` 包。
- launchPersistentContext 下 `video.saveAs` 可能抛错：make.mjs 已回退为取 webm 目录里最新文件。
- macOS 的 PingFangUI 字体告警无害。
