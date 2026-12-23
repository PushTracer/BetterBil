import type { BetterBilConfig } from './config';
import type { BiliPageType } from './page';

export interface IsolatedModule {
  id: string;
  init: (config: BetterBilConfig, pageType: BiliPageType) => void;
  onConfigChange?: (config: BetterBilConfig, pageType: BiliPageType) => void;
  onNavigate?: (config: BetterBilConfig, pageType: BiliPageType) => void;
  destroy?: () => void;
}

export interface MainWorldModule {
  id: string;
  init: (getConfig: () => BetterBilConfig, pageType: BiliPageType) => void;
  onConfigChange?: (config: BetterBilConfig) => void;
}

export function runSafely(label: string, fn: () => void): void {
  try {
    fn();
  } catch (err) {
    // Keep failures isolated so one broken Bilibili selector never breaks playback
    console.warn(`[BetterBil:${label}]`, err);
  }
}

export function injectStyleSheet(id: string, css: string): HTMLStyleElement {
  const existing = document.getElementById(id) as HTMLStyleElement | null;
  if (existing) {
    if (existing.textContent !== css) {
      existing.textContent = css;
    }
    return existing;
  }

  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  const target = document.head || document.documentElement;
  target.appendChild(style);
  return style;
}

export function removeStyleSheet(id: string): void {
  const existing = document.getElementById(id);
  if (existing) {
    existing.remove();
  }
}
