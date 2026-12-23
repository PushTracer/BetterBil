import type { LiveProtocolPreference, LiveQualityStrategy } from '../../core/config';

export const LIVE_QN_LABELS: Record<number, string> = {
  30000: '杜比',
  25000: '真原画',
  20000: '4K',
  10000: '原画',
  400: '蓝光',
  250: '超清',
  150: '高清',
  80: '流畅',
};

// Priority order when user selects "真原画/原画优先" (prefers non-Dolby native original first)
const TRUE_ORIGINAL_PRIORITY = [25000, 20000, 10000, 30000, 400, 250, 150, 80];

export function formatLiveQn(qn: number, descMap?: Record<number, string>): string {
  if (descMap && descMap[qn]) return descMap[qn];
  return LIVE_QN_LABELS[qn] || `QN ${qn}`;
}

export function selectBestLiveQuality(
  acceptQn: number[],
  options: {
    strategy: LiveQualityStrategy;
    excludeDolby: boolean;
  },
): number | null {
  const unique = Array.from(
    new Set(acceptQn.filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)),
  );
  if (unique.length === 0) return null;

  let candidates = unique;
  if (options.excludeDolby && unique.length > 1) {
    const withoutDolby = unique.filter((qn) => qn !== 30000);
    if (withoutDolby.length > 0) {
      candidates = withoutDolby;
    }
  }

  if (options.strategy === 'max-numeric') {
    return candidates.sort((a, b) => b - a)[0] ?? null;
  }

  // strategy === 'true-original'
  for (const preferred of TRUE_ORIGINAL_PRIORITY) {
    if (candidates.includes(preferred)) {
      return preferred;
    }
  }
  return candidates.sort((a, b) => b - a)[0] ?? null;
}

export interface RoomQualitySnapshot {
  currentQn: number | null;
  acceptQn: number[];
  descMap: Record<number, string>;
}

export function extractRoomQualitySnapshot(
  payload: unknown,
  preferredProtocol: LiveProtocolPreference = 'auto',
): RoomQualitySnapshot | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;

  let data = root.data as Record<string, unknown> | undefined;
  if (!data && root.roomInitRes && typeof root.roomInitRes === 'object') {
    data = (root.roomInitRes as Record<string, unknown>).data as Record<string, unknown> | undefined;
  }
  if (!data || typeof data !== 'object') return null;

  const playurlInfo = data.playurl_info as Record<string, unknown> | undefined;
  const playurl = playurlInfo?.playurl as Record<string, unknown> | undefined;
  if (!playurl) return null;

  const descMap: Record<number, string> = {};
  const gQnDesc = playurl.g_qn_desc;
  if (Array.isArray(gQnDesc)) {
    for (const item of gQnDesc) {
      if (item && typeof item === 'object') {
        const qn = Number((item as Record<string, unknown>).qn);
        const desc = String((item as Record<string, unknown>).desc || '');
        if (qn > 0 && desc) descMap[qn] = desc;
      }
    }
  }

  const streams = playurl.stream;
  if (!Array.isArray(streams) || streams.length === 0) return null;

  // Prefer matching protocol if specified
  const orderedStreams =
    preferredProtocol === 'auto'
      ? streams
      : [
          ...streams.filter((s) => (s as Record<string, unknown>)?.protocol_name === preferredProtocol),
          ...streams.filter((s) => (s as Record<string, unknown>)?.protocol_name !== preferredProtocol),
        ];

  const acceptSet = new Set<number>();
  let currentQn: number | null = null;

  for (const stream of orderedStreams) {
    const formats = (stream as Record<string, unknown>)?.format;
    if (!Array.isArray(formats)) continue;
    for (const fmt of formats) {
      const codecs = (fmt as Record<string, unknown>)?.codec;
      if (!Array.isArray(codecs)) continue;
      for (const codec of codecs) {
        const obj = codec as Record<string, unknown>;
        if (currentQn === null && typeof obj.current_qn === 'number') {
          currentQn = obj.current_qn;
        }
        if (Array.isArray(obj.accept_qn)) {
          for (const qn of obj.accept_qn) {
            if (typeof qn === 'number' && qn > 0) acceptSet.add(qn);
          }
        }
      }
    }
  }

  if (acceptSet.size === 0) return null;
  return {
    currentQn,
    acceptQn: Array.from(acceptSet),
    descMap,
  };
}

export function rewriteLivePlayInfoRequestQn(rawUrl: string, targetQn: number): string {
  try {
    const parsed = new URL(rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl);
    const current = Number(parsed.searchParams.get('qn') || '0');
    // Only upgrade if request asks for 0 (default) or lower than known target
    if (current === 0 || (targetQn > 0 && current < targetQn)) {
      parsed.searchParams.set('qn', String(targetQn));
      return parsed.href;
    }
  } catch {
    // ignore
  }
  return rawUrl;
}
