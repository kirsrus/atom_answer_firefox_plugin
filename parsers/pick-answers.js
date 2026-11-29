// parsers/pick-answers.js
//
// Парсер правильных ответов для тестов "Pick One" / "Pick Many".
// Подключается в manifest.json как фоновый скрипт после background.js
// и parsers/common.js.
//
// Перенос jq-запроса:
//   [.slideLayers[] | select(.kind == "slidelayer") | (.events // [])[]
//      | select(.kind == "onslidestart") | .actions[]
//      | select(.kind == "if_action") | .thenActions[]
//      | (.elseActions // [])[]
//      | select(.kind == "setobjstate" and .stateRef.value == "Cor")
//      | .objRef.value | split(".")[1]] as $correct_ids
//   | .slideLayers[].objects[]
//      | select(.kind == "objgroup" and .accType == "radio" or .accType == "checkbox")
//      | select(.id | IN($correct_ids[]))
//      | {id: .id, text: .objects[0].data.vectorData.altText}
//
// Парсер возвращает JSON вида { topic, answers, dragDrop }, где answers —
// список правильных ответов { id, text }.

'use strict';

(function () {
  const AtomAnswer = self.AtomAnswer;
  if (!AtomAnswer) return;

  /**
   * Собирает идентификаторы правильных ответов ($correct_ids из jq-запроса).
   * Это второй сегмент objRef.value (после точки) у действий setobjstate,
   * которые выставляют состояние "Cor" в elseActions события onslidestart.
   * @param {any} slide
   * @returns {string[]}
   */
  function collectCorrectIds(slide) {
    const ids = [];
    const layers = slide && Array.isArray(slide.slideLayers) ? slide.slideLayers : [];

    for (const layer of layers) {
      if (!layer || layer.kind !== 'slidelayer') continue;

      const events = Array.isArray(layer.events) ? layer.events : [];
      for (const event of events) {
        if (!event || event.kind !== 'onslidestart') continue;

        const actions = Array.isArray(event.actions) ? event.actions : [];
        for (const action of actions) {
          if (!action || action.kind !== 'if_action') continue;

          const thenActions = Array.isArray(action.thenActions) ? action.thenActions : [];
          for (const thenAction of thenActions) {
            const elseActions = thenAction && Array.isArray(thenAction.elseActions)
              ? thenAction.elseActions
              : [];

            for (const elseAction of elseActions) {
              if (!elseAction || elseAction.kind !== 'setobjstate') continue;
              if (!elseAction.stateRef || elseAction.stateRef.value !== 'Cor') continue;
              if (!elseAction.objRef || typeof elseAction.objRef.value !== 'string') continue;

              // Аналог split(".")[1]: берём второй сегмент, если он есть.
              const parts = elseAction.objRef.value.split('.');
              if (parts.length > 1) ids.push(parts[1]);
            }
          }
        }
      }
    }

    return ids;
  }

  /**
   * Достаёт текст правильного ответа (.objects[0].data.vectorData.altText).
   * @param {any} obj
   * @returns {string|null}
   */
  function getAnswerText(obj) {
    const first = Array.isArray(obj.objects) ? obj.objects[0] : undefined;
    const data = first && first.data;
    const vectorData = data && data.vectorData;
    const altText = vectorData && vectorData.altText;
    return typeof altText === 'string' ? altText : null;
  }

  /**
   * Возвращает список правильных ответов теста в виде {id, text}.
   * @param {any} slide
   * @returns {Array<{id: any, text: string|null}>}
   */
  function extractCorrectAnswers(slide) {
    if (!slide || typeof slide !== 'object') return [];

    const correctIds = new Set(collectCorrectIds(slide));
    if (correctIds.size === 0) return [];

    const answers = [];
    const layers = Array.isArray(slide.slideLayers) ? slide.slideLayers : [];

    for (const layer of layers) {
      const objects = layer && Array.isArray(layer.objects) ? layer.objects : [];

      for (const obj of objects) {
        if (!obj) continue;

        // Как и в jq, "and" имеет приоритет выше "or":
        // (kind == "objgroup" and accType == "radio") or (accType == "checkbox").
        const isRadioGroup = obj.kind === 'objgroup' && obj.accType === 'radio';
        const isCheckbox = obj.accType === 'checkbox';
        if (!isRadioGroup && !isCheckbox) continue;

        if (!correctIds.has(obj.id)) continue;

        answers.push({ id: obj.id, text: getAnswerText(obj) });
      }
    }

    return answers;
  }

  AtomAnswer.registerParser({
    name: 'pick-answers',
    parse(slide) {
      const topic = typeof AtomAnswer.extractTopicName === 'function'
        ? AtomAnswer.extractTopicName(slide)
        : null;

      return {
        topic,
        answers: extractCorrectAnswers(slide),
        dragDrop: []
      };
    }
  });
})();
