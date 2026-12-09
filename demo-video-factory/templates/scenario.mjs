// 场景脚本模板 —— 复制到目标项目 scenarios/<id>.mjs 后按故事改写
// 运行：cd <目标项目> && node "$SKILL/scripts/make.mjs" scenarios/<id>.mjs
// 输出：<目标项目>/out/<id>/final.mp4（timeline.json / qa 帧同目录）
// 结构公式、时长档位与旁白写作规则见 references/dsl.md
export default {
  id: 'demo',            // 输出目录名 out/<id>
  width: 1480,           // 与目标系统视口一致
  height: 860,
  steps: [
    { // ① 静默登录（不配音）；口令只从环境变量取，不要写进这个文件
      ops: [
        { goto: 'http://localhost:5173/' },
        { waitFor: 'input[placeholder="请输入用户名"]', timeout: 15000 }, // 各系统 placeholder 不同，先探明
        { fill: { selector: 'input[placeholder="请输入用户名"]', value: process.env.DVF_USER } },
        { fill: { selector: 'input[placeholder="请输入密码"]', value: process.env.DVF_PASS } },
        { click: 'button[type="submit"]' },
        { wait: 3500 }
      ]
    },
    { // ② 开场大屏
      narration: '这里是开场白：报出企业/行业背景 + 平台名称 + 大屏上肉眼可见的主角元素，三十到五十五字。',
      ops: [
        { goto: 'http://localhost:5173/screen' },
        { waitFor: '.screen', timeout: 10000 },
        { wait: 2500 }
      ]
    },
    { // ③ 重点功能段（每段：导航到位 → 旁白讲当前画面 → 需要时滚动）
      narration: '功能段旁白：只描述此刻屏幕上能看到的东西；数字须与卡片或图表一致。',
      ops: [
        { goto: 'http://localhost:5173/orders' },
        { waitFor: 'tbody tr', timeout: 10000 },
        { wait: 3500 },
        { scroll: 470 },          // 平滑滚动 px（用 measure.mjs 先量溢出高度）
        { wait: 4000 }
      ]
    },
    { // ④ 交互步骤示例：点击按钮并等关键结论字串出现
      ops: [
        { clickText: '插单', exact: false },
        { wait: 1800 },
        { clickText: '插单并全局重排' },
        { waitText: '传统', timeout: 45000 },
        { wait: 2000 }
      ]
    },
    { // ⑤ 收尾大屏
      narration: '收尾旁白：回到大屏，用一句业务价值收束全片。',
      ops: [
        { goto: 'http://localhost:5173/screen' },
        { waitFor: '.screen', timeout: 10000 },
        { wait: 2500 }
      ]
    }
  ]
}
