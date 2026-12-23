import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CustomBlockRule, CustomRuleScope } from '../core/config';
import type { BiliPageType } from '../core/page';
import { injectStyleSheet, removeStyleSheet } from '../core/registry';
import {
  describeElementBrief,
  generateSelectorCandidates,
  isValidCssSelector,
  pageTypeToRuleScope,
  querySafeMatches,
  SCOPE_LABELS,
} from '../modules/adblock/selector-utils';

const PICKER_PREVIEW_STYLE_ID = 'betterbil-picker-preview-style';
const MAX_HIGHLIGHT_BOXES = 40;

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
  primary: boolean;
}

interface ElementPickerProps {
  pageType: BiliPageType;
  onSaveRule: (rule: CustomBlockRule) => void;
  onClose: () => void;
}

function isOwnUiTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Node)) return false;
  const host = document.getElementById('betterbil-ui-host');
  if (!host) return false;
  return target === host || host.contains(target) || target.getRootNode() === host.shadowRoot;
}

function isSelectableElement(el: Element | null): el is Element {
  if (!el) return false;
  if (el === document.body || el === document.documentElement) return false;
  if (el.id === 'betterbil-ui-host' || el.closest('#betterbil-ui-host')) return false;
  return true;
}

function measureRects(elements: Element[], primaryEl: Element | null): RectBox[] {
  const boxes: RectBox[] = [];
  for (const el of elements.slice(0, MAX_HIGHLIGHT_BOXES)) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) continue;
    boxes.push({
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
      primary: el === primaryEl,
    });
  }
  return boxes;
}

