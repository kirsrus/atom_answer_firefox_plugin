// src/shared/namespace.js
//
// Общее пространство имён для фоновых скриптов и контент-скрипта.
// Загружается первым в обоих списках manifest.json.
//
// Классические скрипты MV2 не поддерживают import/export, поэтому модули
// общаются через один объект self.AA. Каждый модуль оформлен как IIFE и
// добавляет в AA только свои функции/данные.

'use strict';

self.AA = self.AA || {};

(function (AA) {
  // Версия контракта между модулями. Меняется при несовместимых правках.
  AA.version = '2.0';

  // Реестр парсеров: { name, parse(slide) }.
  AA.parsers = AA.parsers || [];

  /**
   * Регистрирует парсер. Повторная регистрация с тем же именем игнорируется,
   * чтобы парсер не выполнялся дважды.
   *
   * @param {{name: string, parse: Function}} parser
   */
  AA.registerParser = function (parser) {
    if (!parser || typeof parser.parse !== 'function') return;
    if (typeof parser.name !== 'string' || !parser.name) return;
    if (AA.parsers.some((item) => item.name === parser.name)) return;
    AA.parsers.push(parser);
  };
})(self.AA);
