export interface AsyncJsonHelpers {
  refetchJson: () => Promise<unknown | null>;
}

export interface JsonInterceptor {
  id: string;
  match: (url: string) => boolean;
  transformRequestUrl?: (url: string) => string;
  transformJson: (data: unknown, url: string) => unknown;
  transformJsonAsync?: (
    data: unknown,
    url: string,
    helpers: AsyncJsonHelpers,
  ) => Promise<unknown>;
}

export interface WebSocketGuard {
  id: string;
  shouldBlock: (url: string) => boolean;
  onBlocked?: (url: string) => void;
}

const jsonInterceptors: JsonInterceptor[] = [];
const wsGuards: WebSocketGuard[] = [];

let installed = false;
let savedNativeFetch: typeof window.fetch | null = null;

export function getNativeFetch(): typeof window.fetch {
  return savedNativeFetch ?? window.fetch.bind(window);
}

export function registerJsonInterceptor(interceptor: JsonInterceptor): void {
  const idx = jsonInterceptors.findIndex((item) => item.id === interceptor.id);
  if (idx >= 0) {
    jsonInterceptors[idx] = interceptor;
  } else {
    jsonInterceptors.push(interceptor);
  }
}

export function registerWebSocketGuard(guard: WebSocketGuard): void {
  const idx = wsGuards.findIndex((item) => item.id === guard.id);
  if (idx >= 0) {
    wsGuards[idx] = guard;
  } else {
    wsGuards.push(guard);
  }
}

function normalizeUrl(input: RequestInfo | URL): string {
  try {
    if (typeof input === 'string') {
      if (input.startsWith('//')) return `${location.protocol}${input}`;
      if (input.startsWith('/')) return `${location.origin}${input}`;
      return input;
    }
    if (input instanceof URL) return input.href;
    if (input instanceof Request) return input.url;
  } catch {
    // ignore
  }
  return String(input);
}

function runJsonPipeline(data: unknown, url: string): { changed: boolean; data: unknown } {
  let current = data;
  let changed = false;

  for (const interceptor of jsonInterceptors) {
    try {
      if (!interceptor.match(url)) continue;
      const next = interceptor.transformJson(current, url);
      if (next !== undefined && next !== current) {
        current = next;
        changed = true;
      } else if (next !== undefined) {
        // Also mark changed if mutated in place safely
        changed = true;
      }
    } catch {
      // Never break Bilibili API flow
    }
  }

  return { changed, data: current };
}

async function runJsonPipelineAsync(
  data: unknown,
  url: string,
  helpers: AsyncJsonHelpers,
): Promise<{ changed: boolean; data: unknown }> {
  let current = data;
  let changed = false;

  for (const interceptor of jsonInterceptors) {
    try {
      if (!interceptor.match(url)) continue;
      const next = interceptor.transformJsonAsync
        ? await interceptor.transformJsonAsync(current, url, helpers)
        : interceptor.transformJson(current, url);
      if (next !== undefined && next !== current) {
        current = next;
        changed = true;
      } else if (next !== undefined) {
        changed = true;
      }
    } catch {
      // Never break Bilibili API flow
    }
  }

  return { changed, data: current };
}

function transformRequestUrl(url: string): string {
  let current = url;
  for (const interceptor of jsonInterceptors) {
    try {
      if (interceptor.transformRequestUrl && interceptor.match(current)) {
        const next = interceptor.transformRequestUrl(current);
        if (next && typeof next === 'string') {
          current = next;
        }
      }
    } catch {
      // ignore
    }
  }
  return current;
}

