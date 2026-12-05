// content.js
//
// Точка входа контент-скрипта. Создаёт панель только на целевом сайте и
// подписывается на сообщения фоновой страницы.
//
// Вся логика панели разложена по модулям:
//   src/content/styles.js       — разметка и CSS;
//   src/content/panel.js        — создание, монтирование, геометрия;
//   src/content/render.js       — отрисовка ответов;
//   src/content/interactions.js — мышь, клавиатура, события;
//   src/content/messaging.js    — приём сообщений.

'use strict';

(function (AA) {
  if (!AA || !AA.config || typeof AA.ui.mount !== 'function') return;

  // Плагин работает только на сайте, адрес которого задан в config.js.
  if (!AA.isTargetUrl(window.location.href)) return;

  if (
    typeof browser !== 'undefined' &&
    browser.runtime &&
    browser.runtime.onMessage
  ) {
    browser.runtime.onMessage.addListener(AA.ui.handleMessage);
  }

  AA.ui.mount();
})(self.AA);
