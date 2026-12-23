import { useEffect, useState } from 'preact/hooks';
import type { BetterBilStats, HomeHistoryItem } from '../core/bridge';
import {
  DEFAULT_CONFIG,
  HOME_HISTORY_KEY,
  mergeConfig,
  saveConfig,
  type BetterBilConfig,
  type CodecPreference,
  type CustomBlockRule,
  type LiveProtocolPreference,
  type LiveQualityStrategy,
  type PreferredCdnHost,
  type SponsorBlockCategory,
} from '../core/config';
import type { BiliPageType } from '../core/page';
import {
  isValidCssSelector,
  pageTypeToRuleScope,
  SCOPE_LABELS,
} from '../modules/adblock/selector-utils';
import { UPOS_CDN_PRESETS } from '../modules/anti-pcdn/pcdn-utils';
import { getSeenHomeCount } from '../modules/feed-refactor/dedupe-utils';
import { ElementPicker } from './ElementPicker';

type TabId = 'pcdn' | 'perf' | 'live' | 'feed' | 'adblock';

interface OverlayAppProps {
  config: BetterBilConfig;
  stats: BetterBilStats;
  pageType: BiliPageType;
  drawerOpen: boolean;
  pickerOpen: boolean;
  onSetDrawerOpen: (open: boolean) => void;
  onSetPickerOpen: (open: boolean) => void;
  onConfigUpdate: (next: BetterBilConfig) => void;
  onForceLiveMaxQuality: () => void;
  onClearHomeDedupe: () => void;
}

function ToggleRow(props: {
  label: string;
  desc?: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <div class="bb-row">
      <div class="bb-row-info">
        <span class="bb-row-label">{props.label}</span>
        {props.desc && <span class="bb-row-desc">{props.desc}</span>}
      </div>
      <button
        type="button"
        class={`bb-switch ${props.checked ? 'on' : ''}`}
        aria-pressed={props.checked}
        onClick={() => props.onToggle(!props.checked)}
      />
    </div>
  );
}

