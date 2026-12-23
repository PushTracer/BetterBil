export type BiliPageType = 'home' | 'video' | 'live' | 'dynamic' | 'search' | 'space' | 'other';

export function detectPageType(loc: { hostname: string; pathname: string } = window.location): BiliPageType {
  const { hostname, pathname } = loc;

  if (hostname === 'live.bilibili.com') {
    return 'live';
  }
  if (hostname === 't.bilibili.com') {
    return 'dynamic';
  }
  if (hostname === 'search.bilibili.com') {
    return 'search';
  }
  if (hostname === 'space.bilibili.com') {
    return 'space';
  }
  if (hostname === 'www.bilibili.com') {
    if (pathname === '/' || pathname === '/index.html') {
      return 'home';
    }
    if (
      pathname.startsWith('/video/') ||
      pathname.startsWith('/bangumi/play/') ||
      pathname.startsWith('/list/') ||
      pathname.startsWith('/medialist/play/')
    ) {
      return 'video';
    }
  }
  return 'other';
}

export function extractBvidFromUrl(url: string = window.location.href): string | null {
  const match = url.match(/\/video\/(BV[1-9A-HJ-NP-Za-km-z]{10})/i);
  return match ? match[1] : null;
}

export function watchSpaNavigation(callback: (pageType: BiliPageType, href: string) => void): () => void {
  let lastHref = window.location.href;

  const notify = () => {
    const currentHref = window.location.href;
    if (currentHref !== lastHref) {
      lastHref = currentHref;
      callback(detectPageType(), currentHref);
    }
  };

  const origPush = history.pushState.bind(history);
  const origReplace = history.replaceState.bind(history);

  history.pushState = function (...args) {
    const ret = origPush(...args);
    notify();
    return ret;
  };

  history.replaceState = function (...args) {
    const ret = origReplace(...args);
    notify();
    return ret;
  };

  window.addEventListener('popstate', notify);
  const timer = window.setInterval(notify, 1000);

  return () => {
    history.pushState = origPush;
    history.replaceState = origReplace;
    window.removeEventListener('popstate', notify);
    window.clearInterval(timer);
  };
}
