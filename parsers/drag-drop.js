// parsers/drag-drop.js
//
// Парсер соответствий "зона перетаскивания → правильный элемент" для тестов
// "Drag and Drop".
//
// Перенос jq-запроса:
//   ([.slideLayers[0].objects[]
//       | select(.kind == "stategroup")
//       | .objects[]
//       | select(.textLib[0].vartext.blocks[0].spans != null)
//       | {(.id): .textLib[0].vartext.blocks[0].spans[0].text}] | add) as $textMap
//   | [.events[]
//       | select(.kind == "onsubmitslide")
//       | .actions[]
//       | select(.kind == "if_action" and .condition.statement != null)
//       | {dropTarget: .condition.statement.valuea,
//          correctItem: (.condition.statement.valueb | split(".")[0])}]
//   | .[] | "DropTarget \(.dropTarget) должен содержать: \($textMap[.correctItem])"
//
// Парсер возвращает только ответы: { answers, dragDrop }.

'use strict';

(function (AA) {
  if (!AA) return;

  /**
   * Собирает карту id объекта → текст первого span первого блока.
   * Источник — объекты kind === "stategroup" из первого слоя слайда.
   *
   * @param {any} slide
   * @returns {Map<any, string|null>}
   */
  function collectDragDropTextMap(slide) {
    const textMap = new Map();

    const layers = slide && Array.isArray(slide.slideLayers) ? slide.slideLayers : [];
    const firstLayer = layers[0];
    const objects = firstLayer && Array.isArray(firstLayer.objects) ? firstLayer.objects : [];

    for (const obj of objects) {
      if (!obj || obj.kind !== 'stategroup') continue;

      const innerObjects = Array.isArray(obj.objects) ? obj.objects : [];
      for (const child of innerObjects) {
        if (!child) continue;

        // Путь .textLib[0].vartext.blocks[0].spans[0].text с проверками,
        // аналогичными select(... != null) в jq-запросе.
        const textLib = Array.isArray(child.textLib) ? child.textLib : null;
        if (!textLib || !textLib[0]) continue;

        const vartext = textLib[0].vartext;
        if (!vartext) continue;

        const blocks = Array.isArray(vartext.blocks) ? vartext.blocks : null;
        if (!blocks || !blocks[0]) continue;

        const spans = Array.isArray(blocks[0].spans) ? blocks[0].spans : null;
        if (!spans) continue;

        const span = spans[0];
        const text = span && typeof span.text === 'string' ? AA.cleanText(span.text) : null;

        if (child.id === undefined || child.id === null) continue;
        textMap.set(child.id, text);
      }
    }

    return textMap;
  }

  /**
   * Возвращает список соответствий "зона перетаскивания → правильный элемент".
   *
   * @param {any} slide
   * @returns {Array<{dropTarget: any, correctItem: string, text: string|null}>}
   */
  function extractDragDropMappings(slide) {
    if (!slide || typeof slide !== 'object') return [];

    const textMap = collectDragDropTextMap(slide);
    const events = Array.isArray(slide.events) ? slide.events : [];
    const result = [];
    const seen = new Set();

    for (const event of events) {
      if (!event || event.kind !== 'onsubmitslide') continue;

      const actions = Array.isArray(event.actions) ? event.actions : [];
      for (const action of actions) {
        if (!action || action.kind !== 'if_action') continue;

        const condition = action.condition;
        const statement = condition && condition.statement;
        if (!statement) continue;

        // Аналог (.condition.statement.valueb | split(".")[0]).
        if (typeof statement.valueb !== 'string') continue;
        const correctItem = statement.valueb.split('.')[0];

        const key = `${statement.valuea}\u0000${correctItem}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const text = textMap.has(correctItem) ? textMap.get(correctItem) : null;
        result.push({ dropTarget: statement.valuea, correctItem, text });
      }
    }

    return result;
  }

  AA.registerParser({
    name: 'drag-drop',
    parse(slide) {
      return {
        answers: [],
        dragDrop: extractDragDropMappings(slide)
      };
    }
  });
})(self.AA);
