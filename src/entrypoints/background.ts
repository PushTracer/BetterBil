import { defineBackground } from 'wxt/sandbox';
import {
  INITIAL_STATS,
  type BetterBilStats,
} from '../core/bridge';
import {
  loadConfig,
  mergeConfig,
  STORAGE_KEY,
  type BetterBilConfig,
  type SponsorBlockCategory,
} from '../core/config';
import { UPOS_CDN_PRESETS } from '../modules/anti-pcdn/pcdn-utils';

const tabStats = new Map<number, BetterBilStats>();
const sponsorCache = new Map<string, { expiresAt: number; segments: unknown[] }>();

async function syncDnrRulesets(config: BetterBilConfig): Promise<void> {
  if (!chrome.declarativeNetRequest?.updateEnabledRulesets) return;

  const enableRulesetIds: string[] = [];
  const disableRulesetIds: string[] = [];

  const desired: Record<string, boolean> = {
    adblock_rules: config.enabled && config.adblock.enabled && config.adblock.blockNetworkDnr,
    telemetry_rules: config.enabled && config.performance.enabled && config.performance.blockTelemetry,
    pcdn_rules: config.enabled && config.antiPcdn.enabled && config.antiPcdn.blockWebRTC,
  };

  for (const [id, on] of Object.entries(desired)) {
    if (on) enableRulesetIds.push(id);
    else disableRulesetIds.push(id);
  }

  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds,
      disableRulesetIds,
    });
  } catch (err) {
    console.warn('[BetterBil:DNR] Failed to sync rulesets:', err);
  }
}

async function fetchSponsorSegments(
  bvid: string,
  categories: SponsorBlockCategory[],
): Promise<unknown[]> {
  const key = `${bvid}:${categories.slice().sort().join(',')}`;
  const cached = sponsorCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.segments;
  }

  try {
    const params = new URLSearchParams({
      videoID: bvid,
      categories: JSON.stringify(categories),
    });
    const res = await fetch(`https://bsbsb.top/api/skipSegments?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      sponsorCache.set(key, { expiresAt: Date.now() + 5 * 60_000, segments: [] });
      return [];
    }
    const data = await res.json();
    const segments = Array.isArray(data) ? data : [];
    sponsorCache.set(key, { expiresAt: Date.now() + 10 * 60_000, segments });
    return segments;
  } catch {
    return [];
  }
}

async function pingCdnHosts(): Promise<Array<{ host: string; label: string; latencyMs: number | null }>> {
  return Promise.all(
    UPOS_CDN_PRESETS.map(async (preset) => {
      const start = performance.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        // Lightweight HEAD/no-cors probe just to measure TCP+TLS+TTFB responsiveness
        await fetch(`https://${preset.host}/`, {
          method: 'HEAD',
          mode: 'no-cors',
          cache: 'no-store',
          signal: controller.signal,
        });
        clearTimeout(timer);
        return {
          host: preset.host,
          label: preset.label,
          latencyMs: Math.round(performance.now() - start),
        };
      } catch {
        clearTimeout(timer);
        return {
          host: preset.host,
          label: preset.label,
          latencyMs: null,
        };
      }
    }),
  );
}

export default defineBackground(() => {
  void loadConfig().then(syncDnrRulesets);

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    const next = mergeConfig(changes[STORAGE_KEY].newValue);
    void syncDnrRulesets(next);
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    tabStats.delete(tabId);
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;

    if (message.type === 'REPORT_TAB_STATS' && sender.tab?.id !== undefined) {
      tabStats.set(sender.tab.id, message.stats as BetterBilStats);
      return false;
    }

    if (message.type === 'GET_TAB_STATS') {
      const targetTabId = typeof message.tabId === 'number' ? message.tabId : sender.tab?.id;
      const stats = targetTabId !== undefined ? tabStats.get(targetTabId) : undefined;
      sendResponse({ stats: stats ?? INITIAL_STATS });
      return false;
    }

    if (message.type === 'FETCH_SPONSOR_SEGMENTS') {
      void fetchSponsorSegments(String(message.bvid || ''), message.categories || []).then(
        (segments) => sendResponse({ segments }),
      );
      return true;
    }

    if (message.type === 'PING_CDN_HOSTS') {
      void pingCdnHosts().then((results) => sendResponse({ results }));
      return true;
    }

    return false;
  });
});
