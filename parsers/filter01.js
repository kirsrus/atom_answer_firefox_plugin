// parsers/filter01.js
//
// Парсер JSON данных с вопросами к тестам и спрятанными ответами на них.
// Подключается в manifest.json как фоновый скрипт после background.js
// и parsers/common.js.
//
// Внутри файл разбит на несколько независимых тематических блоков:
//
//   Блок 1. Список id вопросов (одинаков для всех фильтров).
//     jq: [.. | objects
//          | select(.accType == "radio" or .accType == "checkbox")
//          | {id: .id}]
//
//   Блок 2. Список текстов вопросов (несколько вариаций в зависимости
//           от структуры JSON).
//     jq (если у объекта есть свойство objects):
//       [.. | objects
//        | select(.accType == "radio" or .accType == "checkbox")
//        | {text: .objects[0].data.vectorData.altText}]
//     jq (иначе):
//       [.. | objects
//        | select(.accType == "radio" or .accType == "checkbox")
//        | {text: .data.vectorData.altText}]
//
//   Блок 3. Список id ответов (для этого фильтра один).
//     jq: [.slideLayers[].events[]?
//          | select(.kind == "onslidestart")
//          | .actions
//          | .. | objects
//          | select(.kind? == "setobjstate" and .stateRef?.value? == "Cor")
//          | .objRef.value | split(".") | .[1]]
//         | unique
//
// После получения каждого из типов данных парсер сопоставляет id вопроса
// с его текстом и оставляет только те вопросы, чей id входит в список id
// ответов. Результат имеет обычный вид { topic, answers, dragDrop }.

'use strict';

