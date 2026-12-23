import { defineContentScript } from 'wxt/sandbox';
import { render } from 'preact';
import {
  INITIAL_STATS,
  onFromMain,
  sendToMain,
  type BetterBilStats,
  type HomeHistoryItem,
} from '../core/bridge';
import {
  DEFAULT_CONFIG,
  HOME_HISTORY_KEY,
  loadConfig,
  mergeConfig,
  STORAGE_KEY,
  type BetterBilConfig,
} from '../core/config';
import { detectPageType, watchSpaNavigation, type BiliPageType } from '../core/page';
import { runSafely, type IsolatedModule } from '../core/registry';
import {
  adblockIsolatedModule,
  setSponsorSkipObserver,
} from '../modules/adblock/isolated';
import {
  clearHomeDedupeState,
  feedRefactorIsolatedModule,
  registerApiKeptHomeKeys,
  setFeedRefactorConfigNotifier,
  setHomeDedupeDeltaObserver,
} from '../modules/feed-refactor/isolated';
import { performanceIsolatedModule } from '../modules/performance/isolated';
import { OverlayApp } from '../ui/OverlayApp';
import { OVERLAY_SHADOW_CSS } from '../ui/styles';

const MAX_HISTORY_ITEMS = 120;

async function appendHomeHistory(batch: HomeHistoryItem[]): Promise<void> {
  if (batch.length === 0) return;
  try {
    const res = await chrome.storage.local.get(HOME_HISTORY_KEY);
    const existing = Array.isArray(res[HOME_HISTORY_KEY])
      ? (res[HOME_HISTORY_KEY] as HomeHistoryItem[])
      : [];
    const seen = new Set<string>();
    const merged: HomeHistoryItem[] = [];
    for (const item of [...batch, ...existing]) {
      if (!item?.bvid || seen.has(item.bvid)) continue;
      seen.add(item.bvid);
      merged.push(item);
      if (merged.length >= MAX_HISTORY_ITEMS) break;
    }
    await chrome.storage.local.set({ [HOME_HISTORY_KEY]: merged });
  } catch {
    // ignore storage failures
  }
}

