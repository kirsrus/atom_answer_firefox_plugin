// src/shared/text.js
//
// Работа с текстом и телом ответа: разбор строкового литерала JavaScript,
// декодирование тела, заголовки, имена файлов и форматирование размеров.

'use strict';

(function (AA) {
  /**
   * Схлопывает все пробельные символы и обрезает края.
   * В исходных JSON тексты часто содержат \r, \n и лишние пробелы.
   *
   * @param {any} value
   * @returns {string}
   */
  AA.cleanText = function (value) {
    return String(value).replace(/\s+/g, ' ').trim();
  };

  /**
   * Достаёт altText объекта слайда по пути .data.vectorData.altText.
   *
   * @param {any} obj
   * @returns {string|null}
   */
  AA.getVectorAltText = function (obj) {
    const data = obj && obj.data;
    const vectorData = data && data.vectorData;
    const altText = vectorData && vectorData.altText;
    return typeof altText === 'string' ? altText : null;
  };

  /**
   * Возвращает значение заголовка ответа (без учёта регистра) или null.
   *
   * @param {Array|undefined} headers
   * @param {string} headerName
   * @returns {string|null}
   */
  AA.getHeader = function (headers, headerName) {
    if (!Array.isArray(headers)) return null;
    const name = String(headerName).toLowerCase();
    const header = headers.find(
      (item) => item && typeof item.name === 'string' && item.name.toLowerCase() === name
    );
    return header ? header.value : null;
  };

  /**
   * Извлекает имя файла из URL (последний сегмент пути).
   *
   * @param {string} url
   * @returns {string}
   */
  AA.getFileName = function (url) {
    try {
      const { pathname } = new URL(url);
      const parts = pathname.split('/').filter(Boolean);
      const name = parts.length > 0 ? parts[parts.length - 1] : pathname;
      return decodeURIComponent(name);
    } catch (e) {
      return String(url);
    }
  };

  /**
   * Приводит Content-Length к числу (или null, если заголовка нет/он битый).
   *
   * @param {string|null} value
   * @returns {number|null}
   */
  AA.parseContentLength = function (value) {
    if (value === null || value === undefined || value === '') return null;
    const size = Number(value);
    return Number.isFinite(size) && size >= 0 ? size : null;
  };

  /**
   * Человекочитаемый размер.
   *
   * @param {number|null} bytes
   * @returns {string}
   */
  AA.formatBytes = function (bytes) {
    if (bytes === null || bytes === undefined) return 'не указан';
    if (bytes < 1024) return `${bytes.toLocaleString('ru-RU')} Б`;

    const units = ['КБ', 'МБ', 'ГБ'];
    let value = bytes / 1024;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
      value /= 1024;
      index += 1;
    }
    return `${value.toFixed(2)} ${units[index]} (${bytes.toLocaleString('ru-RU')} Б)`;
  };

  /**
   * Собирает сохранённые куски тела ответа в строку UTF-8.
   *
   * @param {Uint8Array[]} chunks
   * @returns {string}
   */
  AA.decodeBody = function (chunks) {
    if (!Array.isArray(chunks) || chunks.length === 0) return '';
    const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
    if (total === 0) return '';

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder('utf-8').decode(merged);
  };

  /**
   * Снимает экранирование со строкового литерала JavaScript.
   * На вход подаётся содержимое литерала без обрамляющих кавычек.
   *
   * Поддерживаются \n, \r, \t, \b, \f, \v, \0, \xHH, \uHHHH, \u{...},
   * экранированные кавычки/слэши и переносы строки.
   *
   * @param {string} value
   * @returns {string}
   */
  AA.unescapeJsString = function (value) {
    if (typeof value !== 'string') return '';

    let result = '';

    for (let i = 0; i < value.length; i += 1) {
      const ch = value[i];
      if (ch !== '\\') {
        result += ch;
        continue;
      }

      i += 1;
      if (i >= value.length) break;
      const esc = value[i];

      switch (esc) {
        case 'n':
          result += '\n';
          break;
        case 'r':
          result += '\r';
          break;
        case 't':
          result += '\t';
          break;
        case 'b':
          result += '\b';
          break;
        case 'f':
          result += '\f';
          break;
        case 'v':
          result += '\v';
          break;
        case '0':
          result += '\0';
          break;
        case 'x': {
          const hex = value.slice(i + 1, i + 3);
          if (/^[0-9a-fA-F]{2}$/.test(hex)) {
            result += String.fromCharCode(parseInt(hex, 16));
            i += 2;
          } else {
            // Некорректный \x в реальном JS невозможен; не теряем символ.
            result += 'x';
          }
          break;
        }
        case 'u': {
          if (value[i + 1] === '{') {
            const close = value.indexOf('}', i + 2);
            const code = close !== -1 ? value.slice(i + 2, close) : '';
            if (/^[0-9a-fA-F]+$/.test(code)) {
              const point = parseInt(code, 16);
              result += point <= 0x10ffff ? String.fromCodePoint(point) : '\uFFFD';
              i = close;
            } else {
              result += 'u';
            }
          } else {
            const hex = value.slice(i + 1, i + 5);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              result += String.fromCharCode(parseInt(hex, 16));
              i += 4;
            } else {
              result += 'u';
            }
          }
          break;
        }
        case '\r':
          // Экранированный перенос строки: "\<CR><LF>" или "\<CR>".
          if (value[i + 1] === '\n') i += 1;
          break;
        case '\n':
          // Экранированный перенос строки: "\<LF>".
          break;
        default:
          // \' \" \\ \/ и прочие — берём символ как есть.
          result += esc;
      }
    }

    return result;
  };
})(self.AA);
