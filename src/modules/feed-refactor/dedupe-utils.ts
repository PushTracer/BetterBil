export const SEEN_HOME_STORAGE_KEY = '__betterbil_seen_home_v1__';
export const MAX_SEEN_HOME_ENTRIES = 2000;

const BVID_REGEX = /\b(BV[1-9A-HJ-NP-Za-km-z]{10,12})\b/;
const AVID_REGEX = /\/video\/(av\d+)/i;

export function extractHomeItemKey(item: unknown): string | null {
  if (!item || typeof item !== 'object') return null;
  const obj = item as Record<string, unknown>;

  if (typeof obj.bvid === 'string' && obj.bvid.trim()) {
    return obj.bvid.trim();
  }
  if (typeof obj.uri === 'string') {
    const bv = obj.uri.match(BVID_REGEX);
    if (bv) return bv[1];
    const av = obj.uri.match(AVID_REGEX);
    if (av) return av[1].toLowerCase();
  }
  if (typeof obj.id === 'number' && obj.id > 0) {
    return `av${obj.id}`;
  }
  if (typeof obj.id === 'string' && /^\d+$/.test(obj.id.trim())) {
    return `av${obj.id.trim()}`;
  }
  return null;
}

export function extractCardVideoKey(card: Element): string | null {
  const links = card.querySelectorAll<HTMLAnchorElement>('a[href]');
  for (const link of links) {
    const href = link.getAttribute('href') || link.href || '';
    const bv = href.match(BVID_REGEX);
    if (bv) return bv[1];
    const av = href.match(AVID_REGEX);
    if (av) return av[1].toLowerCase();
  }
  return null;
}

export function pruneSeenMap(
  map: Map<string, number>,
  ttlHours: number,
  now: number = Date.now(),
  maxEntries: number = MAX_SEEN_HOME_ENTRIES,
): void {
  if (ttlHours > 0) {
    const cutoff = now - ttlHours * 3600_000;
    for (const [k, ts] of map) {
      if (ts < cutoff) {
        map.delete(k);
      }
    }
  }

  if (map.size > maxEntries) {
    const sorted = Array.from(map.entries()).sort((a, b) => a[1] - b[1]);
    const excess = map.size - maxEntries;
    for (let i = 0; i < excess; i++) {
      map.delete(sorted[i][0]);
    }
  }
}

export function loadSeenHomeMap(
  ttlHours: number,
  now: number = Date.now(),
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null,
): Map<string, number> {
  const map = new Map<string, number>();
  if (!storage || ttlHours <= 0) return map;

  try {
    const raw = storage.getItem(SEEN_HOME_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return map;

    const cutoff = now - ttlHours * 3600_000;
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val) && val >= cutoff) {
        map.set(key, val);
      }
    }
    pruneSeenMap(map, ttlHours, now);
  } catch {
    // Ignore corrupt or inaccessible localStorage
  }
  return map;
}