export function ElementPicker(props: ElementPickerProps) {
  const { pageType, onSaveRule, onClose } = props;

  const [hoveredEl, setHoveredEl] = useState<Element | null>(null);
  const [lockedEl, setLockedEl] = useState<Element | null>(null);
  const [selector, setSelector] = useState('');
  const [note, setNote] = useState('');
  const [scope, setScope] = useState<CustomRuleScope>(() => pageTypeToRuleScope(pageType));
  const [previewHide, setPreviewHide] = useState(false);
  const [boxes, setBoxes] = useState<RectBox[]>([]);

  const childStackRef = useRef<Element[]>([]);
  const hoveredRef = useRef<Element | null>(null);
  const lockedRef = useRef<Element | null>(null);

  hoveredRef.current = hoveredEl;
  lockedRef.current = lockedEl;

  const candidates = useMemo(() => {
    if (!lockedEl) return [];
    return generateSelectorCandidates(lockedEl, document);
  }, [lockedEl]);

  const selectorValid = useMemo(() => isValidCssSelector(selector), [selector]);

  const matchedElements = useMemo(() => {
    if (!lockedEl || !selectorValid) return [];
    return querySafeMatches(selector, document);
  }, [lockedEl, selector, selectorValid]);

  const selectElementForLock = (el: Element) => {
    setLockedEl(el);
    setHoveredEl(el);
    setPreviewHide(false);
    const list = generateSelectorCandidates(el, document);
    const best = list[0]?.selector || '';
    setSelector(best);
    const brief = describeElementBrief(el);
    setNote((prev) => prev || `${SCOPE_LABELS[pageTypeToRuleScope(pageType)]}手动屏蔽 ${brief.slice(0, 24)}`);
  };

  const stepToParent = () => {
    const cur = lockedRef.current || hoveredRef.current;
    if (!cur) return;
    const parent = cur.parentElement;
    if (!isSelectableElement(parent)) return;
    childStackRef.current.push(cur);
    if (lockedRef.current) {
      selectElementForLock(parent);
    } else {
      setHoveredEl(parent);
    }
  };

  const stepToChild = () => {
    const prevChild = childStackRef.current.pop();
    if (!prevChild || !document.contains(prevChild)) return;
    if (lockedRef.current) {
      selectElementForLock(prevChild);
    } else {
      setHoveredEl(prevChild);
    }
  };

  // Manage live preview stylesheet
  useEffect(() => {
    if (previewHide && selectorValid) {
      injectStyleSheet(
        PICKER_PREVIEW_STYLE_ID,
        `${selector.trim()} { display: none !important; }`,
      );
    } else {
      removeStyleSheet(PICKER_PREVIEW_STYLE_ID);
    }
    return () => {
      removeStyleSheet(PICKER_PREVIEW_STYLE_ID);
    };
  }, [previewHide, selector, selectorValid]);

  // Update highlight rectangles whenever target/matches change or page scrolls/resizes
  useEffect(() => {
    const updateBoxes = () => {
      if (previewHide) {
        setBoxes([]);
        return;
      }
      if (lockedEl) {
        if (matchedElements.length > 0) {
          setBoxes(measureRects(matchedElements, lockedEl));
        } else {
          setBoxes(measureRects([lockedEl], lockedEl));
        }
      } else if (hoveredEl) {
        setBoxes(measureRects([hoveredEl], hoveredEl));
      } else {
        setBoxes([]);
      }
    };

    updateBoxes();
    window.addEventListener('scroll', updateBoxes, true);
    window.addEventListener('resize', updateBoxes);
    return () => {
      window.removeEventListener('scroll', updateBoxes, true);
      window.removeEventListener('resize', updateBoxes);
    };
  }, [hoveredEl, lockedEl, matchedElements, previewHide]);

  // Global mouse / keyboard event capture while picker is active
  useEffect(() => {
    const onMouseMove = (evt: MouseEvent) => {
      if (lockedRef.current) return;
      if (isOwnUiTarget(evt.target)) return;
      const el = document.elementFromPoint(evt.clientX, evt.clientY);
      if (isSelectableElement(el) && el !== hoveredRef.current) {
        childStackRef.current = [];
        setHoveredEl(el);
      }
    };

    const onClick = (evt: MouseEvent) => {
      if (isOwnUiTarget(evt.target)) return;
      evt.preventDefault();
      evt.stopPropagation();
      evt.stopImmediatePropagation();

      if (!lockedRef.current) {
        const el =
          hoveredRef.current && document.contains(hoveredRef.current)
            ? hoveredRef.current
            : document.elementFromPoint(evt.clientX, evt.clientY);
        if (isSelectableElement(el)) {
          selectElementForLock(el);
        }
      }
    };

    const onMouseDown = (evt: MouseEvent) => {
      if (isOwnUiTarget(evt.target)) return;
      if (!lockedRef.current) {
        evt.preventDefault();
        evt.stopPropagation();
      }
    };

    const onContextMenu = (evt: MouseEvent) => {
      if (isOwnUiTarget(evt.target)) return;
      evt.preventDefault();
      evt.stopPropagation();
      onClose();
    };

    const onWheel = (evt: WheelEvent) => {
      if (lockedRef.current || isOwnUiTarget(evt.target)) return;
      if (!hoveredRef.current) return;
      // Hold Alt or scroll while picking to adjust DOM depth without scrolling page
      if (evt.altKey) {
        evt.preventDefault();
        if (evt.deltaY < 0) stepToParent();
        else stepToChild();
      }
    };

    const onKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        evt.preventDefault();
        onClose();
        return;
      }
      // Allow typing normally inside input fields
      const active = (evt.composedPath?.()[0] || evt.target) as HTMLElement | null;
      const isEditingInput =
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT');
      if (isEditingInput) return;

      if (evt.key === 'ArrowUp') {
        evt.preventDefault();
        stepToParent();
      } else if (evt.key === 'ArrowDown') {
        evt.preventDefault();
        stepToChild();
      }
    };

    document.documentElement.style.cursor = lockedEl ? '' : 'crosshair';
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.documentElement.style.cursor = '';
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [lockedEl, onClose]);

  const handleConfirm = () => {
    const trimmed = selector.trim();
    if (!isValidCssSelector(trimmed)) return;
    removeStyleSheet(PICKER_PREVIEW_STYLE_ID);
    onSaveRule({
      id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      selector: trimmed,
      scope,
      enabled: true,
      note: note.trim() || undefined,
      createdAt: Date.now(),
    });
    onClose();
  };

  const handleRepick = () => {
    setPreviewHide(false);
    setLockedEl(null);
    setHoveredEl(null);
    setSelector('');
    setNote('');
    childStackRef.current = [];
  };

  const activeEl = lockedEl || hoveredEl;
  const activeBrief = activeEl ? describeElementBrief(activeEl) : '';
  const activeRect = activeEl ? activeEl.getBoundingClientRect() : null;

  return (
    <>
      {/* Highlight boxes overlaid on matched page elements */}
      {boxes.map((box, idx) => (
        <div
          key={idx}
          class={`bb-picker-box ${box.primary ? 'primary' : 'secondary'}`}
          style={{
            top: `${box.top}px`,
            left: `${box.left}px`,
            width: `${box.width}px`,
            height: `${box.height}px`,
          }}
        />
      ))}

      {/* Hover tag readout near primary element */}
      {!previewHide && activeRect && activeBrief && (
        <div
          class="bb-picker-tag"
          style={{
            top: `${Math.max(8, activeRect.top - 26)}px`,
            left: `${Math.max(8, Math.min(window.innerWidth - 260, activeRect.left))}px`,
          }}
        >
          <span>{activeBrief}</span>
          <span class="bb-picker-dim">
            {Math.round(activeRect.width)}×{Math.round(activeRect.height)}
          </span>
        </div>
      )}

      {/* Stage 1: Compact top guidance banner while picking */}
      {!lockedEl && (
        <div class="bb-picker-banner">
          <span class="bb-picker-banner-dot" />
          <span>移动鼠标框选新广告 · 左键锁定 · 方向键 ↑↓ 扩缩层级 · 右键/Esc 退出</span>
          <button type="button" class="bb-btn" onClick={onClose}>
            退出
          </button>
        </div>
      )}

      {/* Stage 2: Fine-tune & confirm dialog after locking an element */}
      {lockedEl && (
        <div class="bb-picker-panel">
          <div class="bb-picker-panel-head">
            <div>
              <div class="bb-title" style={{ fontSize: '14px' }}>
                🎯 确认屏蔽选中广告
              </div>
              <div class="bb-sub">
                已锁定：{activeBrief}
                {selectorValid ? ` · 当前页面命中 ${matchedElements.length} 个元素` : ''}
              </div>
            </div>
            <button type="button" class="bb-close" onClick={onClose}>
              ×
            </button>
          </div>

          {/* Hierarchy stepper */}
          <div class="bb-picker-depth">
            <button
              type="button"
              class="bb-btn"
              onClick={stepToParent}
              disabled={!isSelectableElement(lockedEl.parentElement)}
            >
              ▲ 扩大选区（选父容器）
            </button>
            <button
              type="button"
              class="bb-btn"
              onClick={stepToChild}
              disabled={childStackRef.current.length === 0}
            >
              ▼ 缩小选区（回子元素）
            </button>
          </div>

          {/* Smart candidate pills */}
          {candidates.length > 0 && (
            <div class="bb-picker-section">
              <div class="bb-card-title">推荐屏蔽规则（点击切换）</div>
              <div class="bb-picker-candidates">
                {candidates.map((cand) => (
                  <button
                    key={cand.selector}
                    type="button"
                    class={`bb-picker-cand ${selector === cand.selector ? 'active' : ''}`}
                    onClick={() => setSelector(cand.selector)}
                    title={cand.selector}
                  >
                    <span class="bb-picker-cand-label">{cand.label}</span>
                    <span class="bb-picker-cand-count">命中 {cand.matchCount}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Editable CSS selector */}
          <div class="bb-picker-section">
            <div class="bb-card-title">CSS 选择器（支持自定义微调）</div>
            <input
              class="bb-input"
              value={selector}
              placeholder="输入 CSS 选择器，例如 .feed-card:has(.new-ad-badge)"
              onInput={(e) => setSelector((e.target as HTMLInputElement).value)}
            />
            {!selectorValid && (
              <div class="bb-picker-err">
                选择器语法无效或命中根节点风险过高（如 body / div / #app），请调整后再保存。
              </div>
            )}
          </div>

          {/* Scope & Note */}
          <div class="bb-picker-grid2">
            <div class="bb-picker-section">
              <div class="bb-card-title">生效范围</div>
              <select
                class="bb-select"
                style={{ width: '100%' }}
                value={scope}
                onChange={(e) =>
                  setScope((e.target as HTMLSelectElement).value as CustomRuleScope)
                }
              >
                <option value={pageTypeToRuleScope(pageType)}>
                  {SCOPE_LABELS[pageTypeToRuleScope(pageType)]}（推荐）
                </option>
                {pageTypeToRuleScope(pageType) !== 'all' && (
                  <option value="all">全 B 站通用</option>
                )}
              </select>
            </div>
            <div class="bb-picker-section">
              <div class="bb-card-title">规则备注（可选）</div>
              <input
                class="bb-input"
                value={note}
                placeholder="例如：首页新版推广卡"
                onInput={(e) => setNote((e.target as HTMLInputElement).value)}
              />
            </div>
          </div>

          {/* Actions */}
          <div class="bb-picker-actions">
            <button
              type="button"
              class={`bb-btn ${previewHide ? 'primary' : ''}`}
              disabled={!selectorValid}
              onClick={() => setPreviewHide((v) => !v)}
            >
              {previewHide ? '结束预览' : '预览隐藏'}
            </button>
            <button type="button" class="bb-btn" onClick={handleRepick}>
              重新框选
            </button>
            <button
              type="button"
              class="bb-btn primary"
              style={{ flex: 1 }}
              disabled={!selectorValid}
              onClick={handleConfirm}
            >
              确认屏蔽并保存
            </button>
          </div>
        </div>
      )}
    </>
  );
}
