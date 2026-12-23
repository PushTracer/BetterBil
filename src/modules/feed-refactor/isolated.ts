import { sendToMain } from '../../core/bridge';
import {
  READ_DYNAMICS_KEY,
  updateConfig,
  type BetterBilConfig,
} from '../../core/config';
import type { BiliPageType } from '../../core/page';
import {
  injectStyleSheet,
  removeStyleSheet,
  type IsolatedModule,
} from '../../core/registry';
import {
  clearSeenHomeStorage,
  extractCardVideoKey,
  loadSeenHomeMap,
  saveSeenHomeMap,
} from './dedupe-utils';

const FEED_STYLE_ID = 'betterbil-feed-refactor-styles';
const DYN_TOOLBAR_ID = 'betterbil-dynamic-toolbar';
const MAX_READ_IDS = 2000;
const MIN_VISIBLE_HOME_CARDS = 5;

let readDynamicIds = new Set<string>();
let readLoaded = false;
let readObserver: IntersectionObserver | null = null;
let domObserver: MutationObserver | null = null;
let latestConfig: BetterBilConfig | null = null;
let configChangeCallback: ((next: BetterBilConfig) => void) | null = null;
let homeDedupeDeltaCallback: ((delta: number) => void) | null = null;

// Deduplication state for the current homepage page-load
let initialPriorSeen = new Map<string, number>();
let priorSeenSnapshotted = false;
const apiApprovedHomeKeys = new Set<string>();
const ssrReportedHomeKeys = new Set<string>();

export function setFeedRefactorConfigNotifier(cb: (next: BetterBilConfig) => void): void {
  configChangeCallback = cb;
}

export function setHomeDedupeDeltaObserver(cb: (delta: number) => void): void {
  homeDedupeDeltaCallback = cb;
}

export function registerApiKeptHomeKeys(keys: string[]): void {
  for (const key of keys) {
    if (key) apiApprovedHomeKeys.add(key);
  }
}

export function clearHomeDedupeState(): void {
  initialPriorSeen.clear();
  apiApprovedHomeKeys.clear();
  ssrReportedHomeKeys.clear();
  clearSeenHomeStorage();
  sendToMain({ type: 'CLEAR_HOME_DEDUPE' });
  // Restore any cards hidden by DOM deduplication on the current page
  document.querySelectorAll<HTMLElement>('[data-bb-deduped="1"]').forEach((el) => {
    el.removeAttribute('data-bb-deduped');
    el.removeAttribute('data-bb-dedupe-checked');
    el.style.display = '';
  });
}

async function loadReadDynamics(): Promise<void> {
  if (readLoaded) return;
  readLoaded = true;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(READ_DYNAMICS_KEY);
      const list = res[READ_DYNAMICS_KEY];
      if (Array.isArray(list)) {
        readDynamicIds = new Set(list.filter((x): x is string => typeof x === 'string'));
      }
    }
  } catch {
    // ignore
  }
}

async function persistReadDynamics(): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const arr = Array.from(readDynamicIds);
      const trimmed = arr.length > MAX_READ_IDS ? arr.slice(arr.length - MAX_READ_IDS) : arr;
      readDynamicIds = new Set(trimmed);
      await chrome.storage.local.set({ [READ_DYNAMICS_KEY]: trimmed });
    }
  } catch {
    // ignore
  }
}

