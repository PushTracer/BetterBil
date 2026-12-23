const AD_URL_PATTERNS = [
  /cm\.bilibili\.com/i,
  /ad\.bilibili\.com/i,
  /mall\.bilibili\.com/i,
  /taobao\.com/i,
  /tmall\.com/i,
  /jd\.com/i,
  /pinduoduo\.com/i,
  /yangkeduo\.com/i,
  /b23\.tv\/cm/i,
];

function isCommercialUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url) return false;
  return AD_URL_PATTERNS.some((re) => re.test(url));
}

export function isAdFeedItem(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const obj = item as Record<string, unknown>;

  if (obj.is_ad === true || obj.is_ad_loc === true) return true;
  if (obj.ad_info && typeof obj.ad_info === 'object' && Object.keys(obj.ad_info as object).length > 0) {
    return true;
  }
  if (obj.business_info && typeof obj.business_info === 'object') {
    const bi = obj.business_info as Record<string, unknown>;
    if (bi.is_ad || bi.ad_cb || bi.creative_id) return true;
  }
  const goto = String(obj.goto || '').toLowerCase();
  if (goto === 'ad' || goto === 'banner' || goto === 'cm' || goto === 'game') {
    return true;
  }
  if (isCommercialUrl(obj.uri) || isCommercialUrl(obj.url)) {
    return true;
  }
  return false;
}

export function sanitizeHomeFeedAds(payload: unknown): number {
  if (!payload || typeof payload !== 'object') return 0;
  const data = (payload as Record<string, unknown>).data as Record<string, unknown> | undefined;
  if (!data || !Array.isArray(data.item)) return 0;

  const before = data.item.length;
  data.item = data.item.filter((entry) => !isAdFeedItem(entry));
  return before - (data.item as unknown[]).length;
}

export function sanitizeSearchPayload(payload: unknown, url: string): number {
  if (!payload || typeof payload !== 'object') return 0;
  const data = (payload as Record<string, unknown>).data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') return 0;

  let removed = 0;

  // 1. Search bar default placeholder ad
  if (/\/search\/default/.test(url)) {
    if (data.show_name || data.name || data.url) {
      data.show_name = '搜索视频、番剧或 UP 主';
      data.name = '';
      data.url = '';
      data.goto_type = 0;
      removed += 1;
    }
    return removed;
  }

  // 2. Hot search promoted items
  if (/\/search\/square/.test(url)) {
    const trending = data.trending as Record<string, unknown> | undefined;
    if (trending && Array.isArray(trending.list)) {
      const before = trending.list.length;
      trending.list = trending.list.filter((item) => {
        if (!item || typeof item !== 'object') return true;
        const obj = item as Record<string, unknown>;
        return !obj.is_commercial && !obj.ad_info && !isCommercialUrl(obj.uri);
      });
      removed += before - (trending.list as unknown[]).length;
    }
    return removed;
  }

  // 3. Search results ad groups / cards
  if (Array.isArray(data.result)) {
    for (const group of data.result) {
      if (!group || typeof group !== 'object') continue;
      const g = group as Record<string, unknown>;
      if (g.result_type === 'ad' || g.result_type === 'activity') {
        if (Array.isArray(g.data)) {
          removed += g.data.length;
          g.data = [];
        }
      } else if (Array.isArray(g.data)) {
        const before = g.data.length;
        g.data = g.data.filter((item) => !isAdFeedItem(item));
        removed += before - (g.data as unknown[]).length;
      }
    }
  }

  return removed;
}

export function sanitizeVideoRelatedAds(payload: unknown): number {
  if (!payload || typeof payload !== 'object') return 0;
  const root = payload as Record<string, unknown>;
  let removed = 0;

  // /x/web-interface/archive/related -> data: []
  if (Array.isArray(root.data)) {
    const before = root.data.length;
    root.data = root.data.filter((item) => !isAdFeedItem(item));
    removed += before - (root.data as unknown[]).length;
  }

  // /x/web-interface/wbi/view/detail -> data.Related: []
  if (root.data && typeof root.data === 'object') {
    const data = root.data as Record<string, unknown>;
    if (Array.isArray(data.Related)) {
      const before = data.Related.length;
      data.Related = data.Related.filter((item) => !isAdFeedItem(item));
      removed += before - (data.Related as unknown[]).length;
    }
  }

  return removed;
}

function isCommercialReply(reply: unknown): boolean {
  if (!reply || typeof reply !== 'object') return false;
  const r = reply as Record<string, unknown>;
  const content = r.content as Record<string, unknown> | undefined;

  if (content && typeof content === 'object') {
    const jumpUrl = content.jump_url as Record<string, unknown> | undefined;
    if (jumpUrl && typeof jumpUrl === 'object') {
      for (const [key, val] of Object.entries(jumpUrl)) {
        if (isCommercialUrl(key)) return true;
        if (val && typeof val === 'object') {
          const v = val as Record<string, unknown>;
          if (
            v.extra &&
            typeof v.extra === 'object' &&
            Boolean((v.extra as Record<string, unknown>).is_word_search) === false &&
            (v.extra as Record<string, unknown>).goods_item_id
          ) {
            return true;
          }
          if (isCommercialUrl(v.pc_url) || isCommercialUrl(v.app_url_schema)) return true;
          if (typeof v.title === 'string' && /领券|下单|同款|拼多多|京东|淘宝/.test(v.title)) {
            return true;
          }
        }
      }
    }
  }

  if (r.card_label && Array.isArray(r.card_label)) {
    const hasAdLabel = r.card_label.some((l) => {
      const text = String((l as Record<string, unknown>)?.text_content || '');
      return /广告|商品|推广/.test(text);
    });
    if (hasAdLabel) return true;
  }

  return false;
}

export function sanitizeCommentAds(payload: unknown): number {
  if (!payload || typeof payload !== 'object') return 0;
  const data = (payload as Record<string, unknown>).data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') return 0;

  let removed = 0;

  // Strip top-level comment ad banners
  if (data.cm && typeof data.cm === 'object' && Object.keys(data.cm as object).length > 0) {
    data.cm = {};
    removed += 1;
  }
  if (data.cm_info && typeof data.cm_info === 'object' && Object.keys(data.cm_info as object).length > 0) {
    data.cm_info = {};
    removed += 1;
  }

  // Strip commercial pinned replies
  if (Array.isArray(data.top_replies)) {
    const before = data.top_replies.length;
    data.top_replies = data.top_replies.filter((reply) => !isCommercialReply(reply));
    removed += before - (data.top_replies as unknown[]).length;
  }

  const top = data.top as Record<string, unknown> | undefined;
  if (top && typeof top === 'object') {
    if (top.upper && isCommercialReply(top.upper)) {
      top.upper = null;
      removed += 1;
    }
    if (top.admin && isCommercialReply(top.admin)) {
      top.admin = null;
      removed += 1;
    }
  }

  return removed;
}

export function sanitizePlayerPromo(payload: unknown): number {
  if (!payload || typeof payload !== 'object') return 0;
  const data = (payload as Record<string, unknown>).data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') return 0;

  let removed = 0;
  if (Array.isArray(data.operation_card) && data.operation_card.length > 0) {
    removed += data.operation_card.length;
    data.operation_card = [];
  }
  if (Array.isArray(data.guide_attention) && data.guide_attention.length > 0) {
    removed += data.guide_attention.length;
    data.guide_attention = [];
  }
  return removed;
}