export function installNetworkInterceptors(): void {
  if (installed) return;
  installed = true;

  // 1. Hook window.fetch
  const nativeFetch = window.fetch.bind(window);
  savedNativeFetch = nativeFetch;
  window.fetch = async function betterBilFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const rawUrl = normalizeUrl(input);
    const matching = jsonInterceptors.filter((i) => {
      try {
        return i.match(rawUrl);
      } catch {
        return false;
      }
    });

    if (matching.length === 0) {
      return nativeFetch(input, init);
    }

    let finalInput: RequestInfo | URL = input;
    const rewrittenUrl = transformRequestUrl(rawUrl);
    if (rewrittenUrl !== rawUrl) {
      if (typeof input === 'string' || input instanceof URL) {
        finalInput = rewrittenUrl;
      } else if (input instanceof Request) {
        finalInput = new Request(rewrittenUrl, input);
      }
    }

    const response = await nativeFetch(finalInput, init);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json') && !contentType.includes('text/plain')) {
      return response;
    }

    try {
      const cloned = response.clone();
      const text = await cloned.text();
      if (!text || (!text.startsWith('{') && !text.startsWith('['))) {
        return response;
      }
      const parsed = JSON.parse(text);
      const refetchJson = async (): Promise<unknown | null> => {
        try {
          const retryInput =
            finalInput instanceof Request ? finalInput.clone() : finalInput;
          const retryRes = await nativeFetch(retryInput, init);
          if (!retryRes.ok) return null;
          const retryText = await retryRes.text();
          if (!retryText || (!retryText.startsWith('{') && !retryText.startsWith('['))) {
            return null;
          }
          return JSON.parse(retryText);
        } catch {
          return null;
        }
      };

      const hasAsync = matching.some((i) => typeof i.transformJsonAsync === 'function');
      const { changed, data } = hasAsync
        ? await runJsonPipelineAsync(parsed, rewrittenUrl, { refetchJson })
        : runJsonPipeline(parsed, rewrittenUrl);
      if (!changed) {
        return response;
      }
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      return new Response(JSON.stringify(data), {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch {
      return response;
    }
  };

  // 2. Hook XMLHttpRequest
  const xhrProto = XMLHttpRequest.prototype;
  const nativeOpen = xhrProto.open;
  const nativeSend = xhrProto.send;
  const responseTextDesc = Object.getOwnPropertyDescriptor(xhrProto, 'responseText');
  const responseDesc = Object.getOwnPropertyDescriptor(xhrProto, 'response');

  const urlSymbol = Symbol('betterbil_xhr_url');
  const cacheSymbol = Symbol('betterbil_xhr_cache');

  xhrProto.open = function betterBilXhrOpen(
    this: XMLHttpRequest & { [urlSymbol]?: string; [cacheSymbol]?: string | null },
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ) {
    const normalized = normalizeUrl(url);
    const rewritten = transformRequestUrl(normalized);
    this[urlSymbol] = rewritten;
    this[cacheSymbol] = null;
    return nativeOpen.call(
      this,
      method,
      rewritten,
      async !== undefined ? async : true,
      username ?? null,
      password ?? null,
    );
  };

  xhrProto.send = function betterBilXhrSend(
    this: XMLHttpRequest & { [urlSymbol]?: string; [cacheSymbol]?: string | null },
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    const reqUrl = this[urlSymbol] || '';
    const hasMatch = jsonInterceptors.some((i) => {
      try {
        return i.match(reqUrl);
      } catch {
        return false;
      }
    });

    if (hasMatch && responseTextDesc?.get && responseDesc?.get) {
      const getTransformed = (): string | null => {
        if (this.readyState !== 4) return null;
        if (this[cacheSymbol] !== null && this[cacheSymbol] !== undefined) {
          return this[cacheSymbol];
        }
        try {
          const raw =
            this.responseType === '' || this.responseType === 'text'
              ? String(responseTextDesc.get!.call(this))
              : this.responseType === 'json'
                ? JSON.stringify(responseDesc.get!.call(this))
                : '';
          if (!raw || (!raw.startsWith('{') && !raw.startsWith('['))) {
            return null;
          }
          const parsed = JSON.parse(raw);
          const { changed, data } = runJsonPipeline(parsed, reqUrl);
          if (!changed) return null;
          const serialized = JSON.stringify(data);
          this[cacheSymbol] = serialized;
          return serialized;
        } catch {
          return null;
        }
      };

      Object.defineProperty(this, 'responseText', {
        configurable: true,
        get: () => {
          const transformed = getTransformed();
          return transformed !== null ? transformed : responseTextDesc.get!.call(this);
        },
      });

      Object.defineProperty(this, 'response', {
        configurable: true,
        get: () => {
          const transformed = getTransformed();
          if (transformed === null) return responseDesc.get!.call(this);
          if (this.responseType === 'json') {
            try {
              return JSON.parse(transformed);
            } catch {
              return responseDesc.get!.call(this);
            }
          }
          return transformed;
        },
      });
    }

    return nativeSend.call(this, body);
  };

  // 3. Hook WebSocket for P2P tracker/signaling guards
  const NativeWebSocket = window.WebSocket;
  if (typeof NativeWebSocket === 'function') {
    const WrappedWebSocket = function (
      this: unknown,
      url: string | URL,
      protocols?: string | string[],
    ) {
      const urlStr = typeof url === 'string' ? url : url.href;
      for (const guard of wsGuards) {
        try {
          if (guard.shouldBlock(urlStr)) {
            guard.onBlocked?.(urlStr);
            throw new DOMException(
              `[BetterBil] Blocked P2P/Tracker WebSocket: ${urlStr}`,
              'SecurityError',
            );
          }
        } catch (err) {
          if (err instanceof DOMException) throw err;
        }
      }
      return protocols !== undefined
        ? new NativeWebSocket(url, protocols)
        : new NativeWebSocket(url);
    } as unknown as typeof WebSocket;

    WrappedWebSocket.prototype = NativeWebSocket.prototype;
    Object.defineProperties(WrappedWebSocket, {
      CONNECTING: { value: NativeWebSocket.CONNECTING },
      OPEN: { value: NativeWebSocket.OPEN },
      CLOSING: { value: NativeWebSocket.CLOSING },
      CLOSED: { value: NativeWebSocket.CLOSED },
    });
    window.WebSocket = WrappedWebSocket;
  }
}

const globalObjectHooks = new Map<string, Array<(val: unknown) => unknown>>();

/**
 * Safely hooks a global SSR property (like window.__playinfo__ or window.__NEPTUNE_IS_MY_WAIFU__)
 * supporting multiple chained transformers whether already defined or assigned later.
 */
export function hookGlobalObject<T = unknown>(
  propName: string,
  transform: (val: T) => T,
): void {
  const win = window as unknown as Record<string, unknown>;
  let hooks = globalObjectHooks.get(propName);

  if (!hooks) {
    hooks = [];
    globalObjectHooks.set(propName, hooks);

    const runAll = (val: unknown): unknown => {
      let current = val;
      for (const fn of hooks!) {
        try {
          const next = fn(current);
          if (next !== undefined) current = next;
        } catch {
          // isolate transform failures
        }
      }
      return current;
    };

    try {
      let internalValue: unknown = win[propName];
      Object.defineProperty(window, propName, {
        configurable: true,
        enumerable: true,
        get() {
          return internalValue;
        },
        set(next: unknown) {
          internalValue = runAll(next);
        },
      });
    } catch {
      // Fallback if non-configurable
    }
  }

  hooks.push(transform as (val: unknown) => unknown);

  // If the property already holds a value, immediately apply the newly registered transform
  try {
    if (win[propName] !== undefined) {
      const next = transform(win[propName] as T);
      if (next !== undefined && next !== win[propName]) {
        win[propName] = next;
      }
    }
  } catch {
    // ignore
  }
}