function buildFeedRefactorCss(config: BetterBilConfig, pageType: BiliPageType): string {
  if (!config.enabled || !config.feedRefactor.enabled) return '';
  const chunks: string[] = [];

  if (pageType === 'home') {
    const cols = config.feedRefactor.homeGridColumns || 5;

    if (config.feedRefactor.homeCleanLayout) {
      chunks.push(`
        /* Clean high-density homepage layout */
        .recommended-swipe,
        .bili-header__banner,
        .floor-single-card,
        .palette-button-wrap .flexible-roll-btn + div {
          display: none !important;
        }
        /* Keep footer in layout flow (1px hidden) so scroll observers attached to it keep firing */
        .bili-footer {
          visibility: hidden !important;
          height: 1px !important;
          min-height: 0 !important;
          padding: 0 !important;
          margin: 0 !important;
          overflow: hidden !important;
        }
        .bili-header {
          min-height: 64px !important;
          background: var(--bg1, #ffffff) !important;
        }
        .bili-header__bar {
          position: sticky !important;
          top: 0 !important;
          background: var(--bg1, #ffffff) !important;
          color: var(--text1, #18191c) !important;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.06) !important;
          border-bottom: 1px solid rgba(128, 128, 128, 0.14) !important;
        }
        /* Restore dark text & SVG icons when banner is hidden (otherwise Bilibili renders them white-on-white) */
        .bili-header__bar .left-entry .entry-title,
        .bili-header__bar .left-entry .default-entry,
        .bili-header__bar .left-entry .download-entry,
        .bili-header__bar .left-entry .loc-mc-box__text,
        .bili-header__bar .left-entry .mini-header__title,
        .bili-header__bar .left-entry a,
        .bili-header__bar .left-entry svg,
        .bili-header__bar .right-entry .right-entry-outside,
        .bili-header__bar .right-entry .right-entry__outside,
        .bili-header__bar .right-entry .right-entry-text,
        .bili-header__bar .right-entry .right-entry-icon,
        .bili-header__bar .right-entry .vip-entry-containter,
        .bili-header__bar .right-entry .right-entry-item > a,
        .bili-header__bar .right-entry .right-entry-outside svg,
        .bili-header__bar .right-entry .right-entry__outside svg,
        .bili-header__bar .right-entry .v-popover-wrap > a,
        .bili-header__bar .right-entry .v-popover-wrap > a svg {
          color: var(--text1, #18191c) !important;
          fill: currentColor !important;
        }
        .bili-header__bar .left-entry .zhuzhan-icon,
        .bili-header__bar .left-entry .mini-header__logo svg {
          color: #00aeec !important;
          fill: #00aeec !important;
        }
        /* Preserve pink Upload button white text/icon and notification badge contrast */
        .bili-header__bar .header-upload-entry,
        .bili-header__bar .header-upload-entry *,
        .bili-header__bar .header-upload-entry svg {
          color: #ffffff !important;
          fill: currentColor !important;
        }
        .bili-header__bar .red-num--dynamic,
        .bili-header__bar .red-num--message,
        .bili-header__bar .header-entry-mini-num {
          color: #ffffff !important;
        }
        .recommended-container_floor-aside .container,
        .feed2 .container {
          display: grid !important;
          grid-template-columns: repeat(${cols}, minmax(0, 1fr)) !important;
          grid-auto-flow: dense !important;
          grid-gap: 18px 16px !important;
          margin-top: 12px !important;
        }
        .recommended-container_floor-aside .container > *,
        .feed2 .container > * {
          grid-column: auto !important;
          grid-row: auto !important;
          margin-top: 0 !important;
        }
        /* Collapse only empty/ad-stripped card wrappers — NEVER hide generic :empty scroll sentinels */
        .recommended-container_floor-aside .container > .feed-card:empty,
        .feed2 .container > .feed-card:empty,
        .recommended-container_floor-aside .container > .feed-card:has(> .bili-video-card[style*="display: none"]),
        .recommended-container_floor-aside .container > .feed-card:has(.bili-video-card__info--ad, .ad-report, .vcd, .bili-live-card, .floor-card-single, .bili-video-card__skeleton--hide:only-child),
        .feed2 .container > .feed-card:has(.bili-video-card__info--ad, .ad-report, .vcd, .bili-live-card, .floor-card-single) {
          display: none !important;
        }
        /* Quick block UP action pill on hover */
        .bili-video-card {
          position: relative;
        }
        .bb-card-quick-block {
          position: absolute;
          top: 8px;
          right: 8px;
          z-index: 12;
          opacity: 0;
          pointer-events: none;
          background: rgba(18, 22, 32, 0.85);
          color: #fff;
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 6px;
          padding: 3px 8px;
          font-size: 11px;
          cursor: pointer;
          transition: opacity 0.15s ease, background 0.15s ease;
        }
        .bili-video-card:hover .bb-card-quick-block {
          opacity: 1;
          pointer-events: auto;
        }
        .bb-card-quick-block:hover {
          background: #fb7299;
        }
      `);
    }

    if (config.feedRefactor.homeMinimalMode) {
      chunks.push(`
        .bili-header__channel,
        .header-channel-fixed,
        .left-entry .v-popover-wrap:nth-child(n+4) {
          display: none !important;
        }
      `);
    }

    if (config.feedRefactor.homeShowFullTitle) {
      chunks.push(`
        .bili-video-card__info--tit {
          height: auto !important;
          max-height: none !important;
          -webkit-line-clamp: 3 !important;
          line-height: 1.42 !important;
        }
      `);
    }
  }

  if (pageType === 'dynamic') {
    if (config.feedRefactor.dynamicCleanLayout) {
      chunks.push(`
        /* Hide right-side hot topics / ads / banners, while KEEPING left "正在直播" sidebar */
        .bili-dyn-home--member > aside.right,
        .bili-dyn-topic-list,
        .bili-dyn-banner,
        .bili-dyn-ads,
        .bili-dyn-home--member > aside.left .bili-dyn-my-info {
          display: none !important;
        }
        #app .bili-dyn-home--member,
        .bili-dyn-home--member {
          width: min(1400px, 95vw) !important;
          max-width: 1400px !important;
          margin: 0 auto !important;
          display: flex !important;
          justify-content: center !important;
          align-items: flex-start !important;
          gap: 16px !important;
        }
        #app .bili-dyn-home--member > aside.left,
        .bili-dyn-home--member > aside.left {
          display: block !important;
          width: 244px !important;
          flex-shrink: 0 !important;
          position: sticky !important;
          top: 74px !important;
          align-self: flex-start !important;
        }
        .bili-dyn-home--member > aside.left .bili-dyn-live-users {
          display: block !important;
          margin-top: 0 !important;
          border-radius: 10px !important;
        }
        #app .bili-dyn-home--member > main,
        .bili-dyn-home--member > main {
          flex: 1 1 auto !important;
          width: auto !important;
          max-width: ${config.feedRefactor.dynamicVideoGridMode ? '1080px' : '820px'} !important;
          min-width: 0 !important;
          margin: 0 !important;
        }
        #app .bili-dyn-home--member > main > section,
        .bili-dyn-home--member > main > section,
        .bili-dyn-up-list,
        .bili-dyn-list-tabs,
        .bili-dyn-publishing,
        .bili-dyn-list {
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }
      `);
    }

    if (config.feedRefactor.dynamicVideoGridMode) {
      chunks.push(`
        /* Strict 3-column zero-overflow video grid for dynamics */
        .bili-dyn-list__items {
          display: grid !important;
          grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
          gap: 14px !important;
          align-items: stretch !important;
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }
        @media (max-width: 1180px) {
          .bili-dyn-list__items {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }
        }
        /* Constrain ALL Bilibili hardcoded inner widths so nothing can ever bleed into adjacent columns */
        .bili-dyn-list__item,
        .bili-dyn-list__item .bili-dyn-item,
        .bili-dyn-list__item .bili-dyn-item__main,
        .bili-dyn-list__item .bili-dyn-item__header,
        .bili-dyn-list__item .bili-dyn-item__body,
        .bili-dyn-list__item .bili-dyn-content,
        .bili-dyn-list__item .bili-dyn-content__orig,
        .bili-dyn-list__item .bili-dyn-content__orig__desc,
        .bili-dyn-list__item .bili-dyn-content__orig__major,
        .bili-dyn-list__item .bili-dyn-content__forw,
        .bili-dyn-list__item .bili-dyn-content__forw__desc,
        .bili-dyn-list__item .bili-rich-text,
        .bili-dyn-list__item .bili-rich-text__content,
        .bili-dyn-list__item .bili-dyn-card-video,
        .bili-dyn-list__item .bili-dyn-card-video__header,
        .bili-dyn-list__item .bili-dyn-card-video__cover,
        .bili-dyn-list__item .bili-dyn-card-video__body,
        .bili-dyn-list__item .bili-dyn-item__footer {
          width: 100% !important;
          max-width: 100% !important;
          min-width: 0 !important;
          box-sizing: border-box !important;
        }
        .bili-dyn-list__item {
          margin-bottom: 0 !important;
          display: flex !important;
          flex-direction: column !important;
          height: 100% !important;
          overflow: hidden !important;
          border-radius: 10px !important;
        }
        .bili-dyn-list__item:not(:has(.bili-dyn-card-video)) {
          display: none !important;
        }
        .bili-dyn-list__item .bili-dyn-item {
          display: flex !important;
          flex-direction: column !important;
          height: 100% !important;
          border-radius: 10px !important;
          overflow: hidden !important;
          background: var(--bg1, #ffffff) !important;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06) !important;
        }
        /* Reclaim Bilibili's 88px left gutter cleanly */
        .bili-dyn-list__item .bili-dyn-item__main {
          position: relative !important;
          display: flex !important;
          flex-direction: column !important;
          flex: 1 !important;
          padding: 12px 12px 8px !important;
          margin: 0 !important;
        }
        .bili-dyn-list__item .bili-dyn-item__avatar {
          position: absolute !important;
          left: 12px !important;
          top: 12px !important;
          width: 48px !important;
          height: 48px !important;
          transform: scale(0.74) !important;
          transform-origin: top left !important;
        }
        .bili-dyn-list__item .bili-dyn-item__header {
          padding-left: 44px !important;
          padding-right: 74px !important;
          min-height: 38px !important;
          margin-bottom: 8px !important;
          display: flex !important;
          flex-direction: column !important;
          justify-content: center !important;
        }
        .bili-dyn-list__item .bili-dyn-title {
          overflow: hidden !important;
          text-overflow: ellipsis !important;
          white-space: nowrap !important;
        }
        .bili-dyn-list__item .bili-dyn-item__desc,
        .bili-dyn-list__item .bili-dyn-time {
          max-width: none !important;
          width: auto !important;
          white-space: nowrap !important;
          overflow: visible !important;
          text-overflow: clip !important;
        }
        .bili-dyn-list__item .bili-dyn-item__more {
          top: 12px !important;
          right: 10px !important;
        }
        .bili-dyn-list__item .bili-dyn-item__body {
          flex: 1 !important;
          display: flex !important;
          flex-direction: column !important;
          padding: 0 !important;
          margin: 0 !important;
        }
        .bili-dyn-list__item .bili-dyn-content,
        .bili-dyn-list__item .bili-dyn-content__orig {
          display: flex !important;
          flex-direction: column !important;
          flex: 1 !important;
        }
        /* Clamp long text & prevent horizontal overflow */
        .bili-dyn-list__item .bili-dyn-content__orig__desc,
        .bili-dyn-list__item .bili-dyn-content__forw__desc,
        .bili-dyn-list__item .bili-rich-text__content {
          display: -webkit-box !important;
          -webkit-box-orient: vertical !important;
          -webkit-line-clamp: 2 !important;
          overflow: hidden !important;
          overflow-wrap: anywhere !important;
          word-break: break-word !important;
          font-size: 12px !important;
          line-height: 1.45 !important;
          margin: 0 0 6px !important;
        }
        .bili-dyn-list__item .bili-dyn-content__orig__topic {
          display: block !important;
          white-space: nowrap !important;
          overflow: hidden !important;
          text-overflow: ellipsis !important;
          font-size: 12px !important;
          margin: 0 0 4px !important;
        }
        .bili-dyn-list__item .bili-dyn-content__orig.reference {
          margin: 2px 0 0 !important;
          padding: 8px !important;
          border-radius: 8px !important;
          flex: 1 !important;
          overflow: hidden !important;
        }
        .bili-dyn-list__item .bili-dyn-content__orig.reference .bili-dyn-content__orig__desc {
          -webkit-line-clamp: 1 !important;
        }
        .bili-dyn-list__item .bili-dyn-item__interaction {
          display: none !important;
        }
        /* Full-width crisp 16:9 vertical video card (reset Bilibili's fixed 127px horizontal card height) */
        .bili-dyn-list__item .bili-dyn-card-video {
          display: flex !important;
          flex-direction: column !important;
          height: auto !important;
          min-height: 0 !important;
          border: none !important;
          background: transparent !important;
          margin: 0 !important;
          overflow: hidden !important;
        }
        .bili-dyn-list__item .bili-dyn-card-video__header {
          position: relative !important;
          height: auto !important;
          aspect-ratio: 16 / 9 !important;
          border-radius: 8px !important;
          overflow: hidden !important;
          flex-shrink: 0 !important;
        }
        .bili-dyn-list__item .bili-dyn-card-video__cover,
        .bili-dyn-list__item .bili-dyn-card-video__cover img,
        .bili-dyn-list__item .bili-dyn-card-video__header .b-img,
        .bili-dyn-list__item .bili-dyn-card-video__header .b-img__inner,
        .bili-dyn-list__item .bili-dyn-card-video__header .b-img__inner img {
          width: 100% !important;
          height: 100% !important;
          max-width: 100% !important;
          object-fit: cover !important;
          display: block !important;
        }
        .bili-dyn-list__item .bili-dyn-card-video__body {
          display: flex !important;
          flex-direction: column !important;
          justify-content: flex-start !important;
          height: auto !important;
          min-height: 0 !important;
          padding: 8px 2px 6px !important;
        }
        .bili-dyn-list__item .bili-dyn-card-video__title {
          font-size: 13.5px !important;
          font-weight: 600 !important;
          line-height: 1.42 !important;
          height: auto !important;
          min-height: 38px !important;
          display: -webkit-box !important;
          -webkit-box-orient: vertical !important;
          -webkit-line-clamp: 2 !important;
          overflow: hidden !important;
          overflow-wrap: anywhere !important;
          margin: 0 !important;
        }
        /* Fix play/danmaku stats overlapping 2nd line of title (was position: absolute in Bilibili CSS) */
        .bili-dyn-list__item .bili-dyn-card-video__stat {
          position: static !important;
          left: auto !important;
          bottom: auto !important;
          margin-top: 6px !important;
          padding: 0 !important;
          display: flex !important;
          align-items: center !important;
          gap: 14px !important;
        }
        .bili-dyn-list__item .bili-dyn-card-video__desc {
          display: none !important;
        }
        .bili-dyn-list__item .bili-dyn-item__footer {
          margin-top: auto !important;
          padding: 6px 0 2px !important;
          height: auto !important;
          display: flex !important;
          justify-content: space-between !important;
          border-top: 1px solid rgba(128, 128, 128, 0.12) !important;
        }
        .bili-dyn-list__item .bili-dyn-item__action {
          width: auto !important;
          flex: 1 1 0 !important;
          min-width: 0 !important;
          justify-content: center !important;
        }
      `);
    }

    if (config.feedRefactor.dynamicTrackRead) {
      chunks.push(`
        /* Keep 100% full brightness & readability; show crisp "已读" badge + subtle left bar */
        .bili-dyn-list__item[data-bb-read="1"] {
          position: relative;
        }
        .bili-dyn-list__item[data-bb-read="1"] .bili-dyn-item {
          box-shadow: inset 3px 0 0 rgba(148, 163, 184, 0.65) !important;
        }
        .bili-dyn-list__item[data-bb-read="1"]::after {
          content: "已读";
          position: absolute;
          top: 12px;
          right: 40px;
          z-index: 6;
          padding: 1px 7px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 600;
          line-height: 18px;
          background: rgba(100, 116, 139, 0.14);
          color: #64748b;
          border: 1px solid rgba(100, 116, 139, 0.28);
          pointer-events: none;
        }
        ${
          config.feedRefactor.dynamicOnlyUnread
            ? `.bili-dyn-list__item[data-bb-read="1"] { display: none !important; }`
            : ''
        }
      `);
    }

    chunks.push(`
      #${DYN_TOOLBAR_ID} {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin: 0 0 12px 0;
        padding: 10px 14px;
        background: var(--bg1, #fff);
        border: 1px solid rgba(128, 128, 128, 0.18);
        border-radius: 10px;
        font-size: 13px;
        color: var(--text1, #18191c);
      }
      #${DYN_TOOLBAR_ID} .bb-dyn-group {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      #${DYN_TOOLBAR_ID} button {
        border: 1px solid rgba(128, 128, 128, 0.26);
        background: transparent;
        color: inherit;
        border-radius: 7px;
        padding: 4px 10px;
        font-size: 12px;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      #${DYN_TOOLBAR_ID} button:hover {
        border-color: #00aeec;
        color: #00aeec;
      }
      #${DYN_TOOLBAR_ID} button.active {
        background: #00aeec;
        border-color: #00aeec;
        color: #fff;
      }
      #${DYN_TOOLBAR_ID} .bb-dyn-brand {
        font-weight: 700;
        color: #fb7299;
        margin-right: 4px;
      }
    `);
  }

  return chunks.join('\n');
}