(function () {
  const AtomAnswer = self.AtomAnswer;
  if (!AtomAnswer) return;

  // --- Общий обход JSON -------------------------------------------------------
  //
  // Аналог оператора `.. | objects` в jq: обход выполняется в том же порядке
  // (сначала сам объект, затем его значения в порядке ключей; массивы — по
  // индексам). Обход итеративный, чтобы не переполнять стек на больших JSON.

  /**
   * Рекурсивно обходит все объекты JSON в порядке, аналогичном jq-оператору `..`.
   * @param {any} root
   * @param {(obj: object) => (boolean|void)} visitor
   *   если visitor вернёт false, обход прекращается.
   */
  function walkObjects(root, visitor) {
    const stack = [root];
    const seen = new WeakSet();

    while (stack.length > 0) {
      const value = stack.pop();

      if (value === null || typeof value !== 'object') continue;
      // Защита от циклических ссылок (в JSON их нет, но объект может прийти
      // из другого источника).
      if (seen.has(value)) continue;
      seen.add(value);

      if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i -= 1) stack.push(value[i]);
        continue;
      }

      if (visitor(value) === false) return;

      const keys = Object.keys(value);
      for (let i = keys.length - 1; i >= 0; i -= 1) stack.push(value[keys[i]]);
    }
  }

  /**
   * Проверяет, является ли объект вопросом (вариантом ответа).
   * Аналог select(.accType == "radio" or .accType == "checkbox").
   * @param {any} obj
   * @returns {boolean}
   */
  function isQuestionObject(obj) {
    return obj.accType === 'radio' || obj.accType === 'checkbox';
  }

  // --- Блок 1. Список id вопросов --------------------------------------------

  /**
   * Возвращает список id всех объектов с accType radio/checkbox.
   * jq: [.. | objects | select(.accType == "radio" or .accType == "checkbox")
   *      | {id: .id}]
   * @param {any} slide
   * @returns {Array<any>}
   */
  function collectQuestionIds(slide) {
    const ids = [];

    walkObjects(slide, (obj) => {
      if (!isQuestionObject(obj)) return;
      ids.push(obj.id);
    });

    return ids;
  }

  // --- Блок 2. Список текстов вопросов ---------------------------------------

  /**
   * Достаёт текст вопроса из объекта с учётом структуры JSON.
   *
   * Вариация 1 (есть свойство objects):
   *   .objects[0].data.vectorData.altText
   * Вариация 2 (свойства objects нет):
   *   .data.vectorData.altText
   *
   * @param {any} obj
   * @returns {string|null}
   */
  function getQuestionText(obj) {
    // Вариация 1: у объекта есть массив objects.
    if (Array.isArray(obj.objects)) {
      const first = obj.objects[0];
      const data = first && first.data;
      const vectorData = data && data.vectorData;
      const altText = vectorData && vectorData.altText;
      return typeof altText === 'string' ? altText : null;
    }

    // Вариация 2: текст лежит прямо в .data.vectorData.altText.
    const data = obj.data;
    const vectorData = data && data.vectorData;
    const altText = vectorData && vectorData.altText;
    return typeof altText === 'string' ? altText : null;
  }

  /**
   * Возвращает список текстов всех объектов с accType radio/checkbox.
   * Порядок совпадает с порядком collectQuestionIds, поэтому id и тексты
   * можно сопоставить по индексу.
   * jq: [.. | objects | select(.accType == "radio" or .accType == "checkbox")
   *      | {text: ...}]
   * @param {any} slide
   * @returns {Array<string|null>}
   */
  function collectQuestionTexts(slide) {
    const texts = [];

    walkObjects(slide, (obj) => {
      if (!isQuestionObject(obj)) return;
      texts.push(getQuestionText(obj));
    });

    return texts;
  }

  // --- Блок 3. Список id ответов ---------------------------------------------

  /**
   * Собирает идентификаторы правильных ответов.
   * Берётся второй сегмент objRef.value (после точки) у действий setobjstate,
   * которые выставляют состояние "Cor" в событиях onslidestart слоёв слайда.
   * Результат уникален и отсортирован, как после jq `unique`.
   *
   * jq: [.slideLayers[].events[]?
   *      | select(.kind == "onslidestart")
   *      | .actions
   *      | .. | objects
   *      | select(.kind? == "setobjstate" and .stateRef?.value? == "Cor")
   *      | .objRef.value | split(".") | .[1]]
   *     | unique
   *
   * @param {any} slide
   * @returns {string[]}
   */
  function collectAnswerIds(slide) {
    const ids = new Set();

    const layers = slide && Array.isArray(slide.slideLayers) ? slide.slideLayers : [];
    for (const layer of layers) {
      const events = layer && Array.isArray(layer.events) ? layer.events : [];

      for (const event of events) {
        if (!event || event.kind !== 'onslidestart') continue;

        const actions = event.actions;
        if (!actions || typeof actions !== 'object') continue;

        // Аналог `.actions | .. | objects`.
        walkObjects(actions, (obj) => {
          if (obj.kind !== 'setobjstate') return;
          if (!obj.stateRef || obj.stateRef.value !== 'Cor') return;

          const value = obj.objRef && obj.objRef.value;
          if (typeof value !== 'string') return;

          // Аналог split(".") | .[1]: берём второй сегмент, если он есть.
          const parts = value.split('.');
          if (parts.length > 1) ids.add(parts[1]);
        });
      }
    }

    return Array.from(ids).sort();
  }

  // --- Формирование результата ------------------------------------------------

  /**
   * Сопоставляет id вопросов с их текстами и оставляет только правильные
   * ответы (id которых входит в список id ответов).
   *
   * @param {Array<any>} questionIds
   * @param {Array<string|null>} questionTexts
   * @param {string[]} answerIds
   * @returns {Array<{id: any, text: string|null, isCorrect: boolean}>}
   */
  function buildAnswers(questionIds, questionTexts, answerIds) {
    const correctIds = new Set(answerIds);
    const answers = [];

    // id и тексты получены одним и тем же обходом, поэтому сопоставляются
    // по индексу. min защищает от рассинхронизации на нестандартных данных.
    const length = Math.min(questionIds.length, questionTexts.length);
    for (let i = 0; i < length; i += 1) {
      const id = questionIds[i];
      if (!correctIds.has(id)) continue;

      answers.push({
        id,
        text: questionTexts[i],
        isCorrect: true
      });
    }

    return answers;
  }

  AtomAnswer.registerParser({
    name: 'filter01',
    parse(slide) {
      const topic = typeof AtomAnswer.extractTopicName === 'function'
        ? AtomAnswer.extractTopicName(slide)
        : null;

      // Блок 1: список id вопросов.
      const questionIds = collectQuestionIds(slide);
      // Блок 2: список текстов вопросов.
      const questionTexts = collectQuestionTexts(slide);
      // Блок 3: список id ответов.
      const answerIds = collectAnswerIds(slide);

      return {
        topic,
        answers: buildAnswers(questionIds, questionTexts, answerIds),
        dragDrop: []
      };
    }
  });
})();
