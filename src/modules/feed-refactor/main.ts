import { onFromIsolated, sendToIsolated } from '../../core/bridge';
import type { BetterBilConfig } from '../../core/config';
import { getNativeFetch, registerJsonInterceptor } from '../../core/interceptor';
import type { MainWorldModule } from '../../core/registry';
import { sanitizeHomeFeedAds } from '../adblock/adblock-utils';
import {
  clearSeenHomeStorage,
  collectUnseenIntoPool,
  deduplicateHomeFeedPayload,
  extractHomeItemKey,
  loadSeenHomeMap,
  saveSeenHomeMap,
} from './dedupe-utils';
import { filterDynamicFeedPayload, filterHomeFeedPayload } from './feed-utils';
import {
  applyFreshItemsToStalePlans,
  findHomeVueVideoArrays,
  findStaleVideoSlots,
} from './vue-refresh-utils';

const HOME_RCMD_REGEX = /\/x\/web-interface\/(wbi\/)?index\/top\/(feed\/rcmd|rcmd)/;
const DYNAMIC_FEED_REGEX = /\/x\/polymer\/web-dynamic\/v1\/feed\/all/;

function isTopRefreshRequest(url: string): boolean {
  try {
    const parsed = new URL(url.startsWith('//') ? `https:${url}` : url);
    // Bilibili "换一换" uses fresh_type=3 (whereas infinite scroll uses fresh_type=4)
    const freshType = parsed.searchParams.get('fresh_type');
    return freshType === '3';
  } catch {
    return /fresh_type=3\b/.test(url);
  }
}

