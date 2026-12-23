import type { PreferredCdnHost } from '../../core/config';

export type CdnType = 'upos' | 'pcdn' | 'mcdn' | 'unknown';

export const UPOS_CDN_PRESETS: { host: Exclude<PreferredCdnHost, 'auto' | 'custom'>; label: string }[] = [
  { host: 'upos-sz-mirrorcos.bilivideo.com', label: '腾讯云 UPOS 镜像 (COS)' },
  { host: 'upos-sz-mirrorali.bilivideo.com', label: '阿里云 UPOS 镜像 (ALI)' },
  { host: 'upos-sz-mirrorhw.bilivideo.com', label: '华为云 UPOS 镜像 (HW)' },
  { host: 'upos-sz-estgoss.bilivideo.com', label: '阿里云 OSS 镜像 (OSS)' },
];

const DEFAULT_FALLBACK_UPOS = 'upos-sz-mirrorcos.bilivideo.com';

const MCDN_PATTERNS = [
  /\.mcdn\.bilivideo\.cn$/i,
  /\.mcdn\.bilivideo\.com$/i,
  /^xy\d+x\d+x\d+x\d+xy\./i,
];

const PCDN_PATTERNS = [
  /\.szbdyd\.com$/i,
  /\.xycdn\.com$/i,
  /\.pcdn\./i,
  /\.ovscdns\.com$/i,
  /\.jomodns\.com$/i,
  /\.hdslb\.com\.w\.kunlun/i,
  /^pcdn[-.]/i,
];

const P2P_SIGNALING_PATTERNS = [
  /p2p[-_]?tracker/i,
  /\/webrtc\//i,
  /mcdn\.bilivideo\.cn/i,
  /szbdyd\.com/i,
  /xycdn\.com/i,
  /^wss?:\/\/\d{1,3}(?:\.\d{1,3}){3}:\d{4,5}/i,
];

const IPV4_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;

export function classifyCdnUrl(rawUrl: string): CdnType {
  if (!rawUrl || typeof rawUrl !== 'string') return 'unknown';
  try {
    const parsed = new URL(rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl);
    const host = parsed.hostname.toLowerCase();
    const port = parsed.port;

    if (MCDN_PATTERNS.some((re) => re.test(host))) {
      return 'mcdn';
    }
    if (PCDN_PATTERNS.some((re) => re.test(host))) {
      return 'pcdn';
    }
    // Raw IP address, or non-standard high port on a non-bilivideo host is a strong PCDN signal
    if (
      IPV4_REGEX.test(host) ||
      (port && port !== '80' && port !== '443' && !host.endsWith('.bilivideo.com'))
    ) {
      return 'pcdn';
    }
    if (host.includes('upos-') || host.endsWith('.bilivideo.com') || host.endsWith('.akamaized.net')) {
      return 'upos';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Checks whether a media URL can safely have its hostname rewritten to a UPOS mirror.
 * MCDN-specific paths (`/v1/resource/...` or `gen=mcdn`) are ONLY valid on MCDN nodes;
 * rewriting their host to UPOS causes 404/403 on every video chunk and severe stuttering!
 */
export function isUposRewritableUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl);
    const path = parsed.pathname.toLowerCase();
    if (path.startsWith('/v1/resource/')) return false;
    if (parsed.searchParams.get('gen') === 'mcdn') return false;
    if (parsed.searchParams.get('os') === 'mcdn') return false;
    return path.includes('/upgcxcode/') || path.includes('/ds/') || parsed.searchParams.get('os') === 'upos';
  } catch {
    return false;
  }
}

/**
 * Ranks clean Bilibili CDN nodes so fast regional ISP edge nodes and major cloud mirrors
 * (Ali / COS) are preferred over commonly throttled mirrors like `mirrorhwo1`.
 */
