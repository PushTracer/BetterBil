export type PreferredCdnHost =
  | 'auto'
  | 'upos-sz-mirrorcos.bilivideo.com'
  | 'upos-sz-mirrorali.bilivideo.com'
  | 'upos-sz-mirrorhw.bilivideo.com'
  | 'upos-sz-estgoss.bilivideo.com'
  | 'custom';

export type CodecPreference = 'default' | 'no-av1' | 'avc-only' | 'hevc-prefer';
export type LiveQualityStrategy = 'true-original' | 'max-numeric';
export type LiveProtocolPreference = 'auto' | 'http_stream' | 'http_hls';
export type SponsorBlockCategory = 'sponsor' | 'selfpromo' | 'intro' | 'outro' | 'interaction';

export interface BlockedUpEntry {
  mid: string;
  name: string;
}

export type CustomRuleScope = 'all' | 'home' | 'video' | 'live' | 'dynamic' | 'search' | 'space';

export interface CustomBlockRule {
  id: string;
  selector: string;
  scope: CustomRuleScope;
  enabled: boolean;
  note?: string;
  createdAt: number;
}

export interface BetterBilConfig {
  enabled: boolean;
  antiPcdn: {
    enabled: boolean;
    blockWebRTC: boolean;
    stripP2pParams: boolean;
    replacePcdnNodes: boolean;
    preferredCdn: PreferredCdnHost;
    customCdnHost: string;
    showCdnBadge: boolean;
  };
  performance: {
    enabled: boolean;
    codecPreference: CodecPreference;
    disableHoverPreview: boolean;
    disableHeavyEffects: boolean;
    pruneLiveChatDom: boolean;
    maxLiveChatItems: number;
    throttleBackgroundTab: boolean;
    blockTelemetry: boolean;
    liveAudioOnlyMode: boolean;
    showPerfMonitor: boolean;
  };
  liveQuality: {
    enabled: boolean;
    strategy: LiveQualityStrategy;
    excludeDolby: boolean;
    preferredProtocol: LiveProtocolPreference;
    guardFallback: boolean;
  };
  feedRefactor: {
    enabled: boolean;
    homeCleanLayout: boolean;
    homeMinimalMode: boolean;
    homeGridColumns: 4 | 5 | 6;
    homeShowFullTitle: boolean;
    homeMinDurationSec: number;
    homeMinViews: number;
    homeBlockKeywords: string[];
    homeBlockedUps: BlockedUpEntry[];
    homeEnableHistory: boolean;
    homeDedupeEnabled: boolean;
    homeDedupeTtlHours: number;
    dynamicCleanLayout: boolean;
    dynamicVideoGridMode: boolean;
    dynamicHideLottery: boolean;
    dynamicHideCommerce: boolean;
    dynamicHideLiveNotice: boolean;
    dynamicHideRepost: boolean;
    dynamicTrackRead: boolean;
    dynamicOnlyUnread: boolean;
    dynamicPinnedUps: string[];
  };
  adblock: {
    enabled: boolean;
    blockNetworkDnr: boolean;
    cleanFeedAds: boolean;
    cleanSearchAds: boolean;
    cleanCommentAds: boolean;
    cleanPlayerPromo: boolean;
    sponsorBlockEnabled: boolean;
    sponsorBlockCategories: SponsorBlockCategory[];
    sponsorBlockAutoSkip: boolean;
    customRules: CustomBlockRule[];
  };
  ui: {
    showFloatingTrigger: boolean;
    drawerSide: 'right' | 'left';
  };
}

export const STORAGE_KEY = 'betterbil_config_v1';
export const READ_DYNAMICS_KEY = 'betterbil_read_dynamics_v1';
export const HOME_HISTORY_KEY = 'betterbil_home_history_v1';

