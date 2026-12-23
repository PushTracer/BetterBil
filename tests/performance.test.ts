import { describe, expect, it } from 'vitest';
import {
  filterDashVideoTracks,
  shouldAllowMimeCodec,
} from '../src/modules/performance/codec-utils';
import { pruneChatContainer } from '../src/modules/performance/isolated';

describe('Performance optimization utilities', () => {
  it('filters MIME codec support according to user preference', () => {
    expect(shouldAllowMimeCodec('video/mp4; codecs="av01.0.08M.08"', 'no-av1')).toBe(false);
    expect(shouldAllowMimeCodec('video/mp4; codecs="avc1.640032"', 'no-av1')).toBe(true);
    expect(shouldAllowMimeCodec('video/mp4; codecs="hev1.1.6.L120.90"', 'avc-only')).toBe(false);
    expect(shouldAllowMimeCodec('video/mp4; codecs="hev1.1.6.L120.90"', 'hevc-prefer')).toBe(true);
    expect(shouldAllowMimeCodec('video/mp4; codecs="av01.0.08M.08"', 'default')).toBe(true);
  });

  it('removes AV1 tracks from DASH payload while preserving fallback if AV1 is sole track', () => {
    const payload = {
      data: {
        dash: {
          video: [
            { id: 80, codecid: 13, codecs: 'av01.0.08M.08' },
            { id: 80, codecid: 7, codecs: 'avc1.640032' },
            { id: 120, codecid: 13, codecs: 'av01.0.12M.10' },
          ],
        },
      },
    };

    const res = filterDashVideoTracks(payload, 'no-av1');
    expect(payload.data.dash.video).toEqual([
      { id: 80, codecid: 7, codecs: 'avc1.640032' },
      { id: 120, codecid: 13, codecs: 'av01.0.12M.10' },
    ]);
    expect(res.activeCodecLabel).toBe('AVC (H.264)');
  });

  it('prunes oldest live chat DOM nodes down to maxLiveChatItems', () => {
    const container = document.createElement('div');
    for (let i = 0; i < 50; i++) {
      const msg = document.createElement('div');
      msg.textContent = `msg-${i}`;
      container.appendChild(msg);
    }

    const removed = pruneChatContainer(container, 25);
    expect(removed).toBe(25);
    expect(container.children.length).toBe(25);
    expect(container.firstElementChild?.textContent).toBe('msg-25');
  });
});
