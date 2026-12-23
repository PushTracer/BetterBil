import type { BetterBilConfig } from './config';

export const BRIDGE_EVENT_TO_MAIN = '__BETTERBIL_TO_MAIN__';
export const BRIDGE_EVENT_TO_ISOLATED = '__BETTERBIL_TO_ISOLATED__';

export interface HomeHistoryItem {
  bvid: string;
  title: string;
  pic: string;
  ownerName: string;
  ownerMid: string;
  duration: number;
  views: number;
  uri: string;
  capturedAt: number;
}

export interface BetterBilStats {
  pcdnReplaced: number;
  webrtcBlocked: number;
  currentCdnHost: string;
  currentCdnType: 'upos' | 'pcdn' | 'mcdn' | 'unknown';
  adsFiltered: number;
  feedFiltered: number;
  homeDeduped: number;
  liveQualityCurrent: string;
  liveQualityTarget: string;
  codecActive: string;
  sponsorSegmentsSkipped: number;
}

export const INITIAL_STATS: BetterBilStats = {
  pcdnReplaced: 0,
  webrtcBlocked: 0,
  currentCdnHost: '',
  currentCdnType: 'unknown',
  adsFiltered: 0,
  feedFiltered: 0,
  homeDeduped: 0,
  liveQualityCurrent: '',
  liveQualityTarget: '',
  codecActive: '',
  sponsorSegmentsSkipped: 0,
};

export type ToMainMessage =
  | { type: 'CONFIG_SYNC'; config: BetterBilConfig }
  | { type: 'LIVE_FORCE_MAX_QUALITY' }
  | { type: 'LIVE_AUDIO_MODE'; enabled: boolean }
  | { type: 'PLAYER_SEEK'; time: number }
  | { type: 'HOME_SEEN_ADD'; keys: string[] }
  | { type: 'CLEAR_HOME_DEDUPE' };

export type ToIsolatedMessage =
  | { type: 'REQUEST_CONFIG' }
  | { type: 'STATS_DELTA'; delta: Partial<BetterBilStats> }
  | { type: 'STATS_SET'; patch: Partial<BetterBilStats> }
  | { type: 'HOME_HISTORY_BATCH'; items: HomeHistoryItem[] }
  | { type: 'HOME_API_KEPT_KEYS'; keys: string[] }
  | { type: 'DYNAMIC_DATA_SEEN'; ids: string[] };

export function sendToMain(message: ToMainMessage): void {
  window.dispatchEvent(new CustomEvent(BRIDGE_EVENT_TO_MAIN, { detail: message }));
}

export function onFromMain(handler: (message: ToIsolatedMessage) => void): () => void {
  const listener = (event: Event) => {
    const custom = event as CustomEvent<ToIsolatedMessage>;
    if (custom.detail && typeof custom.detail.type === 'string') {
      handler(custom.detail);
    }
  };
  window.addEventListener(BRIDGE_EVENT_TO_ISOLATED, listener);
  return () => window.removeEventListener(BRIDGE_EVENT_TO_ISOLATED, listener);
}

export function sendToIsolated(message: ToIsolatedMessage): void {
  window.dispatchEvent(new CustomEvent(BRIDGE_EVENT_TO_ISOLATED, { detail: message }));
}

export function onFromIsolated(handler: (message: ToMainMessage) => void): () => void {
  const listener = (event: Event) => {
    const custom = event as CustomEvent<ToMainMessage>;
    if (custom.detail && typeof custom.detail.type === 'string') {
      handler(custom.detail);
    }
  };
  window.addEventListener(BRIDGE_EVENT_TO_MAIN, listener);
  return () => window.removeEventListener(BRIDGE_EVENT_TO_MAIN, listener);
}