export function scoreCleanCdnUrl(rawUrl: string): number {
  const host = extractHost(rawUrl).toLowerCase();
  if (!host) return 100;
  // 1. Official regional ISP edge cache (closest to user's province & ISP)
  if (/^cn-[a-z]+-[a-z]+-\d+-\d+\.bilivideo\.com$/.test(host)) return 10;
  // 2. Alibaba Cloud & Tencent Cloud UPOS mirrors (high throughput)
  if (host.includes('mirrorali') || host.includes('estgoss')) return 20;
  if (host.includes('mirrorcos') || host.includes('cosb')) return 25;
  // 3. Other UPOS / bilivideo nodes
  if (host.includes('mirrorhw')) return 45;
  if (host.includes('upos-')) return 35;
  if (host.endsWith('.bilivideo.com')) return 30;
  return 60;
}

export function isBadCdnUrl(rawUrl: string): boolean {
  const type = classifyCdnUrl(rawUrl);
  return type === 'pcdn' || type === 'mcdn';
}

export function isP2pSignalingUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  return P2P_SIGNALING_PATTERNS.some((re) => re.test(rawUrl));
}

export function resolveTargetCdnHost(
  preferredCdn: PreferredCdnHost,
  customCdnHost: string,
): string {
  if (preferredCdn === 'custom') {
    const trimmed = customCdnHost.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    if (trimmed && !isBadCdnUrl(`https://${trimmed}/`)) {
      return trimmed;
    }
  }
  if (preferredCdn !== 'auto' && preferredCdn !== 'custom') {
    return preferredCdn;
  }
  return DEFAULT_FALLBACK_UPOS;
}

export function rewriteUrlHost(rawUrl: string, targetHost: string): string {
  try {
    const parsed = new URL(rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl);
    parsed.hostname = targetHost;
    parsed.port = '';
    return parsed.href;
  } catch {
    return rawUrl;
  }
}

export interface SanitizedUrlGroup {
  baseUrl: string;
  backupUrls: string[];
  replacedCount: number;
  selectedHost: string;
  selectedType: CdnType;
}

export function sanitizeMediaUrlGroup(
  baseUrl: string,
  backupUrls: string[] | null | undefined,
  preferredCdn: PreferredCdnHost,
  customCdnHost: string,
): SanitizedUrlGroup {
  const backups = Array.isArray(backupUrls) ? backupUrls.filter((u): u is string => typeof u === 'string' && u.length > 0) : [];
  const targetHost = resolveTargetCdnHost(preferredCdn, customCdnHost);
  let replacedCount = 0;

  const cleanBackups: string[] = [];
  const badBackups: string[] = [];

  for (const url of backups) {
    if (isBadCdnUrl(url)) {
      badBackups.push(url);
    } else {
      cleanBackups.push(url);
    }
  }

  // Sort clean backups by CDN quality score (regional ISP edge -> Ali/COS -> other UPOS -> HW)
  cleanBackups.sort((a, b) => scoreCleanCdnUrl(a) - scoreCleanCdnUrl(b));

  let nextBaseUrl = baseUrl;
  const baseIsBad = isBadCdnUrl(baseUrl);

  if (baseIsBad) {
    if (preferredCdn === 'auto' && cleanBackups.length > 0) {
      // Promote the highest-ranked clean UPOS/regional backup URL
      replacedCount += 1;
      nextBaseUrl = cleanBackups.shift()!;
      badBackups.push(baseUrl);
    } else if (cleanBackups.length > 0 && preferredCdn !== 'auto') {
      // Rewrite a UPOS-compatible backup URL to the user's pinned mirror host
      const template = cleanBackups.find(isUposRewritableUrl) || cleanBackups[0];
      replacedCount += 1;
      nextBaseUrl = isUposRewritableUrl(template) ? rewriteUrlHost(template, targetHost) : template;
      badBackups.push(baseUrl);
    } else if (isUposRewritableUrl(baseUrl)) {
      // Safe to rewrite hostname because path/auth is UPOS-compatible
      replacedCount += 1;
      nextBaseUrl = rewriteUrlHost(baseUrl, targetHost);
      badBackups.push(baseUrl);
    }
    // Otherwise (MCDN-only `/v1/resource/` with zero UPOS backups): keep baseUrl intact
    // so we NEVER break playback with 404/403 segment retries!
  } else if (preferredCdn !== 'auto' && isUposRewritableUrl(baseUrl)) {
    // User explicitly pinned a specific CDN host
    const currentHost = extractHost(baseUrl);
    if (currentHost && currentHost !== targetHost && currentHost.includes('bilivideo')) {
      nextBaseUrl = rewriteUrlHost(baseUrl, targetHost);
      if (!cleanBackups.includes(baseUrl)) {
        cleanBackups.unshift(baseUrl);
      }
    }
  }

  // Deduplicate backup list: clean nodes first, original bad nodes at the tail as fallback
  const nextBackups: string[] = [];
  const seen = new Set<string>([nextBaseUrl]);
  for (const url of [...cleanBackups, ...badBackups]) {
    if (!seen.has(url)) {
      seen.add(url);
      nextBackups.push(url);
    }
  }

  return {
    baseUrl: nextBaseUrl,
    backupUrls: nextBackups,
    replacedCount,
    selectedHost: extractHost(nextBaseUrl),
    selectedType: classifyCdnUrl(nextBaseUrl),
  };
}

