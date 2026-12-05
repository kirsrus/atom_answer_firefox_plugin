// src/background/extract.js
//
// Поиск в теле .js вызова window.globalProvideData('slide', '<JSON>') и
// разбор JSON. Не зависит от форматирования файла: вызов может стоять в
// любой строке, в обёртке, с завершающим переводом строки или BOM.
//
// Возвращает структурированный результат:
//   { status: 'ok', data }
//   { status: 'empty' | 'not-found' | 'invalid' | 'unsupported', ... }

'use strict';

(function (AA) {
  if (!AA) return;

  const MARKER = AA.config.slideMarker;

  function isWhitespace(ch) {
    return ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\f' || ch === '\v';
  }

  function skipWhitespace(source, index) {
    let i = index;
    while (i < source.length && isWhitespace(source[i])) i += 1;
    return i;
  }

  /**
   * Читает строковый литерал, начиная с кавычки.
   * Возвращает содержимое без кавычек (экранирование сохраняется) и позицию
   * после закрывающей кавычки.
   *
   * @param {string} source
   * @param {number} index
   * @returns {{raw: string, next: number}|null}
   */
  function readString(source, index) {
    const quote = source[index];
    if (quote !== "'" && quote !== '"') return null;

    let raw = '';
    let i = index + 1;

    while (i < source.length) {
      const ch = source[i];

      if (ch === '\\') {
        if (i + 1 >= source.length) return null;
        // Для поиска закрывающей кавычки достаточно пропустить пару целиком;
        // \uXXXX и \u{...} содержат только hex-символы и кавычек не ломают.
        raw += ch + source[i + 1];
        i += 2;
        continue;
      }

      if (ch === quote) return { raw, next: i + 1 };

      raw += ch;
      i += 1;
    }

    return null;
  }

  /**
   * Разбирает аргументы вызова globalProvideData(...), начиная сразу после
   * имени функции.
   *
   * @param {string} source
   * @param {number} start
   * @returns {{name: string, raw: string, end: number}|null}
   */
  function readArguments(source, start) {
    let i = skipWhitespace(source, start);
    if (source[i] !== '(') return null;

    i = skipWhitespace(source, i + 1);
    const first = readString(source, i);
    if (!first) return null;

    const name = AA.unescapeJsString(first.raw);

    i = skipWhitespace(source, first.next);
    if (source[i] !== ',') return null;

    i = skipWhitespace(source, i + 1);
    const second = readString(source, i);
    if (!second) return null;

    i = skipWhitespace(source, second.next);
    if (source[i] !== ')') return null;

    return { name, raw: second.raw, end: i + 1 };
  }

  /**
   * Ищет в теле первый корректный вызов globalProvideData('slide', '<JSON>').
   *
   * @param {string} body
   * @returns {{status: string, data?: any, error?: string, name?: string}}
   */
  AA.extractSlide = function (body) {
    if (typeof body !== 'string' || body.length === 0) {
      return { status: 'empty' };
    }

    // BOM в начале файла не должен мешать поиску.
    const source = body.charCodeAt(0) === 0xfeff ? body.slice(1) : body;

    let from = 0;
    let unsupportedName = null;

    while (from < source.length) {
      const index = source.indexOf(MARKER, from);

      if (index === -1) break;

      const args = readArguments(source, index + MARKER.length);

      if (!args) {
        from = index + MARKER.length;
        continue;
      }

      if (args.name !== 'slide') {
        unsupportedName = args.name;
        from = args.end;
        continue;
      }

      try {
        return { status: 'ok', data: JSON.parse(AA.unescapeJsString(args.raw)) };
      } catch (error) {
        return {
          status: 'invalid',
          error: error && error.message ? error.message : String(error)
        };
      }
    }

    if (unsupportedName !== null) {
      return { status: 'unsupported', name: unsupportedName };
    }

    return { status: 'not-found' };
  };
})(self.AA);
