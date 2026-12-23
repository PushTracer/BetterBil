import { onFromIsolated, sendToIsolated } from '../../core/bridge';
import type { BetterBilConfig } from '../../core/config';
import { hookGlobalObject, registerJsonInterceptor } from '../../core/interceptor';
import type { MainWorldModule } from '../../core/registry';
import { filterDashVideoTracks, shouldAllowMimeCodec } from './codec-utils';

const VOD_PLAYURL_REGEX = /\/(x\/player\/(wbi\/)?playurl|pgc\/player\/web\/(v2\/)?playurl)/;

function installCodecNegotiationHook(getConfig: () => BetterBilConfig): void {
  // 1. MediaSource.isTypeSupported
  if (typeof window.MediaSource?.isTypeSupported === 'function') {
    const origIsTypeSupported = window.MediaSource.isTypeSupported.bind(window.MediaSource);
    window.MediaSource.isTypeSupported = function betterBilIsTypeSupported(mimeType: string): boolean {
      const cfg = getConfig();
      if (cfg.enabled && cfg.performance.enabled) {
        if (!shouldAllowMimeCodec(mimeType, cfg.performance.codecPreference)) {
          return false;
        }
      }
      return origIsTypeSupported(mimeType);
    };
  }

  // 2. navigator.mediaCapabilities.decodingInfo
  const mc = navigator.mediaCapabilities;
  if (mc && typeof mc.decodingInfo === 'function') {
    const origDecodingInfo = mc.decodingInfo.bind(mc);
    mc.decodingInfo = async function betterBilDecodingInfo(
      configuration: MediaDecodingConfiguration,
    ): Promise<MediaCapabilitiesDecodingInfo> {
      const cfg = getConfig();
      if (cfg.enabled && cfg.performance.enabled && configuration?.video?.contentType) {
        if (!shouldAllowMimeCodec(configuration.video.contentType, cfg.performance.codecPreference)) {
          return {
            supported: false,
            smooth: false,
            powerEfficient: false,
            keySystemAccess: null,
          };
        }
      }
      return origDecodingInfo(configuration);
    };
  }
}

export const performanceMainModule: MainWorldModule = {
  id: 'performance',

  init(getConfig, pageType) {
    installCodecNegotiationHook(getConfig);

    const handleVodPayload = (payload: unknown): unknown => {
      const cfg = getConfig();
      if (!cfg.enabled || !cfg.performance.enabled) return payload;
      const { activeCodecLabel } = filterDashVideoTracks(payload, cfg.performance.codecPreference);
      if (activeCodecLabel) {
        sendToIsolated({
          type: 'STATS_SET',
          patch: { codecActive: activeCodecLabel },
        });
      }
      return payload;
    };

    hookGlobalObject('__playinfo__', handleVodPayload);
    registerJsonInterceptor({
      id: 'performance-vod-codec',
      match: (url) => VOD_PLAYURL_REGEX.test(url),
      transformJson: (data) => handleVodPayload(data),
    });

    if (pageType === 'live') {
      const applyAudioMode = (enabled: boolean) => {
        document.documentElement.toggleAttribute('data-betterbil-live-audio', enabled);
      };

      onFromIsolated((msg) => {
        if (msg.type === 'LIVE_AUDIO_MODE') {
          applyAudioMode(msg.enabled);
        } else if (msg.type === 'CONFIG_SYNC') {
          applyAudioMode(
            msg.config.enabled &&
              msg.config.performance.enabled &&
              msg.config.performance.liveAudioOnlyMode,
          );
        }
      });
    }
  },
};
