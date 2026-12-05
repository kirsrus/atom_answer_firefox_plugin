// src/content/styles.js
//
// Разметка и стили панели Atom Answer. Тема теста не выводится — только
// правильные ответы и диагностика.

'use strict';

(function (AA) {
  if (!AA) return;
  AA.ui = AA.ui || {};

  AA.ui.PANEL_HTML = `
    <div class="aa-panel">
      <div class="aa-header" data-aa-action="drag">
        <span class="aa-heading">
          <span class="aa-title">Atom Answer</span>
          <span class="aa-timer" role="timer" aria-label="Время работы панели" title="Прошло с момента открытия панели">00:00:00</span>
          <button type="button" class="aa-btn aa-btn-reset" data-aa-action="reset-timer" title="Сбросить счётчик" aria-label="Сбросить счётчик">↺</button>
        </span>
        <span class="aa-buttons">
          <button type="button" class="aa-btn aa-btn-clear" data-aa-action="clear" title="Очистить содержимое">Очистить</button>
          <button type="button" class="aa-btn aa-btn-close" data-aa-action="close" title="Свернуть">×</button>
        </span>
      </div>
      <div class="aa-content" role="log" aria-live="polite"></div>
      <div class="aa-resize" data-aa-action="resize" title="Изменить размер"></div>
    </div>
  `;

  AA.ui.SHADOW_CSS = `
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
      background: #141416;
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

    .aa-heading {
      display: flex;
      align-items: center;
      gap: 5px;
      flex: 0 1 auto;
      min-width: 0;
    }

    .aa-title {
      flex: 0 1 auto;
      min-width: 0;
      font-size: 11px;
      font-weight: bold;
      color: #9cdcfe;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      pointer-events: none;
    }

    /* Счётчик приглушён относительно заголовка, но остаётся жирным. */
    .aa-timer {
      flex: 0 0 auto;
      font-size: 11px;
      font-weight: bold;
      font-variant-numeric: tabular-nums;
      color: #8b949e;
      white-space: nowrap;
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

    .aa-btn:focus-visible {
      outline: 2px solid #4daafc;
      outline-offset: 1px;
    }

    .aa-btn-close {
      padding: 1px 6px;
      font-size: 13px;
    }

    .aa-btn-reset {
      padding: 1px 5px;
      font-size: 12px;
      line-height: 1.2;
    }

    .aa-panel.aa-collapsed .aa-content,
    .aa-panel.aa-collapsed .aa-resize {
      display: none;
    }

    /* В свёрнутом виде скрывается только «Очистить»: счётчик и его сброс
       остаются доступны в шапке. */
    .aa-panel.aa-collapsed .aa-header .aa-btn-clear {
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

    .aa-entry-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 10px 0 4px;
      color: #9cdcfe;
      font-size: 11px;
      font-weight: bold;
      line-height: 1.3;
      user-select: text;
    }

    /* Линии по краям заголовка делают его разделителем между файлами. */
    .aa-entry-header::before,
    .aa-entry-header::after {
      content: '';
      flex: 1 1 auto;
      min-width: 10px;
      height: 1px;
      background: #3a3a3a;
    }

    .aa-entry-name {
      flex: 0 1 auto;
      min-width: 0;
      text-align: center;
      word-break: break-word;
      overflow-wrap: anywhere;
    }

    /* У первой записи отступ сверху не нужен. */
    .aa-entry:first-child .aa-entry-header {
      margin-top: 0;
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
})(self.AA);
