# 更新日志

版本号规则：`主.次.修订`。**次版本**＝新增 op / 新增能力 / 文档口径变化（不破坏已有场景脚本）；
**修订版本**＝修复与文档措辞；**主版本**＝DSL 破坏性变更（如字段改名、必填项调整）。
每次发布同步更新 `SKILL.md` 里的 `metadata.version`。

## 1.2.0

### 新增

- **画面聚焦 op**：`highlight`（描边呼吸环）/ `spotlight`（聚光压暗）/ `clearFocus`。聚焦层画在页面顶层
  覆盖层而非修改目标元素样式，因此不受祖先 `overflow:hidden` 裁剪，且对 `:has-text()` 这类
  Playwright 专有选择器同样有效；每 80ms 按选择器重新定位，页面滚动与重渲染自动跟随。
- **假光标 op**：`cursor: true | false | { selector }`。CDP 录屏不渲染系统鼠标指针，覆盖层绘制箭头
  与点击涟漪，`click` / `clickText` / `fill` / `selectOption` 会自动先移过去；定位失败静默跳过，不影响录制。
- **`setup.sh --check`**：环境体检，逐项检查 node / python3 / npm / Chrome / playwright / ffmpeg /
  edge-tts / 中文字体 / Edge TTS 连通性，缺什么直接给一条可复制的修复命令。
- **字幕字体按平台回退**（新增 `scripts/font.mjs`，compose 与体检共用）：解析顺序为
  `DVF_SUB_FONT` > fontconfig 实际命中 > macOS 已知字体文件探测 > 平台候选链首项。
  此前 ASS 里硬编码 `PingFang SC`，实测开发机 `/System/Library/Fonts` 已无苹方，字幕一直靠 libass
  模糊匹配兜底、无人校验；现在会明确选中本机真实存在的中文字体（如 Hiragino Sans GB），
  合成日志的 `fontselect:` 行可直接核对加载的字体文件。
- **出境清单打印**：预合成前列出全部将发送到 Edge TTS 的旁白文本，并提示「旁白引用屏幕上真实
  客户名／单号／手机号即为业务数据出境，先脱敏再录」。
- `README.md`（买家视角：能力、安装、支持环境、隐私、商用注意）与 `LICENSE`（商业授权草案）。

### 安全与数据边界

- **登录态浏览器 profile 不再落在项目里**。此前写在 `out/<id>/profile`，会把目标系统（包括客户
  SaaS）的 `Cookies` / `Login Data` / `Web Data` / `Sessions` 留在项目目录并随项目归档；现在写在
  系统临时目录 `$TMPDIR/demo-video/profiles/<id>`，录制结束与进程退出时删除，可用 `DVF_PROFILE_DIR` 覆盖。
- **`measure.json` 拒绝 `pass` 字段**，账号口令改由环境变量 `DVF_USER` / `DVF_PASS` 提供。
- **场景模板与测量示例不再内置默认账号口令**（此前有 `admin / admin123` 硬编码）。
- **`out/` 自动生成 `.gitignore`**（内容 `*`），录屏产物不会被误提交。

### 变更

- **重录不再删除上一版成片**：有 `final.mp4` 时整版移入 `out/<id>/旧版/<时间戳>/` 归档；只有在上次
  录制中断、没有成片可留的情况下才清理半成品，避免新旧素材混录。

### 遗留（未在本版解决）

- 旁白疑似真实数据（手机号 / 身份证 / 真实单号）目前只有文字提醒，没有自动识别与告警。
- Edge TTS 仍是唯一 TTS 后端（按决策本版只披露授权风险，不引入可插拔 provider）。
- 无源码场景的技术路径已可用（`examples/quickstart` 零源码），但缺少页面探测与档案降级流程。

## 1.1.0 及更早

无变更日志。
