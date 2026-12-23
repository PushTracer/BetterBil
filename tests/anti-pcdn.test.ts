import { describe, expect, it } from 'vitest';
import {
  classifyCdnUrl,
  isP2pSignalingUrl,
  sanitizeMediaUrlGroup,
  sanitizePlayUrlPayload,
} from '../src/modules/anti-pcdn/pcdn-utils';

describe('Anti-PCDN utilities', () => {
  it('classifies MCDN, PCDN, raw IP, and UPOS URLs accurately', () => {
    expect(classifyCdnUrl('https://xy112x1x2x3xy.mcdn.bilivideo.cn:4483/v1/resource/test.m4s')).toBe('mcdn');
    expect(classifyCdnUrl('https://node01.szbdyd.com/video/1.m4s')).toBe('pcdn');
    expect(classifyCdnUrl('https://114.114.114.114:4480/live/stream.flv')).toBe('pcdn');
    expect(classifyCdnUrl('https://upos-sz-mirrorcos.bilivideo.com/upgcxcode/test.m4s')).toBe('upos');
    expect(classifyCdnUrl('https://cn-gdgz-cm-01-01.bilivideo.com/upgcxcode/test.m4s')).toBe('upos');
  });

  it('identifies P2P signaling WebSocket URLs', () => {
    expect(isP2pSignalingUrl('wss://tracker.bilibili.com/p2p-tracker/room')).toBe(true);
    expect(isP2pSignalingUrl('wss://xy1.mcdn.bilivideo.cn:4483/ws')).toBe(true);
    expect(isP2pSignalingUrl('wss://broadcastlv.chat.bilibili.com/sub')).toBe(false);
  });

  it('promotes clean UPOS backup and keeps bad URL at the tail as fallback', () => {
    const res = sanitizeMediaUrlGroup(
      'https://xy1.mcdn.bilivideo.cn:4483/upgcxcode/a.m4s?token=123',
      [
        'https://p1.szbdyd.com/upgcxcode/a.m4s?token=123',
        'https://upos-sz-mirrorali.bilivideo.com/upgcxcode/a.m4s?token=123',
      ],
      'auto',
      '',
    );

    expect(res.replacedCount).toBe(1);
    expect(res.baseUrl).toBe('https://upos-sz-mirrorali.bilivideo.com/upgcxcode/a.m4s?token=123');
    expect(res.selectedType).toBe('upos');
    expect(res.backupUrls[res.backupUrls.length - 1]).toContain('mcdn.bilivideo.cn');
  });

  it('rewrites host to preferred UPOS CDN when all provided URLs are PCDN/MCDN', () => {
    const res = sanitizeMediaUrlGroup(
      'https://xy1.mcdn.bilivideo.cn:4483/upgcxcode/a.m4s?e=999',
      [],
      'upos-sz-mirrorhw.bilivideo.com',
      '',
    );

    expect(res.replacedCount).toBe(1);
    expect(res.baseUrl).toBe('https://upos-sz-mirrorhw.bilivideo.com/upgcxcode/a.m4s?e=999');
    expect(res.backupUrls).toContain('https://xy1.mcdn.bilivideo.cn:4483/upgcxcode/a.m4s?e=999');
  });

  it('sanitizes live playinfo by disabling p2p_data and moving bad hosts behind UPOS hosts', () => {
    const payload = {
      data: {
        playurl_info: {
          playurl: {
            p2p_data: { p2p: true, p2p_type: 2, m_p2p: true, m_servers: ['1.2.3.4'] },
            stream: [
              {
                format: [
                  {
                    codec: [
                      {
                        url_info: [
                          { host: 'https://xy1.mcdn.bilivideo.cn:4483' },
                          { host: 'https://d1--cn-gotcha04.bilivideo.com' },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
    };

    const res = sanitizePlayUrlPayload(payload, {
      replacePcdnNodes: true,
      stripP2pParams: true,
      preferredCdn: 'auto',
      customCdnHost: '',
    });

    expect(res.replacedCount).toBe(1);
    expect(payload.data.playurl_info.playurl.p2p_data.p2p).toBe(false);
    expect(payload.data.playurl_info.playurl.p2p_data.p2p_type).toBe(0);
    expect(payload.data.playurl_info.playurl.stream[0].format[0].codec[0].url_info[0].host).toBe(
      'https://d1--cn-gotcha04.bilivideo.com',
    );
  });

  it('does NOT rewrite MCDN-only /v1/resource/ paths to UPOS (prevents 404 stutter loops)', () => {
    const mcdnOnly = 'https://xy112x1x2x3xy.mcdn.bilivideo.cn:4483/v1/resource/12345.m4s?gen=mcdn';
    const res = sanitizeMediaUrlGroup(mcdnOnly, [], 'auto', '');
    expect(res.replacedCount).toBe(0);
    expect(res.baseUrl).toBe(mcdnOnly);
  });

  it('ranks regional ISP edge and Ali/COS mirrors ahead of congested mirrorhw nodes', () => {
    const res = sanitizeMediaUrlGroup(
      'https://xy1.mcdn.bilivideo.cn:4483/v1/resource/999.m4s?gen=mcdn',
      [
        'https://upos-sz-mirrorhwo1.bilivideo.com/upgcxcode/999.m4s',
        'https://upos-sz-mirrorali.bilivideo.com/upgcxcode/999.m4s',
        'https://cn-gdgz-cm-01-01.bilivideo.com/upgcxcode/999.m4s',
      ],
      'auto',
      '',
    );
    expect(res.replacedCount).toBe(1);
    expect(res.baseUrl).toBe('https://cn-gdgz-cm-01-01.bilivideo.com/upgcxcode/999.m4s');
    expect(res.backupUrls[0]).toBe('https://upos-sz-mirrorali.bilivideo.com/upgcxcode/999.m4s');
  });
});
