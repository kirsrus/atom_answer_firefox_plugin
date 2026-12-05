// parsers/pick-answers.js
//
// Парсер правильных ответов для тестов "Pick One" / "Pick Many".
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
// Парсер возвращает только ответы: { answers, dragDrop }.

'use strict';

(function (AA) {
  if (!AA) return;

  /**
   * Собирает идентификаторы правильных ответов: второй сегмент objRef.value
   * у действий setobjstate, которые выставляют состояние "Cor" в
   * elseActions события onslidestart.
   *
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
   *
   * @param {any} obj
   * @returns {string|null}
   */
  function getAnswerText(obj) {
    const first = Array.isArray(obj.objects) ? obj.objects[0] : null;
    return AA.getVectorAltText(first);
  }

  /**
   * Возвращает список правильных ответов в виде {id, text}.
   *
   * @param {any} slide
   * @returns {Array<{id: any, text: string|null}>}
   */
  function extractCorrectAnswers(slide) {
    if (!slide || typeof slide !== 'object') return [];

    const correctIds = new Set(collectCorrectIds(slide));
    if (correctIds.size === 0) return [];

    const answers = [];
    const seen = new Set();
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

        if (!correctIds.has(obj.id) || seen.has(obj.id)) continue;

        seen.add(obj.id);
        const text = getAnswerText(obj);
        answers.push({
          id: obj.id,
          text: typeof text === 'string' ? AA.cleanText(text) : null
        });
      }
    }

    return answers;
  }

  AA.registerParser({
    name: 'pick-answers',
    parse(slide) {
      return {
        answers: extractCorrectAnswers(slide),
        dragDrop: []
      };
    }
  });
})(self.AA);
