export const OVERLAY_SHADOW_CSS = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #e6ecf5;
}

* {
  box-sizing: border-box;
}

.bb-trigger {
  position: fixed;
  right: 0;
  bottom: 24px;
  z-index: 2147483640;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px 7px 11px;
  border-radius: 999px 0 0 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-right: none;
  background: linear-gradient(135deg, rgba(22, 26, 36, 0.88), rgba(16, 20, 30, 0.92));
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  opacity: 0.72;
  box-shadow: -4px 4px 18px rgba(0, 0, 0, 0.28);
  transition: opacity 0.2s ease, border-color 0.2s ease, padding 0.2s ease;
}
.bb-trigger:hover {
  opacity: 1;
  padding-right: 14px;
  border-color: #00aeec;
}
.bb-trigger-label {
  display: inline-block;
  max-width: 0;
  opacity: 0;
  overflow: hidden;
  white-space: nowrap;
  transition: max-width 0.22s ease, opacity 0.2s ease;
}
.bb-trigger:hover .bb-trigger-label {
  max-width: 90px;
  opacity: 1;
}
.bb-trigger-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #22c55e;
  box-shadow: 0 0 8px rgba(34, 197, 94, 0.7);
}
.bb-trigger-dot.off {
  background: #64748b;
  box-shadow: none;
}

