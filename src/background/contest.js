// src/background/contest.js
//
// Конкурс парсеров: каждый парсер получает один и тот же JSON слайда,
// возвращает { answers, dragDrop }. Среди непустых результатов выбирается
// самый ёмкий: сначала по количеству ответов и соответствий, затем по
// количеству именно ответов, затем — соответствий.

'use strict';

(function (AA) {
  if (!AA) return;

  /**
   * Приводит результат парсера к единому виду.
   *
   * @param {string} parserName
   * @param {any} raw
   * @returns {{parser: string, answers: Array, dragDrop: Array, error: null}}
   */
  function normalizeResult(parserName, raw) {
    const result = raw && typeof raw === 'object' ? raw : {};
    const answers = Array.isArray(result.answers)
      ? result.answers.filter(
        (answer) => answer && typeof answer.text === 'string' && answer.text.trim()
      )
      : [];

    return {
      parser: parserName,
      answers,
      dragDrop: Array.isArray(result.dragDrop) ? result.dragDrop : [],
      error: null
    };
  }

  /**
   * Проверяет, что парсер вернул хоть какие-то данные.
   *
   * @param {object} result
   * @returns {boolean}
   */
  function isNonEmptyResult(result) {
    return result.answers.length > 0 || result.dragDrop.length > 0;
  }

  /**
   * Ёмкость результата.
   *
   * @param {object} result
   * @returns {{items: number, answers: number, dragDrop: number}}
   */
  function getResultCapacity(result) {
    return {
      items: result.answers.length + result.dragDrop.length,
      answers: result.answers.length,
      dragDrop: result.dragDrop.length
    };
  }

  /**
   * Сравнивает ёмкость двух результатов.
   *
   * @returns {number} больше нуля, если a ёмче b
   */
  function compareCapacity(a, b) {
    if (a.items !== b.items) return a.items - b.items;
    if (a.answers !== b.answers) return a.answers - b.answers;
    return a.dragDrop - b.dragDrop;
  }

  /**
   * Отправляет JSON во все зарегистрированные парсеры и выбирает самый ёмкий
   * непустой результат.
   *
   * @param {any} slide
   * @returns {{results: Array, winner: object|null, filtered: Array, failed: Array}}
   */
  AA.runParsers = function (slide) {
    const results = [];

    for (const parser of AA.parsers) {
      try {
        results.push(normalizeResult(parser.name, parser.parse(slide)));
      } catch (error) {
        results.push({
          parser: parser.name,
          answers: [],
          dragDrop: [],
          error: error && error.message ? error.message : String(error)
        });
      }
    }

    const nonEmpty = results.filter(isNonEmptyResult);
    let winner = null;

    for (const result of nonEmpty) {
      if (!winner) {
        winner = result;
        continue;
      }

      if (compareCapacity(getResultCapacity(result), getResultCapacity(winner)) > 0) {
        winner = result;
      }
    }

    return {
      results,
      winner,
      filtered: winner ? nonEmpty.filter((result) => result !== winner) : [],
      failed: results.filter((result) => Boolean(result.error))
    };
  };
})(self.AA);
