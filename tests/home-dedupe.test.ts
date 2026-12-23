import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearSeenHomeStorage,
  collectUnseenIntoPool,
  deduplicateHomeFeedPayload,
  extractCardVideoKey,
  extractHomeItemKey,
  loadSeenHomeMap,
  pruneSeenMap,
  saveSeenHomeMap,
} from '../src/modules/feed-refactor/dedupe-utils';
import {
  applyFreshItemsToStalePlans,
  findStaleVideoSlots,
} from '../src/modules/feed-refactor/vue-refresh-utils';

describe('Homepage recommendation deduplication', () => {
  beforeEach(() => {
    clearSeenHomeStorage();
  });

  it('extracts BV and AV keys from API items and DOM cards', () => {
    expect(extractHomeItemKey({ bvid: 'BV1AbcDefG12' })).toBe('BV1AbcDefG12');
    expect(extractHomeItemKey({ uri: 'https://www.bilibili.com/video/BV1XyZ123456/?spm=1' })).toBe(
      'BV1XyZ123456',
    );
    expect(extractHomeItemKey({ id: 987654 })).toBe('av987654');

    const card = document.createElement('div');
    card.innerHTML = `<a href="https://www.bilibili.com/video/BV1TestCard9/">Video</a>`;
    expect(extractCardVideoKey(card)).toBe('BV1TestCard9');
  });

  it('removes within-batch duplicates and previously seen videos across refreshes', () => {
    const now = 1_700_000_000_000;
    const seenMap = new Map<string, number>([['BV1OldSeen001', now - 3600_000]]);
    const sessionSeen = new Set<string>();

    const batch1 = {
      data: {
        item: [
          { bvid: 'BV1OldSeen001', title: '上次刷新看过的' },
          { bvid: 'BV1FreshVid02', title: '全新视频A' },
          { bvid: 'BV1FreshVid02', title: '同批次重复A' },
          { bvid: 'BV1FreshVid03', title: '全新视频B' },
        ],
      },
    };

    const res1 = deduplicateHomeFeedPayload(batch1, seenMap, sessionSeen, {
      ttlHours: 168,
      now,
    });
    expect(res1.dedupedCount).toBe(2);
    expect(res1.keptKeys).toEqual(['BV1FreshVid02', 'BV1FreshVid03']);
    expect(batch1.data.item).toHaveLength(2);

    // Next "换一换" batch returning BV1FreshVid02 again should be filtered out
    const batch2 = {
      data: {
        item: [
          { bvid: 'BV1FreshVid02', title: '上一批刚推过的' },
          { bvid: 'BV1BrandNew04', title: '全新视频C' },
        ],
      },
    };
    const res2 = deduplicateHomeFeedPayload(batch2, seenMap, sessionSeen, {
      ttlHours: 168,
      now: now + 5000,
    });
    expect(res2.dedupedCount).toBe(1);
    expect(res2.keptKeys).toEqual(['BV1BrandNew04']);
  });

  it('keeps a small safety fallback when an entire batch consists solely of duplicates', () => {
    const now = 1_700_000_000_000;
    const seenMap = new Map<string, number>([
      ['BV1Dup0000001', now - 10_000],
      ['BV1Dup0000002', now - 50_000],
      ['BV1Dup0000003', now - 30_000],
      ['BV1Dup0000004', now - 20_000],
    ]);
    const sessionSeen = new Set<string>();

    const payload = {
      data: {
        item: [
          { bvid: 'BV1Dup0000001' },
          { bvid: 'BV1Dup0000002' },
          { bvid: 'BV1Dup0000003' },
          { bvid: 'BV1Dup0000004' },
        ],
      },
    };

    const res = deduplicateHomeFeedPayload(payload, seenMap, sessionSeen, {
      ttlHours: 168,
      now,
      fallbackKeepCount: 2,
    });
    // Keeps 2 oldest-seen videos so the feed never renders blank
    expect(payload.data.item).toHaveLength(2);
    expect(res.keptKeys).toEqual(['BV1Dup0000002', 'BV1Dup0000003']);
    expect(res.dedupedCount).toBe(2);
  });

  it('persists, reloads, and expires entries according to TTL and max cap', () => {
    const now = 1_700_000_000_000;
    const map = new Map<string, number>([
      ['BV1Expired001', now - 25 * 3600_000],
      ['BV1Valid00002', now - 2 * 3600_000],
      ['BV1Valid00003', now - 1 * 3600_000],
    ]);

    saveSeenHomeMap(map, 24, now);
    const loaded = loadSeenHomeMap(24, now);
    expect(loaded.has('BV1Expired001')).toBe(false);
    expect(loaded.has('BV1Valid00002')).toBe(true);
    expect(loaded.has('BV1Valid00003')).toBe(true);

    // Max entry pruning evicts oldest first
    pruneSeenMap(loaded, 24, now, 1);
    expect(loaded.size).toBe(1);
    expect(loaded.has('BV1Valid00003')).toBe(true);
  });

  it('tops up removed duplicate slots from freshPool so batch size stays full', () => {
    const now = 1_700_000_000_000;
    const seenMap = new Map<string, number>([
      ['BV1DupItem01', now - 1000],
      ['BV1DupItem02', now - 1000],
    ]);
    const sessionSeen = new Set<string>();
    const freshPool: unknown[] = [];

    collectUnseenIntoPool(
      {
        data: {
          item: [
            { bvid: 'BV1DupItem01', title: '重复不入池' },
            { bvid: 'BV1PoolNew01', title: '池子新视频1' },
            { bvid: 'BV1PoolNew02', title: '池子新视频2' },
          ],
        },
      },
      seenMap,
      sessionSeen,
      freshPool,
      { ttlHours: 168, now },
    );
    expect(freshPool).toHaveLength(2);

    const payload = {
      data: {
        item: [
          { bvid: 'BV1DupItem01' },
          { bvid: 'BV1DupItem02' },
          { bvid: 'BV1FreshNow1' },
        ],
      },
    };

    const res = deduplicateHomeFeedPayload(payload, seenMap, sessionSeen, {
      ttlHours: 168,
      now,
      targetCount: 3,
      fallbackKeepCount: 1,
      freshPool,
    });

    expect(payload.data.item).toHaveLength(3);
    expect(res.keptKeys).toEqual(['BV1FreshNow1', 'BV1PoolNew01', 'BV1PoolNew02']);
    expect(res.dedupedCount).toBe(2);
    expect(freshPool).toHaveLength(0);
  });

  it('replaces all stale loaded rows in Vue feed arrays while keeping freshly refreshed top rows', () => {
    const combinedFeed = [
      { bvid: 'BV1NewTop001', title: '新顶部1' },
      { bvid: 'BV1NewTop002', title: '新顶部2' },
      { bvid: 'BV1StaleRow3', title: '旧第三排1' },
      { bvid: 'BV1StaleRow4', title: '旧第三排2' },
    ];
    const waterfallFeed = [
      { bvid: 'BV1StaleRow5', title: '旧第四排1' },
    ];

    const plans = findStaleVideoSlots(
      [combinedFeed, waterfallFeed],
      new Set(['BV1NewTop001', 'BV1NewTop002']),
    );
    expect(plans).toHaveLength(2);
    expect(plans[0].staleIndices).toEqual([2, 3]);
    expect(plans[1].staleIndices).toEqual([0]);

    const replaced = applyFreshItemsToStalePlans(
      plans,
      [
        { bvid: 'BV1FreshRep1', title: '替换1' },
        { bvid: 'BV1FreshRep2', title: '替换2' },
        { bvid: 'BV1FreshRep3', title: '替换3' },
      ],
      30,
    );

    expect(replaced).toBe(3);
    expect(combinedFeed.map((x) => x.bvid)).toEqual([
      'BV1NewTop001',
      'BV1NewTop002',
      'BV1FreshRep1',
      'BV1FreshRep2',
    ]);
    expect(waterfallFeed.map((x) => x.bvid)).toEqual(['BV1FreshRep3']);
  });
});
