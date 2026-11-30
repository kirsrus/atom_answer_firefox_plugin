// parsers/checkbox2.js
//
// Парсер для извлечения правильных ответов из вопросов с множественным выбором (checkbox).
// Подключается в manifest.json как фоновый скрипт.
//
// Логика аналогична jq-запросу:
// [.. | objects | select(.accType? == "checkbox") | select(.variables | any(.name == "_review")) | {id, text}]

'use strict';

(function () {
  const AtomAnswer = self.AtomAnswer;
  if (!AtomAnswer) return;

  /**
   * Рекурсивно находит все объекты в JSON-дереве, удовлетворяющие условию.
   * Аналог оператора `.. | objects` в jq.
   * 
   * @param {any} obj - Текущий узел для проверки
   * @param {Function} predicate - Функция-предикат, возвращающая true для целевых объектов
   * @returns {Array} - Массив найденных объектов
   */
  function findObjects(obj, predicate) {
    let results = [];
    if (obj && typeof obj === 'object') {
      if (predicate(obj)) {
        results.push(obj);
      }
      for (const key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
          results = results.concat(findObjects(obj[key], predicate));
        }
      }
    }
    return results;
  }

  AtomAnswer.registerParser({
    name: 'checkbox2',
    parse(slide) {
      // 1. Находим все checkbox-объекты, у которых в variables есть имя "_review"
      // Аналог: select(.accType? == "checkbox") | select(.variables | any(.name == "_review"))
      const correctCheckboxes = findObjects(slide, (obj) => {
        return (
          obj.accType === 'checkbox' &&
          Array.isArray(obj.variables) &&
          obj.variables.some((v) => v && v.name === '_review')
        );
      });

      // 2. Формируем массив ответов, извлекая id и текст
      // Аналог извлечения: {id: .id, text: .textLib[0].vartext.blocks[0].spans[0].text}
      const answers = correctCheckboxes.map((obj) => {
        let text = '';
        
        // Безопасное извлечение текста с проверкой вложенности
        if (
          obj.textLib &&
          obj.textLib[0] &&
          obj.textLib[0].vartext &&
          obj.textLib[0].vartext.blocks &&
          obj.textLib[0].vartext.blocks[0] &&
          obj.textLib[0].vartext.blocks[0].spans &&
          obj.textLib[0].vartext.blocks[0].spans[0]
        ) {
          // Добавляем .trim(), так как в исходном JSON тексты часто содержат замыкающие пробелы
          text = obj.textLib[0].vartext.blocks[0].spans[0].text.trim();
        }

        return {
          id: obj.id,
          text: text,
          isCorrect: true // Явно помечаем как правильный ответ для удобства дальнейшей обработки
        };
      });

      return {
        topic: null, // Название темы можно не извлекать здесь, если за это отвечает parser 'topic'
        answers: answers,
        dragDrop: []
      };
    }
  });
})();