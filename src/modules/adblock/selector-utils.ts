import type { CustomBlockRule, CustomRuleScope } from '../../core/config';
import type { BiliPageType } from '../../core/page';

export interface SelectorCandidate {
  label: string;
  selector: string;
  matchCount: number;
  kind: 'card-has' | 'class' | 'id' | 'attr' | 'path';
}

const DANGEROUS_ROOT_SELECTORS = new Set([
  '*',
  'html',
  'body',
  'head',
  'div',
  'span',
  'a',
  'img',
  'p',
  'ul',
  'li',
  'main',
  'section',
  'header',
  'footer',
  '#app',
  '#i_cecream',
  '#biliMainHeader',
  '#betterbil-ui-host',
]);

// Dynamic / state / utility / hash classes that should not be used for stable matching
const UNSTABLE_CLASS_PATTERNS = [
  /^v-/,
  /^active$/i,
  /^hover$/i,
  /^focus$/i,
  /^selected$/i,
  /^open$/i,
  /^show$/i,
  /^hide$/i,
  /^hidden$/i,
  /^is-/,
  /^has-/,
  /^bb-/,
  /^js-/,
  /^_[a-zA-Z0-9]{5,}$/,
  /^[a-f0-9]{7,}$/i,
  /--[a-f0-9]{6,}$/i,
];

const CARD_CONTAINER_SELECTORS = [
  '.feed-card',
  '.bili-video-card',
  '.floor-single-card',
  '.bili-live-card',
  '.bili-dyn-list__item',
  '.video-page-card-small',
  '.video-page-operator-card-small',
  '.reply-item',
  '.sub-reply-item',
];

const AD_ATTR_HINTS = ['data-ad', 'data-target-url', 'data-loc-id', 'data-mod', 'data-report'];

function escapeCssIdent(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/([^\w-])/g, '\\$1');
}

function escapeCssAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function isDangerousRootSelector(raw: string): boolean {
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return true;
  if (DANGEROUS_ROOT_SELECTORS.has(normalized)) return true;
  if (/^(html|body)(\s*>\s*\*)?$/.test(normalized)) return true;
  return false;
}

function hasBalancedDelimiters(input: string): boolean {
  let square = 0;
  let paren = 0;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[') {
      square += 1;
    } else if (ch === ']') {
      square -= 1;
      if (square < 0) return false;
    } else if (ch === '(') {
      paren += 1;
    } else if (ch === ')') {
      paren -= 1;
      if (paren < 0) return false;
    }
  }
  return quote === null && square === 0 && paren === 0;
}

export function isValidCssSelector(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  // Prevent CSS breakout or stylesheet injection while still allowing child combinator ">"
  if (/[{}<@;]/.test(trimmed)) return false;
  if (!hasBalancedDelimiters(trimmed)) return false;
  if (isDangerousRootSelector(trimmed)) return false;

  try {
    document.createDocumentFragment().querySelector(trimmed);
    return true;
  } catch {
    return false;
  }
}

export function querySafeMatches(selector: string, root: ParentNode = document): Element[] {
  if (!isValidCssSelector(selector)) return [];
  try {
    return Array.from(root.querySelectorAll(selector)).filter(
      (el) => el.id !== 'betterbil-ui-host' && !el.closest('#betterbil-ui-host'),
    );
  } catch {
    return [];
  }
}

function isStableClassName(cls: string): boolean {
  if (!cls || cls.length < 2 || cls.length > 64) return false;
  if (/^\d/.test(cls)) return false;
  return !UNSTABLE_CLASS_PATTERNS.some((re) => re.test(cls));
}

function getStableClasses(el: Element): string[] {
  return Array.from(el.classList).filter(isStableClassName);
}

function isStableId(id: string): boolean {
  if (!id || id.length < 2 || id.length > 64) return false;
  if (id === 'app' || id === 'i_cecream' || id === 'betterbil-ui-host') return false;
  // Avoid pure numbers or UUID-like random IDs
  if (/^\d+$/.test(id)) return false;
  if (/[a-f0-9]{8}-[a-f0-9]{4}/i.test(id)) return false;
  if (/\d{6,}/.test(id)) return false;
  return true;
}

function buildShortSegment(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (el.id && isStableId(el.id)) {
    return `#${escapeCssIdent(el.id)}`;
  }
  const classes = getStableClasses(el).slice(0, 2);
  if (classes.length > 0) {
    return `${tag}.${classes.map(escapeCssIdent).join('.')}`;
  }
  return tag;
}

function buildPathSelector(el: Element, maxDepth = 4): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  let depth = 0;

  while (cur && depth < maxDepth && cur !== document.body && cur !== document.documentElement) {
    const seg = buildShortSegment(cur);
    parts.unshift(seg);
    if (seg.startsWith('#')) break;
    cur = cur.parentElement;
    depth += 1;
  }

  return parts.join(' > ');
}

function findEnclosingCardSelector(el: Element): { container: Element; selector: string } | null {
  for (const sel of CARD_CONTAINER_SELECTORS) {
    const match = el.closest(sel);
    if (match && match !== el) {
      return { container: match, selector: sel };
    }
  }
  return null;
}