export function saveSeenHomeMap(
  map: Map<string, number>,
  ttlHours: number,
  now: number = Date.now(),
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  if (!storage || ttlHours <= 0) return;
  try {
    pruneSeenMap(map, ttlHours, now);
    const obj: Record<string, number> = {};
    for (const [k, v] of map) {
      obj[k] = v;
    }
    storage.setItem(SEEN_HOME_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore quota errors
  }
}

export function clearSeenHomeStorage(
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  try {
    storage?.removeItem(SEEN_HOME_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function getSeenHomeCount(
  ttlHours: number,
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null,
): number {
  return loadSeenHomeMap(ttlHours, Date.now(), storage).size;
}

export interface DedupePayloadResult {
  dedupedCount: number;
  keptKeys: string[];
  originalCount: number;
  shortfall: number;
}

/**
 * Deduplicates homepage recommendation items against:
 * 1. Within-batch duplicates
 * 2. Current session seen keys
 * 3. Persisted cross-refresh seen map (within ttlHours)
 *
 * Optionally tops up removed slots from `freshPool` (prefetched unseen videos)
 * and enforces a minimum safe count (`minKeepCount`) so Bilibili's infinite scroll
 * pagination never assumes `hasMore = false` and stops loading after 2 pages.
 */
export function deduplicateHomeFeedPayload(
  payload: unknown,
  seenMap: Map<string, number>,
  sessionSeen: Set<string>,
  options: {
    ttlHours: number;
    now?: number;
    targetCount?: number;
    fallbackKeepCount?: number;
    freshPool?: unknown[];
  },
): DedupePayloadResult {
  if (!payload || typeof payload !== 'object') {
    return { dedupedCount: 0, keptKeys: [], originalCount: 0, shortfall: 0 };
  }
  const data = (payload as Record<string, unknown>).data as Record<string, unknown> | undefined;
  if (!data || !Array.isArray(data.item) || data.item.length === 0) {
    return { dedupedCount: 0, keptKeys: [], originalCount: 0, shortfall: 0 };
  }

  const now = options.now ?? Date.now();
  const cutoff = options.ttlHours > 0 ? now - options.ttlHours * 3600_000 : Infinity;
  const originalCount = data.item.length;
  const targetCount = options.targetCount ?? originalCount;
  const minKeepCount = options.fallbackKeepCount ?? Math.min(originalCount, 8);

  const kept: unknown[] = [];
  const keptKeys: string[] = [];
  const batchSeen = new Set<string>();
  const duplicates: Array<{ item: unknown; key: string; seenAt: number }> = [];

  for (const entry of data.item) {
    const key = extractHomeItemKey(entry);
    if (!key) {
      kept.push(entry);
      continue;
    }

    // Always drop exact duplicates inside the same response batch
    if (batchSeen.has(key)) {
      duplicates.push({ item: entry, key, seenAt: now });
      continue;
    }
    batchSeen.add(key);

    const persistedTs = options.ttlHours > 0 ? seenMap.get(key) : undefined;
    const isPersistedHit = persistedTs !== undefined && persistedTs >= cutoff;
    const isSessionHit = sessionSeen.has(key);

    if (isPersistedHit || isSessionHit) {
      duplicates.push({ item: entry, key, seenAt: persistedTs ?? now });
      continue;
    }

    kept.push(entry);
    keptKeys.push(key);
    sessionSeen.add(key);
    if (options.ttlHours > 0) {
      seenMap.set(key, now);
    }
  }

  // Top up missing slots from prefetched freshPool first (100% unseen videos)
  if (options.freshPool && options.freshPool.length > 0 && kept.length < targetCount) {
    while (options.freshPool.length > 0 && kept.length < targetCount) {
      const candidate = options.freshPool.shift()!;
      const key = extractHomeItemKey(candidate);
      if (!key || batchSeen.has(key) || sessionSeen.has(key)) continue;
      const persistedTs = options.ttlHours > 0 ? seenMap.get(key) : undefined;
      if (persistedTs !== undefined && persistedTs >= cutoff) continue;

      batchSeen.add(key);
      kept.push(candidate);
      keptKeys.push(key);
      sessionSeen.add(key);
      if (options.ttlHours > 0) {
        seenMap.set(key, now);
      }
    }
  }

  let rescuedCount = 0;
  // Emergency safety floor: ONLY rescue oldest-seen items if deduplication would otherwise
  // leave an empty batch (kept.length === 0), so we never leak duplicates when fresh videos exist
  // while guaranteeing Bilibili's feed/pagination never receives an empty array and stalls.
  if (kept.length === 0 && duplicates.length > 0 && minKeepCount > 0) {
    const uniqueByKey = new Map<string, { item: unknown; key: string; seenAt: number }>();
    for (const d of duplicates) {
      if (!uniqueByKey.has(d.key)) uniqueByKey.set(d.key, d);
    }
    const oldestFirst = Array.from(uniqueByKey.values()).sort((a, b) => a.seenAt - b.seenAt);
    const rescued = oldestFirst.slice(0, minKeepCount);
    rescuedCount = rescued.length;
    for (const r of rescued) {
      kept.push(r.item);
      keptKeys.push(r.key);
      sessionSeen.add(r.key);
      if (options.ttlHours > 0) {
        seenMap.set(r.key, now);
      }
    }
  }

  data.item = kept;
  return {
    dedupedCount: Math.max(0, duplicates.length - rescuedCount),
    keptKeys,
    originalCount,
    shortfall: Math.max(0, targetCount - (kept.length - rescuedCount)),
  };
}

/**
 * Extracts unseen, unique items from a backfilled rcmd payload into `freshPool`
 * without marking them as seen yet (they are marked seen only when actually rendered).
 */
export function collectUnseenIntoPool(
  payload: unknown,
  seenMap: Map<string, number>,
  sessionSeen: Set<string>,
  freshPool: unknown[],
  options: { ttlHours: number; now?: number; maxPoolSize?: number },
): number {
  if (!payload || typeof payload !== 'object') return 0;
  const data = (payload as Record<string, unknown>).data as Record<string, unknown> | undefined;
  if (!data || !Array.isArray(data.item)) return 0;

  const now = options.now ?? Date.now();
  const cutoff = options.ttlHours > 0 ? now - options.ttlHours * 3600_000 : Infinity;
  const maxPoolSize = options.maxPoolSize ?? 40;

  const existingPoolKeys = new Set<string>();
  for (const item of freshPool) {
    const k = extractHomeItemKey(item);
    if (k) existingPoolKeys.add(k);
  }

  let added = 0;
  for (const entry of data.item) {
    if (freshPool.length >= maxPoolSize) break;
    const key = extractHomeItemKey(entry);
    if (!key || existingPoolKeys.has(key) || sessionSeen.has(key)) continue;
    const persistedTs = options.ttlHours > 0 ? seenMap.get(key) : undefined;
    if (persistedTs !== undefined && persistedTs >= cutoff) continue;

    existingPoolKeys.add(key);
    freshPool.push(entry);
    added += 1;
  }

  return added;
}
