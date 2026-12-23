# BetterBil — 哔哩哔哩网页端全方位增强插件

[![CI](https://github.com/PushTracer/BetterBil/actions/workflows/ci.yml/badge.svg)](https://github.com/PushTracer/BetterBil/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

基于 **Chrome / Edge Manifest V3 + WXT + TypeScript + Preact + Shadow DOM** 构建的哔哩哔哩网页端全方位增强扩展。以**低资源占用、接口层优先、安全降级、零隐私上传**为核心原则，一站式解决 PCDN 偷跑、性能卡顿、直播低画质、信息流重复杂乱与新型广告等痛点。

---

## 核心功能

### 1. 防止被跑 PCDN（双向治理）
- **上行阻断**：在 `document_start` 阶段拦截 B 站域名下 `RTCPeerConnection` 与 P2P Tracker WebSocket，彻底防止偷跑宽带上行；清洗直播/点播接口中的 `p2p_type` / `enable_p2p` 字段。
- **下行优选**：自动识别 `mcdn.bilivideo.cn`、`szbdyd.com`、`xycdn.com` 及裸 IP+高端口等劣质 PCDN 节点，优先提拔正规大厂 UPOS 镜像节点（原地址保留在队尾作为安全兜底）。
- **测速与状态托盘**：内置各大厂 UPOS 节点延迟一键测速；播放页左下角贴边半透明托盘，悬停展开查看当前节点与拦截计数。

### 2. 优化性能占用（降 CPU / GPU / 内存）
- **视频解码策略**：拦截 `MediaSource.isTypeSupported`、`navigator.mediaCapabilities.decodingInfo` 与 DASH 轨道，支持**禁用 AV1 软解**（推荐）、**强制 H.264 (AVC)** 或 **优先 HEVC**。
- **直播间深度减负**：按需屏蔽 SVGA/WebGL 礼物特效、PK 动画、进场飘屏与毛玻璃合成层；聊天区 DOM 自动回收（默认保留最近 80 条），彻底杜绝长挂机内存暴涨；支持**直播纯音频挂机模式**。
- **主站减负与监控**：DNR 网络层零开销阻断埋点/统计上报；后台标签页动画节流；可选开启实时性能监视器 HUD（DOM 数、JS 内存、解码格式、掉帧）。

### 3. 直播点进去自动最高画质
- 联合首屏 SSR (`window.__NEPTUNE_IS_MY_WAIFU__`)、`getRoomPlayInfo` 接口与 `window.livePlayer.switchQuality` 自动锁定真原画 / 4K / 原画或数值最高档位。
- 支持排除杜比档位、优选 FLV/HLS 协议与**防自动降画质守护**（用户手动降画质时立即尊重选择）。

### 4. 主页与个人动态页面逻辑重构优化
- **主页重构 (`www.bilibili.com`)**：
  - 高密度 4 / 5 / 6 列纯净网格与极简专注模式，自动消除广告卡片留白。
  - **推荐视频自动去重**：接口层 + 本地 LRU 记忆库（支持仅本次会话 / 24 小时 / 7 天 / 30 天）自动过滤重复推荐，内置异步补拉与新视频缓冲池；点击「换一换」时自动联动刷新**全部已加载行**而不仅限于前两排。
  - API 级自定义过滤器（最短时长、最低播放量、标题关键词/正则、本地无限容量 UP 黑名单 + 卡片悬停一键拉黑）、**首页推荐历史回溯**（防手滑刷新丢失）。
- **个人动态重构 (`t.bilibili.com`)**：
  - 隐藏右侧热搜与广告，完整保留吸顶的左侧「正在直播」栏。
  - 一键切换 **3 列视频投稿网格视图**、屏蔽转发抽奖 / 带货商品 / 开播通知 / 纯转发。
  - **本地已读追踪**：保持原亮度可读性，已读卡片右上角标记「已读」徽章，支持「仅看未读」与「一键全部已读」。

### 5. 三层立体广告屏蔽 + 手动可视化框选
- **L1 网络层 (MV3 DNR)**：请求发出前阻断 `cm.bilibili.com`、`ad.bilibili.com` 等广告接口。
- **L2 接口数据层**：无闪烁清理首页/搜索/播放页推荐广告卡、搜索框推广词、热搜推广、评论区带货置顶与播放器推广弹窗。
- **L3 表现层 + 手动框选器**：内置精准 CSS 兜底，遇到 B 站新推出广告时，可通过工具栏 Popup、右下角 `B+` 托盘或快捷键 **`Alt + Shift + B`** 启动可视化框选器，支持扩缩父子层级、智能生成整卡 `:has(...)` 无留白规则、实时预览隐藏与规则管理。
- **可选 SponsorBlock**：按需开启 BilibiliSponsorBlock (`bsbsb.top`) 自动跳过视频内恰饭片段（默认关闭）。

---

## 本地构建与安装

### 环境要求
- Node.js >= 20
- Chrome 或 Microsoft Edge 浏览器

### 构建步骤

```bash
# 1. 安装依赖
npm install

# 2. 运行类型检查与单元测试
npm run typecheck
npm test

# 3. 构建 Chrome / Edge MV3 扩展包
npm run build
```

### 在浏览器中加载
1. 打开 Chrome 地址栏输入 `chrome://extensions`（Edge 输入 `edge://extensions`）。
2. 开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择构建生成的 `.output/chrome-mv3` 目录即可。

---

## 项目结构

```text
├── public/
│   ├── icon/                     # 扩展图标
│   └── rules/                    # MV3 declarativeNetRequest 静态规则集
├── src/
│   ├── core/                     # 配置系统、双向通信桥、统一网络/SSR 拦截管线
│   ├── entrypoints/
│   │   ├── background.ts         # Service Worker（DNR 同步、CDN 测速、SponsorBlock 缓存）
│   │   ├── main.content.ts       # MAIN World (document_start)
│   │   ├── isolated.content.tsx  # ISOLATED World + Shadow DOM 挂载
│   │   └── popup/                # 工具栏快捷控制弹窗
│   ├── modules/
│   │   ├── anti-pcdn/            # 防 WebRTC 上传与 PCDN 节点清洗
│   │   ├── performance/          # 解码策略、动效减负与直播 DOM 回收
│   │   ├── live-quality/         # 直播自动最高画质与防回落守护
│   │   ├── feed-refactor/        # 主页网格/去重/全量刷新与动态页重构
│   │   └── adblock/              # 三层广告屏蔽、手动选择器引擎与 SponsorBlock
│   └── ui/                       # Shadow DOM 控制台抽屉与可视化广告框选器
└── tests/                        # Vitest 单元测试
```

## 隐私与开源协议

- 所有配置、黑名单、去重记录、自定义屏蔽规则与动态已读记录均**仅存储在浏览器本地**，绝不上传第三方服务器（仅在用户主动开启 SponsorBlock 时按规范查询公开视频 BV 号对应片段）。
- 本项目基于 [MIT License](./LICENSE) 开源。
