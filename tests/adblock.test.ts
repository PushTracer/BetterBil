import { describe, expect, it } from 'vitest';
import {
  sanitizeCommentAds,
  sanitizeHomeFeedAds,
  sanitizePlayerPromo,
  sanitizeSearchPayload,
  sanitizeVideoRelatedAds,
} from '../src/modules/adblock/adblock-utils';

describe('Adblock L2 API sanitization utilities', () => {
  it('removes ad cards from homepage recommendation payload', () => {
    const payload = {
      data: {
        item: [
          { bvid: 'BV1ad', is_ad: true, title: '推广' },
          { bvid: 'BV1cm', uri: 'https://cm.bilibili.com/promo', title: '商业推广' },
          { bvid: 'BV1real', goto: 'av', title: '正常视频' },
        ],
      },
    };

    expect(sanitizeHomeFeedAds(payload)).toBe(2);
    expect(payload.data.item).toHaveLength(1);
    expect(payload.data.item[0].bvid).toBe('BV1real');
  });

  it('cleans search placeholder ads and promoted trending entries', () => {
    const defaultPayload = {
      data: { show_name: '某手游今日公测', name: '某手游', url: 'https://cm.bilibili.com/game' },
    };
    expect(
      sanitizeSearchPayload(defaultPayload, 'https://api.bilibili.com/x/web-interface/wbi/search/default'),
    ).toBe(1);
    expect(defaultPayload.data.url).toBe('');

    const squarePayload = {
      data: {
        trending: {
          list: [
            { keyword: '正常热搜', is_commercial: false },
            { keyword: '商业热搜', is_commercial: true },
          ],
        },
      },
    };
    expect(
      sanitizeSearchPayload(squarePayload, 'https://api.bilibili.com/x/web-interface/wbi/search/square'),
    ).toBe(1);
    expect(squarePayload.data.trending.list).toHaveLength(1);
  });

  it('cleans video related ad cards and commercial pinned comments', () => {
    const related = {
      data: [{ bvid: 'BV1ok' }, { bvid: 'BV1ad', ad_info: { creative_id: 123 } }],
    };
    expect(sanitizeVideoRelatedAds(related)).toBe(1);
    expect(related.data).toHaveLength(1);

    const comments = {
      data: {
        cm: { banner: 'ad' },
        top_replies: [
          {
            content: {
              jump_url: {
                'https://item.taobao.com/item.htm?id=1': { title: '点击领券下单' },
              },
            },
          },
          {
            content: {
              message: '置顶勘误：2分15秒处字幕打错了',
              jump_url: {},
            },
          },
        ],
      },
    };
    expect(sanitizeCommentAds(comments)).toBe(2);
    expect(comments.data.top_replies).toHaveLength(1);
  });

  it('clears player promo cards', () => {
    const playerV2 = {
      data: {
        operation_card: [{ id: 1 }],
        guide_attention: [{ id: 2 }, { id: 3 }],
      },
    };
    expect(sanitizePlayerPromo(playerV2)).toBe(3);
    expect(playerV2.data.operation_card).toEqual([]);
    expect(playerV2.data.guide_attention).toEqual([]);
  });
});