export function OverlayApp(props: OverlayAppProps) {
  const {
    config,
    stats,
    pageType,
    drawerOpen,
    pickerOpen,
    onSetDrawerOpen,
    onSetPickerOpen,
    onConfigUpdate,
  } = props;
  const [tab, setTab] = useState<TabId>('pcdn');
  const [keywordInput, setKeywordInput] = useState('');
  const [manualSelectorInput, setManualSelectorInput] = useState('');
  const [manualRuleError, setManualRuleError] = useState('');
  const [seenHomeCount, setSeenHomeCount] = useState(0);
  const [historyItems, setHistoryItems] = useState<HomeHistoryItem[]>([]);
  const [pingResults, setPingResults] = useState<
    Array<{ host: string; label: string; latencyMs: number | null }>
  >([]);
  const [pinging, setPinging] = useState(false);
  const [importStatus, setImportStatus] = useState('');
  const [perfMetrics, setPerfMetrics] = useState({
    domCount: 0,
    heapMb: '',
    droppedFrames: 0,
  });

  const mutate = (fn: (draft: BetterBilConfig) => void) => {
    const next = structuredClone(config);
    fn(next);
    void saveConfig(next);
    onConfigUpdate(next);
  };

  // Load homepage history & dedupe count when viewing Feed tab
  useEffect(() => {
    if (!drawerOpen || tab !== 'feed') return;
    setSeenHomeCount(getSeenHomeCount(config.feedRefactor.homeDedupeTtlHours));
    try {
      void chrome.storage.local.get(HOME_HISTORY_KEY).then((res) => {
        if (Array.isArray(res[HOME_HISTORY_KEY])) {
          setHistoryItems(res[HOME_HISTORY_KEY] as HomeHistoryItem[]);
        }
      });
    } catch {
      // ignore
    }
  }, [drawerOpen, tab, stats.homeDeduped, config.feedRefactor.homeDedupeTtlHours]);

  // Live Performance HUD metrics
  useEffect(() => {
    if (!config.enabled || !config.performance.enabled || !config.performance.showPerfMonitor) {
      return;
    }
    const sample = () => {
      const domCount = document.getElementsByTagName('*').length;
      const perf = performance as Performance & {
        memory?: { usedJSHeapSize: number };
      };
      const heapMb = perf.memory
        ? `${(perf.memory.usedJSHeapSize / 1048576).toFixed(1)} MB`
        : 'N/A';
      const video = document.querySelector<HTMLVideoElement>('video');
      const droppedFrames = video?.getVideoPlaybackQuality?.()?.droppedVideoFrames ?? 0;
      setPerfMetrics({ domCount, heapMb, droppedFrames });
    };
    sample();
    const timer = window.setInterval(sample, 2000);
    return () => window.clearInterval(timer);
  }, [config.enabled, config.performance.enabled, config.performance.showPerfMonitor]);

  const handlePingCdn = async () => {
    setPinging(true);
    try {
      const res = await chrome.runtime.sendMessage({ type: 'PING_CDN_HOSTS' });
      if (Array.isArray(res?.results)) {
        setPingResults(res.results);
      }
    } catch {
      // ignore
    } finally {
      setPinging(false);
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `betterbil-config-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const merged = mergeConfig(parsed);
        await saveConfig(merged);
        onConfigUpdate(merged);
        setImportStatus('配置已导入并生效');
      } catch {
        setImportStatus('导入失败：JSON 格式无效');
      }
    };
    input.click();
  };

  const showCdnBadge =
    config.enabled &&
    config.antiPcdn.enabled &&
    config.antiPcdn.showCdnBadge &&
    (pageType === 'video' || pageType === 'live') &&
    (stats.currentCdnHost || stats.pcdnReplaced > 0 || stats.webrtcBlocked > 0);

  return (
    <>
      {/* Live CDN Status Dock (collapsed tray by default, expands smoothly on hover) */}
      {showCdnBadge && (
        <div
          class="bb-cdn-badge"
          onClick={() => onSetDrawerOpen(true)}
          title="悬停查看当前 CDN 与防 PCDN 状态，点击打开控制台"
        >
          <span class={`bb-cdn-handle ${stats.currentCdnType === 'upos' ? '' : 'warn'}`}>
            <span class={`bb-trigger-dot ${stats.currentCdnType === 'upos' ? '' : 'off'}`} />
            <span>CDN</span>
          </span>
          <span class="bb-cdn-details">
            <span class={`bb-pill ${stats.currentCdnType === 'upos' ? 'upos' : 'warn'}`}>
              {stats.currentCdnType === 'upos'
                ? 'UPOS 优选'
                : stats.currentCdnType === 'unknown'
                  ? 'CDN 防护中'
                  : stats.currentCdnType.toUpperCase()}
            </span>
            {stats.currentCdnHost && <span>{stats.currentCdnHost}</span>}
            {stats.pcdnReplaced > 0 && (
              <span class="bb-pill cyan">已清洗 PCDN ×{stats.pcdnReplaced}</span>
            )}
            {stats.webrtcBlocked > 0 && (
              <span class="bb-pill warn">阻断 WebRTC ×{stats.webrtcBlocked}</span>
            )}
            {pageType === 'live' && stats.liveQualityCurrent && (
              <span class="bb-pill upos">画质: {stats.liveQualityCurrent}</span>
            )}
          </span>
        </div>
      )}

      {/* Performance Monitor HUD */}
      {config.enabled && config.performance.enabled && config.performance.showPerfMonitor && (
        <div class="bb-perf-hud">
          <div class="bb-perf-title">
            <span>BetterBil 性能监视器</span>
            <span>{pageType.toUpperCase()}</span>
          </div>
          <div>DOM 节点: {perfMetrics.domCount}</div>
          <div>JS 内存: {perfMetrics.heapMb}</div>
          <div>视频编码: {stats.codecActive || '未检测'}</div>
          <div>视频掉帧: {perfMetrics.droppedFrames}</div>
          <div>广告/信息流拦截: {stats.adsFiltered + stats.feedFiltered}</div>
        </div>
      )}

      {/* Interactive Manual Ad Element Picker */}
      {pickerOpen && (
        <ElementPicker
          pageType={pageType}
          onSaveRule={(rule: CustomBlockRule) => {
            mutate((d) => {
              d.enabled = true;
              d.adblock.enabled = true;
              const exists = d.adblock.customRules.some(
                (r) => r.selector === rule.selector && r.scope === rule.scope,
              );
              if (!exists) {
                d.adblock.customRules.unshift(rule);
              }
            });
          }}
          onClose={() => onSetPickerOpen(false)}
        />
      )}

      {/* Floating Trigger Dock (compact edge handle, expands on hover with quick ad picker) */}
      {config.ui.showFloatingTrigger && !drawerOpen && !pickerOpen && (
        <div class="bb-dock">
          <button
            type="button"
            class="bb-dock-btn"
            onClick={() => onSetDrawerOpen(true)}
            title="打开 BetterBil 增强设置面板"
          >
            <span class={`bb-trigger-dot ${config.enabled ? '' : 'off'}`} />
            <span>B+</span>
            <span class="bb-trigger-label">BetterBil</span>
          </button>
          <button
            type="button"
            class="bb-dock-pick"
            onClick={() => onSetPickerOpen(true)}
            title="手动框选屏蔽页面新广告 (快捷键 Alt+Shift+B)"
          >
            🎯 框选广告
          </button>
        </div>
      )}

      {/* Settings Drawer */}
      {drawerOpen && (
        <div
          class={`bb-backdrop ${config.ui.drawerSide === 'left' ? 'left' : ''}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) onSetDrawerOpen(false);
          }}
        >
          <div class="bb-drawer">
            <div class="bb-header">
              <div class="bb-brand">
                <div class="bb-logo">B+</div>
                <div>
                  <div class="bb-title">BetterBil 控制台</div>
                  <div class="bb-sub">
                    当前页面：{pageType} · 总开关 {config.enabled ? '已开启' : '已暂停'}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  class={`bb-switch ${config.enabled ? 'on' : ''}`}
                  title="全局总开关"
                  onClick={() => mutate((d) => { d.enabled = !d.enabled; })}
                />
                <button type="button" class="bb-close" onClick={() => onSetDrawerOpen(false)}>
                  ×
                </button>
              </div>
            </div>

            <div class="bb-tabs">
              {(
                [
                  ['pcdn', '防 PCDN'],
                  ['perf', '性能优化'],
                  ['live', '直播画质'],
                  ['feed', '主页与动态'],
                  ['adblock', '广告与配置'],
                ] as Array<[TabId, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  class={`bb-tab ${tab === id ? 'active' : ''}`}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div class="bb-body">
              {/* TAB 1: ANTI-PCDN */}
              {tab === 'pcdn' && (
                <>
                  <div class="bb-stat-grid">
                    <div class="bb-stat-box">
                      <div class="bb-stat-num">{stats.pcdnReplaced}</div>
                      <div class="bb-stat-label">本页已替换 PCDN/MCDN 节点</div>
                    </div>
                    <div class="bb-stat-box">
                      <div class="bb-stat-num">{stats.webrtcBlocked}</div>
                      <div class="bb-stat-label">已阻断 WebRTC/P2P 通道</div>
                    </div>
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">PCDN 双向防护</div>
                    <ToggleRow
                      label="启用防 PCDN 模块"
                      desc="同时阻断上行偷跑并清洗劣质下载节点"
                      checked={config.antiPcdn.enabled}
                      onToggle={(v) => mutate((d) => { d.antiPcdn.enabled = v; })}
                    />
                    <ToggleRow
                      label="彻底禁用 WebRTC / P2P 上传"
                      desc="拦截 RTCPeerConnection 与 P2P Tracker WebSocket，防止偷跑宽带上行"
                      checked={config.antiPcdn.blockWebRTC}
                      onToggle={(v) => mutate((d) => { d.antiPcdn.blockWebRTC = v; })}
                    />
                    <ToggleRow
                      label="关闭播放器 P2P 参数"
                      desc="将直播与点播响应中的 p2p_type / enable_p2p 强制置为关闭"
                      checked={config.antiPcdn.stripP2pParams}
                      onToggle={(v) => mutate((d) => { d.antiPcdn.stripP2pParams = v; })}
                    />
                    <ToggleRow
                      label="自动替换 PCDN / MCDN 下载节点"
                      desc="优先提拔正规 UPOS 镜像节点，原地址保留在队尾作安全兜底"
                      checked={config.antiPcdn.replacePcdnNodes}
                      onToggle={(v) => mutate((d) => { d.antiPcdn.replacePcdnNodes = v; })}
                    />
                    <ToggleRow
                      label="在播放页显示 CDN 状态角标"
                      checked={config.antiPcdn.showCdnBadge}
                      onToggle={(v) => mutate((d) => { d.antiPcdn.showCdnBadge = v; })}
                    />
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">优选 UPOS CDN 节点</div>
                    <div class="bb-row">
                      <span class="bb-row-label">目标镜像节点</span>
                      <select
                        class="bb-select"
                        value={config.antiPcdn.preferredCdn}
                        onChange={(e) =>
                          mutate((d) => {
                            d.antiPcdn.preferredCdn = (e.target as HTMLSelectElement)
                              .value as PreferredCdnHost;
                          })
                        }
                      >
                        <option value="auto">智能自动优选（推荐）</option>
                        {UPOS_CDN_PRESETS.map((p) => (
                          <option key={p.host} value={p.host}>
                            {p.label}
                          </option>
                        ))}
                        <option value="custom">自定义 UPOS 域名</option>
                      </select>
                    </div>

                    {config.antiPcdn.preferredCdn === 'custom' && (
                      <input
                        class="bb-input"
                        placeholder="例如：upos-sz-mirrorali.bilivideo.com"
                        value={config.antiPcdn.customCdnHost}
                        onInput={(e) =>
                          mutate((d) => {
                            d.antiPcdn.customCdnHost = (e.target as HTMLInputElement).value;
                          })
                        }
                      />
                    )}

                    <div class="bb-row">
                      <span class="bb-row-desc">一键测试本机到各大厂 UPOS 节点延迟</span>
                      <button
                        type="button"
                        class="bb-btn primary"
                        disabled={pinging}
                        onClick={() => void handlePingCdn()}
                      >
                        {pinging ? '测速中...' : '测速优选'}
                      </button>
                    </div>

                    {pingResults.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {pingResults.map((r) => (
                          <div key={r.host} class="bb-row" style={{ fontSize: '12px' }}>
                            <span>{r.label}</span>
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                              <span style={{ color: r.latencyMs ? '#4ade80' : '#fb7299' }}>
                                {r.latencyMs ? `${r.latencyMs} ms` : '超时'}
                              </span>
                              <button
                                type="button"
                                class="bb-btn"
                                onClick={() =>
                                  mutate((d) => {
                                    d.antiPcdn.preferredCdn = r.host as PreferredCdnHost;
                                  })
                                }
                              >
                                选用
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* TAB 2: PERFORMANCE */}
              {tab === 'perf' && (
                <>
                  <div class="bb-card">
                    <div class="bb-card-title">解码与硬件减负</div>
                    <ToggleRow
                      label="启用性能优化模块"
                      checked={config.performance.enabled}
                      onToggle={(v) => mutate((d) => { d.performance.enabled = v; })}
                    />
                    <div class="bb-row">
                      <div class="bb-row-info">
                        <span class="bb-row-label">视频解码编码策略</span>
                        <span class="bb-row-desc">无 AV1 硬解的电脑强烈建议禁用 AV1 软解</span>
                      </div>
                      <select
                        class="bb-select"
                        value={config.performance.codecPreference}
                        onChange={(e) =>
                          mutate((d) => {
                            d.performance.codecPreference = (e.target as HTMLSelectElement)
                              .value as CodecPreference;
                          })
                        }
                      >
                        <option value="default">跟随浏览器硬件自动协商（推荐，最流畅）</option>
                        <option value="no-av1">禁用 AV1（无 AV1 硬解老显卡推荐）</option>
                        <option value="avc-only">强制 H.264 / AVC（最低 CPU 占用）</option>
                        <option value="hevc-prefer">优先 HEVC / H.265</option>
                      </select>
                    </div>
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">渲染、动效与内存治理</div>
                    <ToggleRow
                      label="禁用卡片悬停自动预播"
                      desc="防止首页/搜索页滚动时频繁创建隐藏视频解码器"
                      checked={config.performance.disableHoverPreview}
                      onToggle={(v) => mutate((d) => { d.performance.disableHoverPreview = v; })}
                    />
                    <ToggleRow
                      label="屏蔽高耗能动效与直播礼物特效"
                      desc="隐藏 SVGA/WebGL 礼物特效、PK 动画、动态头像框并降级毛玻璃层"
                      checked={config.performance.disableHeavyEffects}
                      onToggle={(v) => mutate((d) => { d.performance.disableHeavyEffects = v; })}
                    />
                    <ToggleRow
                      label="直播间弹幕 DOM 自动回收"
                      desc="防止长时间挂机看直播导致聊天区内存暴涨至数 GB"
                      checked={config.performance.pruneLiveChatDom}
                      onToggle={(v) => mutate((d) => { d.performance.pruneLiveChatDom = v; })}
                    />
                    {config.performance.pruneLiveChatDom && (
                      <div class="bb-row">
                        <span class="bb-row-label">保留最大聊天条数</span>
                        <input
                          type="number"
                          class="bb-input"
                          style={{ width: '90px' }}
                          min={20}
                          max={300}
                          value={config.performance.maxLiveChatItems}
                          onChange={(e) =>
                            mutate((d) => {
                              d.performance.maxLiveChatItems = Math.max(
                                20,
                                Number((e.target as HTMLInputElement).value) || 80,
                              );
                            })
                          }
                        />
                      </div>
                    )}
                    <ToggleRow
                      label="后台标签页自动节流"
                      desc="切换标签页后暂停装饰动画与弹幕重绘"
                      checked={config.performance.throttleBackgroundTab}
                      onToggle={(v) => mutate((d) => { d.performance.throttleBackgroundTab = v; })}
                    />
                    <ToggleRow
                      label="屏蔽后台埋点与日志上报 (DNR)"
                      desc="从网络层阻断 data.bilibili.com 等高频统计上报"
                      checked={config.performance.blockTelemetry}
                      onToggle={(v) => mutate((d) => { d.performance.blockTelemetry = v; })}
                    />
                    <ToggleRow
                      label="直播纯音频挂机模式"
                      desc="挂起直播视频画面与弹幕，仅保留声音，极大幅降低 GPU 占用"
                      checked={config.performance.liveAudioOnlyMode}
                      onToggle={(v) => mutate((d) => { d.performance.liveAudioOnlyMode = v; })}
                    />
                    <ToggleRow
                      label="显示实时性能监视器 HUD"
                      desc="左上角展示 DOM 数、JS 堆内存、当前编码与掉帧"
                      checked={config.performance.showPerfMonitor}
                      onToggle={(v) => mutate((d) => { d.performance.showPerfMonitor = v; })}
                    />
                  </div>
                </>
              )}

              {/* TAB 3: LIVE QUALITY */}
              {tab === 'live' && (
                <>
                  <div class="bb-stat-grid">
                    <div class="bb-stat-box">
                      <div class="bb-stat-num">{stats.liveQualityCurrent || '--'}</div>
                      <div class="bb-stat-label">当前直播画质</div>
                    </div>
                    <div class="bb-stat-box">
                      <div class="bb-stat-num">{stats.liveQualityTarget || '--'}</div>
                      <div class="bb-stat-label">探测到的目标最高画质</div>
                    </div>
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">直播进房自动最高画质</div>
                    <ToggleRow
                      label="启用自动最高画质"
                      desc="点进直播间自动读取 accept_qn 并切换至可用最高画质"
                      checked={config.liveQuality.enabled}
                      onToggle={(v) => mutate((d) => { d.liveQuality.enabled = v; })}
                    />
                    <div class="bb-row">
                      <span class="bb-row-label">最高画质策略</span>
                      <select
                        class="bb-select"
                        value={config.liveQuality.strategy}
                        onChange={(e) =>
                          mutate((d) => {
                            d.liveQuality.strategy = (e.target as HTMLSelectElement)
                              .value as LiveQualityStrategy;
                          })
                        }
                      >
                        <option value="true-original">真原画 / 原画优先（推荐）</option>
                        <option value="max-numeric">严格按数值最高（含杜比）</option>
                      </select>
                    </div>
                    <ToggleRow
                      label="排除杜比档位 (QN 30000)"
                      desc="部分浏览器播放杜比直播容易卡顿或无声时建议开启"
                      checked={config.liveQuality.excludeDolby}
                      onToggle={(v) => mutate((d) => { d.liveQuality.excludeDolby = v; })}
                    />
                    <div class="bb-row">
                      <span class="bb-row-label">优先拉流协议</span>
                      <select
                        class="bb-select"
                        value={config.liveQuality.preferredProtocol}
                        onChange={(e) =>
                          mutate((d) => {
                            d.liveQuality.preferredProtocol = (e.target as HTMLSelectElement)
                              .value as LiveProtocolPreference;
                          })
                        }
                      >
                        <option value="auto">自动</option>
                        <option value="http_stream">FLV (低延迟)</option>
                        <option value="http_hls">HLS (抗抖动)</option>
                      </select>
                    </div>
                    <ToggleRow
                      label="防自动降画质守护"
                      desc="流重连被降级时自动恢复最高画质；若你手动切低画质则尊重你的选择"
                      checked={config.liveQuality.guardFallback}
                      onToggle={(v) => mutate((d) => { d.liveQuality.guardFallback = v; })}
                    />

                    {pageType === 'live' && (
                      <button
                        type="button"
                        class="bb-btn primary"
                        onClick={() => props.onForceLiveMaxQuality()}
                      >
                        立即强制切换至最高画质
                      </button>
                    )}
                  </div>
                </>
              )}

              {/* TAB 4: FEED REFACTOR */}
              {tab === 'feed' && (
                <>
                  <div class="bb-stat-grid">
                    <div class="bb-stat-box">
                      <div class="bb-stat-num">{stats.homeDeduped}</div>
                      <div class="bb-stat-label">本页已去重重复推荐视频</div>
                    </div>
                    <div class="bb-stat-box">
                      <div class="bb-stat-num">{seenHomeCount}</div>
                      <div class="bb-stat-label">本地去重库已记录视频数</div>
                    </div>
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">主页推荐视频去重</div>
                    <ToggleRow
                      label="开启主页推荐自动去重"
                      desc="换一换、下滑加载和 F5 刷新后自动过滤已刷过的重复视频，拒绝反复推老面孔"
                      checked={config.feedRefactor.homeDedupeEnabled}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.homeDedupeEnabled = v; })}
                    />
                    {config.feedRefactor.homeDedupeEnabled && (
                      <>
                        <div class="bb-row">
                          <span class="bb-row-label">去重记忆周期</span>
                          <select
                            class="bb-select"
                            value={config.feedRefactor.homeDedupeTtlHours}
                            onChange={(e) =>
                              mutate((d) => {
                                d.feedRefactor.homeDedupeTtlHours = Number(
                                  (e.target as HTMLSelectElement).value,
                                );
                              })
                            }
                          >
                            <option value={0}>仅本次页面会话</option>
                            <option value={24}>24 小时内不重复</option>
                            <option value={168}>7 天内不重复（推荐）</option>
                            <option value={720}>30 天内不重复</option>
                          </select>
                        </div>
                        <div class="bb-row">
                          <span class="bb-row-desc">
                            最多保留最近 2000 条记录，仅存本地（内置兜底机制不会白屏）
                          </span>
                          <button
                            type="button"
                            class="bb-btn danger"
                            onClick={() => {
                              props.onClearHomeDedupe();
                              setSeenHomeCount(0);
                            }}
                          >
                            清空去重记录
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">主页重构 (www.bilibili.com)</div>
                    <ToggleRow
                      label="启用主页与动态重构模块"
                      checked={config.feedRefactor.enabled}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.enabled = v; })}
                    />
                    <ToggleRow
                      label="高密度纯净网格布局"
                      desc="隐藏巨型推广横幅与轮播广告，API 级过滤后自动紧凑重排无留白"
                      checked={config.feedRefactor.homeCleanLayout}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.homeCleanLayout = v; })}
                    />
                    <ToggleRow
                      label="极简专注模式"
                      desc="进一步隐藏频道推荐条与多余导航入口"
                      checked={config.feedRefactor.homeMinimalMode}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.homeMinimalMode = v; })}
                    />
                    <div class="bb-row">
                      <span class="bb-row-label">每行视频列数</span>
                      <select
                        class="bb-select"
                        value={config.feedRefactor.homeGridColumns}
                        onChange={(e) =>
                          mutate((d) => {
                            d.feedRefactor.homeGridColumns = Number(
                              (e.target as HTMLSelectElement).value,
                            ) as 4 | 5 | 6;
                          })
                        }
                      >
                        <option value={4}>4 列（大卡片）</option>
                        <option value={5}>5 列（均衡推荐）</option>
                        <option value={6}>6 列（极高密度）</option>
                      </select>
                    </div>
                    <ToggleRow
                      label="显示完整标题（减少截断）"
                      checked={config.feedRefactor.homeShowFullTitle}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.homeShowFullTitle = v; })}
                    />
                    <div class="bb-row">
                      <span class="bb-row-label">最短时长过滤（秒，0 为不限）</span>
                      <input
                        type="number"
                        class="bb-input"
                        style={{ width: '90px' }}
                        min={0}
                        step={15}
                        value={config.feedRefactor.homeMinDurationSec}
                        onChange={(e) =>
                          mutate((d) => {
                            d.feedRefactor.homeMinDurationSec = Math.max(
                              0,
                              Number((e.target as HTMLInputElement).value) || 0,
                            );
                          })
                        }
                      />
                    </div>
                    <div class="bb-row">
                      <span class="bb-row-label">最低播放量过滤（0 为不限）</span>
                      <input
                        type="number"
                        class="bb-input"
                        style={{ width: '100px' }}
                        min={0}
                        step={1000}
                        value={config.feedRefactor.homeMinViews}
                        onChange={(e) =>
                          mutate((d) => {
                            d.feedRefactor.homeMinViews = Math.max(
                              0,
                              Number((e.target as HTMLInputElement).value) || 0,
                            );
                          })
                        }
                      />
                    </div>
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">个人动态重构 (t.bilibili.com)</div>
                    <ToggleRow
                      label="动态页纯净加宽布局"
                      desc="隐藏左右两侧冗余热搜/广告栏，主动态流居中加宽"
                      checked={config.feedRefactor.dynamicCleanLayout}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.dynamicCleanLayout = v; })}
                    />
                    <ToggleRow
                      label="视频投稿网格视图"
                      desc="仅以多列视频网格展示关注 UP 的新投稿，一眼扫完"
                      checked={config.feedRefactor.dynamicVideoGridMode}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.dynamicVideoGridMode = v; })}
                    />
                    <ToggleRow
                      label="过滤转发抽奖动态"
                      checked={config.feedRefactor.dynamicHideLottery}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.dynamicHideLottery = v; })}
                    />
                    <ToggleRow
                      label="过滤带货/商品/商业预约动态"
                      checked={config.feedRefactor.dynamicHideCommerce}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.dynamicHideCommerce = v; })}
                    />
                    <ToggleRow
                      label="过滤直播开播通知"
                      checked={config.feedRefactor.dynamicHideLiveNotice}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.dynamicHideLiveNotice = v; })}
                    />
                    <ToggleRow
                      label="过滤纯转发动态"
                      checked={config.feedRefactor.dynamicHideRepost}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.dynamicHideRepost = v; })}
                    />
                    <ToggleRow
                      label="本地动态已读追踪"
                      desc="滚动浏览后自动标记已读，支持动态顶栏一键已读"
                      checked={config.feedRefactor.dynamicTrackRead}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.dynamicTrackRead = v; })}
                    />
                    <ToggleRow
                      label="仅看未读动态"
                      checked={config.feedRefactor.dynamicOnlyUnread}
                      onToggle={(v) => mutate((d) => { d.feedRefactor.dynamicOnlyUnread = v; })}
                    />
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">关键词 / 正则 & UP 主屏蔽列表</div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        class="bb-input"
                        placeholder="输入关键词或 /正则/i 后回车"
                        value={keywordInput}
                        onInput={(e) => setKeywordInput((e.target as HTMLInputElement).value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && keywordInput.trim()) {
                            const val = keywordInput.trim();
                            setKeywordInput('');
                            mutate((d) => {
                              if (!d.feedRefactor.homeBlockKeywords.includes(val)) {
                                d.feedRefactor.homeBlockKeywords.push(val);
                              }
                            });
                          }
                        }}
                      />
                      <button
                        type="button"
                        class="bb-btn primary"
                        onClick={() => {
                          const val = keywordInput.trim();
                          if (!val) return;
                          setKeywordInput('');
                          mutate((d) => {
                            if (!d.feedRefactor.homeBlockKeywords.includes(val)) {
                              d.feedRefactor.homeBlockKeywords.push(val);
                            }
                          });
                        }}
                      >
                        添加
                      </button>
                    </div>

                    {config.feedRefactor.homeBlockKeywords.length > 0 && (
                      <div class="bb-tags">
                        {config.feedRefactor.homeBlockKeywords.map((kw) => (
                          <span key={kw} class="bb-tag">
                            {kw}
                            <button
                              type="button"
                              onClick={() =>
                                mutate((d) => {
                                  d.feedRefactor.homeBlockKeywords =
                                    d.feedRefactor.homeBlockKeywords.filter((k) => k !== kw);
                                })
                              }
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    {config.feedRefactor.homeBlockedUps.length > 0 && (
                      <>
                        <div class="bb-row-desc">已屏蔽 UP 主（悬停主页视频卡右上角可一键屏蔽）：</div>
                        <div class="bb-tags">
                          {config.feedRefactor.homeBlockedUps.map((up) => (
                            <span key={`${up.mid}-${up.name}`} class="bb-tag">
                              UP: {up.name || up.mid}
                              <button
                                type="button"
                                onClick={() =>
                                  mutate((d) => {
                                    d.feedRefactor.homeBlockedUps =
                                      d.feedRefactor.homeBlockedUps.filter(
                                        (u) => !(u.mid === up.mid && u.name === up.name),
                                      );
                                  })
                                }
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">首页推荐历史回溯（最近 {historyItems.length} 条）</div>
                    {historyItems.length === 0 ? (
                      <div class="bb-row-desc">刷新首页推荐流后，这里会自动记录最近刷过的视频，防手滑丢失。</div>
                    ) : (
                      <div class="bb-history-list">
                        {historyItems.slice(0, 30).map((item) => (
                          <a
                            key={item.bvid}
                            class="bb-history-item"
                            href={item.uri}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <span class="bb-history-title">{item.title}</span>
                            <span class="bb-history-meta">
                              {item.ownerName} · {item.bvid}
                            </span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* TAB 5: ADBLOCK & CONFIG */}
              {tab === 'adblock' && (
                <>
                  <div class="bb-stat-grid">
                    <div class="bb-stat-box">
                      <div class="bb-stat-num">{stats.adsFiltered}</div>
                      <div class="bb-stat-label">本页接口级广告拦截</div>
                    </div>
                    <div class="bb-stat-box">
                      <div class="bb-stat-num">{stats.sponsorSegmentsSkipped}</div>
                      <div class="bb-stat-label">已自动跳过恰饭片段</div>
                    </div>
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">
                      手动选择屏蔽广告（共 {config.adblock.customRules.length} 条自定义规则）
                    </div>
                    <div class="bb-row">
                      <div class="bb-row-info">
                        <span class="bb-row-label">可视化框选新广告元素</span>
                        <span class="bb-row-desc">
                          遇到 B 站新推出的广告时，直接点选即可生成屏蔽规则（快捷键 Alt+Shift+B）
                        </span>
                      </div>
                      <button
                        type="button"
                        class="bb-btn primary"
                        onClick={() => onSetPickerOpen(true)}
                      >
                        🎯 手动框选
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        class="bb-input"
                        placeholder="或直接粘贴 CSS 选择器，例如 .feed-card:has(.new-ad)"
                        value={manualSelectorInput}
                        onInput={(e) => {
                          setManualSelectorInput((e.target as HTMLInputElement).value);
                          setManualRuleError('');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const sel = manualSelectorInput.trim();
                            if (!sel) return;
                            if (!isValidCssSelector(sel)) {
                              setManualRuleError('选择器无效或命中范围过大（已阻止 body/div 等根节点）');
                              return;
                            }
                            setManualSelectorInput('');
                            setManualRuleError('');
                            mutate((d) => {
                              d.adblock.customRules.unshift({
                                id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                                selector: sel,
                                scope: pageTypeToRuleScope(pageType),
                                enabled: true,
                                note: '手动输入规则',
                                createdAt: Date.now(),
                              });
                            });
                          }
                        }}
                      />
                      <button
                        type="button"
                        class="bb-btn"
                        onClick={() => {
                          const sel = manualSelectorInput.trim();
                          if (!sel) return;
                          if (!isValidCssSelector(sel)) {
                            setManualRuleError('选择器无效或命中范围过大（已阻止 body/div 等根节点）');
                            return;
                          }
                          setManualSelectorInput('');
                          setManualRuleError('');
                          mutate((d) => {
                            d.adblock.customRules.unshift({
                              id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                              selector: sel,
                              scope: pageTypeToRuleScope(pageType),
                              enabled: true,
                              note: '手动输入规则',
                              createdAt: Date.now(),
                            });
                          });
                        }}
                      >
                        添加
                      </button>
                    </div>
                    {manualRuleError && <div class="bb-picker-err">{manualRuleError}</div>}

                    {config.adblock.customRules.length > 0 && (
                      <>
                        <div class="bb-rule-list">
                          {config.adblock.customRules.map((rule) => (
                            <div key={rule.id} class="bb-rule-item">
                              <div class="bb-rule-main">
                                <div class="bb-rule-meta">
                                  <span class="bb-pill cyan">
                                    {SCOPE_LABELS[rule.scope] || rule.scope}
                                  </span>
                                  <span>{rule.note || '自定义屏蔽规则'}</span>
                                </div>
                                <div class="bb-rule-sel" title={rule.selector}>
                                  {rule.selector}
                                </div>
                              </div>
                              <div class="bb-rule-ops">
                                <button
                                  type="button"
                                  class={`bb-switch ${rule.enabled ? 'on' : ''}`}
                                  title={rule.enabled ? '点击暂禁用此规则' : '点击启用此规则'}
                                  onClick={() =>
                                    mutate((d) => {
                                      const target = d.adblock.customRules.find(
                                        (r) => r.id === rule.id,
                                      );
                                      if (target) target.enabled = !target.enabled;
                                    })
                                  }
                                />
                                <button
                                  type="button"
                                  class="bb-close"
                                  title="删除此规则"
                                  onClick={() =>
                                    mutate((d) => {
                                      d.adblock.customRules = d.adblock.customRules.filter(
                                        (r) => r.id !== rule.id,
                                      );
                                    })
                                  }
                                >
                                  ×
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div class="bb-row">
                          <span class="bb-row-desc">导出配置时会自动备份以上所有自定义屏蔽规则</span>
                          <button
                            type="button"
                            class="bb-btn danger"
                            onClick={() =>
                              mutate((d) => {
                                d.adblock.customRules = [];
                              })
                            }
                          >
                            清空规则
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">三层立体广告屏蔽</div>
                    <ToggleRow
                      label="启用广告屏蔽模块"
                      checked={config.adblock.enabled}
                      onToggle={(v) => mutate((d) => { d.adblock.enabled = v; })}
                    />
                    <ToggleRow
                      label="L1 网络层阻断 (DNR)"
                      desc="请求发出前拦截 cm.bilibili.com / ad.bilibili.com 等广告源"
                      checked={config.adblock.blockNetworkDnr}
                      onToggle={(v) => mutate((d) => { d.adblock.blockNetworkDnr = v; })}
                    />
                    <ToggleRow
                      label="L2+L3 首页与播放页推荐广告清理"
                      desc="清洗推广卡片、侧边游戏广告与 App 诱导条，零空白占位"
                      checked={config.adblock.cleanFeedAds}
                      onToggle={(v) => mutate((d) => { d.adblock.cleanFeedAds = v; })}
                    />
                    <ToggleRow
                      label="搜索框默认广告词与热搜推广清理"
                      checked={config.adblock.cleanSearchAds}
                      onToggle={(v) => mutate((d) => { d.adblock.cleanSearchAds = v; })}
                    />
                    <ToggleRow
                      label="评论区置顶带货 / 蓝链商品广告清理"
                      checked={config.adblock.cleanCommentAds}
                      onToggle={(v) => mutate((d) => { d.adblock.cleanCommentAds = v; })}
                    />
                    <ToggleRow
                      label="播放器内推广弹窗与关联卡片清理"
                      checked={config.adblock.cleanPlayerPromo}
                      onToggle={(v) => mutate((d) => { d.adblock.cleanPlayerPromo = v; })}
                    />
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">视频内恰饭片段跳过 (SponsorBlock)</div>
                    <ToggleRow
                      label="启用 BilibiliSponsorBlock 众包跳过"
                      desc="可选功能：开启后仅按 BV 号向 bsbsb.top 查询恰饭时间轴"
                      checked={config.adblock.sponsorBlockEnabled}
                      onToggle={(v) => mutate((d) => { d.adblock.sponsorBlockEnabled = v; })}
                    />
                    {config.adblock.sponsorBlockEnabled && (
                      <>
                        <ToggleRow
                          label="进入片段时自动跳过"
                          checked={config.adblock.sponsorBlockAutoSkip}
                          onToggle={(v) => mutate((d) => { d.adblock.sponsorBlockAutoSkip = v; })}
                        />
                        <div class="bb-tags">
                          {(
                            [
                              ['sponsor', '恰饭广告'],
                              ['selfpromo', '自我推广'],
                              ['interaction', '三连提醒'],
                              ['intro', '片头'],
                              ['outro', '片尾'],
                            ] as Array<[SponsorBlockCategory, string]>
                          ).map(([cat, label]) => {
                            const active = config.adblock.sponsorBlockCategories.includes(cat);
                            return (
                              <button
                                key={cat}
                                type="button"
                                class={`bb-btn ${active ? 'primary' : ''}`}
                                onClick={() =>
                                  mutate((d) => {
                                    const list = d.adblock.sponsorBlockCategories;
                                    d.adblock.sponsorBlockCategories = active
                                      ? list.filter((c) => c !== cat)
                                      : [...list, cat];
                                  })
                                }
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>

                  <div class="bb-card">
                    <div class="bb-card-title">界面与配置管理</div>
                    <ToggleRow
                      label="在页面右下角显示悬浮入口按钮"
                      checked={config.ui.showFloatingTrigger}
                      onToggle={(v) => mutate((d) => { d.ui.showFloatingTrigger = v; })}
                    />
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button type="button" class="bb-btn" onClick={handleExport}>
                        导出配置 JSON
                      </button>
                      <button type="button" class="bb-btn" onClick={handleImport}>
                        导入配置 JSON
                      </button>
                      <button
                        type="button"
                        class="bb-btn danger"
                        onClick={() => {
                          const fresh = structuredClone(DEFAULT_CONFIG);
                          void saveConfig(fresh);
                          onConfigUpdate(fresh);
                          setImportStatus('已恢复默认配置');
                        }}
                      >
                        恢复默认
                      </button>
                    </div>
                    {importStatus && <div class="bb-note">{importStatus}</div>}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