export const feedRefactorMainModule: MainWorldModule = {
  id: 'feed-refactor',

  init(getConfig, pageType) {
    let seenLoaded = pageType === 'home';
    let seenMap = seenLoaded
      ? loadSeenHomeMap(getConfig().feedRefactor.homeDedupeTtlHours)
      : new Map<string, number>();
    const sessionSeen = new Set<string>();
    const freshPool: unknown[] = [];

    let prefetchInFlight = false;
    let lastPrefetchAt = 0;
    let fullRefreshInFlight = false;
    let userClickedRollRecently = false;
    let rollClickTimer: number | null = null;

    if (pageType === 'home') {
      // Detect clicks on Bilibili's "换一换" or floating refresh buttons
      document.addEventListener(
        'click',
        (evt) => {
          const target = evt.target as HTMLElement | null;
          if (!target) return;
          if (target.closest('.feed-roll-btn, .roll-btn, .flexible-roll-btn')) {
            userClickedRollRecently = true;
            if (rollClickTimer !== null) window.clearTimeout(rollClickTimer);
            rollClickTimer = window.setTimeout(() => {
              userClickedRollRecently = false;
            }, 3000);
          }
        },
        true,
      );
    }

    const cleanRawBatch = (payload: unknown, cfg: BetterBilConfig): void => {
      if (cfg.adblock.enabled && cfg.adblock.cleanFeedAds) {
        sanitizeHomeFeedAds(payload);
      }
      filterHomeFeedPayload(payload, cfg.feedRefactor);
    };

    const scheduleBackgroundPrefetch = (url: string, cfg: BetterBilConfig): void => {
      if (prefetchInFlight || freshPool.length >= 20) return;
      const now = Date.now();
      if (now - lastPrefetchAt < 1200) return;

      prefetchInFlight = true;
      lastPrefetchAt = now;
      const nativeFetch = getNativeFetch();

      void nativeFetch(url, { credentials: 'include' })
        .then((res) => (res.ok ? res.json() : null))
        .then((extra) => {
          if (!extra) return;
          cleanRawBatch(extra, cfg);
          collectUnseenIntoPool(extra, seenMap, sessionSeen, freshPool, {
            ttlHours: cfg.feedRefactor.homeDedupeTtlHours,
          });
        })
        .catch(() => {
          // ignore background prefetch errors
        })
        .finally(() => {
          prefetchInFlight = false;
        });
    };

    /**
     * When the user clicks "换一换", Bilibili natively only refreshes the top 10 cards (first 2 rows).
     * This refreshes ALL remaining loaded rows below (rows 3+) in Vue's reactive state with fresh,
     * deduplicated videos so every loaded video on the homepage updates together!
     */
    const refreshRemainingLoadedRows = async (
      url: string,
      freshTopKeys: string[],
      cfg: BetterBilConfig,
    ): Promise<void> => {
      if (fullRefreshInFlight) return;
      fullRefreshInFlight = true;

      try {
        // Wait briefly so Bilibili finishes committing its top-row update to Vue first
        await new Promise((r) => window.setTimeout(r, 140));

        const arrays = findHomeVueVideoArrays(document);
        if (arrays.length === 0) return;

        const freshKeySet = new Set(freshTopKeys);
        const plans = findStaleVideoSlots(arrays, freshKeySet);
        const totalStale = plans.reduce((sum, p) => sum + p.staleIndices.length, 0);
        if (totalStale === 0) return;

        const targetReplace = Math.min(totalStale, 30);
        const ttl = cfg.feedRefactor.homeDedupeTtlHours;
        const now = Date.now();
        const nativeFetch = getNativeFetch();

        // Top up freshPool with up to 4 silent fetches so all loaded rows get 100% unseen videos
        for (let attempt = 0; attempt < 4 && freshPool.length < targetReplace; attempt++) {
          try {
            const res = await nativeFetch(url, { credentials: 'include' });
            if (!res.ok) break;
            const extra = await res.json();
            cleanRawBatch(extra, cfg);
            const added = collectUnseenIntoPool(extra, seenMap, sessionSeen, freshPool, {
              ttlHours: ttl,
              now,
              maxPoolSize: 60,
            });
            if (added === 0) break;
          } catch {
            break;
          }
        }

        // Pull unique fresh replacements from freshPool
        const replacements: unknown[] = [];
        const replacementKeys: string[] = [];
        const cutoff = ttl > 0 ? now - ttl * 3600_000 : Infinity;

        while (freshPool.length > 0 && replacements.length < targetReplace) {
          const item = freshPool.shift()!;
          const key = extractHomeItemKey(item);
          if (!key || freshKeySet.has(key) || sessionSeen.has(key)) continue;
          const persistedTs = ttl > 0 ? seenMap.get(key) : undefined;
          if (persistedTs !== undefined && persistedTs >= cutoff) continue;

          freshKeySet.add(key);
          replacements.push(item);
          replacementKeys.push(key);
          sessionSeen.add(key);
          if (ttl > 0) seenMap.set(key, now);
        }

        if (replacements.length > 0) {
          const replaced = applyFreshItemsToStalePlans(plans, replacements, 30);
          if (replaced > 0) {
            if (ttl > 0) saveSeenHomeMap(seenMap, ttl, now);
            sendToIsolated({ type: 'HOME_API_KEPT_KEYS', keys: replacementKeys.slice(0, replaced) });
          }
        }
      } finally {
        fullRefreshInFlight = false;
      }
    };

    const maybeTriggerFullFeedRefresh = (
      url: string,
      keptKeys: string[],
      cfg: BetterBilConfig,
    ): void => {
      if (pageType !== 'home') return;
      if (isTopRefreshRequest(url) || userClickedRollRecently) {
        userClickedRollRecently = false;
        void refreshRemainingLoadedRows(url, keptKeys, cfg);
      }
    };

    const processHomeRcmdSync = (data: unknown, url: string, cfg: BetterBilConfig): unknown => {
      const rawItems = ((data as Record<string, unknown>)?.data as Record<string, unknown> | undefined)?.item;
      const rawCount = Array.isArray(rawItems) ? rawItems.length : 0;

      const { removedCount, capturedHistory } = filterHomeFeedPayload(data, cfg.feedRefactor);
      if (removedCount > 0) {
        sendToIsolated({ type: 'STATS_DELTA', delta: { feedFiltered: removedCount } });
      }

      if (cfg.feedRefactor.homeDedupeEnabled) {
        const ttl = cfg.feedRefactor.homeDedupeTtlHours;
        const now = Date.now();
        if (!seenLoaded) {
          seenMap = loadSeenHomeMap(ttl, now);
          seenLoaded = true;
        }
        const targetCount = Math.max(rawCount, 10);
        const { dedupedCount, keptKeys, shortfall } = deduplicateHomeFeedPayload(
          data,
          seenMap,
          sessionSeen,
          {
            ttlHours: ttl,
            now,
            targetCount,
            // Emergency floor only: keep at least 4 items so Bilibili never thinks feed ended
            fallbackKeepCount: Math.min(rawCount || 4, 4),
            freshPool,
          },
        );
        if (ttl > 0 && keptKeys.length > 0) {
          saveSeenHomeMap(seenMap, ttl, now);
        }
        if (dedupedCount > 0) {
          sendToIsolated({ type: 'STATS_DELTA', delta: { homeDeduped: dedupedCount } });
        }
        if (keptKeys.length > 0) {
          sendToIsolated({ type: 'HOME_API_KEPT_KEYS', keys: keptKeys });
        }
        if (capturedHistory.length > 0) {
          const keptSet = new Set(keptKeys);
          const freshHistory = capturedHistory.filter((item) => keptSet.has(item.bvid));
          if (freshHistory.length > 0) {
            sendToIsolated({ type: 'HOME_HISTORY_BATCH', items: freshHistory });
          }
        }
        if (shortfall > 0 || freshPool.length < 15) {
          scheduleBackgroundPrefetch(url, cfg);
        }
        maybeTriggerFullFeedRefresh(url, keptKeys, cfg);
      } else {
        const keptKeys = Array.isArray(rawItems)
          ? rawItems.map((it) => extractHomeItemKey(it)).filter((k): k is string => Boolean(k))
          : [];
        if (capturedHistory.length > 0) {
          sendToIsolated({ type: 'HOME_HISTORY_BATCH', items: capturedHistory });
        }
        maybeTriggerFullFeedRefresh(url, keptKeys, cfg);
      }

      return data;
    };

    onFromIsolated((msg) => {
      if (msg.type === 'CONFIG_SYNC') {
        if (pageType === 'home') {
          const ttl = msg.config.feedRefactor.homeDedupeTtlHours;
          const reloaded = loadSeenHomeMap(ttl);
          for (const [k, v] of seenMap) {
            if (!reloaded.has(k)) reloaded.set(k, v);
          }
          seenMap = reloaded;
          seenLoaded = true;
        }
      } else if (msg.type === 'HOME_SEEN_ADD') {
        const now = Date.now();
        const ttl = getConfig().feedRefactor.homeDedupeTtlHours;
        for (const key of msg.keys) {
          if (!key) continue;
          sessionSeen.add(key);
          if (ttl > 0 && !seenMap.has(key)) {
            seenMap.set(key, now);
          }
        }
        if (ttl > 0) {
          saveSeenHomeMap(seenMap, ttl, now);
        }
      } else if (msg.type === 'CLEAR_HOME_DEDUPE') {
        seenMap.clear();
        sessionSeen.clear();
        freshPool.length = 0;
        clearSeenHomeStorage();
      }
    });

    registerJsonInterceptor({
      id: 'feed-refactor-home',
      match: (url) => HOME_RCMD_REGEX.test(url),
      transformJson: (data, url) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.feedRefactor.enabled) return data;
        return processHomeRcmdSync(data, url, cfg);
      },
      transformJsonAsync: async (data, url, { refetchJson }) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.feedRefactor.enabled) return data;

        const rawItems = ((data as Record<string, unknown>)?.data as Record<string, unknown> | undefined)?.item;
        const rawCount = Array.isArray(rawItems) ? rawItems.length : 0;

        const { removedCount, capturedHistory } = filterHomeFeedPayload(data, cfg.feedRefactor);
        if (removedCount > 0) {
          sendToIsolated({ type: 'STATS_DELTA', delta: { feedFiltered: removedCount } });
        }

        if (!cfg.feedRefactor.homeDedupeEnabled) {
          const keptKeys = Array.isArray(rawItems)
            ? rawItems.map((it) => extractHomeItemKey(it)).filter((k): k is string => Boolean(k))
            : [];
          if (capturedHistory.length > 0) {
            sendToIsolated({ type: 'HOME_HISTORY_BATCH', items: capturedHistory });
          }
          maybeTriggerFullFeedRefresh(url, keptKeys, cfg);
          return data;
        }

        const ttl = cfg.feedRefactor.homeDedupeTtlHours;
        const now = Date.now();
        if (!seenLoaded) {
          seenMap = loadSeenHomeMap(ttl, now);
          seenLoaded = true;
        }

        const targetCount = Math.max(rawCount, 10);

        // Silently backfill up to 2 extra batches so every page/refresh returns a full fresh grid
        const curItems = ((data as Record<string, unknown>)?.data as Record<string, unknown> | undefined)?.item;
        const currentBatchLen = Array.isArray(curItems) ? curItems.length : 0;
        if (currentBatchLen > 0) {
          for (let attempt = 0; attempt < 2; attempt++) {
            const previewFresh = collectUnseenIntoPool(
              { data: { item: curItems } },
              seenMap,
              sessionSeen,
              [],
              { ttlHours: ttl, now, maxPoolSize: 50 },
            );
            if (previewFresh + freshPool.length >= targetCount) break;

            const extra = await refetchJson();
            if (!extra) break;
            cleanRawBatch(extra, cfg);
            const added = collectUnseenIntoPool(extra, seenMap, sessionSeen, freshPool, {
              ttlHours: ttl,
              now,
            });
            if (added === 0) break;
          }
        }

        const { dedupedCount, keptKeys } = deduplicateHomeFeedPayload(data, seenMap, sessionSeen, {
          ttlHours: ttl,
          now,
          targetCount,
          fallbackKeepCount: Math.min(rawCount || 4, 4),
          freshPool,
        });

        if (ttl > 0 && keptKeys.length > 0) {
          saveSeenHomeMap(seenMap, ttl, now);
        }
        if (dedupedCount > 0) {
          sendToIsolated({ type: 'STATS_DELTA', delta: { homeDeduped: dedupedCount } });
        }
        if (keptKeys.length > 0) {
          sendToIsolated({ type: 'HOME_API_KEPT_KEYS', keys: keptKeys });
        }
        if (capturedHistory.length > 0) {
          const keptSet = new Set(keptKeys);
          const freshHistory = capturedHistory.filter((item) => keptSet.has(item.bvid));
          if (freshHistory.length > 0) {
            sendToIsolated({ type: 'HOME_HISTORY_BATCH', items: freshHistory });
          }
        }

        maybeTriggerFullFeedRefresh(url, keptKeys, cfg);
        return data;
      },
    });

    registerJsonInterceptor({
      id: 'feed-refactor-dynamic',
      match: (url) => DYNAMIC_FEED_REGEX.test(url),
      transformJson: (data) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.feedRefactor.enabled) return data;

        const { removedCount, keptIds } = filterDynamicFeedPayload(data, cfg.feedRefactor);
        if (removedCount > 0) {
          sendToIsolated({ type: 'STATS_DELTA', delta: { feedFiltered: removedCount } });
        }
        if (keptIds.length > 0) {
          sendToIsolated({ type: 'DYNAMIC_DATA_SEEN', ids: keptIds });
        }
        return data;
      },
    });
  },
};