export function extractHost(rawUrl: string): string {
  try {
    return new URL(rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl).hostname;
  } catch {
    return '';
  }
}

export interface PlayUrlSanitizeResult {
  replacedCount: number;
  currentHost: string;
  currentType: CdnType;
}

function sanitizeMediaTrack(
  track: Record<string, unknown>,
  preferredCdn: PreferredCdnHost,
  customCdnHost: string,
  acc: PlayUrlSanitizeResult,
): void {
  const baseKey = typeof track.baseUrl === 'string' ? 'baseUrl' : typeof track.base_url === 'string' ? 'base_url' : null;
  if (!baseKey) return;

  const backupKey = Array.isArray(track.backupUrl)
    ? 'backupUrl'
    : Array.isArray(track.backup_url)
      ? 'backup_url'
      : baseKey === 'baseUrl'
        ? 'backupUrl'
        : 'backup_url';

  const result = sanitizeMediaUrlGroup(
    track[baseKey] as string,
    track[backupKey] as string[] | undefined,
    preferredCdn,
    customCdnHost,
  );

  track[baseKey] = result.baseUrl;
  track[backupKey] = result.backupUrls;
  // Keep twin snake_case / camelCase fields in sync if both exist
  if (baseKey === 'baseUrl' && typeof track.base_url === 'string') {
    track.base_url = result.baseUrl;
  } else if (baseKey === 'base_url' && typeof track.baseUrl === 'string') {
    track.baseUrl = result.baseUrl;
  }
  if (backupKey === 'backupUrl' && Array.isArray(track.backup_url)) {
    track.backup_url = result.backupUrls;
  } else if (backupKey === 'backup_url' && Array.isArray(track.backupUrl)) {
    track.backupUrl = result.backupUrls;
  }

  acc.replacedCount += result.replacedCount;
  if (!acc.currentHost && result.selectedHost) {
    acc.currentHost = result.selectedHost;
    acc.currentType = result.selectedType;
  }
}

function sanitizeLivePlayInfo(
  playurlInfo: Record<string, unknown>,
  replaceNodes: boolean,
  stripP2p: boolean,
  acc: PlayUrlSanitizeResult,
): void {
  const playurl = playurlInfo.playurl as Record<string, unknown> | undefined;
  if (!playurl) return;

  if (stripP2p && playurl.p2p_data && typeof playurl.p2p_data === 'object') {
    const p2p = playurl.p2p_data as Record<string, unknown>;
    p2p.p2p = false;
    p2p.p2p_type = 0;
    p2p.m_p2p = false;
    p2p.m_servers = null;
  }

  const streams = playurl.stream;
  if (!Array.isArray(streams)) return;

  for (const stream of streams) {
    const formats = (stream as Record<string, unknown>)?.format;
    if (!Array.isArray(formats)) continue;
    for (const fmt of formats) {
      const codecs = (fmt as Record<string, unknown>)?.codec;
      if (!Array.isArray(codecs)) continue;
      for (const codec of codecs) {
        const codecObj = codec as Record<string, unknown>;
        const urlInfos = codecObj?.url_info;
        if (!Array.isArray(urlInfos) || urlInfos.length === 0) continue;

        if (replaceNodes) {
          const clean: Record<string, unknown>[] = [];
          const bad: Record<string, unknown>[] = [];
          for (const info of urlInfos) {
            const hostStr = String((info as Record<string, unknown>)?.host || '');
            if (isBadCdnUrl(hostStr)) {
              bad.push(info as Record<string, unknown>);
            } else {
              clean.push(info as Record<string, unknown>);
            }
          }
          if (bad.length > 0 && clean.length > 0) {
            acc.replacedCount += bad.length;
            codecObj.url_info = [...clean, ...bad];
          }
        }

        const firstHost = String((codecObj.url_info as Record<string, unknown>[])[0]?.host || '');
        if (!acc.currentHost && firstHost) {
          acc.currentHost = extractHost(firstHost);
          acc.currentType = classifyCdnUrl(firstHost);
        }
      }
    }
  }
}