.bb-cdn-badge {
  position: fixed;
  left: 0;
  bottom: 20px;
  z-index: 2147483635;
  display: flex;
  align-items: center;
  gap: 0;
  padding: 6px 9px 6px 8px;
  border-radius: 0 999px 999px 0;
  background: rgba(16, 20, 30, 0.82);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-left: none;
  font-size: 11px;
  color: #cbd5e1;
  opacity: 0.68;
  cursor: pointer;
  box-shadow: 4px 4px 16px rgba(0, 0, 0, 0.26);
  transition: opacity 0.2s ease, border-color 0.2s ease, padding 0.2s ease, gap 0.2s ease;
}
.bb-cdn-badge:hover {
  opacity: 1;
  gap: 8px;
  padding: 6px 12px 6px 10px;
  border-color: rgba(0, 174, 236, 0.5);
  background: rgba(16, 20, 30, 0.94);
}
.bb-cdn-handle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  font-weight: 700;
  font-size: 10px;
  letter-spacing: 0.3px;
  color: #4ade80;
}
.bb-cdn-handle.warn {
  color: #fb7299;
}
.bb-cdn-details {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 0;
  opacity: 0;
  overflow: hidden;
  white-space: nowrap;
  transition: max-width 0.28s ease, opacity 0.22s ease;
}
.bb-cdn-badge:hover .bb-cdn-details {
  max-width: 680px;
  opacity: 1;
}
.bb-pill {
  padding: 2px 6px;
  border-radius: 5px;
  font-weight: 600;
  font-size: 10px;
}
.bb-pill.upos { background: rgba(34, 197, 94, 0.18); color: #4ade80; }
.bb-pill.warn { background: rgba(251, 114, 153, 0.2); color: #fb7299; }
.bb-pill.cyan { background: rgba(0, 174, 236, 0.2); color: #38bdf8; }

.bb-perf-hud {
  position: fixed;
  left: 16px;
  top: 72px;
  z-index: 2147483635;
  padding: 9px 12px;
  border-radius: 10px;
  background: rgba(15, 19, 28, 0.9);
  border: 1px solid rgba(0, 174, 236, 0.35);
  font-size: 11px;
  line-height: 1.6;
  color: #d7e2f0;
  min-width: 196px;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.32);
}
.bb-perf-title {
  font-weight: 700;
  color: #00aeec;
  margin-bottom: 4px;
  display: flex;
  justify-content: space-between;
}

.bb-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2147483645;
  background: rgba(6, 10, 18, 0.52);
  display: flex;
  justify-content: flex-end;
}
.bb-backdrop.left {
  justify-content: flex-start;
}

.bb-drawer {
  width: 450px;
  max-width: 96vw;
  height: 100vh;
  background: #121620;
  border-left: 1px solid rgba(255, 255, 255, 0.12);
  display: flex;
  flex-direction: column;
  box-shadow: -12px 0 36px rgba(0, 0, 0, 0.5);
}
.bb-backdrop.left .bb-drawer {
  border-left: none;
  border-right: 1px solid rgba(255, 255, 255, 0.12);
}

.bb-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: linear-gradient(90deg, rgba(251, 114, 153, 0.12), rgba(0, 174, 236, 0.1));
}
.bb-brand {
  display: flex;
  align-items: center;
  gap: 10px;
}
.bb-logo {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: linear-gradient(135deg, #fb7299, #00aeec);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 13px;
  color: #fff;
}
.bb-title {
  font-size: 15px;
  font-weight: 700;
  color: #fff;
}
.bb-sub {
  font-size: 11px;
  color: #94a3b8;
}

.bb-close {
  border: none;
  background: rgba(255, 255, 255, 0.08);
  color: #cbd5e1;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  cursor: pointer;
  font-size: 15px;
}
.bb-close:hover {
  background: rgba(251, 114, 153, 0.25);
  color: #fff;
}

.bb-tabs {
  display: flex;
  gap: 4px;
  padding: 10px 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  overflow-x: auto;
}
.bb-tab {
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.bb-tab:hover {
  color: #e2e8f0;
  background: rgba(255, 255, 255, 0.05);
}
.bb-tab.active {
  background: rgba(0, 174, 236, 0.16);
  border-color: rgba(0, 174, 236, 0.45);
  color: #38bdf8;
}

.bb-body {
  flex: 1;
  overflow-y: auto;
  padding: 14px 16px 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.bb-card {
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 11px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.bb-card-title {
  font-size: 12px;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.4px;
}

.bb-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.bb-row-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.bb-row-label {
  font-size: 13px;
  font-weight: 500;
  color: #eef2f7;
}
.bb-row-desc {
  font-size: 11px;
  color: #8b9bb4;
  line-height: 1.35;
}

.bb-switch {
  position: relative;
  width: 38px;
  height: 21px;
  border-radius: 999px;
  border: none;
  background: #334155;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.16s ease;
}
.bb-switch.on {
  background: #00aeec;
}
.bb-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.16s ease;
}
.bb-switch.on::after {
  transform: translateX(17px);
}

.bb-select,
.bb-input {
  background: #0d1118;
  color: #eef2f7;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 7px;
  padding: 6px 9px;
  font-size: 12px;
  outline: none;
}
.bb-select:focus,
.bb-input:focus {
  border-color: #00aeec;
}
.bb-input {
  width: 100%;
}

.bb-btn {
  border: 1px solid rgba(255, 255, 255, 0.15);
  background: rgba(255, 255, 255, 0.06);
  color: #e2e8f0;
  border-radius: 8px;
  padding: 6px 11px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.bb-btn:hover {
  border-color: #00aeec;
  color: #fff;
}
.bb-btn.primary {
  background: #00aeec;
  border-color: #00aeec;
  color: #fff;
}
.bb-btn.danger {
  border-color: rgba(251, 114, 153, 0.45);
  color: #fb7299;
}

.bb-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.bb-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
  font-size: 11px;
  color: #e2e8f0;
}
.bb-tag button {
  border: none;
  background: none;
  color: #fb7299;
  cursor: pointer;
  padding: 0;
  font-size: 12px;
}

.bb-history-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 240px;
  overflow-y: auto;
}
.bb-history-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 9px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
  text-decoration: none;
  color: #e2e8f0;
  border: 1px solid transparent;
}
.bb-history-item:hover {
  border-color: rgba(0, 174, 236, 0.5);
}
.bb-history-title {
  font-size: 12px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bb-history-meta {
  font-size: 10px;
  color: #8b9bb4;
}

.bb-stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}
.bb-stat-box {
  background: rgba(0, 0, 0, 0.25);
  border-radius: 8px;
  padding: 8px 10px;
}
.bb-stat-num {
  font-size: 16px;
  font-weight: 700;
  color: #38bdf8;
}
.bb-stat-label {
  font-size: 11px;
  color: #94a3b8;
}

.bb-note {
  font-size: 11px;
  color: #94a3b8;
  background: rgba(0, 174, 236, 0.08);
  border: 1px solid rgba(0, 174, 236, 0.22);
  border-radius: 8px;
  padding: 8px 10px;
  line-height: 1.45;
}

/* Floating dock wrapper with quick pick button */
.bb-dock {
  position: fixed;
  right: 0;
  bottom: 24px;
  z-index: 2147483640;
  display: flex;
  align-items: center;
  border-radius: 999px 0 0 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-right: none;
  background: linear-gradient(135deg, rgba(22, 26, 36, 0.88), rgba(16, 20, 30, 0.94));
  opacity: 0.72;
  box-shadow: -4px 4px 18px rgba(0, 0, 0, 0.28);
  transition: opacity 0.2s ease, border-color 0.2s ease;
  overflow: hidden;
}
.bb-dock:hover {
  opacity: 1;
  border-color: #00aeec;
}
.bb-dock-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px 7px 11px;
  border: none;
  background: transparent;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.bb-dock-pick {
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 0;
  opacity: 0;
  padding: 7px 0;
  border: none;
  border-left: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(251, 114, 153, 0.16);
  color: #fda4af;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  cursor: pointer;
  transition: max-width 0.22s ease, opacity 0.2s ease, padding 0.2s ease, background 0.15s ease;
}
.bb-dock:hover .bb-dock-pick {
  max-width: 110px;
  opacity: 1;
  padding: 7px 11px;
}
.bb-dock-pick:hover {
  background: rgba(251, 114, 153, 0.34);
  color: #fff;
}
.bb-dock:hover .bb-trigger-label {
  max-width: 90px;
  opacity: 1;
}

/* Custom ad rule list items inside drawer */
.bb-rule-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 240px;
  overflow-y: auto;
}
.bb-rule-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.26);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.bb-rule-main {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.bb-rule-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #cbd5e1;
}
.bb-rule-sel {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  color: #7dd3fc;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bb-rule-ops {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* Interactive visual element picker overlay */
.bb-picker-box {
  position: fixed;
  z-index: 2147483642;
  pointer-events: none;
  border-radius: 4px;
  transition: top 0.05s linear, left 0.05s linear, width 0.05s linear, height 0.05s linear;
}
.bb-picker-box.primary {
  border: 2px solid #fb7299;
  background: rgba(251, 114, 153, 0.16);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35), 0 0 18px rgba(251, 114, 153, 0.35);
}
.bb-picker-box.secondary {
  border: 2px dashed #00aeec;
  background: rgba(0, 174, 236, 0.14);
}
.bb-picker-tag {
  position: fixed;
  z-index: 2147483644;
  pointer-events: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border-radius: 6px;
  background: #121620;
  border: 1px solid rgba(251, 114, 153, 0.65);
  color: #fff;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bb-picker-dim {
  color: #94a3b8;
  font-size: 10px;
}
.bb-picker-banner {
  position: fixed;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483646;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(16, 20, 30, 0.95);
  border: 1px solid rgba(251, 114, 153, 0.6);
  color: #f8fafc;
  font-size: 12px;
  font-weight: 500;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
}
.bb-picker-banner-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #fb7299;
  box-shadow: 0 0 10px #fb7299;
}
.bb-picker-panel {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 2147483647;
  width: 410px;
  max-width: calc(100vw - 24px);
  background: #121620;
  border: 1px solid rgba(251, 114, 153, 0.45);
  border-radius: 14px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 11px;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.58);
}
.bb-picker-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.bb-picker-depth {
  display: flex;
  gap: 8px;
}
.bb-picker-depth .bb-btn {
  flex: 1;
}
.bb-picker-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.bb-picker-candidates {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 148px;
  overflow-y: auto;
}
.bb-picker-cand {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  text-align: left;
  padding: 6px 9px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: #e2e8f0;
  font-size: 12px;
  cursor: pointer;
}
.bb-picker-cand:hover {
  border-color: #00aeec;
}
.bb-picker-cand.active {
  background: rgba(251, 114, 153, 0.18);
  border-color: #fb7299;
  color: #fff;
}
.bb-picker-cand-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bb-picker-cand-count {
  flex-shrink: 0;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(0, 174, 236, 0.2);
  color: #7dd3fc;
}
.bb-picker-grid2 {
  display: grid;
  grid-template-columns: 1fr 1.25fr;
  gap: 8px;
}
.bb-picker-err {
  font-size: 11px;
  color: #fda4af;
}
.bb-picker-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}
`;
