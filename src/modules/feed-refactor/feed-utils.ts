import type { HomeHistoryItem } from '../../core/bridge';
import type { BetterBilConfig } from '../../core/config';

export interface KeywordMatcher {
  raw: string;
  test: (text: string) => boolean;
}

export function compileKeywordMatchers(keywords: string[]): KeywordMatcher[] {
  const matchers: KeywordMatcher[] = [];
  for (const raw of keywords) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const regexMatch = trimmed.match(/^\/(.+)\/([gimsuy]*)$/);
    if (regexMatch) {
      try {
        const re = new RegExp(regexMatch[1], regexMatch[2] || 'i');
        matchers.push({ raw: trimmed, test: (text) => re.test(text) });
        continue;
      } catch {
        // Invalid regex: fall back to literal substring match
      }
    }
    const lower = trimmed.toLowerCase();
    matchers.push({
      raw: trimmed,
      test: (text) => text.toLowerCase().includes(lower),
    });
  }
  return matchers;
}

export interface HomeFeedFilterResult {
  removedCount: number;
  capturedHistory: HomeHistoryItem[];
}

export function filterHomeFeedPayload(
  payload: unknown,
  config: BetterBilConfig['feedRefactor'],
): HomeFeedFilterResult {
  if (!payload || typeof payload !== 'object') {
    return { removedCount: 0, capturedHistory: [] };
  }
  const data = (payload as Record<string, unknown>).data as Record<string, unknown> | undefined;
  if (!data || !Array.isArray(data.item)) {
    return { removedCount: 0, capturedHistory: [] };
  }

  const keywordMatchers = compileKeywordMatchers(config.homeBlockKeywords);
  const blockedMids = new Set(config.homeBlockedUps.map((u) => String(u.mid).trim()).filter(Boolean));
  const blockedNames = new Set(
    config.homeBlockedUps.map((u) => u.name.trim().toLowerCase()).filter(Boolean),
  );

  const kept: unknown[] = [];
  const capturedHistory: HomeHistoryItem[] = [];
  const now = Date.now();
  let removedCount = 0;

  for (const entry of data.item) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const goto = String(item.goto || 'av').toLowerCase();

    // Remove non-video noise cards in clean layout mode
    if (config.homeCleanLayout && goto !== 'av' && goto !== 'ogv') {
      removedCount += 1;
      continue;
    }

    const title = String(item.title || '');
    const duration = Number(item.duration || 0);
    const stat = (item.stat || {}) as Record<string, unknown>;
    const views = Number(stat.view || 0);
    const owner = (item.owner || {}) as Record<string, unknown>;
    const ownerMid = String(owner.mid || '');
    const ownerName = String(owner.name || '');

    if (config.homeMinDurationSec > 0 && duration > 0 && duration < config.homeMinDurationSec) {
      removedCount += 1;
      continue;
    }
    if (config.homeMinViews > 0 && views >= 0 && views < config.homeMinViews) {
      removedCount += 1;
      continue;
    }
    if (ownerMid && blockedMids.has(ownerMid)) {
      removedCount += 1;
      continue;
    }
    if (ownerName && blockedNames.has(ownerName.toLowerCase())) {
      removedCount += 1;
      continue;
    }
    if (keywordMatchers.length > 0 && keywordMatchers.some((m) => m.test(title) || m.test(ownerName))) {
      removedCount += 1;
      continue;
    }

    kept.push(item);

    if (config.homeEnableHistory && typeof item.bvid === 'string' && item.bvid) {
      capturedHistory.push({
        bvid: item.bvid,
        title,
        pic: String(item.pic || ''),
        ownerName,
        ownerMid,
        duration,
        views,
        uri: String(item.uri || `https://www.bilibili.com/video/${item.bvid}`),
        capturedAt: now,
      });
    }
  }

  data.item = kept;
  return { removedCount, capturedHistory };
}

const LOTTERY_TEXT_REGEX = /互动抽奖|转发抽奖|评论抽奖|预约抽奖|揪\d+位|抽\d+位/;

function collectDynamicText(item: Record<string, unknown>): string {
  const modules = item.modules as Record<string, unknown> | undefined;
  const dyn = modules?.module_dynamic as Record<string, unknown> | undefined;
  const parts: string[] = [];

  const desc = dyn?.desc as Record<string, unknown> | undefined;
  if (typeof desc?.text === 'string') parts.push(desc.text);

  const major = dyn?.major as Record<string, unknown> | undefined;
  if (major) {
    const archive = major.archive as Record<string, unknown> | undefined;
    if (typeof archive?.title === 'string') parts.push(archive.title);
    const opus = major.opus as Record<string, unknown> | undefined;
    const summary = opus?.summary as Record<string, unknown> | undefined;
    if (typeof summary?.text === 'string') parts.push(summary.text);
  }

  const orig = item.orig as Record<string, unknown> | undefined;
  if (orig) {
    parts.push(collectDynamicText(orig));
  }

  return parts.join(' ');
}

