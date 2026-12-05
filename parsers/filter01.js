// parsers/filter01.js
//
// Парсер JSON данных с вопросами к тестам и спрятанными ответами на них.
//
//   Блок 1. Список id вопросов (одинаков для всех фильтров).
//     jq: [.. | objects
//          | select(.accType == "radio" or .accType == "checkbox")
//          | {id: .id}]
//
//   Блок 2. Список текстов вопросов.
//     jq (если у объекта есть свойство objects):
//       .objects[0].data.vectorData.altText
//     jq (иначе):
//       .data.vectorData.altText
//
//   Блок 3. Список id ответов.
//     jq: [.slideLayers[].events[]?
//          | select(.kind == "onslidestart")
//          | .actions
//          | .. | objects
//          | select(.kind? == "setobjstate" and .stateRef?.value? == "Cor")
//          | .objRef.value | split(".") | .[1]]
//         | unique
//
// Парсер возвращает только ответы: { answers, dragDrop }.

'use strict';

(function (AA) {
  if (!AA) return;

  /**
   * Проверяет, является ли объект вопросом (вариантом ответа).
   *
   * @param {any} obj
   * @returns {boolean}
   */
  function isQuestionObject(obj) {
    return obj.accType === 'radio' || obj.accType === 'checkbox';
  }

  /**
   * Возвращает список id всех объектов с accType radio/checkbox.
   *
   * @param {any} slide
   * @returns {Array<any>}
   */
  function collectQuestionIds(slide) {
    const ids = [];

    AA.walkObjects(slide, (obj) => {
      if (!isQuestionObject(obj)) return;
      ids.push(obj.id);
    });

    return ids;
  }

  /**
   * Достаёт текст вопроса из объекта с учётом структуры JSON.
   *
   * @param {any} obj
   * @returns {string|null}
   */
  function getQuestionText(obj) {
    if (Array.isArray(obj.objects)) {
      return AA.getVectorAltText(obj.objects[0]);
    }
    return AA.getVectorAltText(obj);
  }

  /**
   * Возвращает список текстов всех объектов с accType radio/checkbox.
   * Порядок совпадает с порядком collectQuestionIds, поэтому id и тексты
   * сопоставляются по индексу.
   *
   * @param {any} slide
   * @returns {Array<string|null>}
   */
  function collectQuestionTexts(slide) {
    const texts = [];

    AA.walkObjects(slide, (obj) => {
      if (!isQuestionObject(obj)) return;
      const text = getQuestionText(obj);
      texts.push(typeof text === 'string' ? AA.cleanText(text) : null);
    });

    return texts;
  }

  /**
   * Собирает идентификаторы правильных ответов: второй сегмент objRef.value
   * у действий setobjstate, которые выставляют состояние "Cor" в событиях
   * onslidestart слоёв слайда. Результат уникален и отсортирован.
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
        AA.walkObjects(actions, (obj) => {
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

  /**
   * Сопоставляет id вопросов с их текстами и оставляет только правильные
   * ответы (id которых входит в список id ответов).
   *
   * @param {Array<any>} questionIds
   * @param {Array<string|null>} questionTexts
   * @param {string[]} answerIds
   * @returns {Array<{id: any, text: string|null}>}
   */
  function buildAnswers(questionIds, questionTexts, answerIds) {
    const correctIds = new Set(answerIds);
    const seen = new Set();
    const answers = [];

    const length = Math.min(questionIds.length, questionTexts.length);
    for (let i = 0; i < length; i += 1) {
      const id = questionIds[i];
      if (!correctIds.has(id) || seen.has(id)) continue;

      seen.add(id);
      answers.push({ id, text: questionTexts[i] });
    }

    return answers;
  }

  AA.registerParser({
    name: 'filter01',
    parse(slide) {
      const questionIds = collectQuestionIds(slide);
      const questionTexts = collectQuestionTexts(slide);
      const answerIds = collectAnswerIds(slide);

      return {
        answers: buildAnswers(questionIds, questionTexts, answerIds),
        dragDrop: []
      };
    }
  });
})(self.AA);