function getDynamicItemKey(el: Element): string {
  const existing = el.getAttribute('data-bb-dyn-id');
  if (existing) return existing;

  // Try to derive a stable ID from video/opus links or timestamp+author inside the card
  const link = el.querySelector<HTMLAnchorElement>(
    'a[href*="/video/BV"], a[href*="/opus/"], a[href*="t.bilibili.com/"]',
  );
  if (link?.href) {
    const match = link.href.match(/(BV[1-9A-HJ-NP-Za-km-z]{10}|\/opus\/\d+|t\.bilibili\.com\/\d+)/i);
    if (match) {
      el.setAttribute('data-bb-dyn-id', match[1]);
      return match[1];
    }
  }

  const author = el.querySelector('.bili-dyn-title__text')?.textContent?.trim() || '';
  const time = el.querySelector('.bili-dyn-time')?.textContent?.trim() || '';
  const snippet = (el.textContent || '').trim().slice(0, 48);
  const fallbackKey = `${author}|${time}|${snippet}`;
  el.setAttribute('data-bb-dyn-id', fallbackKey);
  return fallbackKey;
}

function decorateHomeCards(config: BetterBilConfig): void {
  if (!config.enabled || !config.feedRefactor.enabled) return;

  const dedupeOn = config.feedRefactor.homeDedupeEnabled;
  const ttlHours = config.feedRefactor.homeDedupeTtlHours;

  if (!dedupeOn) {
    document.querySelectorAll<HTMLElement>('[data-bb-deduped="1"]').forEach((el) => {
      el.removeAttribute('data-bb-deduped');
      el.removeAttribute('data-bb-dedupe-checked');
      el.style.display = '';
    });
  } else if (!priorSeenSnapshotted) {
    initialPriorSeen = loadSeenHomeMap(ttlHours);
    priorSeenSnapshotted = true;
  }

  const blockedNames = new Set(
    config.feedRefactor.homeBlockedUps.map((u) => u.name.trim().toLowerCase()).filter(Boolean),
  );
  const blockedMids = new Set(config.feedRefactor.homeBlockedUps.map((u) => u.mid).filter(Boolean));

  const cards = Array.from(document.querySelectorAll<HTMLElement>('.bili-video-card'));
  const seenInCurrentDom = new Set<string>();
  const newlySeenSsrKeys: string[] = [];
  let dedupedDelta = 0;

  // Count how many cards are currently visible so SSR dedupe never blanks the entire viewport
  let visibleCount = cards.filter((card) => {
    const outer = (card.closest('.feed-card') || card) as HTMLElement;
    return outer.style.display !== 'none';
  }).length;

  for (const card of cards) {
    const outer = (card.closest('.feed-card') || card) as HTMLElement;

    const ownerEl = card.querySelector<HTMLAnchorElement>('.bili-video-card__info--owner');
    const nameEl = card.querySelector<HTMLElement>('.bili-video-card__info--author');
    const ownerName = nameEl?.textContent?.trim() || ownerEl?.textContent?.trim() || '';
    const midMatch = ownerEl?.href?.match(/space\.bilibili\.com\/(\d+)/);
    const ownerMid = midMatch ? midMatch[1] : '';

    if (
      (ownerMid && blockedMids.has(ownerMid)) ||
      (ownerName && blockedNames.has(ownerName.toLowerCase()))
    ) {
      if (outer.style.display !== 'none') {
        outer.style.display = 'none';
        visibleCount -= 1;
      }
      continue;
    }

    // Homepage DOM deduplication:
    // - Cross-refresh dedupe & full-page backfill is handled cleanly at API level in MAIN world
    //   so Bilibili's infinite scroll & "换一换" pagination always receives full batches.
    // - Here we deduplicate exact same-page DOM duplicates AND record SSR cards into seenMap,
    //   and properly un-hide slots when Vue reuses a DOM node for a fresh video!
    if (dedupeOn) {
      const videoKey = extractCardVideoKey(card);
      if (videoKey) {
        const isDuplicateOnPage = seenInCurrentDom.has(videoKey);

        if (isDuplicateOnPage) {
          if (outer.style.display !== 'none') {
            outer.style.display = 'none';
            outer.setAttribute('data-bb-deduped', '1');
            visibleCount -= 1;
            if (outer.getAttribute('data-bb-dedupe-checked') !== '1') {
              outer.setAttribute('data-bb-dedupe-checked', '1');
              dedupedDelta += 1;
            }
          }
          continue;
        }

        // If Vue reused a previously hidden slot for a fresh video, restore visibility!
        if (outer.getAttribute('data-bb-deduped') === '1') {
          outer.removeAttribute('data-bb-deduped');
          outer.removeAttribute('data-bb-dedupe-checked');
          outer.style.display = '';
          visibleCount += 1;
        }

        seenInCurrentDom.add(videoKey);
        if (!apiApprovedHomeKeys.has(videoKey) && !ssrReportedHomeKeys.has(videoKey)) {
          ssrReportedHomeKeys.add(videoKey);
          newlySeenSsrKeys.push(videoKey);
        }
      }
    }

    if (!config.feedRefactor.homeCleanLayout) continue;
    if (!ownerName || card.querySelector('.bb-card-quick-block')) continue;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bb-card-quick-block';
    btn.textContent = `屏蔽 ${ownerName.slice(0, 6)}`;
    btn.title = `将 UP 主「${ownerName}」加入 BetterBil 本地屏蔽列表`;
    btn.addEventListener('click', async (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      const next = await updateConfig((draft) => {
        const exists = draft.feedRefactor.homeBlockedUps.some(
          (u) => (ownerMid && u.mid === ownerMid) || u.name === ownerName,
        );
        if (!exists) {
          draft.feedRefactor.homeBlockedUps.push({ mid: ownerMid, name: ownerName });
        }
      });
      outer.style.display = 'none';
      configChangeCallback?.(next);
    });
    card.appendChild(btn);
  }

  if (newlySeenSsrKeys.length > 0) {
    const now = Date.now();
    if (ttlHours > 0) {
      const merged = loadSeenHomeMap(ttlHours, now);
      for (const k of newlySeenSsrKeys) {
        if (!merged.has(k)) merged.set(k, now);
      }
      saveSeenHomeMap(merged, ttlHours, now);
    }
    sendToMain({ type: 'HOME_SEEN_ADD', keys: newlySeenSsrKeys });
  }

  if (dedupedDelta > 0) {
    homeDedupeDeltaCallback?.(dedupedDelta);
  }
}

