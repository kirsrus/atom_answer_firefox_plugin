// parsers/recursive-answers.js
//
// Парсер правильных ответов, который рекурсивно обходит весь JSON слайда.
//
// Перенос jq-запроса:
//   . as $r
//   | [.. | objects
//        | select(.kind == "setobjstate" and .stateRef.value == "Cor")
//        | .objRef.value | split(".") | .[-2]]
//   | unique
//   | .[] as $g
//   | {id: $g,
//      text: ([$r | .. | objects
//                | select(.id == $g)
//                | .. | objects
//                | select(.data.vectorData.altText != null
//                         and (.data.vectorData.altText | startswith("Asset") | not))
//                | .data.vectorData.altText] | first)}
//
// Парсер возвращает только ответы: { answers, dragDrop }.

'use strict';

(function (AA) {
  if (!AA) return;

  /**
   * Собирает идентификаторы правильных ответов: второй с конца сегмент
   * objRef.value у всех действий setobjstate с состоянием "Cor".
   * Результат отсортирован, как после jq `unique`.
   *
   * @param {any} slide
   * @returns {string[]}
   */
  function collectCorrectIds(slide) {
    const ids = new Set();

    AA.walkObjects(slide, (obj) => {
      if (obj.kind !== 'setobjstate') return;

      const stateRef = obj.stateRef;
      if (!stateRef || stateRef.value !== 'Cor') return;

      const objRef = obj.objRef;
      const value = objRef && objRef.value;
      if (typeof value !== 'string') return;

      // Аналог split(".") | .[-2].
      const parts = value.split('.');
      if (parts.length < 2) return;

      ids.add(parts[parts.length - 2]);
    });

    return Array.from(ids).sort();
  }

  /**
   * Ищет первый altText внутри объекта с заданным id (включая сам объект и все
   * вложенные значения), пропуская null и строки, начинающиеся с "Asset".
   *
   * @param {any} slide
   * @param {string} id
   * @returns {string|null}
   */
  function findAnswerText(slide, id) {
    let found = null;

    AA.walkObjects(slide, (obj) => {
      if (obj.id !== id) return;

      AA.walkObjects(obj, (inner) => {
        const altText = AA.getVectorAltText(inner);
        if (typeof altText !== 'string') return;
        if (altText.startsWith('Asset')) return;

        found = altText;
        return false;
      });

      // Если текст ещё не найден, продолжаем искать другие объекты с тем же id.
      return found === null;
    });

    return found;
  }

  /**
   * Возвращает список правильных ответов в виде {id, text}.
   *
   * @param {any} slide
   * @returns {Array<{id: string, text: string|null}>}
   */
  function extractRecursiveAnswers(slide) {
    if (!slide || typeof slide !== 'object') return [];

    return collectCorrectIds(slide).map((id) => {
      const text = findAnswerText(slide, id);
      return {
        id,
        text: typeof text === 'string' ? AA.cleanText(text) : null
      };
    });
  }

  AA.registerParser({
    name: 'recursive-answers',
    parse(slide) {
      return {
        answers: extractRecursiveAnswers(slide),
        dragDrop: []
      };
    }
  });
})(self.AA);
