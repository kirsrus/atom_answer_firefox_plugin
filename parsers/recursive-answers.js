// parsers/recursive-answers.js
//
// Парсер правильных ответов, который рекурсивно обходит весь JSON слайда.
// Подключается в manifest.json как фоновый скрипт после background.js
// и parsers/common.js.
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
// В отличие от parsers/pick-answers.js, здесь не важна структура slideLayers
// и events: объекты ищутся на любой глубине JSON. Это нужно для тестов,
// в которых действия setobjstate и объекты ответов лежат вне привычных путей.
//
// Парсер возвращает JSON вида { topic, answers, dragDrop }, где answers —
// список правильных ответов { id, text }.
//
// Особенности переноса:
//   - порядок id повторяет jq: после unique значения отсортированы;
//   - обход `..` выполняется в порядке ключей объекта (как в jq) и индексов
//     массива, поэтому `first` выбирает тот же altText;
//   - если split(".") даёт один сегмент, jq возвращает null и дальше ищет
//     объекты без id. Такой случай в реальных данных не встречается, поэтому
//     здесь он пропускается, чтобы не добавлять в ответы мусорные записи;
//   - altText должен быть строкой: иначе startswith() в jq завершился бы
//     ошибкой, а в JS мы просто пропускаем такой объект.

'use strict';

(function () {
  const AtomAnswer = self.AtomAnswer;
  if (!AtomAnswer) return;

  /**
   * Достаёт altText объекта слайда по пути .data.vectorData.altText.
   * Использует общий помощник из parsers/common.js, если он доступен.
   * @param {any} obj
   * @returns {string|null}
   */
  function getVectorAltText(obj) {
    if (typeof AtomAnswer.getVectorAltText === 'function') {
      return AtomAnswer.getVectorAltText(obj);
    }

    const data = obj && obj.data;
    const vectorData = data && data.vectorData;
    const altText = vectorData && vectorData.altText;
    return typeof altText === 'string' ? altText : null;
  }

  /**
   * Рекурсивно обходит все объекты JSON в порядке, аналогичном jq-оператору `..`
   * (сначала сам объект, затем его значения в порядке ключей; массивы —
   * по индексам). Обход итеративный, чтобы не переполнять стек на больших JSON.
   *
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
   * Собирает идентификаторы правильных ответов: второй с конца сегмент
   * objRef.value у всех действий setobjstate с состоянием "Cor" на любой
   * глубине JSON. Результат отсортирован, как после jq `unique`.
   * @param {any} slide
   * @returns {string[]}
   */
  function collectCorrectIds(slide) {
    const ids = new Set();

    walkObjects(slide, (obj) => {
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
   * @param {any} slide
   * @param {string} id
   * @returns {string|null}
   */
  function findAnswerText(slide, id) {
    let found = null;

    walkObjects(slide, (obj) => {
      if (obj.id !== id) return;

      walkObjects(obj, (inner) => {
        const altText = getVectorAltText(inner);
        if (typeof altText !== 'string') return;
        if (altText.startsWith('Asset')) return;

        found = altText;
        return false; // altText найден — дальше искать не нужно.
      });

      // Если текст ещё не найден, продолжаем искать другие объекты с тем же id.
      return found === null;
    });

    return found;
  }

  /**
   * Возвращает список правильных ответов в виде {id, text}.
   * @param {any} slide
   * @returns {Array<{id: string, text: string|null}>}
   */
  function extractRecursiveAnswers(slide) {
    if (!slide || typeof slide !== 'object') return [];

    const ids = collectCorrectIds(slide);
    return ids.map((id) => ({ id, text: findAnswerText(slide, id) }));
  }

  AtomAnswer.registerParser({
    name: 'recursive-answers',
    parse(slide) {
      const topic = typeof AtomAnswer.extractTopicName === 'function'
        ? AtomAnswer.extractTopicName(slide)
        : null;

      return {
        topic,
        answers: extractRecursiveAnswers(slide),
        dragDrop: []
      };
    }
  });
})();
