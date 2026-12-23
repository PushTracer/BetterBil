import { useEffect, useState } from 'preact/hooks';
import { INITIAL_STATS, type BetterBilStats } from '../../core/bridge';
import {
  DEFAULT_CONFIG,
  loadConfig,
  saveConfig,
  type BetterBilConfig,
} from '../../core/config';

export function PopupApp() {
  const [config, setConfig] = useState<BetterBilConfig>(DEFAULT_CONFIG);
  const [stats, setStats] = useState<BetterBilStats>(INITIAL_STATS);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [isBiliTab, setIsBiliTab] = useState(false);
  const [isLiveTab, setIsLiveTab] = useState(false);

  useEffect(() => {
    void loadConfig().then(setConfig);
    void chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
      if (!tab?.id || !tab.url) return;
      setActiveTabId(tab.id);
      const bili = /\.bilibili\.com/.test(tab.url);
      setIsBiliTab(bili);
      setIsLiveTab(/live\.bilibili\.com/.test(tab.url));
      if (!bili) return;

      try {
        const res = await chrome.tabs.sendMessage(tab.id, { type: 'GET_LIVE_STATS' });
        if (res?.stats) {
          setStats(res.stats as BetterBilStats);
          return;
        }
      } catch {
        // Fallback to background cache
      }
      try {
        const bgRes = await chrome.runtime.sendMessage({
          type: 'GET_TAB_STATS',
          tabId: tab.id,
        });
        if (bgRes?.stats) setStats(bgRes.stats as BetterBilStats);
      } catch {
        // ignore
      }
    });
  }, []);

  const mutate = (fn: (draft: BetterBilConfig) => void) => {
    const next = structuredClone(config);
    fn(next);
    setConfig(next);
    void saveConfig(next);
  };

  const openDrawer = () => {
    if (activeTabId === null) return;
    void chrome.tabs.sendMessage(activeTabId, { type: 'OPEN_SETTINGS_DRAWER' });
    window.close();
  };

  const startElementPicker = () => {
    if (activeTabId === null) return;
    void chrome.tabs.sendMessage(activeTabId, { type: 'START_ELEMENT_PICKER' });
    window.close();
  };

  const forceLiveMax = () => {
    if (activeTabId === null) return;
    void chrome.tabs.sendMessage(activeTabId, { type: 'LIVE_FORCE_MAX_QUALITY' });
  };

  return (
    <div class="popup">
      <div class="header">
        <div class="brand">
          <div class="logo">B+</div>
          <div>
            <div class="title">BetterBil</div>
            <div class="subtitle">
              {isBiliTab ? '当前 B 站页面防护运行中' : '打开 bilibili.com 即可生效'}
            </div>
          </div>
        </div>
        <button
          type="button"
          class={`switch ${config.enabled ? 'on' : ''}`}
          title="全局总开关"
          onClick={() => mutate((d) => { d.enabled = !d.enabled; })}
        />
      </div>

      <div class="stats">
        <div class="stat">
          <div class="stat-val">{stats.pcdnReplaced + stats.webrtcBlocked}</div>
          <div class="stat-label">PCDN / WebRTC 拦截</div>
        </div>
        <div class="stat">
          <div class="stat-val pink">
            {stats.adsFiltered + stats.feedFiltered + stats.homeDeduped}
          </div>
          <div class="stat-label">
            广告/去重清洗{stats.homeDeduped > 0 ? `（去重 ${stats.homeDeduped}）` : ''}
          </div>
        </div>
        <div class="stat">
          <div class="stat-val" style={{ fontSize: '12px', wordBreak: 'break-all' }}>
            {stats.currentCdnHost ? stats.currentCdnHost.replace('.bilivideo.com', '') : '等待拉流'}
          </div>
          <div class="stat-label">当前 CDN 节点</div>
        </div>
        <div class="stat">
          <div class="stat-val" style={{ fontSize: '13px' }}>
            {isLiveTab
              ? stats.liveQualityCurrent || '自动最高'
              : stats.codecActive || config.performance.codecPreference}
          </div>
          <div class="stat-label">{isLiveTab ? '当前直播画质' : '当前解码策略'}</div>
        </div>
      </div>

      <div class="card">
        <div class="row">
          <div>
            <div class="row-title">防被跑 PCDN</div>
            <div class="row-desc">禁 WebRTC 上行 + UPOS 优选节点</div>
          </div>
          <button
            type="button"
            class={`switch ${config.antiPcdn.enabled ? 'on' : ''}`}
            onClick={() => mutate((d) => { d.antiPcdn.enabled = !d.antiPcdn.enabled; })}
          />
        </div>

        <div class="row">
          <div>
            <div class="row-title">性能占用优化</div>
            <div class="row-desc">禁 AV1 软解 / 禁预播 / 直播特效减负</div>
          </div>
          <button
            type="button"
            class={`switch ${config.performance.enabled ? 'on' : ''}`}
            onClick={() => mutate((d) => { d.performance.enabled = !d.performance.enabled; })}
          />
        </div>

        <div class="row">
          <div>
            <div class="row-title">直播自动最高画质</div>
            <div class="row-desc">进房自动真原画/原画 + 防回落</div>
          </div>
          <button
            type="button"
            class={`switch ${config.liveQuality.enabled ? 'on' : ''}`}
            onClick={() => mutate((d) => { d.liveQuality.enabled = !d.liveQuality.enabled; })}
          />
        </div>

        <div class="row">
          <div>
            <div class="row-title">主页与动态页重构</div>
            <div class="row-desc">高密度网格 / 过滤引擎 / 动态已读管理</div>
          </div>
          <button
            type="button"
            class={`switch ${config.feedRefactor.enabled ? 'on' : ''}`}
            onClick={() => mutate((d) => { d.feedRefactor.enabled = !d.feedRefactor.enabled; })}
          />
        </div>

        <div class="row">
          <div>
            <div class="row-title">三层立体广告屏蔽</div>
            <div class="row-desc">DNR 网络层 + API 清洗 + DOM 兜底</div>
          </div>
          <button
            type="button"
            class={`switch ${config.adblock.enabled ? 'on' : ''}`}
            onClick={() => mutate((d) => { d.adblock.enabled = !d.adblock.enabled; })}
          />
        </div>
      </div>

      <div class="actions">
        {isBiliTab ? (
          <>
            <button type="button" class="btn primary" onClick={startElementPicker}>
              🎯 手动框选屏蔽广告
            </button>
            <button type="button" class="btn" onClick={openDrawer}>
              完整设置
            </button>
          </>
        ) : (
          <button
            type="button"
            class="btn primary"
            onClick={() => void chrome.tabs.create({ url: 'https://www.bilibili.com/' })}
          >
            前往哔哩哔哩
          </button>
        )}
        {isLiveTab && (
          <button type="button" class="btn" onClick={forceLiveMax}>
            最高画质
          </button>
        )}
      </div>

      <div class="footer-note">BetterBil v1.0.0 · 仅本地存储，不上传用户隐私</div>
    </div>
  );
}
