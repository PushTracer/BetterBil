import { defineContentScript } from 'wxt/sandbox';
import { onFromIsolated, sendToIsolated } from '../core/bridge';
import { DEFAULT_CONFIG, type BetterBilConfig } from '../core/config';
import { installNetworkInterceptors } from '../core/interceptor';
import { detectPageType } from '../core/page';
import { runSafely, type MainWorldModule } from '../core/registry';
import { adblockMainModule } from '../modules/adblock/main';
import { antiPcdnMainModule } from '../modules/anti-pcdn/main';
import { feedRefactorMainModule } from '../modules/feed-refactor/main';
import { liveQualityMainModule } from '../modules/live-quality/main';
import { performanceMainModule } from '../modules/performance/main';

export default defineContentScript({
  matches: ['*://*.bilibili.com/*'],
  runAt: 'document_start',
  world: 'MAIN',

  main() {
    let currentConfig: BetterBilConfig = structuredClone(DEFAULT_CONFIG);
    const getConfig = () => currentConfig;
    const pageType = detectPageType();

    // Install network & SSR interceptors immediately before page scripts run
    installNetworkInterceptors();

    const modules: MainWorldModule[] = [
      antiPcdnMainModule,
      performanceMainModule,
      liveQualityMainModule,
      adblockMainModule,
      feedRefactorMainModule,
    ];

    for (const mod of modules) {
      runSafely(`main:${mod.id}`, () => mod.init(getConfig, pageType));
    }

    onFromIsolated((msg) => {
      if (msg.type === 'CONFIG_SYNC') {
        currentConfig = msg.config;
        for (const mod of modules) {
          runSafely(`main:cfg:${mod.id}`, () => mod.onConfigChange?.(currentConfig));
        }
      }
    });

    // Request authoritative config from isolated world immediately
    sendToIsolated({ type: 'REQUEST_CONFIG' });
  },
});
