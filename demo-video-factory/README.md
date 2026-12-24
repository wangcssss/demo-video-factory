# Demo Video Factory

给**已经在本机跑起来的 Web 系统**，一条龙制作「真实录屏 + 口播解说 + 烧录字幕」的场景讲解视频。

## 能力

- **配音驱动录制**：先实测每句旁白的真实秒数，画面停留 = max(操作耗时, 音频 + 0.9s)，人声重叠在结构上不可能发生；改旁白不用重新编排画面。
- **时长自适应**：60s / 90s / 120s / 180s 四档字数预算，预合成日志直接给出偏离，按档增删段落即可。
- **画面聚焦**：`highlight` 描边环、`spotlight` 聚光压暗、`cursor` 假光标（录屏不含鼠标指针，箭头自动移到点击目标并放涟漪）。聚焦层画在页面顶层覆盖层，不改动被录系统任何样式，不受祖先容器裁剪，滚动与重渲染自动跟随。
- **抽帧质检闭环**：按每句旁白中点自动抽帧，逐帧核对「旁白声称 vs 画面元素」，不符只改旁白、只重录受影响那条。交付门槛，不是可选步骤。
- **视频封面（进片头）**：场景文件里写 `cover`（品牌名可留空、徽标、两行主标题、功能胶囊、真实页面 `shots`），由无头 Chrome 实拍主图 + 前景卡片，按 1920×1080 深蓝模板合成 `out/<id>/cover.png`；make 跑完自动生成，并作为片头插在 `final.mp4` 最前面（默认 2.5s，`cover.duration` 可调，`0` = 不进片），客户向、缩到 480px 宽仍可读。
- **自动裁开头空白**：录制文件开头 about:blank/加载前的空白花屏帧（约 0.7~0.8s）自动探测裁掉，成片从封面直接切到清晰界面。
- **旁白写作规则**：只说此刻画面上有的东西、数字先核实、多音字改写规避、会漂移的量用描述性措辞。
- **本地执行**：无遥测、无上传。

## 安装

```sh
sh scripts/setup.sh          # 装依赖（playwright + ffmpeg 到 ~/.demo-video/deps，pip 装 edge-tts）
```

默认走国内镜像，可用 `NPM_REGISTRY` / `PIP_INDEX_URL` 覆盖。

## 三十秒跑通

不依赖任何服务器，先验证环境：

```sh
cd examples/quickstart
node ../../scripts/make.mjs scenario.mjs
node ../../scripts/qa-frames.mjs out/quickstart
```

示例同样带 `cover` 配置，会顺带产出 `out/quickstart/cover.png`，并把封面作为 2.5s 片头拼进 `out/quickstart/final.mp4` 最前面（封面单独重跑：`node ../../scripts/cover.mjs scenario.mjs`）。

再对着你自己的系统做：把 `examples/quickstart/scenario.mjs` 复制成 `scenarios/<id>.mjs`，按故事线改写。
只有链接、没人讲业务时，可用探索模式让 agent 自己走一遍系统出事件草稿：
`node scripts/explore.mjs serve --base http://127.0.0.1:8017 --max-steps 30`，再按
`observe / act / events / close` 四个接口循环驱动（探索是真实点击，只用测试环境，黑名单操作默认拦截）。
正式开工前先做业务建模（scene-map → probe/survey → plan），完整工作流见 `SKILL.md`，
DSL 与旁白规则见 `references/dsl.md`。

## 支持环境

macOS 实测为主。Windows / Linux 可用但需自备中文字体（字幕样式使用 PingFang SC，
缺字体时由渲染器近似替代或显示方块），请确保系统装有中文字体。

## 隐私

- 只有**旁白文本**发送到 Microsoft Edge TTS，预合成前会打印待发送清单；项目代码、页面内容、录屏文件不出本机。
- 登录态浏览器 profile 持久保存在 `~/.demo-video/profile-<场景id>`（可用 `DEMO_VIDEO_PROFILE` 覆盖），跨次录制复用以免重复登录；其中含 Cookies 等登录凭据，请勿分享该目录，不用时可整个删除。
- 账号口令只从环境变量 `DEMO_USER` / `DEMO_PASS` 或命令行参数取，不写进脚本或配置。
- `out/` 自动生成 `.gitignore`，录屏产物不入库；重录时上一版成片移入 `out/<id>/旧版/`，不删除。

## 商用注意

Edge TTS 音色、Chrome 自动化、ffmpeg 构建、系统字体的授权均需使用者自行确认，详见 `LICENSE`。
录制会向目标系统写入真实数据且不可回滚，请在测试环境或测试租户中使用。

## 许可与版本

商业授权，见 `LICENSE`。一份授权限一家公司使用。当前版本见 `CHANGELOG.md`。