function renderDynamicToolbar(config: BetterBilConfig): void {
  if (!config.enabled || !config.feedRefactor.enabled) {
    document.getElementById(DYN_TOOLBAR_ID)?.remove();
    return;
  }

  const tabsAnchor = document.querySelector('.bili-dyn-list-tabs');
  const listRoot = document.querySelector('.bili-dyn-list, .bili-dyn-home--member > main');
  if (!tabsAnchor && !listRoot) return;

  let bar = document.getElementById(DYN_TOOLBAR_ID);
  if (!bar) {
    bar = document.createElement('div');
    bar.id = DYN_TOOLBAR_ID;
    if (tabsAnchor?.parentElement) {
      tabsAnchor.parentElement.insertBefore(bar, tabsAnchor);
    } else if (listRoot) {
      listRoot.prepend(bar);
    }
  }

  const toggleFlag = async (
    key:
      | 'dynamicVideoGridMode'
      | 'dynamicOnlyUnread'
      | 'dynamicHideLottery'
      | 'dynamicHideCommerce',
  ) => {
    const next = await updateConfig((draft) => {
      draft.feedRefactor[key] = !draft.feedRefactor[key];
    });
    configChangeCallback?.(next);
  };

  bar.innerHTML = '';

  const left = document.createElement('div');
  left.className = 'bb-dyn-group';
  const brand = document.createElement('span');
  brand.className = 'bb-dyn-brand';
  brand.textContent = 'BetterBil 动态增强';
  left.appendChild(brand);

  const buttons: Array<{ label: string; active: boolean; onClick: () => void }> = [
    {
      label: config.feedRefactor.dynamicVideoGridMode ? '视频网格视图：开' : '视频网格视图',
      active: config.feedRefactor.dynamicVideoGridMode,
      onClick: () => void toggleFlag('dynamicVideoGridMode'),
    },
    {
      label: config.feedRefactor.dynamicOnlyUnread ? '仅看未读：开' : '仅看未读',
      active: config.feedRefactor.dynamicOnlyUnread,
      onClick: () => void toggleFlag('dynamicOnlyUnread'),
    },
    {
      label: config.feedRefactor.dynamicHideLottery ? '屏蔽抽奖：开' : '屏蔽抽奖',
      active: config.feedRefactor.dynamicHideLottery,
      onClick: () => void toggleFlag('dynamicHideLottery'),
    },
    {
      label: config.feedRefactor.dynamicHideCommerce ? '屏蔽带货：开' : '屏蔽带货',
      active: config.feedRefactor.dynamicHideCommerce,
      onClick: () => void toggleFlag('dynamicHideCommerce'),
    },
  ];

  for (const spec of buttons) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = spec.label;
    if (spec.active) btn.classList.add('active');
    btn.addEventListener('click', spec.onClick);
    left.appendChild(btn);
  }

  const right = document.createElement('div');
  right.className = 'bb-dyn-group';

  const markAllBtn = document.createElement('button');
  markAllBtn.type = 'button';
  markAllBtn.textContent = '一键全部已读';
  markAllBtn.addEventListener('click', () => {
    const items = document.querySelectorAll('.bili-dyn-list__item');
    items.forEach((item) => {
      const key = getDynamicItemKey(item);
      readDynamicIds.add(key);
      item.setAttribute('data-bb-read', '1');
    });
    void persistReadDynamics();
  });

  const clearReadBtn = document.createElement('button');
  clearReadBtn.type = 'button';
  clearReadBtn.textContent = '重置已读';
  clearReadBtn.addEventListener('click', () => {
    readDynamicIds.clear();
    document.querySelectorAll('.bili-dyn-list__item[data-bb-read]').forEach((item) => {
      item.removeAttribute('data-bb-read');
    });
    void persistReadDynamics();
  });

  right.appendChild(markAllBtn);
  right.appendChild(clearReadBtn);

  bar.appendChild(left);
  bar.appendChild(right);
}

