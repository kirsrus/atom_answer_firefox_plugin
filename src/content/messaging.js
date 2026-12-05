// src/content/messaging.js
//
// Приём сообщений от фоновой страницы и защита от повторов.

'use strict';

(function (AA) {
  if (!AA) return;
  AA.ui = AA.ui || {};

  AA.ui.seen = AA.ui.seen || new Set();

  AA.ui.resetSeen = function () {
    AA.ui.seen.clear();
  };

  /**
   * Обрабатывает сообщение { type: 'answers', data: {...} }.
   *
   * @param {any} message
   */
  AA.ui.handleMessage = function (message) {
    if (!message || typeof message !== 'object' || message.type !== 'answers') return;

    const data = message.data;
    if (!data || typeof data !== 'object') return;

    // Сообщение от старой навигации в другой документ не показываем.
    if (typeof data.documentUrl === 'string' && !AA.isTargetUrl(data.documentUrl)) return;

    const answers = Array.isArray(data.answers) ? data.answers : [];
    const dragDrop = Array.isArray(data.dragDrop) ? data.dragDrop : [];
    const diagnostics = Array.isArray(data.diagnostics) ? data.diagnostics : [];

    if (answers.length === 0 && dragDrop.length === 0 && diagnostics.length === 0) return;

    // Один и тот же файл может быть перехвачен повторно (кэш, перезагрузка).
    const key = JSON.stringify({
      name: data.name,
      parser: data.parser,
      answers,
      dragDrop
    });

    if (AA.ui.seen.has(key)) return;
    AA.ui.seen.add(key);

    // Ограничиваем память на длинной сессии.
    if (AA.ui.seen.size > 500) {
      AA.ui.seen.clear();
      AA.ui.seen.add(key);
    }

    AA.ui.appendEntry({
      name: typeof data.name === 'string' ? data.name : '',
      url: typeof data.url === 'string' ? data.url : '',
      answers,
      dragDrop,
      diagnostics
    });
  };
})(self.AA);