export function sanitizePlayUrlPayload(
  payload: unknown,
  options: {
    replacePcdnNodes: boolean;
    stripP2pParams: boolean;
    preferredCdn: PreferredCdnHost;
    customCdnHost: string;
  },
): PlayUrlSanitizeResult {
  const acc: PlayUrlSanitizeResult = {
    replacedCount: 0,
    currentHost: '',
    currentType: 'unknown',
  };

  if (!payload || typeof payload !== 'object') return acc;
  const root = payload as Record<string, unknown>;

  // Support standard API { data: ... }, Bangumi { result: ... }, and SSR __NEPTUNE_IS_MY_WAIFU__ { roomInitRes: { data: ... } }
  const containers: Record<string, unknown>[] = [];
  if (root.data && typeof root.data === 'object') containers.push(root.data as Record<string, unknown>);
  if (root.result && typeof root.result === 'object') containers.push(root.result as Record<string, unknown>);
  if (root.roomInitRes && typeof root.roomInitRes === 'object') {
    const rir = root.roomInitRes as Record<string, unknown>;
    if (rir.data && typeof rir.data === 'object') containers.push(rir.data as Record<string, unknown>);
  }
  if (containers.length === 0) containers.push(root);

  for (const container of containers) {
    // 1. Live playurl_info
    if (container.playurl_info && typeof container.playurl_info === 'object') {
      sanitizeLivePlayInfo(
        container.playurl_info as Record<string, unknown>,
        options.replacePcdnNodes,
        options.stripP2pParams,
        acc,
      );
    }

    // 2. Strip generic P2P flags
    if (options.stripP2pParams) {
      if ('p2p_type' in container) container.p2p_type = 0;
      if ('enable_p2p' in container) container.enable_p2p = false;
    }

    // 3. DASH streams (VOD & Bangumi)
    const dash = container.dash as Record<string, unknown> | undefined;
    if (dash && typeof dash === 'object' && options.replacePcdnNodes) {
      const lists: unknown[] = [dash.video, dash.audio];
      if (dash.dolby && typeof dash.dolby === 'object') {
        lists.push((dash.dolby as Record<string, unknown>).audio);
      }
      if (dash.flac && typeof dash.flac === 'object') {
        const flacAudio = (dash.flac as Record<string, unknown>).audio;
        if (flacAudio && typeof flacAudio === 'object') {
          sanitizeMediaTrack(flacAudio as Record<string, unknown>, options.preferredCdn, options.customCdnHost, acc);
        }
      }
      for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (item && typeof item === 'object') {
            sanitizeMediaTrack(item as Record<string, unknown>, options.preferredCdn, options.customCdnHost, acc);
          }
        }
      }
    }

    // 4. Legacy DURL streams
    const durls = container.durl;
    if (Array.isArray(durls) && options.replacePcdnNodes) {
      for (const entry of durls) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        if (typeof obj.url !== 'string') continue;
        const res = sanitizeMediaUrlGroup(
          obj.url,
          obj.backup_url as string[] | undefined,
          options.preferredCdn,
          options.customCdnHost,
        );
        obj.url = res.baseUrl;
        obj.backup_url = res.backupUrls;
        acc.replacedCount += res.replacedCount;
        if (!acc.currentHost && res.selectedHost) {
          acc.currentHost = res.selectedHost;
          acc.currentType = res.selectedType;
        }
      }
    }
  }

  return acc;
}
