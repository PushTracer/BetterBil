import { sendToIsolated } from '../../core/bridge';
import type { BetterBilConfig } from '../../core/config';
import {
  hookGlobalObject,
  registerJsonInterceptor,
  registerWebSocketGuard,
} from '../../core/interceptor';
import type { MainWorldModule } from '../../core/registry';
import { isP2pSignalingUrl, sanitizePlayUrlPayload } from './pcdn-utils';

const PLAYURL_REGEX =
  /\/(x\/player\/(wbi\/)?playurl|pgc\/player\/web\/(v2\/)?playurl|xlive\/web-room\/v2\/index\/getRoomPlayInfo)/;

function installWebRtcBlocker(getConfig: () => BetterBilConfig): void {
  const win = window as unknown as Record<string, unknown>;
  const rtcNames = ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection'] as const;

  for (const name of rtcNames) {
    const NativeRTC = win[name];
    if (typeof NativeRTC !== 'function') continue;

    const GuardedRTC = function (this: unknown, ...args: unknown[]) {
      const cfg = getConfig();
      if (cfg.enabled && cfg.antiPcdn.enabled && cfg.antiPcdn.blockWebRTC) {
        sendToIsolated({ type: 'STATS_DELTA', delta: { webrtcBlocked: 1 } });
        throw new DOMException(
          '[BetterBil] Blocked RTCPeerConnection to prevent PCDN/P2P upload',
          'NotAllowedError',
        );
      }
      return new (NativeRTC as new (...a: unknown[]) => unknown)(...args);
    } as unknown as typeof RTCPeerConnection;

    GuardedRTC.prototype = (NativeRTC as typeof RTCPeerConnection).prototype;
    try {
      Object.defineProperty(window, name, {
        configurable: true,
        writable: true,
        value: GuardedRTC,
      });
    } catch {
      win[name] = GuardedRTC;
    }
  }
}

export const antiPcdnMainModule: MainWorldModule = {
  id: 'anti-pcdn',

  init(getConfig) {
    // 1. Block WebRTC P2P upload channels
    installWebRtcBlocker(getConfig);

    // 2. Block P2P tracker/signaling WebSockets
    registerWebSocketGuard({
      id: 'anti-pcdn-ws',
      shouldBlock: (url) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.antiPcdn.enabled || !cfg.antiPcdn.blockWebRTC) return false;
        return isP2pSignalingUrl(url);
      },
      onBlocked: () => {
        sendToIsolated({ type: 'STATS_DELTA', delta: { webrtcBlocked: 1 } });
      },
    });

    const handlePayload = (payload: unknown): unknown => {
      const cfg = getConfig();
      if (!cfg.enabled || !cfg.antiPcdn.enabled) return payload;
      const result = sanitizePlayUrlPayload(payload, {
        replacePcdnNodes: cfg.antiPcdn.replacePcdnNodes,
        stripP2pParams: cfg.antiPcdn.stripP2pParams,
        preferredCdn: cfg.antiPcdn.preferredCdn,
        customCdnHost: cfg.antiPcdn.customCdnHost,
      });

      if (result.replacedCount > 0) {
        sendToIsolated({
          type: 'STATS_DELTA',
          delta: { pcdnReplaced: result.replacedCount },
        });
      }
      if (result.currentHost) {
        sendToIsolated({
          type: 'STATS_SET',
          patch: {
            currentCdnHost: result.currentHost,
            currentCdnType: result.currentType,
          },
        });
      }
      return payload;
    };

    // 3. Intercept SSR initial playinfo objects
    hookGlobalObject('__playinfo__', handlePayload);
    hookGlobalObject('__NEPTUNE_IS_MY_WAIFU__', handlePayload);

    // 4. Intercept VOD & Live playurl API responses
    registerJsonInterceptor({
      id: 'anti-pcdn-playurl',
      match: (url) => PLAYURL_REGEX.test(url),
      transformJson: (data) => handlePayload(data),
    });
  },
};
