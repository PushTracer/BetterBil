import { onFromIsolated, sendToIsolated } from '../../core/bridge';
import type { BetterBilConfig } from '../../core/config';
import { hookGlobalObject, registerJsonInterceptor } from '../../core/interceptor';
import type { MainWorldModule } from '../../core/registry';
import {
  extractRoomQualitySnapshot,
  formatLiveQn,
  rewriteLivePlayInfoRequestQn,
  selectBestLiveQuality,
} from './quality-utils';

interface BiliLivePlayer {
  getPlayerInfo?: () => {
    quality?: number;
    qualityCandidates?: Array<{ qn: number; desc?: string }>;
  };
  switchQuality?: (qn: string | number) => void;
}

const LIVE_PLAYINFO_REGEX = /\/xlive\/web-room\/v2\/index\/getRoomPlayInfo/;

export const liveQualityMainModule: MainWorldModule = {
  id: 'live-quality',

  init(getConfig, pageType) {
    if (pageType !== 'live') return;

    let knownAcceptQn: number[] = [];
    let knownDescMap: Record<number, string> = {};
    let knownTargetQn: number | null = null;
    let userManualOverride = false;
    let switchAttempts = 0;

    const getLivePlayer = (): BiliLivePlayer | null => {
      const win = window as unknown as Record<string, unknown>;
      if (win.livePlayer && typeof win.livePlayer === 'object') {
        return win.livePlayer as BiliLivePlayer;
      }
      // Fallback: check top/parent if embedded inside themed live room iframe
      try {
        const parentWin = window.parent as unknown as Record<string, unknown>;
        if (parentWin !== win && parentWin?.livePlayer && typeof parentWin.livePlayer === 'object') {
          return parentWin.livePlayer as BiliLivePlayer;
        }
      } catch {
        // cross-origin guard
      }
      return null;
    };

    const computeTarget = (acceptQn: number[]): number | null => {
      const cfg = getConfig();
      return selectBestLiveQuality(acceptQn, {
        strategy: cfg.liveQuality.strategy,
        excludeDolby: cfg.liveQuality.excludeDolby,
      });
    };

    const reportQuality = (currentQn: number | null, targetQn: number | null) => {
      sendToIsolated({
        type: 'STATS_SET',
        patch: {
          liveQualityCurrent: currentQn ? formatLiveQn(currentQn, knownDescMap) : '',
          liveQualityTarget: targetQn ? formatLiveQn(targetQn, knownDescMap) : '',
        },
      });
    };

    const applyBestQuality = (force = false) => {
      const cfg = getConfig();
      if (!cfg.enabled || !cfg.liveQuality.enabled) return;
      if (userManualOverride && !force) return;

      const player = getLivePlayer();
      if (!player) return;

      try {
        const info = player.getPlayerInfo?.();
        const candidateQns =
          info?.qualityCandidates?.map((c) => Number(c.qn)).filter((n) => n > 0) || knownAcceptQn;

        if (info?.qualityCandidates) {
          for (const c of info.qualityCandidates) {
            if (c.qn && c.desc) knownDescMap[Number(c.qn)] = c.desc;
          }
        }

        const targetQn = computeTarget(candidateQns);
        if (!targetQn) return;
        knownTargetQn = targetQn;

        const currentQn = info?.quality ? Number(info.quality) : null;
        reportQuality(currentQn, targetQn);

        if (currentQn !== targetQn && typeof player.switchQuality === 'function') {
          player.switchQuality(String(targetQn));
          // Re-check shortly after switching to confirm update
          window.setTimeout(() => {
            try {
              const updated = player.getPlayerInfo?.();
              reportQuality(updated?.quality ? Number(updated.quality) : targetQn, targetQn);
            } catch {
              // ignore
            }
          }, 1200);
        }
      } catch {
        // Fallback silently; never disrupt live playback
      }
    };

    const processSnapshot = (payload: unknown) => {
      const cfg = getConfig();
      if (!cfg.enabled || !cfg.liveQuality.enabled) return;

      const snap = extractRoomQualitySnapshot(payload, cfg.liveQuality.preferredProtocol);
      if (!snap) return;

      knownAcceptQn = snap.acceptQn;
      knownDescMap = { ...knownDescMap, ...snap.descMap };
      knownTargetQn = computeTarget(snap.acceptQn);
      reportQuality(snap.currentQn, knownTargetQn);

      if (knownTargetQn && snap.currentQn !== knownTargetQn) {
        window.setTimeout(() => applyBestQuality(false), 600);
      }
    };

    // 1. Inspect SSR room data early
    hookGlobalObject('__NEPTUNE_IS_MY_WAIFU__', (val) => {
      processSnapshot(val);
      return val;
    });

    // 2. Intercept getRoomPlayInfo requests & responses
    registerJsonInterceptor({
      id: 'live-quality-playinfo',
      match: (url) => LIVE_PLAYINFO_REGEX.test(url),
      transformRequestUrl: (url) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.liveQuality.enabled || userManualOverride) return url;
        if (knownTargetQn) {
          return rewriteLivePlayInfoRequestQn(url, knownTargetQn);
        }
        return url;
      },
      transformJson: (data) => {
        processSnapshot(data);
        return data;
      },
    });

    // 3. Detect explicit user quality click inside live player UI so we respect manual downgrade
    document.addEventListener(
      'click',
      (evt) => {
        const target = evt.target as HTMLElement | null;
        if (!target) return;
        const qualityItem = target.closest(
          '.quality-it, .quality-wrap .list-it, [data-e2e="quality-item"]',
        );
        if (qualityItem) {
          userManualOverride = true;
        }
      },
      true,
    );

    // 4. Startup polling with bounded attempts + periodic fallback guard
    const bootTimer = window.setInterval(() => {
      switchAttempts += 1;
      const player = getLivePlayer();
      if (player) {
        applyBestQuality(false);
        if (switchAttempts >= 8) {
          window.clearInterval(bootTimer);
        }
      } else if (switchAttempts >= 25) {
        window.clearInterval(bootTimer);
      }
    }, 800);

    // Guard against Bilibili auto-downgrading quality during stream reconnects
    window.setInterval(() => {
      const cfg = getConfig();
      if (!cfg.enabled || !cfg.liveQuality.enabled || !cfg.liveQuality.guardFallback) return;
      if (userManualOverride) return;
      applyBestQuality(false);
    }, 15000);

    // 5. Listen for manual "Force Max Quality" command from popup/drawer
    onFromIsolated((msg) => {
      if (msg.type === 'LIVE_FORCE_MAX_QUALITY') {
        userManualOverride = false;
        applyBestQuality(true);
      }
    });
  },
};
