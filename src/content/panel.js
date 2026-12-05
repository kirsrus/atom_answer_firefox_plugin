// src/content/panel.js
//
// Создание, монтирование и геометрия панели Atom Answer.
// Панель живёт в Shadow DOM; тема теста не отображается.

'use strict';

(function (AA) {
  if (!AA) return;
  AA.ui = AA.ui || {};

  const MIN_WIDTH = 220;
  const MIN_HEIGHT = 90;
  const DEFAULT_WIDTH = 340;
  const DEFAULT_MARGIN = 12;
  const COLLAPSED_WIDTH = 200;
  const COLLAPSED_HEIGHT = 30;
  const HOST_ID = 'atom-answer-console';

  const config = AA.config;
  const HEIGHT_RATIO = (
    typeof config.consoleHeightRatio === 'number' &&
    config.consoleHeightRatio > 0 &&
    config.consoleHeightRatio <= 1
  ) ? config.consoleHeightRatio : 0.5;

  const TRANSPARENCY_PERCENT = (
    typeof config.consoleTransparencyPercent === 'number' &&
    isFinite(config.consoleTransparencyPercent)
  ) ? clamp(config.consoleTransparencyPercent, 0, 100) : 30;

  // Единственный источник прозрачности: фон панели непрозрачный.
  const PANEL_OPACITY = String(1 - TRANSPARENCY_PERCENT / 100);

  const state = {
    host: null,
    shadow: null,
    contentEl: null,
    timerEl: null,
    observer: null,
    usePopover: false,
    collapsed: false,
    expandedRect: null,
    interaction: null
  };

  AA.ui.state = state;

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function setImportant(element, property, value) {
    if (element) element.style.setProperty(property, value, 'important');
  }

  /**
   * Высота по умолчанию считается от текущей высоты окна браузера.
   *
   * @returns {number}
   */
  function getDefaultHeight() {
    const viewport = (
      window.innerHeight ||
      (document.documentElement ? document.documentElement.clientHeight : 0) ||
      0
    );
    return Math.max(MIN_HEIGHT, Math.round(viewport * HEIGHT_RATIO));
  }

  const HOST_STYLES = {
    position: 'fixed',
    top: `${DEFAULT_MARGIN}px`,
    left: `${DEFAULT_MARGIN}px`,
    right: 'auto',
    bottom: 'auto',
    width: `${DEFAULT_WIDTH}px`,
    height: `${getDefaultHeight()}px`,
    margin: '0',
    padding: '0',
    border: '0',
    'border-radius': '0',
    background: 'transparent',
    'box-sizing': 'border-box',
    'min-width': '0',
    'min-height': '0',
    'max-width': 'none',
    'max-height': 'none',
    'z-index': '2147483647',
    'pointer-events': 'auto',
    visibility: 'visible',
    opacity: PANEL_OPACITY,
    overflow: 'visible',
    transform: 'none',
    filter: 'none',
    'clip-path': 'none',
    transition: 'none',
    animation: 'none',
    'font-family': "'Consolas', 'Courier New', monospace",
    'font-size': '12px',
    'line-height': '1.35',
    'text-align': 'left',
    'white-space': 'normal',
    direction: 'ltr',
    color: '#d4d4d4'
  };

  function applyHostStyles() {
    if (!state.host) return;
    for (const property of Object.keys(HOST_STYLES)) {
      setImportant(state.host, property, HOST_STYLES[property]);
    }
    // Высоту пересчитываем в момент создания: окно уже имеет реальный размер.
    setImportant(state.host, 'height', `${getDefaultHeight()}px`);
  }

  function applyShadowStyles() {
    if (!state.shadow) return;

    if (
      typeof CSSStyleSheet === 'function' &&
      typeof CSSStyleSheet.prototype.replaceSync === 'function' &&
      'adoptedStyleSheets' in state.shadow
    ) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(AA.ui.SHADOW_CSS);
      state.shadow.adoptedStyleSheets = [sheet];
      return;
    }

    const style = document.createElement('style');
    style.textContent = AA.ui.SHADOW_CSS;
    state.shadow.appendChild(style);
  }

  function startObserver() {
    if (state.observer || !document.documentElement) return;

    state.observer = new MutationObserver(() => {
      if (state.host && !state.host.isConnected) {
        const root = document.documentElement;
        if (root) root.appendChild(state.host);
        AA.ui.showPanel();
      }
    });

    state.observer.observe(document.documentElement, { childList: true });

    // bfcache и SPA-переходы могут вернуть документ без нашей панели.
    window.addEventListener('pageshow', () => {
      if (!state.host || !state.host.isConnected) AA.ui.ensureMounted();
      // После bfcache интервал мог отстать — обновляем время сразу.
      if (AA.ui.timer) AA.ui.timer.render();
    });
  }

  function isPopoverOpen() {
    if (!state.usePopover || !state.host) return false;

    try {
      return state.host.matches(':popover-open');
    } catch (e) {
      return false;
    }
  }

  function showPanel() {
    if (!state.host) return;

    // display задаём до showPopover, чтобы элемент был отрисовываемым.
    setImportant(state.host, 'display', 'block');

    if (state.usePopover && !isPopoverOpen()) {
      try {
        state.host.showPopover();
      } catch (e) {
        // Popover мог стать недоступен — остаёмся обычным fixed-блоком.
      }
    }
  }

  function raiseToTop() {
    if (!state.host || !state.host.isConnected || state.interaction || !state.usePopover) return;
    if (!isPopoverOpen()) return;

    // Повторный показ переносит popover в конец top layer — выше остальных
    // top-layer элементов (например, модальных окон сайта).
    try {
      state.host.hidePopover();
      state.host.showPopover();
    } catch (e) {
      // Остаёмся на текущем уровне — это не критично.
    }
  }

  function applyGeometry(rect) {
    if (!state.host) return;

    setImportant(state.host, 'left', `${rect.left}px`);
    setImportant(state.host, 'top', `${rect.top}px`);
    setImportant(state.host, 'right', 'auto');
    setImportant(state.host, 'bottom', 'auto');
    setImportant(state.host, 'width', `${rect.width}px`);
    setImportant(state.host, 'height', `${rect.height}px`);
  }

  function setCloseButtonState() {
    const button = state.shadow ? state.shadow.querySelector('.aa-btn-close') : null;
    if (!button) return;

    button.dataset.aaAction = state.collapsed ? 'open' : 'close';
    button.textContent = state.collapsed ? '□' : '×';
    button.title = state.collapsed ? 'Развернуть' : 'Свернуть';
  }

  function collapse() {
    if (!state.host || state.collapsed) return;

    if (typeof AA.ui.endInteraction === 'function') AA.ui.endInteraction();

    const rect = state.host.getBoundingClientRect();
    state.expandedRect = {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    };

    state.collapsed = true;

    const panel = state.shadow ? state.shadow.querySelector('.aa-panel') : null;
    if (panel) panel.classList.add('aa-collapsed');

    setCloseButtonState();
    applyGeometry({ left: 0, top: 0, width: COLLAPSED_WIDTH, height: COLLAPSED_HEIGHT });
  }

  function expand() {
    if (!state.host || !state.collapsed) return;

    state.collapsed = false;

    const panel = state.shadow ? state.shadow.querySelector('.aa-panel') : null;
    if (panel) panel.classList.remove('aa-collapsed');

    setCloseButtonState();

    const fallback = {
      left: DEFAULT_MARGIN,
      top: DEFAULT_MARGIN,
      width: DEFAULT_WIDTH,
      height: getDefaultHeight()
    };
    const saved = state.expandedRect || fallback;

    // Не даём консоли выйти за пределы окна после его изменения.
    const maxLeft = Math.max(0, window.innerWidth - MIN_WIDTH);
    const maxTop = Math.max(0, window.innerHeight - MIN_HEIGHT);
    const left = clamp(saved.left, 0, maxLeft);
    const top = clamp(saved.top, 0, maxTop);
    const width = clamp(saved.width, MIN_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - left));
    const height = clamp(saved.height, MIN_HEIGHT, Math.max(MIN_HEIGHT, window.innerHeight - top));

    applyGeometry({ left, top, width, height });
  }

  function clear() {
    if (!state.contentEl) return;
    state.contentEl.textContent = '';
    if (typeof AA.ui.resetSeen === 'function') AA.ui.resetSeen();
  }

  function createHost() {
    if (state.host && state.host.isConnected) return true;

    const root = document.documentElement;
    if (!root) return false;

    if (!state.host) {
      state.host = document.createElement('div');
      state.host.id = HOST_ID;
      state.host.setAttribute('data-atom-answer', '');

      state.usePopover = typeof state.host.showPopover === 'function';
      if (state.usePopover) state.host.setAttribute('popover', 'manual');

      applyHostStyles();

      state.shadow = state.host.attachShadow({ mode: 'open' });

      // Разметка статическая, но innerHTML не используем: линтер web-ext
      // считает присваивание innerHTML потенциально небезопасным.
      const parsed = new DOMParser().parseFromString(AA.ui.PANEL_HTML, 'text/html');
      const fragment = document.createDocumentFragment();
      while (parsed.body.firstChild) fragment.appendChild(parsed.body.firstChild);
      state.shadow.appendChild(fragment);

      applyShadowStyles();

      state.contentEl = state.shadow.querySelector('.aa-content');
      state.timerEl = state.shadow.querySelector('.aa-timer');

      // Отсчёт начинается в момент создания окна, а не при первом ответе.
      if (AA.ui.timer) {
        AA.ui.timer.setElement(state.timerEl);
        AA.ui.timer.start();
      }

      if (typeof AA.ui.bindEvents === 'function') AA.ui.bindEvents();
    }

    root.appendChild(state.host);
    showPanel();
    startObserver();
    return true;
  }

  function ensureMounted() {
    if (!state.host) return createHost();

    if (!state.host.isConnected) {
      const root = document.documentElement;
      if (root) root.appendChild(state.host);
      showPanel();
    }

    return Boolean(state.contentEl);
  }

  function mount() {
    if (document.documentElement) {
      createHost();
      return;
    }

    document.addEventListener('DOMContentLoaded', createHost, { once: true });
  }

  function onFullscreenChange() {
    if (!state.host) return;

    if (state.usePopover) {
      raiseToTop();
      return;
    }

    // В fullscreen виден только fullscreen-элемент, поэтому переносим панель
    // внутрь него; при выходе возвращаем в documentElement.
    const mountPoint = document.fullscreenElement || document.documentElement;
    if (mountPoint && state.host.parentNode !== mountPoint) {
      mountPoint.appendChild(state.host);
    }
  }

  AA.ui.state = state;
  AA.ui.setImportant = setImportant;
  AA.ui.showPanel = showPanel;
  AA.ui.raiseToTop = raiseToTop;
  AA.ui.collapse = collapse;
  AA.ui.expand = expand;
  AA.ui.clear = clear;
  AA.ui.createHost = createHost;
  AA.ui.ensureMounted = ensureMounted;
  AA.ui.mount = mount;
  AA.ui.onFullscreenChange = onFullscreenChange;
})(self.AA);
