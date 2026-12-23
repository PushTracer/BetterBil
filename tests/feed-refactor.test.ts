import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import {
  filterDynamicFeedPayload,
  filterHomeFeedPayload,
} from '../src/modules/feed-refactor/feed-utils';

describe('Homepage & Dynamic feed refactor filters', () => {
  it('filters homepage feed by duration, views, keywords/regex, and blocked UPs', () => {
    const config = {
      ...DEFAULT_CONFIG.feedRefactor,
      homeMinDurationSec: 60,
      homeMinViews: 1000,
      homeBlockKeywords: ['标题党', '/震惊|必看/i'],
      homeBlockedUps: [{ mid: '999', name: '营销号A' }],
    };

    const payload = {
      data: {
        item: [
          { bvid: 'BV1short00001', goto: 'av', title: '短视频', duration: 25, stat: { view: 50000 }, owner: { mid: '1', name: 'UP1' } },
          { bvid: 'BV1lowvw00002', goto: 'av', title: '冷门视频', duration: 180, stat: { view: 300 }, owner: { mid: '2', name: 'UP2' } },
          { bvid: 'BV1kw00000003', goto: 'av', title: '震惊！你必须知道', duration: 200, stat: { view: 5000 }, owner: { mid: '3', name: 'UP3' } },
          { bvid: 'BV1upblk00004', goto: 'av', title: '正常标题', duration: 300, stat: { view: 9000 }, owner: { mid: '999', name: '营销号A' } },
          { bvid: 'BV1good000005', goto: 'av', title: '深度技术解析', duration: 900, stat: { view: 85000 }, owner: { mid: '42', name: '优质UP' } },
        ],
      },
    };

    const res = filterHomeFeedPayload(payload, config);
    expect(res.removedCount).toBe(4);
    expect(payload.data.item).toHaveLength(1);
    expect(payload.data.item[0].bvid).toBe('BV1good000005');
    expect(res.capturedHistory).toHaveLength(1);
    expect(res.capturedHistory[0].ownerName).toBe('优质UP');
  });

  it('filters lottery, commerce, live notice, and repost items from dynamic feed', () => {
    const config = {
      ...DEFAULT_CONFIG.feedRefactor,
      dynamicHideLottery: true,
      dynamicHideCommerce: true,
      dynamicHideLiveNotice: true,
      dynamicHideRepost: true,
    };

    const payload = {
      data: {
        items: [
          {
            id_str: '1',
            type: 'DYNAMIC_TYPE_DRAW',
            modules: {
              module_author: { mid: '10', name: 'A' },
              module_dynamic: { additional: { type: 'ADDITIONAL_TYPE_LOTTERY' } },
            },
          },
          {
            id_str: '2',
            type: 'DYNAMIC_TYPE_WORD',
            modules: {
              module_author: { mid: '11', name: 'B' },
              module_dynamic: { additional: { type: 'ADDITIONAL_TYPE_GOODS' } },
            },
          },
          {
            id_str: '3',
            type: 'DYNAMIC_TYPE_LIVE_RCMD',
            modules: { module_author: { mid: '12', name: 'C' }, module_dynamic: {} },
          },
          {
            id_str: '4',
            type: 'DYNAMIC_TYPE_FORWARD',
            modules: { module_author: { mid: '13', name: 'D' }, module_dynamic: {} },
          },
          {
            id_str: '5',
            type: 'DYNAMIC_TYPE_AV',
            modules: {
              module_author: { mid: '14', name: '好UP' },
              module_dynamic: {
                major: { archive: { title: '新视频上线' } },
              },
            },
          },
        ],
      },
    };

    const res = filterDynamicFeedPayload(payload, config);
    expect(res.removedCount).toBe(4);
    expect(res.keptIds).toEqual(['5']);
    expect(payload.data.items).toHaveLength(1);
  });
});
