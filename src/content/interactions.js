// src/content/interactions.js
//
// Перетаскивание, изменение размера, клавиатура и изоляция событий панели.
//
// Все действия кнопок выполняются по click (мышь) или Enter/Space
// (клавиатура), поэтому кнопки остаются доступны без мыши.

'use strict';

(function (AA) {
  if (!AA) return;
  AA.ui = AA.ui || {};

  // События, которые панель не отдаёт странице. click и contextmenu
  // намеренно не входят: click нужен для кнопок, contextmenu — для
  // копирования текста через системное меню.
  const SWALLOWED_EVENTS = [
    'dblclick',
    'auxclick',
    'mousedown',
    'mouseup',
    'mousemove',
    'wheel',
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

  function getState() {
    return AA.ui.state;
  }

  function isEventFromPanel(event) {
    const target = event.target;
    const state = getState();
    if (!target || !state.host) return false;
    if (target === state.host) return true;
    if (!state.shadow) return false;

    return typeof target.getRootNode === 'function' && target.getRootNode() === state.shadow;
  }

  // Действие определяется по полному пути события: обработчик висит на window,
  // а событие из Shadow DOM ретаргетится на host.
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

  function performAction(action) {
    if (action === 'clear') {
      AA.ui.clear();
      return;
    }
    if (action === 'close') {
      AA.ui.collapse();
      return;
    }
    if (action === 'open') {
      AA.ui.expand();
      return;
    }
    if (action === 'reset-timer' && AA.ui.timer) {
      AA.ui.timer.reset();
    }
  }

  function onKeyDown(event) {
    if (!isEventFromPanel(event)) return;

    event.stopPropagation();
    event.stopImmediatePropagation();

    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;

    const action = resolveAction(event);
    if (
      action === 'clear' ||
      action === 'close' ||
      action === 'open' ||
      action === 'reset-timer'
    ) {
      event.preventDefault();
      performAction(action);
    }
  }

  function onClick(event) {
    if (!isEventFromPanel(event)) return;

    event.stopPropagation();
    event.stopImmediatePropagation();

    performAction(resolveAction(event));
  }

  function beginInteraction(type, event) {
    const state = getState();
    const host = state.host;
    if (!host) return;

    if (typeof AA.ui.endInteraction === 'function') AA.ui.endInteraction();

    const rect = host.getBoundingClientRect();

    state.interaction = {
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

  function onPointerDown(event) {
    if (!isEventFromPanel(event)) return;

    event.stopPropagation();
    event.stopImmediatePropagation();

    if (event.button !== 0) return;

    const action = resolveAction(event);

    // Кнопки обрабатываются по click: не отменяем событие, иначе click
    // может не сгенерироваться.
    if (action !== 'drag' && action !== 'resize') return;

    event.preventDefault();
    beginInteraction(action, event);
  }

  function onPointerMove(event) {
    const state = getState();

    if (state.interaction && event.pointerId === state.interaction.pointerId) {
      // Кнопка уже отпущена (в том числе за пределами окна) — завершаем.
      if (typeof event.buttons === 'number' && (event.buttons & 1) === 0) {
        AA.ui.endInteraction();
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
    const state = getState();
    const host = state.host;
    if (!state.interaction || !host) return;

    if (state.interaction.type === 'drag') {
      const maxLeft = Math.max(0, window.innerWidth - state.interaction.width);
      const maxTop = Math.max(0, window.innerHeight - state.interaction.height);
      const left = clamp(event.clientX - state.interaction.offsetX, 0, maxLeft);
      const top = clamp(event.clientY - state.interaction.offsetY, 0, maxTop);

      AA.ui.setImportant(host, 'left', `${left}px`);
      AA.ui.setImportant(host, 'top', `${top}px`);
      AA.ui.setImportant(host, 'right', 'auto');
      AA.ui.setImportant(host, 'bottom', 'auto');
      return;
    }

    const maxWidth = Math.max(220, window.innerWidth - state.interaction.left);
    const maxHeight = Math.max(90, window.innerHeight - state.interaction.top);
    const width = clamp(
      state.interaction.width + (event.clientX - state.interaction.startX),
      220,
      maxWidth
    );
    const height = clamp(
      state.interaction.height + (event.clientY - state.interaction.startY),
      90,
      maxHeight
    );

    AA.ui.setImportant(host, 'width', `${width}px`);
    AA.ui.setImportant(host, 'height', `${height}px`);
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function onPointerUp(event) {
    const state = getState();

    if (state.interaction && event.pointerId === state.interaction.pointerId) {
      event.stopPropagation();
      event.stopImmediatePropagation();
      AA.ui.endInteraction();
      return;
    }

    swallowEvent(event);
  }

  function endInteraction() {
    const state = getState();
    if (!state.interaction) return;

    const pointerId = state.interaction.pointerId;
    state.interaction = null;

    const host = state.host;
    if (host && typeof host.hasPointerCapture === 'function') {
      try {
        if (host.hasPointerCapture(pointerId)) host.releasePointerCapture(pointerId);
      } catch (e) {
        // Захват уже снят браузером.
      }
    }
  }

  function onLostPointerCapture() {
    endInteraction();
  }

  function onWindowBlur() {
    endInteraction();
  }

  function onVisibilityChange() {
    if (document.hidden) {
      endInteraction();
      return;
    }
    // В фоновой вкладке тики могли задержаться — догоняем сразу.
    if (AA.ui.timer) AA.ui.timer.render();
  }

  function onFullscreenChange() {
    AA.ui.onFullscreenChange();
  }

  function onToggle(event) {
    const target = event.target;
    if (!target || target === getState().host || typeof target.matches !== 'function') return;
    if (target.matches('[popover]')) AA.ui.raiseToTop();
  }

  function onDialogClose(event) {
    const target = event.target;
    if (!target || typeof target.matches !== 'function') return;
    if (target.matches('dialog')) AA.ui.raiseToTop();
  }

  function bindEvents() {
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerUp, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onWindowBlur, true);

    for (const type of SWALLOWED_EVENTS) {
      window.addEventListener(type, swallowEvent, true);
    }

    document.addEventListener('visibilitychange', onVisibilityChange, true);
    document.addEventListener('fullscreenchange', onFullscreenChange, true);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange, true);
    document.addEventListener('toggle', onToggle, true);
    document.addEventListener('close', onDialogClose, true);

    const host = getState().host;
    if (host) host.addEventListener('lostpointercapture', onLostPointerCapture, true);
  }

  AA.ui.bindEvents = bindEvents;
  AA.ui.endInteraction = endInteraction;
})(self.AA);