export default defineContentScript({
  matches: ['*://*.bilibili.com/*'],
  runAt: 'document_start',

  async main() {
    let config: BetterBilConfig = structuredClone(DEFAULT_CONFIG);
    let pageType: BiliPageType = detectPageType();
    let stats: BetterBilStats = { ...INITIAL_STATS };
    let drawerOpen = false;
    let pickerOpen = false;
    let rerenderOverlay: (() => void) | null = null;

    const modules: IsolatedModule[] = [
      performanceIsolatedModule,
      adblockIsolatedModule,
      feedRefactorIsolatedModule,
    ];

    let statsTimer: number | null = null;
    const reportStatsToBackground = () => {
      if (statsTimer !== null) return;
      statsTimer = window.setTimeout(() => {
        statsTimer = null;
        try {
          void chrome.runtime.sendMessage({ type: 'REPORT_TAB_STATS', stats });
        } catch {
          // ignore if service worker sleeps
        }
        rerenderOverlay?.();
      }, 250);
    };

    const broadcastConfig = (next: BetterBilConfig) => {
      config = next;
      sendToMain({ type: 'CONFIG_SYNC', config });
      for (const mod of modules) {
        runSafely(`iso:cfg:${mod.id}`, () => mod.onConfigChange?.(config, pageType));
      }
      rerenderOverlay?.();
    };

    setFeedRefactorConfigNotifier((next) => broadcastConfig(next));
    setHomeDedupeDeltaObserver((delta) => {
      stats = { ...stats, homeDeduped: stats.homeDeduped + delta };
      reportStatsToBackground();
    });
    setSponsorSkipObserver(() => {
      stats = { ...stats, sponsorSegmentsSkipped: stats.sponsorSegmentsSkipped + 1 };
      reportStatsToBackground();
    });

    onFromMain((msg) => {
      if (msg.type === 'REQUEST_CONFIG') {
        sendToMain({ type: 'CONFIG_SYNC', config });
      } else if (msg.type === 'STATS_DELTA') {
        const next = { ...stats };
        for (const [k, v] of Object.entries(msg.delta)) {
          if (typeof v === 'number') {
            const key = k as keyof BetterBilStats;
            (next[key] as unknown as number) = ((next[key] as unknown as number) || 0) + v;
          }
        }
        stats = next;
        reportStatsToBackground();
      } else if (msg.type === 'STATS_SET') {
        stats = { ...stats, ...msg.patch };
        reportStatsToBackground();
      } else if (msg.type === 'HOME_HISTORY_BATCH') {
        void appendHomeHistory(msg.items);
      } else if (msg.type === 'HOME_API_KEPT_KEYS') {
        registerApiKeptHomeKeys(msg.keys);
      }
    });

    config = await loadConfig();
    sendToMain({ type: 'CONFIG_SYNC', config });

    for (const mod of modules) {
      runSafely(`iso:init:${mod.id}`, () => mod.init(config, pageType));
    }

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
      const next = mergeConfig(changes[STORAGE_KEY].newValue);
      broadcastConfig(next);
    });

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return false;
      if (message.type === 'OPEN_SETTINGS_DRAWER') {
        pickerOpen = false;
        drawerOpen = true;
        rerenderOverlay?.();
        sendResponse({ ok: true });
        return false;
      }
      if (message.type === 'START_ELEMENT_PICKER') {
        drawerOpen = false;
        pickerOpen = true;
        rerenderOverlay?.();
        sendResponse({ ok: true });
        return false;
      }
      if (message.type === 'LIVE_FORCE_MAX_QUALITY') {
        sendToMain({ type: 'LIVE_FORCE_MAX_QUALITY' });
        sendResponse({ ok: true });
        return false;
      }
      if (message.type === 'GET_LIVE_STATS') {
        sendResponse({ stats, pageType });
        return false;
      }
      return false;
    });

    // Global shortcut Alt+Shift+B to quickly toggle manual ad element picker
    window.addEventListener('keydown', (evt) => {
      if (evt.altKey && evt.shiftKey && evt.key.toLowerCase() === 'b') {
        evt.preventDefault();
        drawerOpen = false;
        pickerOpen = !pickerOpen;
        rerenderOverlay?.();
      }
    });

    watchSpaNavigation((nextPageType) => {
      pageType = nextPageType;
      for (const mod of modules) {
        runSafely(`iso:nav:${mod.id}`, () => mod.onNavigate?.(config, pageType));
      }
      rerenderOverlay?.();
    });

    const mountOverlay = () => {
      if (!document.body || document.getElementById('betterbil-ui-host')) return;
      const host = document.createElement('div');
      host.id = 'betterbil-ui-host';
      host.style.all = 'initial';
      const shadow = host.attachShadow({ mode: 'open' });

      const styleEl = document.createElement('style');
      styleEl.textContent = OVERLAY_SHADOW_CSS;
      shadow.appendChild(styleEl);

      const mountPoint = document.createElement('div');
      shadow.appendChild(mountPoint);
      document.body.appendChild(host);

      const doRender = () => {
        render(
          <OverlayApp
            config={config}
            stats={stats}
            pageType={pageType}
            drawerOpen={drawerOpen}
            pickerOpen={pickerOpen}
            onSetDrawerOpen={(open) => {
              drawerOpen = open;
              if (open) pickerOpen = false;
              doRender();
            }}
            onSetPickerOpen={(open) => {
              pickerOpen = open;
              if (open) drawerOpen = false;
              doRender();
            }}
            onConfigUpdate={(next) => broadcastConfig(next)}
            onForceLiveMaxQuality={() => sendToMain({ type: 'LIVE_FORCE_MAX_QUALITY' })}
            onClearHomeDedupe={() => {
              clearHomeDedupeState();
              stats = { ...stats, homeDeduped: 0 };
              reportStatsToBackground();
            }}
          />,
          mountPoint,
        );
      };

      rerenderOverlay = doRender;
      doRender();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountOverlay, { once: true });
    } else {
      mountOverlay();
    }
  },
});
