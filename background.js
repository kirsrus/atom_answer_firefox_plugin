// background.js
//
// Точка входа фоновой страницы. Вся логика разложена по модулям:
//   src/shared/namespace.js   — общий объект AA;
//   config.js                 — настройки;
//   src/shared/text.js        — текст, тело, заголовки;
//   src/shared/walk.js        — обход дерева JSON;
//   parsers/*.js              — парсеры ответов;
//   src/background/*.js       — извлечение, конкурс, лог, сообщения, перехват.
//
// Этот файл только регистрирует слушатель webRequest.
// Слушатель должен регистрироваться синхронно при загрузке страницы.

'use strict';

(function (AA) {
  if (!AA || !AA.config || typeof AA.handleHeaders !== 'function') {
    console.error('[Atom Answer] фоновая часть загружена не полностью');
    return;
  }

  if (
    typeof browser === 'undefined' ||
    !browser.webRequest ||
    !browser.webRequest.onHeadersReceived
  ) {
    return;
  }

  browser.webRequest.onHeadersReceived.addListener(
    (details) => AA.handleHeaders(details),
    { urls: [AA.config.targetUrlPattern] },
    ['blocking', 'responseHeaders']
  );
})(self.AA);
