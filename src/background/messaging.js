// src/background/messaging.js
//
// Отправка результата в контент-скрипт вкладки. Сообщение содержит только
// ответы и диагностику — без темы теста.

'use strict';

(function (AA) {
  if (!AA) return;

  /**
   * Отправляет ответы в контент-скрипт вкладки.
   *
   * @param {object} meta
   */
  AA.notifyContentScript = function (meta) {
    // Для запросов вне вкладок (например, служебных) tabId отрицательный.
    if (typeof meta.tabId !== 'number' || meta.tabId < 0) return;

    const message = {
      type: 'answers',
      data: {
        name: meta.name,
        url: meta.url,
        documentUrl: meta.documentUrl,
        parser: meta.parserName,
        answers: Array.isArray(meta.answers) ? meta.answers : [],
        dragDrop: Array.isArray(meta.dragDrop) ? meta.dragDrop : [],
        diagnostics: Array.isArray(meta.diagnostics) ? meta.diagnostics : []
      }
    };

    try {
      // Консоль находится в основном фрейме страницы.
      const result = browser.tabs.sendMessage(meta.tabId, message, { frameId: 0 });
      // Сообщение может не дойти (страница закрывается, скрипт не загружен) —
      // это не ошибка для плагина, поэтому глушим отклонённый промис.
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch (error) {
      // Игнорируем: отсутствие контент-скрипта не должно ломать перехват.
    }
  };
})(self.AA);
