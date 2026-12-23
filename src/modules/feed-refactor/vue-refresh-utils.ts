import { extractHomeItemKey } from './dedupe-utils';

interface VueComponentLike {
  setupState?: Record<string, unknown>;
  data?: Record<string, unknown>;
  ctx?: Record<string, unknown>;
  props?: Record<string, unknown>;
  parent?: VueComponentLike | null;
  subTree?: VueVNodeLike | null;
}

interface VueVNodeLike {
  component?: VueComponentLike | null;
  children?: unknown;
}

function isVideoItemObject(item: unknown): item is Record<string, unknown> {
  if (!item || typeof item !== 'object') return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj.title === 'string' &&
    (typeof obj.bvid === 'string' || typeof obj.id === 'number' || typeof obj.uri === 'string')
  );
}

function isVideoItemArray(val: unknown): val is unknown[] {
  if (!Array.isArray(val) || val.length < 2) return false;
  let videoHits = 0;
  const sampleSize = Math.min(val.length, 6);
  for (let i = 0; i < sampleSize; i++) {
    if (isVideoItemObject(val[i])) videoHits += 1;
  }
  return videoHits >= Math.min(2, sampleSize);
}

function isWritableRefOrArray(val: unknown): unknown[] | null {
  if (!val || typeof val !== 'object') return null;
  const obj = val as Record<string, unknown>;
  // Skip Vue 3 readonly proxies & getter-only computed refs
  if (obj.__v_isReadonly === true) return null;
  if ('effect' in obj && !obj._setter) return null;

  if (isVideoItemArray(val)) return val;
  if ('value' in obj) {
    const inner = obj.value;
    if (inner && typeof inner === 'object' && (inner as Record<string, unknown>).__v_isReadonly === true) {
      return null;
    }
    if (isVideoItemArray(inner)) return inner;
  }
  return null;
}

function collectArraysFromComponent(
  comp: VueComponentLike,
  found: Set<unknown[]>,
): void {
  const buckets = [comp.setupState, comp.data, comp.ctx];
  for (const bucket of buckets) {
    if (!bucket || typeof bucket !== 'object') continue;
    let keys: string[] = [];
    try {
      keys = Object.keys(bucket);
    } catch {
      continue;
    }
    for (const key of keys) {
      if (key.startsWith('$') || key.startsWith('_')) continue;
      try {
        const val = bucket[key];
        const arr = isWritableRefOrArray(val);
        if (arr) {
          found.add(arr);
          continue;
        }
        // Also inspect 1 level deep inside reactive state containers (e.g. state.feedList)
        if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Element)) {
          const nested = val as Record<string, unknown>;
          for (const nk of Object.keys(nested)) {
            if (nk.startsWith('$') || nk.startsWith('_')) continue;
            const nestedArr = isWritableRefOrArray(nested[nk]);
            if (nestedArr) found.add(nestedArr);
          }
        }
      } catch {
        // ignore getter errors on Vue proxy
      }
    }
  }
}

/**
 * Discovers reactive Vue 3 video arrays backing Bilibili's homepage feed container
 * by inspecting component state purely by video-item shape (no hardcoded minified names).
 */
export function findHomeVueVideoArrays(root: Document = document): unknown[][] {
  const found = new Set<unknown[]>();
  const visitedComps = new Set<VueComponentLike>();

  const seeds: Element[] = [];
  const containerSelectors = [
    '.recommended-container_floor-aside .container',
    '.recommended-container_floor-aside',
    '.feed2 .container',
    '.feed2',
    '.bili-feed4-layout',
  ];
  for (const sel of containerSelectors) {
    const el = root.querySelector(sel);
    if (el) seeds.push(el);
  }
  // Also sample a few video cards directly (including cards past the top 10!)
  const cards = root.querySelectorAll('.bili-video-card');
  if (cards.length > 0) seeds.push(cards[0]);
  if (cards.length > 10) seeds.push(cards[10]);
  if (cards.length > 15) seeds.push(cards[cards.length - 1]);

  const walkUp = (start: VueComponentLike | null | undefined, maxHops = 6) => {
    let cur = start;
    let hops = 0;
    while (cur && hops < maxHops) {
      if (!visitedComps.has(cur)) {
        visitedComps.add(cur);
        collectArraysFromComponent(cur, found);
      }
      cur = cur.parent;
      hops += 1;
    }
  };

  for (const el of seeds) {
    const comp = (el as unknown as { __vueParentComponent?: VueComponentLike }).__vueParentComponent;
    if (comp) walkUp(comp, 6);
  }

  return Array.from(found);
}

export interface StaleSlotPlan {
  array: unknown[];
  staleIndices: number[];
}

/**
 * Given discovered Vue video arrays and the keys freshly returned by the latest "换一换" call,
 * computes which arrays still contain stale (unrefreshed) video items.
 */
export function findStaleVideoSlots(
  arrays: unknown[][],
  freshKeys: Set<string>,
): StaleSlotPlan[] {
  const plans: StaleSlotPlan[] = [];

  for (const arr of arrays) {
    const staleIndices: number[] = [];
    for (let i = 0; i < arr.length; i++) {
      const key = extractHomeItemKey(arr[i]);
      if (key && !freshKeys.has(key)) {
        staleIndices.push(i);
      }
    }
    if (staleIndices.length > 0) {
      plans.push({ array: arr, staleIndices });
    }
  }

  return plans;
}

/**
 * Replaces stale items in Vue reactive feed arrays in-place so Vue natively re-renders
 * all loaded rows (including covers, titles, links, and hover video previews).
 * If a user scrolled very far (e.g. 60+ stale cards), caps replacement to `maxReplace`
 * and trims trailing ancient items to keep memory lean and refresh snappy.
 */
export function applyFreshItemsToStalePlans(
  plans: StaleSlotPlan[],
  replacements: unknown[],
  maxReplace = 30,
): number {
  let cursor = 0;
  let totalReplaced = 0;

  for (const plan of plans) {
    const { array, staleIndices } = plan;
    if (staleIndices.length === 0) continue;

    // Replace stale slots from top to bottom up to maxReplace / available replacements
    const toReplaceCount = Math.min(
      staleIndices.length,
      maxReplace - totalReplaced,
      replacements.length - cursor,
    );

    const indicesToDrop: number[] = [];
    for (let k = 0; k < staleIndices.length; k++) {
      const idx = staleIndices[k];
      if (k < toReplaceCount && cursor < replacements.length) {
        try {
          array.splice(idx, 1, replacements[cursor]);
          cursor += 1;
          totalReplaced += 1;
        } catch {
          // Ignore non-writable array proxy
          break;
        }
      } else if (staleIndices.length > maxReplace) {
        // Trim excess old scrolled cards beyond the refreshed cap
        indicesToDrop.push(idx);
      }
    }

    // Remove trailing excess indices from back to front so index positions stay valid
    for (let i = indicesToDrop.length - 1; i >= 0; i--) {
      try {
        array.splice(indicesToDrop[i], 1);
      } catch {
        break;
      }
    }
  }

  return totalReplaced;
}
