// src/content/timer.js
//
// Счётчик времени работы панели. Отсчёт идёт от момента создания окна,
// поэтому таймер не сбрасывается при перетаскивании, сворачивании и
// перемонтировании панели. Сброс выполняет только кнопка в шапке.

'use strict';

(function (AA) {
  if (!AA) return;
  AA.ui = AA.ui || {};

  const TICK_MS = 1000;
  const ZERO = '00:00:00';

  const state = {
    el: null,
    startedAt: null,
    intervalId: null
  };

  /**
   * Монотонные часы: перевод системного времени не влияет на счётчик.
   * performance.now() есть в браузере; Date.now() — запасной вариант.
   *
   * @returns {number}
   */
  function now() {
    if (
      typeof performance !== 'undefined' &&
      performance &&
      typeof performance.now === 'function'
    ) {
      return performance.now();
    }
    return Date.now();
  }

  function pad2(value) {
    return value < 10 ? `0${value}` : String(value);
  }

  /**
   * Преобразует длительность в формат HH:MM:SS.
   *
   * Часы не ограничены двумя разрядами: после 99 часов выводится
   * "100:00:00". Отрицательное и нечисловое значение считается нулём.
   *
   * @param {number} ms
   * @returns {string}
   */
  function formatDuration(ms) {
    const elapsed = typeof ms === 'number' && isFinite(ms) ? ms : 0;
    const totalSeconds = Math.max(0, Math.floor(elapsed / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  }

  /**
   * Перерисовывает счётчик по текущему времени.
   * Вызывается по тику, после сброса и при возврате на вкладку.
   */
  function render() {
    if (!state.el || state.startedAt === null) return;
    state.el.textContent = formatDuration(now() - state.startedAt);
  }

  function stop() {
    if (state.intervalId === null) return;
    clearInterval(state.intervalId);
    state.intervalId = null;
  }

  /**
   * Привязывает счётчик к элементу шапки.
   *
   * @param {HTMLElement|null} el
   */
  function setElement(el) {
    state.el = el || null;
    if (!state.el) return;

    if (state.startedAt === null) {
      state.el.textContent = ZERO;
      return;
    }
    render();
  }

  /**
   * Запускает отсчёт с текущего момента. Вызывается при создании панели.
   */
  function start() {
    stop();
    state.startedAt = now();
    if (state.el) state.el.textContent = ZERO;
    state.intervalId = setInterval(render, TICK_MS);
  }

  /**
   * Сбрасывает счётчик в ноль и начинает отсчёт заново.
   * Интервал перезапускается, чтобы следующий тик был ровно через секунду.
   */
  function reset() {
    start();
  }

  AA.ui.formatDuration = formatDuration;
  AA.ui.timer = {
    setElement,
    start,
    reset,
    stop,
    render
  };
})(self.AA);
