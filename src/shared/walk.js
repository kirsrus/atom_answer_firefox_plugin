// src/shared/walk.js
//
// Единственный обходчик дерева JSON для всех парсеров.
// Итеративный (без рекурсии), с защитой от циклических ссылок.
//
// Порядок обхода повторяет jq-оператор `.. | objects`:
//   * массивы обходятся по индексам;
//   * объект посещается до своих значений;
//   * ключи объекта — в порядке Object.keys().

'use strict';

(function (AA) {
  /**
   * Обходит все объекты дерева и вызывает visitor.
   * Если visitor вернёт false, обход прекращается.
   *
   * @param {any} root
   * @param {(obj: object) => (boolean|void)} visitor
   */
  AA.walkObjects = function (root, visitor) {
    if (typeof visitor !== 'function') return;

    const stack = [root];
    const seen = new WeakSet();

    while (stack.length > 0) {
      const value = stack.pop();

      if (value === null || typeof value !== 'object') continue;

      // Защита от циклических ссылок. В JSON их нет, но объект может прийти
      // из тестового окружения.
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
  };
})(self.AA);