export function generateSelectorCandidates(
  el: Element,
  root: ParentNode = document,
): SelectorCandidate[] {
  const candidates: SelectorCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (
    label: string,
    selector: string,
    kind: SelectorCandidate['kind'],
  ) => {
    const trimmed = selector.trim();
    if (!trimmed || seen.has(trimmed)) return;
    if (!isValidCssSelector(trimmed)) return;
    const matchCount = querySafeMatches(trimmed, root).length;
    if (matchCount === 0) return;
    seen.add(trimmed);
    candidates.push({ label, selector: trimmed, matchCount, kind });
  };

  const stableClasses = getStableClasses(el);
  const enclosingCard = findEnclosingCardSelector(el);

  // 1. Smart Bilibili card container rule using :has(...) so whole ad slot collapses with zero gaps
  if (enclosingCard) {
    if (stableClasses.length > 0) {
      const innerSel = `.${stableClasses.slice(0, 2).map(escapeCssIdent).join('.')}`;
      pushCandidate(
        '屏蔽整张同类广告卡片（推荐，无留白）',
        `${enclosingCard.selector}:has(${innerSel})`,
        'card-has',
      );
    }

    // Check ad-like hrefs inside the element (e.g. cm.bilibili.com, mall, external promo)
    const link =
      el instanceof HTMLAnchorElement ? el : el.querySelector<HTMLAnchorElement>('a[href]');
    if (link?.getAttribute('href')) {
      const href = link.getAttribute('href') || '';
      const hostMatch = href.match(/^(?:https?:)?\/\/([^/?#]+)/i);
      if (hostMatch && !/^(www|search|space|t|live)\.bilibili\.com$/i.test(hostMatch[1])) {
        pushCandidate(
          `屏蔽含 ${hostMatch[1]} 链接的卡片`,
          `${enclosingCard.selector}:has(a[href*="${escapeCssAttrValue(hostMatch[1])}"])`,
          'card-has',
        );
      }
    }
  }

  // 2. Stable ID selector
  if (el.id && isStableId(el.id)) {
    pushCandidate('按元素 ID 精准屏蔽', `#${escapeCssIdent(el.id)}`, 'id');
  }

  // 3. Semantic class selector (matches all ads sharing the same class)
  if (stableClasses.length > 0) {
    const primaryClass = `.${escapeCssIdent(stableClasses[0])}`;
    const multiClass = `.${stableClasses.slice(0, 2).map(escapeCssIdent).join('.')}`;
    if (stableClasses.length > 1) {
      pushCandidate('按组合类名屏蔽同类广告', multiClass, 'class');
    }
    pushCandidate('按主类名屏蔽同类广告', primaryClass, 'class');
  }

  // 4. Data attribute hint selector
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (
      AD_ATTR_HINTS.some((hint) => name.startsWith(hint)) ||
      (name.startsWith('data-') && !name.startsWith('data-v-') && attr.value && attr.value.length <= 40)
    ) {
      const attrSel = `${el.tagName.toLowerCase()}[${escapeCssIdent(attr.name)}="${escapeCssAttrValue(attr.value)}"]`;
      pushCandidate(`按属性 ${attr.name} 屏蔽`, attrSel, 'attr');
      break;
    }
  }

  // 5. Contextual ancestor path selector
  const pathSel = buildPathSelector(el, 4);
  if (pathSel) {
    pushCandidate('按页面层级路径屏蔽', pathSel, 'path');
  }

  return candidates;
}

export function describeElementBrief(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const idPart = el.id ? `#${el.id}` : '';
  const clsPart = getStableClasses(el)
    .slice(0, 2)
    .map((c) => `.${c}`)
    .join('');
  return `${tag}${idPart}${clsPart}`;
}

export function pageTypeToRuleScope(pageType: BiliPageType): CustomRuleScope {
  if (
    pageType === 'home' ||
    pageType === 'video' ||
    pageType === 'live' ||
    pageType === 'dynamic' ||
    pageType === 'search' ||
    pageType === 'space'
  ) {
    return pageType;
  }
  return 'all';
}

export const SCOPE_LABELS: Record<CustomRuleScope, string> = {
  all: '全站通用',
  home: '仅首页',
  video: '仅视频页',
  live: '仅直播间',
  dynamic: '仅动态页',
  search: '仅搜索页',
  space: '仅个人空间',
};

export function buildCustomRulesCss(
  rules: CustomBlockRule[],
  pageType: BiliPageType,
): string {
  if (!Array.isArray(rules) || rules.length === 0) return '';

  const activeSelectors: string[] = [];
  const seen = new Set<string>();

  for (const rule of rules) {
    if (!rule || !rule.enabled) continue;
    if (rule.scope !== 'all' && rule.scope !== pageType) continue;
    const sel = rule.selector.trim();
    if (!sel || seen.has(sel) || !isValidCssSelector(sel)) continue;
    seen.add(sel);
    activeSelectors.push(sel);
  }

  if (activeSelectors.length === 0) return '';
  return `/* BetterBil user custom adblock rules */\n${activeSelectors.join(',\n')} {\n  display: none !important;\n}`;
}
