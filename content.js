// content.js
//
// Консоль плагина Atom Answer, встраиваемая в страницы целевого сайта.
// Плагин работает только на сайте, адрес которого задан в config.js
// (константа TARGET_SITE_URL). На остальных сайтах скрипт сразу завершается.
//
// Устройство консоли:
//  * Разметка и стили живут в Shadow DOM. CSS сайта не проникает внутрь,
//    а стили консоли не влияют на страницу.
//  * Контейнер позиционируется fixed. Если браузер поддерживает Popover API,
//    контейнер дополнительно помещается в top layer — выше любых блоков
//    страницы, включая модальные окна.
//  * Перетаскивание и изменение размера выполняет один обработчик Pointer
//    Events. Активное взаимодействие хранится в одной переменной, поэтому
//    «зависших» слушателей и рывков не возникает.
//  * События мыши, колеса и клавиатуры из консоли не всплывают на страницу.
//  * Кнопка «×» сворачивает консоль в полоску в левом верхнем углу окна,
//    кнопка «□» разворачивает её обратно. Прозрачность и высота консоли
//    задаются в config.js (CONSOLE_TRANSPARENCY_PERCENT, CONSOLE_HEIGHT_RATIO).

(function () {
  'use strict';

  if (typeof isTargetUrl !== 'function' || !isTargetUrl(window.location.href)) {
    return;
  }

  const MIN_WIDTH = 220;
  const MIN_HEIGHT = 90;
  const DEFAULT_WIDTH = 340;
  const DEFAULT_MARGIN = 12;

  // Высота консоли — доля от высоты окна браузера (CONSOLE_HEIGHT_RATIO).
  const HEIGHT_RATIO =
    typeof CONSOLE_HEIGHT_RATIO === 'number' &&
    CONSOLE_HEIGHT_RATIO > 0 &&
    CONSOLE_HEIGHT_RATIO <= 1
      ? CONSOLE_HEIGHT_RATIO
      : 0.5;
  // Высота по умолчанию считается от текущей высоты окна браузера.
  function getDefaultHeight() {
    const viewport =
      window.innerHeight ||
      (document.documentElement ? document.documentElement.clientHeight : 0) ||
      0;
    return Math.max(MIN_HEIGHT, Math.round(viewport * HEIGHT_RATIO));
  }

  // Прозрачность окна (CONSOLE_TRANSPARENCY_PERCENT — процент прозрачности).
  const TRANSPARENCY_PERCENT =
    typeof CONSOLE_TRANSPARENCY_PERCENT === 'number' && isFinite(CONSOLE_TRANSPARENCY_PERCENT)
      ? clamp(CONSOLE_TRANSPARENCY_PERCENT, 0, 100)
      : 30;
  const PANEL_OPACITY = String(1 - TRANSPARENCY_PERCENT / 100);

  // Размеры свёрнутой консоли — полоска в левом верхнем углу окна.
  const COLLAPSED_WIDTH = 150;
  const COLLAPSED_HEIGHT = 30;

  const HOST_ID = 'atom-answer-console';

  // События, которые консоль не отдаёт странице.
  const SWALLOWED_EVENTS = [
    'click',
    'dblclick',
    'auxclick',
    'contextmenu',
    'mousedown',
    'mouseup',
    'mousemove',
    'wheel',
    'keydown',
    'keyup',
    'keypress',
    'touchstart',
    'touchmove',
    'touchend',
    'pointerover',
    'pointerout',
    'pointerenter',
    'pointerleave'
  ];

  // Критичные стили контейнера. Задаются inline с !important, чтобы CSS
  // сайта не мог их переопределить.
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

  const PANEL_HTML = `
    <div class="aa-panel">
      <div class="aa-header" data-aa-action="drag">
        <span class="aa-title">Atom Answer</span>
        <span class="aa-buttons">
          <button type="button" tabindex="-1" class="aa-btn" data-aa-action="clear" title="Очистить содержимое">Очистить</button>
          <button type="button" tabindex="-1" class="aa-btn aa-btn-close" data-aa-action="close" title="Свернуть">×</button>
        </span>
      </div>
      <div class="aa-content"></div>
      <div class="aa-resize" data-aa-action="resize" title="Изменить размер"></div>
    </div>
  `;

  const SHADOW_CSS = `
    .aa-panel {
      position: relative;
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      border: 1px solid #3a3a3a;
      border-radius: 6px;
      background: rgba(20, 20, 22, 0.96);
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
      color: #d4d4d4;
      font-family: 'Consolas', 'Courier New', monospace;
      font-size: 12px;
      line-height: 1.35;
      text-align: left;
      direction: ltr;
      overflow: hidden;
      user-select: none;
    }

    .aa-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex: 0 0 auto;
      box-sizing: border-box;
      padding: 3px 4px 3px 8px;
      margin: 0;
      background: #2b2b2e;
      border: 0;
      border-bottom: 1px solid #3a3a3a;
      cursor: move;
      user-select: none;
      touch-action: none;
    }

    .aa-title {
      font-size: 11px;
      font-weight: bold;
      color: #9cdcfe;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      pointer-events: none;
    }

    .aa-buttons {
      display: flex;
      gap: 4px;
      flex: 0 0 auto;
    }

    .aa-btn {
      display: inline-block;
      box-sizing: border-box;
      appearance: none;
      margin: 0;
      padding: 2px 6px;
      background: #3a3a3e;
      border: 1px solid #4a4a50;
      border-radius: 3px;
      color: #e0e0e0;
      font-family: inherit;
      font-size: 11px;
      font-weight: normal;
      line-height: 1.2;
      text-align: center;
      text-transform: none;
      cursor: pointer;
    }

    .aa-btn:hover {
      background: #4a4a52;
      color: #ffffff;
    }

    .aa-btn-close {
      padding: 1px 6px;
      font-size: 13px;
    }

    .aa-panel.aa-collapsed .aa-content,
    .aa-panel.aa-collapsed .aa-resize {
      display: none;
    }

    /* В свёрнутом виде остаётся только заголовок и кнопка «развернуть». */
    .aa-panel.aa-collapsed .aa-header .aa-btn:not(.aa-btn-close) {
      display: none;
    }

    .aa-content {
      flex: 1 1 auto;
      min-height: 0;
      box-sizing: border-box;
      padding: 6px 8px;
      margin: 0;
      overflow-y: auto;
      overflow-x: hidden;
      overscroll-behavior: contain;
      background: transparent;
      color: #d4d4d4;
      font-family: inherit;
      font-size: 12px;
      line-height: 1.35;
      text-align: left;
      user-select: text;
      scrollbar-width: thin;
      scrollbar-color: #3d3d42 transparent;
    }

    .aa-entry {
      margin: 0;
      padding: 0;
    }

    .aa-entry-separator {
      height: 1px;
      margin: 6px 0;
      background: #3a3a3a;
    }

    .aa-topic {
      margin: 0 0 4px 0;
      color: #9cdcfe;
      font-weight: bold;
      word-break: break-word;
    }

    .aa-label {
      color: #6a9955;
      font-weight: normal;
    }

    .aa-answer {
      display: flex;
      gap: 5px;
      align-items: flex-start;
      padding: 2px 0;
      color: #d7ffd7;
      word-break: break-word;
    }

    .aa-check {
      flex: 0 0 auto;
      pointer-events: none;
    }

    .aa-answer-text {
      flex: 1 1 auto;
    }

    .aa-divider {
      height: 1px;
      margin: 3px 0;
      background: #333338;
    }

    .aa-warning {
      margin: 0;
      padding: 2px 0;
      color: #ffb86c;
      word-break: break-word;
    }

    .aa-resize {
      position: absolute;
      right: 0;
      bottom: 0;
      width: 14px;
      height: 14px;
      margin: 0;
      padding: 0;
      cursor: nwse-resize;
      touch-action: none;
      background: linear-gradient(
        135deg,
        transparent 0 45%,
        #666666 45% 55%,
        transparent 55% 70%,
        #666666 70% 80%,
        transparent 80%
      );
    }
  `;

  let host = null;
  let shadow = null;
  let contentEl = null;
  let interaction = null;
  let usePopover = false;
  let observer = null;

  // Свёрнутое состояние (полоска в левом верхнем углу) и сохранённая
  // геометрия развёрнутого окна.
  let collapsed = false;
  let expandedRect = null;

  // --- Вспомогательные функции ----------------------------------------------

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function setImportant(element, property, value) {
    if (element) element.style.setProperty(property, value, 'important');
  }

  function textOr(value, fallback) {
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
  }

  // --- Создание консоли ------------------------------------------------------

  function applyHostStyles() {
    for (const property of Object.keys(HOST_STYLES)) {
      setImportant(host, property, HOST_STYLES[property]);
    }

    // Высоту пересчитываем в момент создания: окно уже имеет реальный размер.
    setImportant(host, 'height', `${getDefaultHeight()}px`);
  }

  function applyShadowStyles() {
    if (
      typeof CSSStyleSheet === 'function' &&
      typeof CSSStyleSheet.prototype.replaceSync === 'function' &&
      'adoptedStyleSheets' in shadow
    ) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(SHADOW_CSS);
      shadow.adoptedStyleSheets = [sheet];
      return;
    }

    const style = document.createElement('style');
    style.textContent = SHADOW_CSS;
    shadow.appendChild(style);
  }

  function createHost() {
    if (host && host.isConnected) return true;

    const root = document.documentElement;
    if (!root) return false;

    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.setAttribute('data-atom-answer', '');

      usePopover = typeof host.showPopover === 'function';
      if (usePopover) host.setAttribute('popover', 'manual');

      applyHostStyles();

      shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = PANEL_HTML;
      applyShadowStyles();

      contentEl = shadow.querySelector('.aa-content');
      bindEvents();
    }

    root.appendChild(host);
    showPanel();
    startObserver();
    return true;
  }

  function startObserver() {
    if (observer || !document.documentElement) return;

    observer = new MutationObserver(() => {
      if (host && !host.isConnected) {
        const root = document.documentElement;
        if (root) root.appendChild(host);
        showPanel();
      }
    });

    observer.observe(document.documentElement, { childList: true });
  }

  // --- Показ и скрытие -------------------------------------------------------

  function isPopoverOpen() {
    if (!usePopover || !host) return false;

    try {
      return host.matches(':popover-open');
    } catch (e) {
      return false;
    }
  }

  function showPanel() {
    if (!host) return;

    // display задаём до showPopover, чтобы элемент был отрисовываемым.
    setImportant(host, 'display', 'block');

    if (usePopover && !isPopoverOpen()) {
      try {
        host.showPopover();
      } catch (e) {
        // Popover мог стать недоступен — остаёмся обычным fixed-блоком.
      }
    }
  }

  function hidePanel() {
    if (!host) return;

    endInteraction();

    if (usePopover && isPopoverOpen()) {
      try {
        host.hidePopover();
      } catch (e) {
        // Элемент уже скрыт.
      }
    }

    setImportant(host, 'display', 'none');
  }

  function raiseToTop() {
    if (!host || !host.isConnected || interaction || !usePopover) return;
    if (!isPopoverOpen()) return;

    // Повторный показ переносит popover в конец top layer — выше остальных
    // top-layer элементов (например, модальных окон сайта).
    try {
      host.hidePopover();
      host.showPopover();
    } catch (e) {
      // Остаёмся на текущем уровне — это не критично.
    }
  }

  // --- События ---------------------------------------------------------------

  function isEventFromPanel(event) {
    const target = event.target;
    if (!target || !host) return false;
    if (target === host) return true;
    if (!shadow) return false;

    return typeof target.getRootNode === 'function' && target.getRootNode() === shadow;
  }

  // Действие определяется по полному пути события: обработчик висит на window,
  // а событие из Shadow DOM ретаргетится на host, поэтому event.target внутри
  // консоли уже не кнопка. composedPath() сохраняет исходную цель.
  function resolveAction(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];

    for (const node of path) {
      if (node && node.dataset && typeof node.dataset.aaAction === 'string') {
        return node.dataset.aaAction;
      }
    }

    const target = event.target;
    if (target && typeof target.closest === 'function') {
      const element = target.closest('[data-aa-action]');
      if (element && element.dataset) return element.dataset.aaAction;
    }

    return null;
  }

  function swallowEvent(event) {
    if (!isEventFromPanel(event)) return;

    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  function onPointerDown(event) {
    if (!isEventFromPanel(event)) return;

    // События внутри консоли не должны доходить до обработчиков страницы.
    event.stopPropagation();
    event.stopImmediatePropagation();

    if (event.button !== 0) return;

    const action = resolveAction(event);
    if (!action) return;

    event.preventDefault();

    if (action === 'clear') {
      clearConsole();
      return;
    }

    if (action === 'close') {
      collapsePanel();
      return;
    }

    if (action === 'open') {
      expandPanel();
      return;
    }

    beginInteraction(action, event);
  }

  function beginInteraction(type, event) {
    endInteraction();

    if (!host) return;

    const rect = host.getBoundingClientRect();

    interaction = {
      type,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top
    };

    if (typeof host.setPointerCapture === 'function') {
      try {
        host.setPointerCapture(event.pointerId);
      } catch (e) {
        // Захват не критичен: координаты всё равно приходят на window.
      }
    }
  }

  function onPointerMove(event) {
    if (interaction && event.pointerId === interaction.pointerId) {
      // Кнопка уже отпущена (в том числе за пределами окна) — завершаем.
      if (typeof event.buttons === 'number' && (event.buttons & 1) === 0) {
        endInteraction();
        swallowEvent(event);
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      applyMove(event);
      return;
    }

    swallowEvent(event);
  }

  function applyMove(event) {
    if (!interaction || !host) return;

    if (interaction.type === 'drag') {
      const maxLeft = Math.max(0, window.innerWidth - interaction.width);
      const maxTop = Math.max(0, window.innerHeight - interaction.height);
      const left = clamp(event.clientX - interaction.offsetX, 0, maxLeft);
      const top = clamp(event.clientY - interaction.offsetY, 0, maxTop);

      setImportant(host, 'left', `${left}px`);
      setImportant(host, 'top', `${top}px`);
      setImportant(host, 'right', 'auto');
      setImportant(host, 'bottom', 'auto');
      return;
    }

    const maxWidth = Math.max(MIN_WIDTH, window.innerWidth - interaction.left);
    const maxHeight = Math.max(MIN_HEIGHT, window.innerHeight - interaction.top);
    const width = clamp(
      interaction.width + (event.clientX - interaction.startX),
      MIN_WIDTH,
      maxWidth
    );
    const height = clamp(
      interaction.height + (event.clientY - interaction.startY),
      MIN_HEIGHT,
      maxHeight
    );

    setImportant(host, 'width', `${width}px`);
    setImportant(host, 'height', `${height}px`);
  }

  function onPointerUp(event) {
    if (interaction && event.pointerId === interaction.pointerId) {
      event.stopPropagation();
      event.stopImmediatePropagation();
      endInteraction();
      return;
    }

    swallowEvent(event);
  }

  function onWindowBlur() {
    endInteraction();
  }

  function endInteraction() {
    if (interaction) {
      const pointerId = interaction.pointerId;
      interaction = null;

      if (host && typeof host.hasPointerCapture === 'function') {
        try {
          if (host.hasPointerCapture(pointerId)) {
            host.releasePointerCapture(pointerId);
          }
        } catch (e) {
          // Захват уже снят браузером.
        }
      }
    }
  }

  function bindEvents() {
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerUp, true);
    window.addEventListener('blur', onWindowBlur, true);

    for (const type of SWALLOWED_EVENTS) {
      window.addEventListener(type, swallowEvent, true);
    }

    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) endInteraction();
      },
      true
    );

    document.addEventListener('fullscreenchange', onFullscreenChange, true);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange, true);

    // Если сайт открывает модальное окно или свой popover, поднимаем консоль
    // выше него — она должна оставаться поверх любых блоков страницы.
    document.addEventListener('toggle', onToggle, true);
  }

  function onFullscreenChange() {
    if (!host) return;

    if (usePopover) {
      raiseToTop();
      return;
    }

    const mount = document.fullscreenElement || document.documentElement;
    if (mount && host.parentNode !== mount) mount.appendChild(host);
  }

  function onToggle(event) {
    const target = event.target;
    if (!target || target === host || typeof target.matches !== 'function') return;
    if (target.matches('dialog, [popover]')) raiseToTop();
  }

  // --- Управление консолью ---------------------------------------------------

  function clearConsole() {
    if (contentEl) contentEl.textContent = '';
  }

  // Переключает кнопку в заголовке: «×» — свернуть, «□» — развернуть.
  function setCloseButtonState() {
    const button = shadow ? shadow.querySelector('.aa-btn-close') : null;
    if (!button) return;

    button.dataset.aaAction = collapsed ? 'open' : 'close';
    button.textContent = collapsed ? '□' : '×';
    button.title = collapsed ? 'Развернуть' : 'Свернуть';
  }

  function applyGeometry(rect) {
    if (!host) return;

    setImportant(host, 'left', `${rect.left}px`);
    setImportant(host, 'top', `${rect.top}px`);
    setImportant(host, 'right', 'auto');
    setImportant(host, 'bottom', 'auto');
    setImportant(host, 'width', `${rect.width}px`);
    setImportant(host, 'height', `${rect.height}px`);
  }

  // Сворачивает консоль в полоску и прижимает её к верхнему левому углу окна.
  function collapsePanel() {
    if (!host || collapsed) return;

    endInteraction();

    const rect = host.getBoundingClientRect();
    expandedRect = {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    };

    collapsed = true;

    const panel = shadow ? shadow.querySelector('.aa-panel') : null;
    if (panel) panel.classList.add('aa-collapsed');

    setCloseButtonState();

    applyGeometry({ left: 0, top: 0, width: COLLAPSED_WIDTH, height: COLLAPSED_HEIGHT });
  }

  // Разворачивает консоль из свёрнутого положения.
  function expandPanel() {
    if (!host || !collapsed) return;

    collapsed = false;

    const panel = shadow ? shadow.querySelector('.aa-panel') : null;
    if (panel) panel.classList.remove('aa-collapsed');

    setCloseButtonState();

    const fallback = {
      left: DEFAULT_MARGIN,
      top: DEFAULT_MARGIN,
      width: DEFAULT_WIDTH,
      height: getDefaultHeight()
    };
    const saved = expandedRect || fallback;

    // Не даём консоли выйти за пределы окна после его изменения.
    const maxLeft = Math.max(0, window.innerWidth - MIN_WIDTH);
    const maxTop = Math.max(0, window.innerHeight - MIN_HEIGHT);
    const left = clamp(saved.left, 0, maxLeft);
    const top = clamp(saved.top, 0, maxTop);
    const width = clamp(saved.width, MIN_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - left));
    const height = clamp(saved.height, MIN_HEIGHT, Math.max(MIN_HEIGHT, window.innerHeight - top));

    applyGeometry({ left, top, width, height });
  }

  // --- Вывод данных ----------------------------------------------------------

  function createDiv(className) {
    const element = document.createElement('div');
    element.className = className;
    return element;
  }

  function createWarning(text) {
    const element = createDiv('aa-warning');
    element.textContent = text;
    return element;
  }

  function createAnswerRow(text) {
    const row = createDiv('aa-answer');

    const check = document.createElement('span');
    check.className = 'aa-check';
    check.textContent = '✅';

    const label = document.createElement('span');
    label.className = 'aa-answer-text';
    label.textContent = text;

    row.appendChild(check);
    row.appendChild(label);
    return row;
  }

  // Строка соответствия для теста Drag and Drop:
  // "<текст>".
  function createDragDropRow(item) {
    const row = createDiv('aa-answer');

    const marker = document.createElement('span');
    marker.className = 'aa-check';
    marker.textContent = '🎯';

    const label = document.createElement('span');
    label.className = 'aa-answer-text';

    const dropTarget = item && item.dropTarget !== null && item.dropTarget !== undefined
      ? item.dropTarget
      : 'null';
    const text = item && typeof item.text === 'string' ? item.text : 'null';
    label.textContent = `${text}`;

    row.appendChild(marker);
    row.appendChild(label);
    return row;
  }

  function appendResult(data) {
    if (!ensurePanel() || !contentEl) return;
    showPanel();

    const entry = createDiv('aa-entry');

    if (contentEl.children.length > 0) {
      entry.appendChild(createDiv('aa-entry-separator'));
    }

    const topic = createDiv('aa-topic');
    const topicLabel = document.createElement('span');
    topicLabel.className = 'aa-label';
    topicLabel.textContent = 'Тема: ';

    const topicText = document.createElement('span');
    topicText.textContent = data.topicError
      ? `не удалось получить (${data.topicError})`
      : textOr(data.topic, 'не определена');

    topic.appendChild(topicLabel);
    topic.appendChild(topicText);
    entry.appendChild(topic);

    const answers = Array.isArray(data.answers) ? data.answers : [];
    const dragDrop = Array.isArray(data.dragDrop) ? data.dragDrop : [];
    const isDragDrop = dragDrop.length > 0;

    if (data.answersError) {
      entry.appendChild(createWarning(`⚠️ Ответы: не удалось получить (${data.answersError})`));
    } else if (answers.length === 0) {
      // Для Drag and Drop ответы задаются иначе — предупреждение не выводим.
      if (!isDragDrop) {
        entry.appendChild(createWarning('⚠️ Ответы: не найдены в JSON'));
      }
    } else {
      answers.forEach((answer, index) => {
        if (index > 0) entry.appendChild(createDiv('aa-divider'));
        entry.appendChild(createAnswerRow(textOr(answer && answer.text, '(текст отсутствует)')));
      });
    }

    // Соответствия для теста Drag and Drop.
    if (data.dragDropError) {
      entry.appendChild(createWarning(`⚠️ Drag and Drop: не удалось получить (${data.dragDropError})`));
    } else if (dragDrop.length > 0) {
      if (answers.length > 0) entry.appendChild(createDiv('aa-divider'));
      dragDrop.forEach((item) => entry.appendChild(createDragDropRow(item)));
    }

    contentEl.appendChild(entry);

    // Бесконечное заполнение: прокручиваем к последней записи.
    contentEl.scrollTop = contentEl.scrollHeight;
  }

  function normalizeData(data) {
    if (Array.isArray(data)) {
      return { topic: null, topicError: null, answers: data, answersError: null };
    }
    if (data && typeof data === 'object') return data;
    return { topic: null, topicError: null, answers: [], answersError: null };
  }

  // --- Сообщения от background.js --------------------------------------------

  function handleMessage(message) {
    if (!message || typeof message !== 'object') return;

    if (message.type === 'answers') {
      appendResult(normalizeData(message.data));
      return;
    }

    if (message.type === 'warning') {
      if (!ensurePanel() || !contentEl) return;
      showPanel();

      const warning = createWarning(`⚠️ ${textOr(message.message, 'предупреждение')}`);
      contentEl.appendChild(warning);
      contentEl.scrollTop = contentEl.scrollHeight;
    }
  }

  function ensurePanel() {
    if (!host) return createHost();

    if (!host.isConnected) {
      const root = document.documentElement;
      if (root) root.appendChild(host);
      showPanel();
    }

    return Boolean(contentEl);
  }

  // --- Запуск ----------------------------------------------------------------

  if (typeof browser !== 'undefined' && browser.runtime && browser.runtime.onMessage) {
    browser.runtime.onMessage.addListener(handleMessage);
  }

  if (document.documentElement) {
    createHost();
  } else {
    document.addEventListener('DOMContentLoaded', createHost, { once: true });
  }
})();
