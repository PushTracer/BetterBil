import type { CodecPreference } from '../../core/config';

const AV1_REGEX = /\b(av01|av1)\b/i;
const HEVC_REGEX = /\b(hev1|hvc1|hevc|h265)\b/i;

export function shouldAllowMimeCodec(mimeType: string, pref: CodecPreference): boolean {
  if (pref === 'default' || !mimeType) return true;
  if (pref === 'no-av1' || pref === 'hevc-prefer') {
    return !AV1_REGEX.test(mimeType);
  }
  if (pref === 'avc-only') {
    return !AV1_REGEX.test(mimeType) && !HEVC_REGEX.test(mimeType);
  }
  return true;
}

export function codecIdToLabel(codecid: number): string {
  if (codecid === 7) return 'AVC (H.264)';
  if (codecid === 12) return 'HEVC (H.265)';
  if (codecid === 13) return 'AV1';
  return `Codec ${codecid}`;
}

export function filterDashVideoTracks(
  payload: unknown,
  pref: CodecPreference,
): { activeCodecLabel: string } {
  let activeCodecLabel = '';
  if (pref === 'default' || !payload || typeof payload !== 'object') {
    return { activeCodecLabel };
  }

  const root = payload as Record<string, unknown>;
  const containers = [root.data, root.result, root].filter(
    (c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'),
  );

  for (const container of containers) {
    const dash = container.dash as Record<string, unknown> | undefined;
    if (!dash || !Array.isArray(dash.video) || dash.video.length === 0) continue;

    const tracks = dash.video as Array<Record<string, unknown>>;
    const byQuality = new Map<number, Array<Record<string, unknown>>>();

    for (const track of tracks) {
      const qid = Number(track.id || 0);
      const list = byQuality.get(qid) || [];
      list.push(track);
      byQuality.set(qid, list);
    }

    const filtered: Array<Record<string, unknown>> = [];
    for (const [, group] of byQuality) {
      let chosen = group;
      if (pref === 'no-av1') {
        const nonAv1 = group.filter((t) => Number(t.codecid) !== 13 && !AV1_REGEX.test(String(t.codecs || '')));
        if (nonAv1.length > 0) {
          // Prefer AVC (H.264, universal HW decode) ahead of HEVC to prevent software HEVC stutter
          chosen = [...nonAv1].sort((a, b) => {
            const aScore = Number(a.codecid) === 7 ? 0 : 1;
            const bScore = Number(b.codecid) === 7 ? 0 : 1;
            return aScore - bScore;
          });
        }
      } else if (pref === 'avc-only') {
        const avc = group.filter((t) => Number(t.codecid) === 7);
        if (avc.length > 0) {
          chosen = avc;
        } else {
          const nonAv1 = group.filter((t) => Number(t.codecid) !== 13);
          if (nonAv1.length > 0) chosen = nonAv1;
        }
      } else if (pref === 'hevc-prefer') {
        const nonAv1 = group.filter((t) => Number(t.codecid) !== 13);
        const pool = nonAv1.length > 0 ? nonAv1 : group;
        chosen = [...pool].sort((a, b) => {
          const aScore = Number(a.codecid) === 12 ? 0 : 1;
          const bScore = Number(b.codecid) === 12 ? 0 : 1;
          return aScore - bScore;
        });
      }
      filtered.push(...chosen);
    }

    dash.video = filtered;
    if (!activeCodecLabel && filtered.length > 0) {
      activeCodecLabel = codecIdToLabel(Number(filtered[0].codecid || 0));
    }
  }

  return { activeCodecLabel };
}