function attachDynamicReadTracking(config: BetterBilConfig): void {
  readObserver?.disconnect();
  readObserver = null;

  if (!config.enabled || !config.feedRefactor.enabled || !config.feedRefactor.dynamicTrackRead) {
    return;
  }

  const pendingTimers = new WeakMap<Element, number>();

  readObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const el = entry.target;
        if (entry.isIntersecting) {
          if (el.getAttribute('data-bb-read') === '1') continue;
          const t = window.setTimeout(() => {
            const key = getDynamicItemKey(el);
            readDynamicIds.add(key);
            el.setAttribute('data-bb-read', '1');
            void persistReadDynamics();
          }, 1600);
          pendingTimers.set(el, t);
        } else {
          const t = pendingTimers.get(el);
          if (t) {
            window.clearTimeout(t);
            pendingTimers.delete(el);
          }
        }
      }
    },
    { threshold: 0.6 },
  );

  const items = document.querySelectorAll('.bili-dyn-list__item');
  items.forEach((item) => {
    const key = getDynamicItemKey(item);
    if (readDynamicIds.has(key)) {
      item.setAttribute('data-bb-read', '1');
    } else {
      readObserver?.observe(item);
    }
  });
}

function setupObservers(config: BetterBilConfig, pageType: BiliPageType): void {
  domObserver?.disconnect();
  domObserver = null;

  if (!config.enabled || !config.feedRefactor.enabled) return;

  const observeTarget = document.body || document.documentElement;
  if (!observeTarget) return;

  if (pageType === 'home') {
    decorateHomeCards(config);
    domObserver = new MutationObserver(() => {
      if (latestConfig) decorateHomeCards(latestConfig);
    });
    domObserver.observe(observeTarget, { childList: true, subtree: true });
  } else if (pageType === 'dynamic') {
    void loadReadDynamics().then(() => {
      if (!latestConfig) return;
      renderDynamicToolbar(latestConfig);
      attachDynamicReadTracking(latestConfig);
    });
    domObserver = new MutationObserver(() => {
      if (!latestConfig) return;
      if (!document.getElementById(DYN_TOOLBAR_ID)) {
        renderDynamicToolbar(latestConfig);
      }
      attachDynamicReadTracking(latestConfig);
    });
    domObserver.observe(observeTarget, { childList: true, subtree: true });
  }
}

export const feedRefactorIsolatedModule: IsolatedModule = {
  id: 'feed-refactor',

  init(config, pageType) {
    latestConfig = config;
    this.onConfigChange?.(config, pageType);
  },

  onConfigChange(config, pageType) {
    latestConfig = config;
    const css = buildFeedRefactorCss(config, pageType);
    if (css) {
      injectStyleSheet(FEED_STYLE_ID, css);
    } else {
      removeStyleSheet(FEED_STYLE_ID);
    }
    if (pageType === 'dynamic') {
      renderDynamicToolbar(config);
    } else {
      document.getElementById(DYN_TOOLBAR_ID)?.remove();
    }
    setupObservers(config, pageType);
  },

  onNavigate(config, pageType) {
    if (pageType === 'home') {
      priorSeenSnapshotted = false;
      apiApprovedHomeKeys.clear();
      ssrReportedHomeKeys.clear();
    }
    this.onConfigChange?.(config, pageType);
  },

  destroy() {
    removeStyleSheet(FEED_STYLE_ID);
    document.getElementById(DYN_TOOLBAR_ID)?.remove();
    domObserver?.disconnect();
    readObserver?.disconnect();
  },
};