function isLotteryDynamic(item: Record<string, unknown>, fullText: string): boolean {
  const modules = item.modules as Record<string, unknown> | undefined;
  const dyn = modules?.module_dynamic as Record<string, unknown> | undefined;
  const additional = dyn?.additional as Record<string, unknown> | undefined;

  if (additional?.type === 'ADDITIONAL_TYPE_LOTTERY') return true;

  const desc = dyn?.desc as Record<string, unknown> | undefined;
  if (Array.isArray(desc?.rich_text_nodes)) {
    const hasLotteryNode = desc.rich_text_nodes.some(
      (n) => (n as Record<string, unknown>)?.type === 'RICH_TEXT_NODE_TYPE_LOTTERY',
    );
    if (hasLotteryNode) return true;
  }

  const orig = item.orig as Record<string, unknown> | undefined;
  if (orig && isLotteryDynamic(orig, '')) return true;

  return LOTTERY_TEXT_REGEX.test(fullText);
}

function isCommerceDynamic(item: Record<string, unknown>): boolean {
  const modules = item.modules as Record<string, unknown> | undefined;
  const dyn = modules?.module_dynamic as Record<string, unknown> | undefined;
  const additional = dyn?.additional as Record<string, unknown> | undefined;

  if (
    additional?.type === 'ADDITIONAL_TYPE_GOODS' ||
    additional?.type === 'ADDITIONAL_TYPE_RESERVE' ||
    additional?.type === 'ADDITIONAL_TYPE_MATCH'
  ) {
    // Allow reserve only if it's not a commercial/goods reserve? Typically goods is pure ad.
    if (additional.type === 'ADDITIONAL_TYPE_GOODS') return true;
    if (additional.type === 'ADDITIONAL_TYPE_RESERVE') {
      const reserve = additional.reserve as Record<string, unknown> | undefined;
      if (reserve && Number(reserve.stype) === 10) return true; // commercial reserve
    }
  }

  const major = dyn?.major as Record<string, unknown> | undefined;
  if (major?.type === 'MAJOR_TYPE_GOODS') return true;

  const desc = dyn?.desc as Record<string, unknown> | undefined;
  if (Array.isArray(desc?.rich_text_nodes)) {
    const hasGoodsNode = desc.rich_text_nodes.some(
      (n) => (n as Record<string, unknown>)?.type === 'RICH_TEXT_NODE_TYPE_GOODS',
    );
    if (hasGoodsNode) return true;
  }

  const orig = item.orig as Record<string, unknown> | undefined;
  if (orig && isCommerceDynamic(orig)) return true;

  return false;
}

export interface DynamicFeedFilterResult {
  removedCount: number;
  keptIds: string[];
}

export function filterDynamicFeedPayload(
  payload: unknown,
  config: BetterBilConfig['feedRefactor'],
): DynamicFeedFilterResult {
  if (!payload || typeof payload !== 'object') {
    return { removedCount: 0, keptIds: [] };
  }
  const data = (payload as Record<string, unknown>).data as Record<string, unknown> | undefined;
  if (!data || !Array.isArray(data.items)) {
    return { removedCount: 0, keptIds: [] };
  }

  const keywordMatchers = compileKeywordMatchers(config.homeBlockKeywords);
  const blockedMids = new Set(config.homeBlockedUps.map((u) => String(u.mid).trim()).filter(Boolean));

  const kept: unknown[] = [];
  const keptIds: string[] = [];
  let removedCount = 0;

  for (const entry of data.items) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const dynType = String(item.type || '');
    const modules = item.modules as Record<string, unknown> | undefined;
    const author = modules?.module_author as Record<string, unknown> | undefined;
    const authorMid = String(author?.mid || '');
    const authorName = String(author?.name || '');

    if (authorMid && blockedMids.has(authorMid)) {
      removedCount += 1;
      continue;
    }
    if (config.dynamicHideRepost && dynType === 'DYNAMIC_TYPE_FORWARD') {
      removedCount += 1;
      continue;
    }
    if (
      config.dynamicHideLiveNotice &&
      (dynType === 'DYNAMIC_TYPE_LIVE_RCMD' || dynType === 'DYNAMIC_TYPE_LIVE')
    ) {
      removedCount += 1;
      continue;
    }

    const fullText = collectDynamicText(item);
    if (config.dynamicHideLottery && isLotteryDynamic(item, fullText)) {
      removedCount += 1;
      continue;
    }
    if (config.dynamicHideCommerce && isCommerceDynamic(item)) {
      removedCount += 1;
      continue;
    }
    if (keywordMatchers.length > 0 && keywordMatchers.some((m) => m.test(fullText) || m.test(authorName))) {
      removedCount += 1;
      continue;
    }

    kept.push(item);
    const idStr = String(item.id_str || '');
    if (idStr) keptIds.push(idStr);
  }

  data.items = kept;
  return { removedCount, keptIds };
}
