import { describe, expect, it } from 'vitest';
import {
  buildCustomRulesCss,
  generateSelectorCandidates,
  isDangerousRootSelector,
  isValidCssSelector,
} from '../src/modules/adblock/selector-utils';

describe('Manual ad element picker & custom selector rules', () => {
  it('blocks dangerous root selectors and CSS injection attempts', () => {
    expect(isDangerousRootSelector('body')).toBe(true);
    expect(isDangerousRootSelector('HTML')).toBe(true);
    expect(isDangerousRootSelector('#app')).toBe(true);
    expect(isDangerousRootSelector('div')).toBe(true);
    expect(isValidCssSelector('body')).toBe(false);
    expect(isValidCssSelector('.ad { display: block }')).toBe(false);
    expect(isValidCssSelector('.ad</style><script>')).toBe(false);
    expect(isValidCssSelector('invalid[[[selector')).toBe(false);

    expect(isValidCssSelector('.new-bili-ad-banner')).toBe(true);
    expect(isValidCssSelector('.feed-card:has(.new-ad-badge)')).toBe(true);
    expect(isValidCssSelector('.bili-feed > .promo-slot')).toBe(true);
  });

  it('generates smart Bilibili card :has() rule and semantic class candidates', () => {
    document.body.innerHTML = `
      <div class="container">
        <div class="feed-card">
          <div class="bili-video-card">
            <a href="https://cm.bilibili.com/promo-new" class="new-ad-badge active v-123">广告</a>
          </div>
        </div>
        <div class="feed-card">
          <div class="bili-video-card">
            <a href="https://www.bilibili.com/video/BV1test00001" class="normal-title">正常视频</a>
          </div>
        </div>
      </div>
    `;

    const badge = document.querySelector('.new-ad-badge')!;
    const candidates = generateSelectorCandidates(badge, document);

    expect(candidates.length).toBeGreaterThan(0);
    // Should recommend collapsing the entire .feed-card via :has() without state classes like active/v-123
    expect(candidates[0].selector).toBe('.feed-card:has(.new-ad-badge)');
    expect(candidates[0].matchCount).toBe(1);
    expect(candidates.some((c) => c.selector.includes('cm.bilibili.com'))).toBe(true);
    expect(candidates.every((c) => !c.selector.includes('.active') && !c.selector.includes('.v-123'))).toBe(true);
  });

  it('uses stable ID when available and ignores random numeric IDs', () => {
    document.body.innerHTML = `
      <div id="promo-banner-v2" class="promo-box">Promo</div>
      <div id="123456789" class="random-id-ad">Ad</div>
    `;

    const stableEl = document.querySelector('#promo-banner-v2')!;
    const stableCands = generateSelectorCandidates(stableEl, document);
    expect(stableCands.some((c) => c.selector === '#promo-banner-v2')).toBe(true);

    const numericEl = document.querySelector('.random-id-ad')!;
    const numericCands = generateSelectorCandidates(numericEl, document);
    expect(numericCands.some((c) => c.selector.includes('123456789'))).toBe(false);
    expect(numericCands.some((c) => c.selector === '.random-id-ad')).toBe(true);
  });

  it('compiles only enabled, valid, and scope-matching custom rules into CSS', () => {
    const css = buildCustomRulesCss(
      [
        {
          id: '1',
          selector: '.new-home-ad',
          scope: 'home',
          enabled: true,
          createdAt: 1,
        },
        {
          id: '2',
          selector: '.global-banner-ad',
          scope: 'all',
          enabled: true,
          createdAt: 2,
        },
        {
          id: '3',
          selector: '.video-only-ad',
          scope: 'video',
          enabled: true,
          createdAt: 3,
        },
        {
          id: '4',
          selector: '.disabled-ad',
          scope: 'home',
          enabled: false,
          createdAt: 4,
        },
        {
          id: '5',
          selector: 'body',
          scope: 'all',
          enabled: true,
          createdAt: 5,
        },
      ],
      'home',
    );

    expect(css).toContain('.new-home-ad');
    expect(css).toContain('.global-banner-ad');
    expect(css).not.toContain('.video-only-ad');
    expect(css).not.toContain('.disabled-ad');
    expect(css).not.toContain('body');
    expect(css).toContain('display: none !important;');
  });
});
