import { describe, expect, it } from 'vitest';
import {
  extractRoomQualitySnapshot,
  rewriteLivePlayInfoRequestQn,
  selectBestLiveQuality,
} from '../src/modules/live-quality/quality-utils';

describe('Live auto max quality utilities', () => {
  it('prefers true-original over Dolby in true-original strategy', () => {
    expect(
      selectBestLiveQuality([150, 250, 10000, 25000, 30000], {
        strategy: 'true-original',
        excludeDolby: false,
      }),
    ).toBe(25000);
  });

  it('prefers highest numeric qn in max-numeric strategy', () => {
    expect(
      selectBestLiveQuality([150, 10000, 25000, 30000], {
        strategy: 'max-numeric',
        excludeDolby: false,
      }),
    ).toBe(30000);
  });

  it('excludes Dolby when configured unless Dolby is the only option', () => {
    expect(
      selectBestLiveQuality([10000, 30000], {
        strategy: 'max-numeric',
        excludeDolby: true,
      }),
    ).toBe(10000);

    expect(
      selectBestLiveQuality([30000], {
        strategy: 'max-numeric',
        excludeDolby: true,
      }),
    ).toBe(30000);
  });

  it('extracts room quality snapshot from SSR __NEPTUNE_IS_MY_WAIFU__ structure', () => {
    const ssr = {
      roomInitRes: {
        data: {
          playurl_info: {
            playurl: {
              g_qn_desc: [
                { qn: 10000, desc: '原画' },
                { qn: 250, desc: '超清' },
              ],
              stream: [
                {
                  protocol_name: 'http_stream',
                  format: [
                    {
                      codec: [{ current_qn: 250, accept_qn: [10000, 400, 250, 150] }],
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    };

    const snap = extractRoomQualitySnapshot(ssr);
    expect(snap).not.toBeNull();
    expect(snap?.currentQn).toBe(250);
    expect(snap?.acceptQn).toContain(10000);
    expect(snap?.descMap[10000]).toBe('原画');
  });

  it('upgrades qn parameter on live playinfo request URLs', () => {
    const upgraded = rewriteLivePlayInfoRequestQn(
      'https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo?room_id=6&qn=0',
      10000,
    );
    expect(upgraded).toContain('qn=10000');
  });
});
