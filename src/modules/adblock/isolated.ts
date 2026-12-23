import type { BetterBilConfig, SponsorBlockCategory } from '../../core/config';
import { extractBvidFromUrl, type BiliPageType } from '../../core/page';
import {
  injectStyleSheet,
  removeStyleSheet,
  type IsolatedModule,
} from '../../core/registry';
import { buildCustomRulesCss } from './selector-utils';

const ADBLOCK_STYLE_ID = 'betterbil-adblock-styles';
const CUSTOM_ADBLOCK_STYLE_ID = 'betterbil-custom-adblock-styles';

interface SponsorSegment {
  UUID: string;
  segment: [number, number];
  category: SponsorBlockCategory;
}

function buildAdblockCss(config: BetterBilConfig): string {
  if (!config.enabled || !config.adblock.enabled) return '';

  const chunks: string[] = [];

  if (config.adblock.cleanFeedAds) {
    chunks.push(`
      /* Home, sidebar & universal ad containers */
      .ad-report,
      .ad-floor-exp,
      .eva-banner,
      #slide_ad,
      .slide-ad-exp,
      .video-card-ad-small,
      .vcd,
      .pop-live-small-mode,
      .activity-m-v1,
      .right-bottom-banner,
      .bili-video-card:has(.bili-video-card__info--ad, [href*="cm.bilibili.com"]),
      .feed-card:has(.bili-video-card__info--ad, .ad-report, .vcd, [href*="cm.bilibili.com"]),
      .floor-single-card:has(.floor-card-ad),
      .bili-live-card:has(.bili-live-card__info--ad),
      .download-client-trigger,
      .vip-login-tip,
      .login-tip,
      .palette-button-wrap .ad-btn,
      #live_recommand_report .ad-card {
        display: none !important;
      }
    `);
  }

  if (config.adblock.cleanSearchAds) {
    chunks.push(`
      .trending-item:has(.trending-mark[src*="ad"]),
      .bili-video-card:has([href*="cm.bilibili.com"]),
      .search-ad-card {
        display: none !important;
      }
    `);
  }

  if (config.adblock.cleanCommentAds) {
    chunks.push(`
      .reply-notice,
      .activity-banner,
      .bili-comment-ad,
      .jump-link.goods-card {
        display: none !important;
      }
    `);
  }

  if (config.adblock.cleanPlayerPromo) {
    chunks.push(`
      .bpx-player-cmd-dm-wrap,
      .bpx-player-link-wrap,
      .bpx-player-score-wrap,
      .bpx-player-ending-related-item-ad,
      .bpx-player-toast-item:has(.bpx-player-toast-ad) {
        display: none !important;
      }
    `);
  }

  return chunks.join('\n');
}

const SPONSOR_CATEGORY_LABELS: Record<string, string> = {
  sponsor: '恰饭广告',
  selfpromo: '自我推广',
  intro: '片头',
  outro: '片尾',
  interaction: '一键三连提醒',
};

let activeSegments: SponsorSegment[] = [];
let skippedIds = new Set<string>();
let sponsorTimer: number | null = null;
let lastFetchedBvid: string | null = null;
let onSegmentSkippedCallback: (() => void) | null = null;

export function setSponsorSkipObserver(cb: () => void): void {
  onSegmentSkippedCallback = cb;
}

async function fetchSponsorSegments(
  bvid: string,
  categories: SponsorBlockCategory[],
): Promise<SponsorSegment[]> {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const response = await chrome.runtime.sendMessage({
        type: 'FETCH_SPONSOR_SEGMENTS',
        bvid,
        categories,
      });
      if (Array.isArray(response?.segments)) {
        return response.segments as SponsorSegment[];
      }
    }
  } catch {
    // Graceful silent fallback when offline or API unavailable
  }
  return [];
}

function showSkipToast(text: string): void {
  const existing = document.getElementById('betterbil-sponsor-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'betterbil-sponsor-toast';
  toast.textContent = text;
  Object.assign(toast.style, {
    position: 'fixed',
    right: '24px',
    bottom: '84px',
    zIndex: '2147483640',
    background: 'rgba(18, 22, 32, 0.92)',
    color: '#fff',
    border: '1px solid rgba(0, 174, 236, 0.5)',
    borderRadius: '10px',
    padding: '8px 14px',
    fontSize: '13px',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
    pointerEvents: 'none',
  });
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 3000);
}

function startSponsorWatcher(config: BetterBilConfig, pageType: BiliPageType): void {
  if (sponsorTimer !== null) {
    window.clearInterval(sponsorTimer);
    sponsorTimer = null;
  }

  if (
    !config.enabled ||
    !config.adblock.enabled ||
    !config.adblock.sponsorBlockEnabled ||
    pageType !== 'video'
  ) {
    activeSegments = [];
    lastFetchedBvid = null;
    return;
  }

  const bvid = extractBvidFromUrl();
  if (!bvid) return;

  if (bvid !== lastFetchedBvid) {
    lastFetchedBvid = bvid;
    skippedIds = new Set();
    activeSegments = [];
    void fetchSponsorSegments(bvid, config.adblock.sponsorBlockCategories).then((segs) => {
      if (lastFetchedBvid === bvid) {
        activeSegments = segs;
      }
    });
  }

  sponsorTimer = window.setInterval(() => {
    if (activeSegments.length === 0) return;
    const video = document.querySelector<HTMLVideoElement>('.bpx-player-video-wrap video, video');
    if (!video || video.paused) return;

    const t = video.currentTime;
    for (const seg of activeSegments) {
      const [start, end] = seg.segment;
      if (t >= start && t < end - 0.5 && !skippedIds.has(seg.UUID)) {
        skippedIds.add(seg.UUID);
        if (config.adblock.sponsorBlockAutoSkip) {
          video.currentTime = end;
          const label = SPONSOR_CATEGORY_LABELS[seg.category] || seg.category;
          showSkipToast(`BetterBil 已自动跳过：${label}`);
          onSegmentSkippedCallback?.();
        }
      }
    }
  }, 400);
}

export const adblockIsolatedModule: IsolatedModule = {
  id: 'adblock',

  init(config, pageType) {
    this.onConfigChange?.(config, pageType);
  },

  onConfigChange(config, pageType) {
    const css = buildAdblockCss(config);
    if (css) {
      injectStyleSheet(ADBLOCK_STYLE_ID, css);
    } else {
      removeStyleSheet(ADBLOCK_STYLE_ID);
    }

    const customCss =
      config.enabled && config.adblock.enabled
        ? buildCustomRulesCss(config.adblock.customRules, pageType)
        : '';
    if (customCss) {
      injectStyleSheet(CUSTOM_ADBLOCK_STYLE_ID, customCss);
    } else {
      removeStyleSheet(CUSTOM_ADBLOCK_STYLE_ID);
    }

    startSponsorWatcher(config, pageType);
  },

  onNavigate(config, pageType) {
    this.onConfigChange?.(config, pageType);
  },

  destroy() {
    removeStyleSheet(ADBLOCK_STYLE_ID);
    removeStyleSheet(CUSTOM_ADBLOCK_STYLE_ID);
    if (sponsorTimer !== null) {
      window.clearInterval(sponsorTimer);
      sponsorTimer = null;
    }
  },
};
