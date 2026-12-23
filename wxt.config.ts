import path from 'node:path';
import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  publicDir: path.resolve(__dirname, 'public'),
  outDir: '.output',
  manifest: {
    name: 'BetterBil — 哔哩哔哩全方位增强',
    short_name: 'BetterBil',
    description: '防 PCDN/WebRTC 偷跑、性能优化、直播自动最高画质、主页与动态页重构、三层立体广告屏蔽',
    version: '1.0.0',
    permissions: ['storage', 'declarativeNetRequest', 'tabs'],
    host_permissions: [
      '*://*.bilibili.com/*',
      '*://*.hdslb.com/*',
      '*://*.bilivideo.com/*',
      '*://*.bilivideo.cn/*',
      'https://bsbsb.top/*',
    ],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    action: {
      default_title: 'BetterBil 控制面板',
      default_icon: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
      },
    },
    declarative_net_request: {
      rule_resources: [
        {
          id: 'adblock_rules',
          enabled: true,
          path: 'rules/adblock_dnr.json',
        },
        {
          id: 'telemetry_rules',
          enabled: true,
          path: 'rules/telemetry_dnr.json',
        },
        {
          id: 'pcdn_rules',
          enabled: true,
          path: 'rules/pcdn_dnr.json',
        },
      ],
    },
  },
  vite: () => ({
    esbuild: {
      jsx: 'automatic',
      jsxImportSource: 'preact',
    },
  }),
});
