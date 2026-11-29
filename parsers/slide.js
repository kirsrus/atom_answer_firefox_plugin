// parsers/slide.js
//
// Парсер правильных ответов по состоянию "Cor". Подключается в manifest.json
// после background.js и parsers/common.js.
//
// Аналог jq:
//   [..|objects|select(.stateRef.value?=="Cor")|.objRef.value|split(".")|last] as $cor
//   | ..|objects|select(.accType=="radio")|.objects[0]
//   | select(.id as $i|$cor|index($i))|{id, text: .data.vectorData.altText}

'use strict';

(function () {
  const AtomAnswer = self.AtomAnswer;
  if (!AtomAnswer) return;

  // Обход всего дерева слайда (аналог `.. | objects`).
  function* walk(node) {
    if (Array.isArray(node)) {
      for (const item of node) yield* walk(item);
    } else if (node && typeof node === 'object') {
      yield node;
      for (const key of Object.keys(node)) yield* walk(node[key]);
    }
  }

  // В текстах встречается \r — схлопываем все пробельные символы.
  const clean = (s) => String(s).replace(/\s+/g, ' ').trim();

  AtomAnswer.registerParser({
    name: 'slide',
    parse(slide) {
      const topic = typeof AtomAnswer.extractTopicName === 'function'
        ? AtomAnswer.extractTopicName(slide)
        : null;

      const nodes = Array.from(walk(slide));

      // 1. Id вариантов, которым слой фидбэка присваивает состояние "Cor".
      const cor = new Set();
      for (const n of nodes) {
        if (n.kind !== 'setobjstate') continue;
        if (!n.stateRef || n.stateRef.value !== 'Cor') continue;
        if (!n.objRef || typeof n.objRef.value !== 'string') continue;
        const parts = n.objRef.value.split('.');
        cor.add(parts[parts.length - 1]);
      }

      // 2. Текст варианта лежит в objects[0] radio-группы (checkbox — на всякий случай).
      const answers = [];
      const seen = new Set();
      for (const n of nodes) {
        if (n.accType !== 'radio' && n.accType !== 'checkbox') continue;
        const shape = Array.isArray(n.objects) ? n.objects[0] : null;
        if (!shape || !cor.has(shape.id) || seen.has(shape.id)) continue;
        const text = shape.data && shape.data.vectorData && shape.data.vectorData.altText;
        if (typeof text !== 'string') continue;
        seen.add(shape.id);
        answers.push({ id: shape.id, text: clean(text), correct: true });
      }

      return { topic, answers, dragDrop: [] };
    }
  });
})();
