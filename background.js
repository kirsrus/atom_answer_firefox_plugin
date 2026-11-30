// background.js
//
// Текущий этап: доступ ко всем скачиваемым файлам, фильтрация по расширению .js
// и поиск в содержимом вызова window.globalProvideData('slide', '<JSON>').
// Если JSON из такого вызова удаётся разобрать и его корневой параметр title
// входит в ALLOWED_TITLES ("Pick Many", "Pick One", "Drag and Drop", а также
// пустое значение — сравнение без учёта регистра), запускается конкурс парсеров.
// Отсутствующий в JSON title трактуется как пустая строка.
//
// В этом файле остаётся только инфраструктура:
//   - фильтрация запросов (целевой сайт, расширение .js);
//   - извлечение JSON из вызова window.globalProvideData('slide', '<JSON>');
//   - проверка корневого title;
//   - запуск парсеров и выбор самого ёмкого результата;
//   - вывод информации в консоль дополнения и отправка результата
//     в контент-скрипт (консоль на странице).
//
// Логика извлечения данных из JSON разнесена по подключаемым файлам:
//   - parsers/common.js           — общее извлечение названия темы теста;
//   - parsers/slide.js            — правильные ответы по состоянию "Cor";
//   - parsers/pick-answers.js     — правильные ответы Pick One / Pick Many;
//   - parsers/drag-drop.js        — соответствия для Drag and Drop;
//   - parsers/recursive-answers.js — ответы рекурсивным обходом всего JSON;
//   - parsers/topic.js            — резервный парсер только названия темы.
//
// Каждый парсер регистрируется в AtomAnswer и возвращает JSON вида
// { topic, answers, dragDrop }. JSON отправляется во все парсеры, после чего
// выбирается самый ёмкий результат (больше всего ответов, затем более
// содержательная тема). Он выводится в консоль на странице. Остальные
// непустые результаты отбрасываются, но попадают в лог дополнения с пометкой
// о том, что не все парсеры вернули пустой ответ.
//
// Для получения тела ответа и признака "из кэша" используется
// webRequest.onHeadersReceived (там доступны fromCache и заголовки ответа)
// + webRequest.filterResponseData (тело ответа, при этом трафик не рвётся:
// данные прозрачно передаются странице через filter.write).

'use strict';

// --- Реестр парсеров --------------------------------------------------------

/**
 * Общий реестр парсеров JSON. Заполняется подключаемыми файлами из parsers/.
 * Каждый парсер — объект { name: string, parse(slide): {topic, answers, dragDrop} }.
 */
const AtomAnswer = {
  parsers: []
};

/**
 * Регистрирует парсер в общем реестре. Повторная регистрация с тем же именем
 * игнорируется, чтобы парсер не выполнялся дважды.
 * @param {{name: string, parse: Function}} parser
 */
AtomAnswer.registerParser = function (parser) {
  if (!parser || typeof parser.parse !== 'function') return;
  if (typeof parser.name !== 'string' || !parser.name) return;
  if (AtomAnswer.parsers.some((item) => item.name === parser.name)) return;
  AtomAnswer.parsers.push(parser);
};

// Делаем реестр доступным подключаемым фоновым скриптам.
self.AtomAnswer = AtomAnswer;

// --- Вспомогательные функции ------------------------------------------------

/**
 * Возвращает значение заголовка ответа (без учёта регистра) или null.
 * @param {Array|undefined} headers
 * @param {string} headerName
 * @returns {string|null}
 */
function getHeader(headers, headerName) {
  if (!Array.isArray(headers)) return null;
  const name = headerName.toLowerCase();
  const header = headers.find((h) => h.name.toLowerCase() === name);
  return header ? header.value : null;
}

/**
 * Извлекает имя файла из URL (последний сегмент пути).
 * @param {string} url
 * @returns {string}
 */
function getFileName(url) {
  try {
    const { pathname } = new URL(url);
    const parts = pathname.split('/').filter(Boolean);
    const name = parts.length > 0 ? parts[parts.length - 1] : pathname;
    return decodeURIComponent(name);
  } catch (e) {
    return url;
  }
}

/**
 * Проверяет, что URL указывает на файл с расширением .js.
 * @param {string} url
 * @returns {boolean}
 */
function isJavaScriptFile(url) {
  return JS_FILE_RE.test(url);
}

/**
 * Приводит Content-Length к числу (или null, если заголовка нет/он битый).
 * @param {string|null} value
 * @returns {number|null}
 */
