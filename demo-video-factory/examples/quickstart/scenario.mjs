// Quickstart 场景 —— 不依赖任何服务器，直接录本地静态页面，验证全管线
// 运行：cd 本目录 && node "$SKILL/scripts/make.mjs" scenario.mjs
// 产出：out/quickstart/final.mp4；随后 node "$SKILL/scripts/qa-frames.mjs" out/quickstart
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const PAGE = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'page.html')).href

export default {
  id: 'quickstart',
  width: 1480,
  height: 860,
  // 封面示例（v1.7.1）：make 跑完自动生成 out/quickstart/cover.png，并作为 2.5s 片头插在 final.mp4 最前面
  cover: {
    duration: 2.5,   // 片头时长（秒）；默认 2.5，0 = 只出封面图不进成片
    brand: '设备健康管理系统',
    badge: 'Quickstart',
    title: '设备健康\n一屏掌握',
    subtitle: '三张指标卡 · 关键设备清单\n绿色结论一眼可见',
    tags: ['综合设备效率', '在线设备', '今日告警', '健康结论'],
    urlText: '设备健康大屏 · Quickstart 示例',
    footnote: '免服务器示例 · 跑通全管线',
    shots: [
      { name: 'main', actions: [{ goto: PAGE }, { waitFor: '.cards' }, { wait: 600 }] }
    ]
  },
  steps: [
    {
      narration: '这是免服务器的快速示例。页面上是一块设备健康大屏，顶部三张指标卡：综合设备效率、在线设备数量和今日告警条数。',
      ops: [{ goto: PAGE }, { waitFor: '.cards' }, { wait: 1500 }]
    },
    {
      narration: '向下滚动，是关键设备清单，每台设备都有状态徽标和健康分。',
      ops: [{ scroll: 420 }, { wait: 2500 }]
    },
    {
      narration: '页面底部有一条绿色结论：所有关键设备保持健康运行。看到这一幕，说明配音、录制、字幕、混音全链路已经就绪。',
      ops: [{ scrollTo: '.verdict' }, { wait: 2500 }]
    }
  ]
}
