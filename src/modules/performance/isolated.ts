import type { BetterBilConfig } from '../../core/config';
import type { BiliPageType } from '../../core/page';
import {
  injectStyleSheet,
  removeStyleSheet,
  type IsolatedModule,
} from '../../core/registry';

const PERF_STYLE_ID = 'betterbil-perf-styles';

function buildPerfCss(config: BetterBilConfig, pageType: BiliPageType): string {
  if (!config.enabled || !config.performance.enabled) return '';

  const chunks: string[] = [];

  // 1. Optional hover video auto-preview blocker (off by default; zero-twitch implementation)
  if (config.performance.disableHoverPreview) {
    chunks.push(`
      .bili-video-card .v-inline-player,
      .video-card .v-inline-player,
      .feed-card .v-inline-player {
        display: none !important;
        pointer-events: none !important;
      }
      .bili-video-card .bili-video-card__image--wrap img {
        opacity: 1 !important;
        visibility: visible !important;
      }
    `);
  }

  // 2. Heavy GPU/animation downgrade across site & live room
  if (config.performance.disableHeavyEffects) {
    chunks.push(`
      /* Downgrade expensive backdrop-filter blur layers */
      .bili-header__bar,
      .mini-header,
      .bili-dyn-up-list,
      .bpx-player-control-wrap {
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }

      /* Hide animated avatar frames / decorative pendants */
      .bili-avatar-pendent-dom,
      .bili-dyn-avatar__pendent,
      .user-avatar-pendant,
      .pendant-box {
        display: none !important;
      }
    `);

    if (pageType === 'live') {
      chunks.push(`
        /* Live room heavy gift/SVGA/WebGL/PK animations */
        #web-player-module-area-mask-panel,
        .gift-effect-container,
        .special-gift-container,
        .entry-effect-container,
        .combo-panel,
        .pk-process-box,
        #pk-vm,
        .awesome-pk-box,
        .live-room-app .bg-img,
        .haruna-ctnr,
        .brush-prompt,
        .super-chat-marquee,
        .welcome-area-ctnr,
        .wealth-medal-ctnr canvas,
        #shop-popover-vm,
        .gift-bubbles {
          display: none !important;
        }
      `);
    }
  }

  // 3. Background tab throttling via root attribute
  if (config.performance.throttleBackgroundTab) {
    chunks.push(`
      html[data-betterbil-bg="1"] *,
      html[data-betterbil-bg="1"] *::before,
      html[data-betterbil-bg="1"] *::after {
        animation-play-state: paused !important;
        transition: none !important;
      }
      html[data-betterbil-bg="1"] .bpx-player-row-dm-wrap,
      html[data-betterbil-bg="1"] .danmaku-item-container {
        visibility: hidden !important;
      }
    `);
  }

  // 4. Live room pure audio hang-out mode
  if (pageType === 'live') {
    chunks.push(`
      html[data-betterbil-live-audio="1"] .live-player-mounter video {
        visibility: hidden !important;
      }
      html[data-betterbil-live-audio="1"] .danmaku-item-container,
      html[data-betterbil-live-audio="1"] .web-player-danmaku {
        display: none !important;
      }
      html[data-betterbil-live-audio="1"] .live-player-mounter::after {
        content: "BetterBil 纯音频挂机模式已开启（视频帧渲染已暂停，大幅降低 GPU/CPU 占用）";
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: radial-gradient(circle at center, #1f2430 0%, #12151c 100%);
        color: #9fb3c8;
        font-size: 14px;
        pointer-events: none;
        z-index: 5;
      }
    `);
  }

  return chunks.join('\n');
}

export function pruneChatContainer(container: Element, maxItems: number): number {
  const safeMax = Math.max(20, Math.min(500, maxItems));
  const excess = container.children.length - safeMax;
  if (excess <= 0) return 0;

  let removed = 0;
  for (let i = 0; i < excess; i++) {
    const first = container.firstElementChild;
    if (!first) break;
    first.remove();
    removed += 1;
  }
  return removed;
}

let chatObserver: MutationObserver | null = null;
let hoverListenerInstalled = false;
let visibilityListenerInstalled = false;
let currentConfig: BetterBilConfig | null = null;

function setupLiveChatPruner(config: BetterBilConfig, pageType: BiliPageType): void {
  if (chatObserver) {
    chatObserver.disconnect();
    chatObserver = null;
  }

  if (!config.enabled || !config.performance.enabled || !config.performance.pruneLiveChatDom || pageType !== 'live') {
    return;
  }

  const attach = () => {
    const chatItems = document.querySelector('#chat-items');
    if (!chatItems) return false;

    pruneChatContainer(chatItems, config.performance.maxLiveChatItems);
    chatObserver = new MutationObserver(() => {
      if (!currentConfig) return;
      pruneChatContainer(chatItems, currentConfig.performance.maxLiveChatItems);
    });
    chatObserver.observe(chatItems, { childList: true });
    return true;
  };

  if (!attach()) {
    const retry = window.setInterval(() => {
      if (attach()) window.clearInterval(retry);
    }, 1500);
    window.setTimeout(() => window.clearInterval(retry), 20000);
  }
}

export const performanceIsolatedModule: IsolatedModule = {
  id: 'performance',

  init(config, pageType) {
    currentConfig = config;
    this.onConfigChange?.(config, pageType);

    if (!hoverListenerInstalled) {
      hoverListenerInstalled = true;
      // When user explicitly enables disableHoverPreview, gently pause inline preview
      // without stripping src (stripping src causes Bilibili's player retry loop & twitching)
      document.addEventListener(
        'play',
        (evt) => {
          const cfg = currentConfig;
          if (!cfg?.enabled || !cfg.performance.enabled || !cfg.performance.disableHoverPreview) return;
          const el = evt.target as HTMLElement | null;
          if (
            el instanceof HTMLVideoElement &&
            el.closest('.v-inline-player')
          ) {
            el.pause();
          }
        },
        true,
      );
    }

    if (!visibilityListenerInstalled) {
      visibilityListenerInstalled = true;
      const syncVisibility = () => {
        const cfg = currentConfig;
        const active =
          Boolean(cfg?.enabled && cfg.performance.enabled && cfg.performance.throttleBackgroundTab) &&
          document.hidden;
        document.documentElement.toggleAttribute('data-betterbil-bg', active);
      };
      document.addEventListener('visibilitychange', syncVisibility);
      syncVisibility();
    }
  },

  onConfigChange(config, pageType) {
    currentConfig = config;
    const css = buildPerfCss(config, pageType);
    if (css) {
      injectStyleSheet(PERF_STYLE_ID, css);
    } else {
      removeStyleSheet(PERF_STYLE_ID);
    }

    if (pageType === 'live') {
      document.documentElement.toggleAttribute(
        'data-betterbil-live-audio',
        config.enabled && config.performance.enabled && config.performance.liveAudioOnlyMode,
      );
    }

    setupLiveChatPruner(config, pageType);
  },

  onNavigate(config, pageType) {
    this.onConfigChange?.(config, pageType);
  },

  destroy() {
    removeStyleSheet(PERF_STYLE_ID);
    chatObserver?.disconnect();
    chatObserver = null;
  },
};