function parseContentLength(value) {
  if (value === null || value === undefined) return null;
  const size = Number(value);
  return Number.isFinite(size) && size >= 0 ? size : null;
}

/**
 * Человекочитаемый размер.
 * @param {number|null} bytes
 * @returns {string}
 */
function formatBytes(bytes) {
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
}

/**
 * Собирает сохранённые куски тела ответа в строку UTF-8.
 * @param {Uint8Array[]} chunks
 * @returns {string}
 */
function decodeBody(chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

/**
 * Снимает экранирование со строкового литерала JavaScript.
 * @param {string} value — содержимое литерала без обрамляющих кавычек
 * @returns {string}
 */
function unescapeJsString(value) {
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
        }
        break;
      }
      case 'u': {
        if (value[i + 1] === '{') {
          const close = value.indexOf('}', i + 2);
          if (close !== -1) {
            const code = value.slice(i + 2, close);
            if (/^[0-9a-fA-F]+$/.test(code)) {
              result += String.fromCodePoint(parseInt(code, 16));
              i = close;
            }
          }
        } else {
          const hex = value.slice(i + 1, i + 5);
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            result += String.fromCharCode(parseInt(hex, 16));
            i += 4;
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
}

/**
 * Ищет в тексте .js файла вызов window.globalProvideData('slide', '<JSON>')
 * и разбирает JSON из него.
 * @param {string} body
 * @returns {{found: boolean, parsed: boolean, data?: any}}
 */
function extractSlideData(body) {
  const match = SLIDE_CALL_RE.exec(body);
  if (!match) return { found: false, parsed: false };

  const raw = match[2] !== undefined ? match[2] : match[3];

  try {
    return { found: true, parsed: true, data: JSON.parse(unescapeJsString(raw)) };
  } catch (error) {
    return { found: true, parsed: false };
  }
}

/**
 * Возвращает корневой параметр title из разобранного JSON, если его значение
 * входит в ALLOWED_TITLES (сравнение без учёта регистра).
 * Поле title может отсутствовать или быть не строкой — в этом случае оно
 * трактуется как пустая строка (ALLOWED_TITLES обычно содержит '').
 * Если title не входит в ALLOWED_TITLES, возвращает null — такой JSON не нужен.
 * @param {any} data
 * @returns {string|null}
 */
function getSlideTitle(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

  const { title } = data;

  // Переносы строк и повторные пробелы схлопываем, чтобы лог оставался читаемым.
  // Отсутствующее или нестроковое значение считаем пустой строкой.
  const normalized = typeof title === 'string'
    ? title.replace(/\s+/g, ' ').trim()
    : '';

  // Проверка без учёта регистра.
  return ALLOWED_TITLES.includes(normalized.toLowerCase()) ? normalized : null;
}

// --- Конкурс парсеров -------------------------------------------------------

/**
 * Приводит результат парсера к единому виду.
 * @param {string} parserName
 * @param {any} raw
 * @returns {{parser: string, topic: string|null, answers: Array, dragDrop: Array, error: null}}
 */
function normalizeParserResult(parserName, raw) {
  const result = raw && typeof raw === 'object' ? raw : {};

  return {
    parser: parserName,
    topic: typeof result.topic === 'string' && result.topic.trim()
      ? result.topic.trim()
      : null,
    answers: Array.isArray(result.answers) ? result.answers : [],
    dragDrop: Array.isArray(result.dragDrop) ? result.dragDrop : [],
    error: null
  };
}

/**
 * Проверяет, что парсер вернул хоть какие-то данные (тема или ответы).
 * @param {object} result
 * @returns {boolean}
 */
function isNonEmptyResult(result) {
  if (!result) return false;

  const answers = Array.isArray(result.answers) ? result.answers.length : 0;
  const dragDrop = Array.isArray(result.dragDrop) ? result.dragDrop.length : 0;
  return Boolean(result.topic) || answers > 0 || dragDrop > 0;
}

/**
 * Считает суммарную длину текстов ответов — дополнительный критерий ёмкости.
 * @param {object} result
 * @returns {number}
 */
function getAnswersTextLength(result) {
  let length = 0;

  for (const answer of result.answers) {
    if (answer && typeof answer.text === 'string') length += answer.text.length;
  }
  for (const item of result.dragDrop) {
    if (item && typeof item.text === 'string') length += item.text.length;
  }

  return length;
}

/**
 * Ёмкость результата: количество ответов, длина темы и суммарный текст.
 * @param {object} result
 * @returns {{items: number, topicLength: number, textLength: number}}
 */
function getResultCapacity(result) {
  const answers = Array.isArray(result.answers) ? result.answers.length : 0;
  const dragDrop = Array.isArray(result.dragDrop) ? result.dragDrop.length : 0;

  return {
    items: answers + dragDrop,
    topicLength: result.topic ? result.topic.length : 0,
    textLength: getAnswersTextLength(result)
  };
}

/**
 * Сравнивает ёмкость двух результатов.
 * @returns {number} больше нуля, если a ёмче b
 */
function compareCapacity(a, b) {
  if (a.items !== b.items) return a.items - b.items;
  if (a.topicLength !== b.topicLength) return a.topicLength - b.topicLength;
  return a.textLength - b.textLength;
}

/**
 * Отправляет JSON во все зарегистрированные парсеры и выбирает самый ёмкий
 * непустой результат.
 * @param {any} slide
 * @returns {{
 *   results: Array,
 *   winner: object|null,
 *   filtered: Array,
 *   failed: Array
 * }}
 */
function runParsers(slide) {
  const results = [];

  for (const parser of AtomAnswer.parsers) {
    try {
      results.push(normalizeParserResult(parser.name, parser.parse(slide)));
    } catch (error) {
      results.push({
        parser: parser.name,
        topic: null,
        answers: [],
        dragDrop: [],
        error: error && error.message ? error.message : String(error)
      });
    }
  }

  const nonEmpty = results.filter(isNonEmptyResult);
  let winner = null;

  for (const result of nonEmpty) {
    if (!winner) {
      winner = result;
      continue;
    }

    if (compareCapacity(getResultCapacity(result), getResultCapacity(winner)) > 0) {
      winner = result;
    }
  }

  return {
    results,
    winner,
    filtered: winner ? nonEmpty.filter((result) => result !== winner) : [],
    failed: results.filter((result) => Boolean(result.error))
  };
}

// --- Вывод информации в консоль --------------------------------------------

/**
 * Формирует для лога строку с названием темы теста.
 * @param {object} info
 * @returns {string}
 */
function formatTopic(info) {
  if (info.topicError) {
    return `не удалось получить (${info.topicError})`;
  }
  if (typeof info.topic === 'string' && info.topic) {
    return info.topic;
  }
  return `не найдена (в JSON нет объекта с цветом ${TOPIC_TEXT_COLOR})`;
}

/**
 * Проверяет, что title соответствует тесту "Drag and Drop".
 * @param {any} title
 * @returns {boolean}
 */
function isDragDropTitle(title) {
  return typeof title === 'string' && title.replace(/\s+/g, ' ').trim().toLowerCase() === 'drag and drop';
}

/**
 * Формирует строку вида "DropTarget <id> должен содержать: <текст>".
 * Отсутствующий текст выводится как "null" — так же, как в jq-запросе.
 * @param {{dropTarget: any, text: string|null}} item
 * @returns {string}
 */
function formatDragDropLine(item) {
  const dropTarget = item && item.dropTarget !== null && item.dropTarget !== undefined
    ? item.dropTarget
    : 'null';
  const text = item && typeof item.text === 'string' ? item.text : 'null';
  return `DropTarget ${dropTarget} должен содержать: ${text}`;
}

/**
 * Формирует строку лога для отфильтрованного результата парсера.
 * @param {object} result
 * @returns {string}
 */
function formatFilteredResult(result) {
  const parts = [`[${result.parser}]`];

  parts.push(result.topic ? `тема: ${result.topic}` : 'тема: не найдена');

  if (result.answers.length > 0) {
    const answers = result.answers.map((answer) => {
      const text = answer && answer.text !== null && answer.text !== undefined
        ? answer.text
        : '(текст отсутствует)';
      return text;
    });
    parts.push(`ответы: ${answers.join('; ')}`);
  } else if (result.dragDrop.length > 0) {
    parts.push(`drag and drop: ${result.dragDrop.map(formatDragDropLine).join('; ')}`);
  } else {
    parts.push('ответов нет');
  }

  return `    ${parts.join(', ')}`;
}

/**
 * Печатает в консоль дополнения информацию о перехваченном .js файле,
 * выбранном парсере и отфильтрованных результатах остальных парсеров.
 * @param {object} info
 * @param {object} competition
 */
function logCapturedFile(info, competition) {
  const source = info.fromCache ? 'кэш' : 'сеть (онлайн)';
  const isDragDrop = isDragDropTitle(info.title);

  const lines = [
    `[Atom Answer] Перехвачен .js файл: ${info.name}`,
    `  Title:          ${info.title ? info.title : '(отсутствует)'}`,
    `  Тема теста:     ${formatTopic(info)}`,
    `  Источник:       ${source}`,
    `  URL:            ${info.url}`,
    `  Размер:         ${info.receivedSize === null ? 'не определён' : formatBytes(info.receivedSize)}`,
    `  Content-Length: ${formatBytes(info.declaredSize)}`,
    `  Content-Type:   ${info.contentType || 'не указан'}`,
    `  Запрос:         тип "${info.requestType}", вкладка ${info.tabId}, фрейм ${info.frameId}, HTTP ${info.statusCode}`
  ];

  // Результат конкурса парсеров.
  if (competition) {
    if (competition.winner) {
      lines.push(`  Парсер:         ${competition.winner.parser} (выбран как самый ёмкий)`);
    } else {
      lines.push('  Парсер:         ни один парсер не вернул данных');
    }

    if (competition.filtered.length > 0) {
      lines.push(
        `  Фильтрация:     не все парсеры вернули пустой ответ — отфильтровано ${competition.filtered.length}:`
      );
      for (const result of competition.filtered) {
        lines.push(formatFilteredResult(result));
      }
    }

    if (competition.failed.length > 0) {
      lines.push('  Ошибки парсеров:');
      for (const result of competition.failed) {
        lines.push(`    [${result.parser}] ${result.error}`);
      }
    }
  }

  // Результат поиска правильных ответов в перехваченном JSON.
  // Для Drag and Drop этот блок не выводим: там ответы задаются иначе.
  if (info.answersError) {
    lines.push(`  Правильные ответы: не удалось получить (${info.answersError})`);
  } else if (!Array.isArray(info.answers) || info.answers.length === 0) {
    if (!isDragDrop) {
      lines.push('  Правильные ответы: не удалось получить (в JSON не найдено подходящих объектов)');
    }
  } else {
    lines.push(`  Правильные ответы (${info.answers.length}):`);
    for (const answer of info.answers) {
      const text = answer.text === null || answer.text === undefined
        ? '(текст отсутствует)'
        : answer.text;
      lines.push(`    ✓ ${text} [id: ${answer.id}]`);
    }
  }

  // Результат поиска соответствий "зона → правильный элемент" для Drag and Drop.
  if (info.dragDropError) {
    lines.push(`  Drag and Drop: не удалось получить (${info.dragDropError})`);
  } else if (Array.isArray(info.dragDrop) && info.dragDrop.length > 0) {
    lines.push(`  Drag and Drop (${info.dragDrop.length}):`);
    for (const item of info.dragDrop) {
      lines.push(`    ${formatDragDropLine(item)}`);
    }
  } else if (isDragDrop) {
    lines.push('  Drag and Drop: не удалось получить (в JSON не найдено подходящих действий)');
  }

  if (info.receivedSize === 0 && info.declaredSize > 0) {
    lines.push('  Примечание:     тело не передано фильтру (возможно, ответ целиком отдан из кэша)');
  }
  if (info.truncated) {
    lines.push(`  Примечание:     тело усечено в памяти до ${formatBytes(MAX_BODY_BYTES)}`);
  }
  if (info.bodyError) {
    lines.push(`  Примечание:     ${info.bodyError}`);
  }

  console.log(lines.join('\n'));
}

/**
 * Отправляет название темы и правильные ответы в контент-скрипт вкладки,
 * чтобы они отобразились в консоли на странице.
 * @param {object} info
 */
function notifyContentScript(info) {
  // Для запросов вне вкладок (например, служебных) tabId отрицательный.
  if (typeof info.tabId !== 'number' || info.tabId < 0) return;

  const message = {
    type: 'answers',
    data: {
      title: info.title,
      name: info.name,
      url: info.url,
      parser: info.parserName,
      topic: info.topic,
      topicError: info.topicError,
      answers: Array.isArray(info.answers) ? info.answers : [],
      answersError: info.answersError,
      dragDrop: Array.isArray(info.dragDrop) ? info.dragDrop : [],
      dragDropError: info.dragDropError
    }
  };

  try {
    // Консоль находится в основном фрейме страницы.
    const result = browser.tabs.sendMessage(info.tabId, message, { frameId: 0 });
    // Сообщение может не дойти (страница закрывается, скрипт не загружен) —
    // это не ошибка для плагина, поэтому глушим отклонённый промис.
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (error) {
    // Игнорируем: отсутствие контент-скрипта не должно ломать перехват.
  }
}

// --- Перехват ответов -------------------------------------------------------

/**
 * Перехватывает тело ответа .js файла, пропуская данные странице без изменений.
 * @param {object} details — объект из onHeadersReceived
 */
function interceptResponse(details) {
  const meta = {
    name: getFileName(details.url),
    url: details.url,
    requestType: details.type,
    tabId: details.tabId,
    frameId: details.frameId,
    statusCode: details.statusCode,
    fromCache: details.fromCache === true,
    contentType: getHeader(details.responseHeaders, 'content-type'),
    declaredSize: parseContentLength(getHeader(details.responseHeaders, 'content-length')),
    receivedSize: null,
    truncated: false,
    bodyError: null,
    parserName: null,
    answers: [],
    answersError: null,
    dragDrop: [],
    dragDropError: null,
    topic: null,
    topicError: null
  };

  // У ответов без тела (204/205/304 и не-2xx) перехватывать нечего.
  const canHaveBody =
    meta.statusCode >= 200 &&
    meta.statusCode < 300 &&
    meta.statusCode !== 204 &&
    meta.statusCode !== 205;

  if (!canHaveBody) {
    meta.bodyError = `тело ответа отсутствует (HTTP ${meta.statusCode})`;
    return;
  }

  let filter;
  try {
    filter = browser.webRequest.filterResponseData(details.requestId);
  } catch (error) {
    meta.bodyError = `не удалось перехватить тело ответа: ${error && error.message ? error.message : error}`;
    return;
  }

  const bodyChunks = [];
  let receivedBytes = 0;
  let storedBytes = 0;

  filter.ondata = (event) => {
    receivedBytes += event.data.byteLength;

    // Прозрачно отдаём данные странице.
    try {
      filter.write(event.data);
    } catch (error) {
      meta.bodyError = `ошибка передачи данных странице: ${error && error.message ? error.message : error}`;
    }

    // Часть тела сохраняем для последующей обработки (с ограничением объёма).
    if (storedBytes < MAX_BODY_BYTES) {
      const size = Math.min(event.data.byteLength, MAX_BODY_BYTES - storedBytes);
      bodyChunks.push(new Uint8Array(event.data.slice(0, size)));
      storedBytes += size;
      if (size < event.data.byteLength) {
        meta.truncated = true;
      }
    }
  };

  filter.onstop = () => {
    try {
      filter.close();
    } catch (error) {
      // фильтр уже закрыт — игнорируем
    }

    meta.receivedSize = receivedBytes;

    // Тело пригодно к разбору только если оно получено полностью и без ошибок.
    if (meta.truncated || meta.bodyError) return;

    // Ищем в содержимом window.globalProvideData('slide', '<JSON>') и парсим JSON.
    const slide = extractSlideData(decodeBody(bodyChunks));

    // Сообщаем в лог о каждом файле, в котором шаблон SLIDE_CALL_RE нашёл
    // вызов window.globalProvideData('slide', ...).
    if (slide.found) {
      console.log(
        `[Atom Answer] По шаблону SLIDE_CALL_RE найдена страница: ${meta.name} (${meta.url})`
      );
    }

    if (!slide.parsed) return;

    // Нам интересны только JSON с допустимым корневым title
    // (ALLOWED_TITLES, без учёта регистра). Всё остальное пропускаем.
    // title может быть пустой строкой — это тоже допустимый вариант.
    const title = getSlideTitle(slide.data);
    if (title === null) return;

    // Файл содержит разобранный JSON с интересующим title — отправляем его
    // во все парсеры и выбираем самый ёмкий результат.
    meta.title = title;

    const competition = runParsers(slide.data);
    const winner = competition.winner;

    if (winner) {
      meta.parserName = winner.parser;
      meta.topic = winner.topic;
      meta.answers = winner.answers;
      meta.dragDrop = winner.dragDrop;
    }

    logCapturedFile(meta, competition);
    notifyContentScript(meta);
  };

  filter.onerror = () => {
    meta.bodyError = 'ошибка перехвата тела ответа';
    try {
      filter.disconnect();
    } catch (error) {
      // уже отключён
    }
  };
}

// Регистрируем слушатель один раз.
// Перехватываем запросы только к целевому сайту (см. config.js).
browser.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (!isTargetUrl(details.url)) return;
    if (!isJavaScriptFile(details.url)) return;
    interceptResponse(details);
  },
  { urls: ['<all_urls>'] },
  ['blocking', 'responseHeaders']
);
