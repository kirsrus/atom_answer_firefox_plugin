// parsers/slide.js
//
// Парсер правильных ответов по состоянию "Cor".
//
// Аналог jq:
//   [..|objects|select(.stateRef.value?=="Cor")|.objRef.value|split(".")|last] as $cor
//   | ..|objects|select(.accType=="radio")|.objects[0]
//   | select(.id as $i|$cor|index($i))|{id, text: .data.vectorData.altText}
//
// Парсер возвращает только ответы: { answers, dragDrop }.

'use strict';

(function (AA) {
  if (!AA) return;

  AA.registerParser({
    name: 'slide',
    parse(slide) {
      const nodes = [];
      AA.walkObjects(slide, (node) => {
        nodes.push(node);
      });

      // 1. Id вариантов, которым слой фидбэка присваивает состояние "Cor".
      const cor = new Set();
      for (const node of nodes) {
        if (node.kind !== 'setobjstate') continue;
        if (!node.stateRef || node.stateRef.value !== 'Cor') continue;
        if (!node.objRef || typeof node.objRef.value !== 'string') continue;
        const parts = node.objRef.value.split('.');
        cor.add(parts[parts.length - 1]);
      }

      // 2. Текст варианта лежит в objects[0] radio/checkbox-группы.
      const answers = [];
      const seen = new Set();

      for (const node of nodes) {
        if (node.accType !== 'radio' && node.accType !== 'checkbox') continue;

        const shape = Array.isArray(node.objects) ? node.objects[0] : null;
        if (!shape || !cor.has(shape.id) || seen.has(shape.id)) continue;

        const text = AA.getVectorAltText(shape);
        if (typeof text !== 'string') continue;

        seen.add(shape.id);
        answers.push({ id: shape.id, text: AA.cleanText(text) });
      }

      return { answers, dragDrop: [] };
    }
  });
})(self.AA);