export const DEFAULT_CONFIG: BetterBilConfig = {
  enabled: true,
  antiPcdn: {
    enabled: true,
    blockWebRTC: true,
    stripP2pParams: true,
    replacePcdnNodes: true,
    preferredCdn: 'auto',
    customCdnHost: '',
    showCdnBadge: true,
  },
  performance: {
    enabled: true,
    codecPreference: 'default',
    disableHoverPreview: false,
    disableHeavyEffects: true,
    pruneLiveChatDom: true,
    maxLiveChatItems: 80,
    throttleBackgroundTab: true,
    blockTelemetry: true,
    liveAudioOnlyMode: false,
    showPerfMonitor: false,
  },
  liveQuality: {
    enabled: true,
    strategy: 'true-original',
    excludeDolby: false,
    preferredProtocol: 'auto',
    guardFallback: true,
  },
  feedRefactor: {
    enabled: true,
    homeCleanLayout: true,
    homeMinimalMode: false,
    homeGridColumns: 5,
    homeShowFullTitle: true,
    homeMinDurationSec: 0,
    homeMinViews: 0,
    homeBlockKeywords: [],
    homeBlockedUps: [],
    homeEnableHistory: true,
    homeDedupeEnabled: true,
    homeDedupeTtlHours: 168,
    dynamicCleanLayout: true,
    dynamicVideoGridMode: false,
    dynamicHideLottery: true,
    dynamicHideCommerce: true,
    dynamicHideLiveNotice: false,
    dynamicHideRepost: false,
    dynamicTrackRead: true,
    dynamicOnlyUnread: false,
    dynamicPinnedUps: [],
  },
  adblock: {
    enabled: true,
    blockNetworkDnr: true,
    cleanFeedAds: true,
    cleanSearchAds: true,
    cleanCommentAds: true,
    cleanPlayerPromo: true,
    sponsorBlockEnabled: false,
    sponsorBlockCategories: ['sponsor', 'selfpromo', 'interaction'],
    sponsorBlockAutoSkip: true,
    customRules: [],
  },
  ui: {
    showFloatingTrigger: true,
    drawerSide: 'right',
  },
};

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? Array<U>
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function mergeConfig(partial?: DeepPartial<BetterBilConfig> | null): BetterBilConfig {
  const base = structuredClone(DEFAULT_CONFIG);
  if (!partial || !isPlainObject(partial)) return base;

  const mergeInto = (target: Record<string, unknown>, source: Record<string, unknown>) => {
    for (const key of Object.keys(target)) {
      const srcVal = source[key];
      if (srcVal === undefined) continue;
      if (isPlainObject(target[key]) && isPlainObject(srcVal)) {
        mergeInto(target[key] as Record<string, unknown>, srcVal);
      } else if (Array.isArray(target[key]) && Array.isArray(srcVal)) {
        target[key] = structuredClone(srcVal);
      } else if (typeof target[key] === typeof srcVal) {
        target[key] = srcVal;
      }
    }
  };

  mergeInto(base as unknown as Record<string, unknown>, partial as unknown as Record<string, unknown>);
  return base;
}

const HOVER_PREVIEW_MIGRATION_KEY = 'betterbil_migrated_hover_v1';
const CODEC_DEFAULT_MIGRATION_KEY = 'betterbil_migrated_codec_default_v1';

export async function loadConfig(): Promise<BetterBilConfig> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const result = await chrome.storage.local.get([
        STORAGE_KEY,
        HOVER_PREVIEW_MIGRATION_KEY,
        CODEC_DEFAULT_MIGRATION_KEY,
      ]);
      const merged = mergeConfig(result[STORAGE_KEY] as DeepPartial<BetterBilConfig> | undefined);
      let dirty = false;
      const patch: Record<string, unknown> = {};

      // One-time migration: restore native hover preview for early installs
      if (!result[HOVER_PREVIEW_MIGRATION_KEY]) {
        merged.performance.disableHoverPreview = false;
        patch[HOVER_PREVIEW_MIGRATION_KEY] = true;
        dirty = true;
      }
      // One-time migration: default to browser hardware codec negotiation to avoid HEVC/AVC stutter
      if (!result[CODEC_DEFAULT_MIGRATION_KEY]) {
        if (merged.performance.codecPreference === 'no-av1') {
          merged.performance.codecPreference = 'default';
        }
        patch[CODEC_DEFAULT_MIGRATION_KEY] = true;
        dirty = true;
      }

      if (dirty) {
        patch[STORAGE_KEY] = merged;
        await chrome.storage.local.set(patch);
      }
      return merged;
    }
  } catch {
    // Fallback to defaults outside extension context
  }
  return structuredClone(DEFAULT_CONFIG);
}

export async function saveConfig(config: BetterBilConfig): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEY]: config });
  }
}

export async function updateConfig(
  updater: (draft: BetterBilConfig) => void | BetterBilConfig,
): Promise<BetterBilConfig> {
  const current = await loadConfig();
  const next = updater(current) ?? current;
  await saveConfig(next);
  return next;
}
