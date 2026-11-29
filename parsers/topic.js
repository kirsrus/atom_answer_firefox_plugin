// parsers/topic.js
//
// Резервный парсер названия темы теста. Подключается в manifest.json как
// фоновый скрипт после background.js и parsers/common.js.
//
// Возвращает JSON вида { topic, answers, dragDrop } без ответов. Нужен для
// того, чтобы тема выводилась даже тогда, когда ни один парсер ответов не
// нашёл в JSON подходящих объектов.

'use strict';

(function () {
  const AtomAnswer = self.AtomAnswer;
  if (!AtomAnswer) return;

  AtomAnswer.registerParser({
    name: 'topic',
    parse(slide) {
      const topic = typeof AtomAnswer.extractTopicName === 'function'
        ? AtomAnswer.extractTopicName(slide)
        : null;

      return {
        topic,
        answers: [],
        dragDrop: []
      };
    }
  });
})();
