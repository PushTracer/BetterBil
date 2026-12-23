import { sendToIsolated } from '../../core/bridge';
import { registerJsonInterceptor } from '../../core/interceptor';
import type { MainWorldModule } from '../../core/registry';
import {
  sanitizeCommentAds,
  sanitizeHomeFeedAds,
  sanitizePlayerPromo,
  sanitizeSearchPayload,
  sanitizeVideoRelatedAds,
} from './adblock-utils';

const HOME_FEED_REGEX = /\/x\/web-interface\/(wbi\/)?index\/top\/(feed\/rcmd|rcmd)/;
const SEARCH_API_REGEX = /\/x\/web-interface\/(wbi\/)?search\/(default|square|all\/v2|type)/;
const RELATED_API_REGEX = /\/x\/web-interface\/(archive\/related|wbi\/view\/detail)/;
const REPLY_API_REGEX = /\/x\/v2\/reply\/(wbi\/)?main/;
const PLAYER_V2_REGEX = /\/x\/player\/(wbi\/)?v2/;

export const adblockMainModule: MainWorldModule = {
  id: 'adblock',

  init(getConfig) {
    const report = (count: number) => {
      if (count > 0) {
        sendToIsolated({ type: 'STATS_DELTA', delta: { adsFiltered: count } });
      }
    };

    registerJsonInterceptor({
      id: 'adblock-home-feed',
      match: (url) => HOME_FEED_REGEX.test(url),
      transformJson: (data) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.adblock.enabled || !cfg.adblock.cleanFeedAds) return data;
        report(sanitizeHomeFeedAds(data));
        return data;
      },
    });

    registerJsonInterceptor({
      id: 'adblock-search',
      match: (url) => SEARCH_API_REGEX.test(url),
      transformJson: (data, url) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.adblock.enabled || !cfg.adblock.cleanSearchAds) return data;
        report(sanitizeSearchPayload(data, url));
        return data;
      },
    });

    registerJsonInterceptor({
      id: 'adblock-related',
      match: (url) => RELATED_API_REGEX.test(url),
      transformJson: (data) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.adblock.enabled || !cfg.adblock.cleanFeedAds) return data;
        report(sanitizeVideoRelatedAds(data));
        return data;
      },
    });

    registerJsonInterceptor({
      id: 'adblock-comments',
      match: (url) => REPLY_API_REGEX.test(url),
      transformJson: (data) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.adblock.enabled || !cfg.adblock.cleanCommentAds) return data;
        report(sanitizeCommentAds(data));
        return data;
      },
    });

    registerJsonInterceptor({
      id: 'adblock-player-promo',
      match: (url) => PLAYER_V2_REGEX.test(url),
      transformJson: (data) => {
        const cfg = getConfig();
        if (!cfg.enabled || !cfg.adblock.enabled || !cfg.adblock.cleanPlayerPromo) return data;
        report(sanitizePlayerPromo(data));
        return data;
      },
    });
  },
};
