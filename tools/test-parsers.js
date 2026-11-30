#!/usr/bin/env node
// tools/test-parsers.js
//
// Тестовый запуск парсеров Atom Answer вне браузера.
//
// Скрипт загружает config.js, background.js и парсеры, перечисленные в
// manifest.json (background.scripts), в изолированный контекст Node.js и
// прогоняет через них уже извлечённый JSON слайда — по той же логике, что и
// background.js при перехвате .js файла:
//   - проверяется корневой title по ALLOWED_TITLES (без учёта регистра);
//   - JSON отправляется во все зарегистрированные парсеры;
//   - среди непустых результатов выбирается самый ёмкий.
//
// Назначение: проверка новых видов поступаемых файлов и отладка новых
// парсеров без перезагрузки дополнения в браузере.
//
// Использование:
//   node tools/test-parsers.js .test/test_01.json
//   node tools/test-parsers.js .test                  # все .json/.js из папки
//   node tools/test-parsers.js .test/test_01.json --json
//   node tools/test-parsers.js .test/test_01.json --all
//   node tools/test-parsers.js .test/test_01.json --strict
//
// Параметры:
//   --json    вывести результат в машиночитаемом виде (JSON в stdout);
//   --all     дополнительно загрузить парсеры из parsers/, которых нет в
//             manifest.json (полезно при разработке нового парсера);
//   --strict  не запускать парсеры, если title не входит в ALLOWED_TITLES
//             (полное поведение background.js);
//   --help    показать справку.
//
// Входной файл может быть:
//   - готовым JSON слайда (как его отдаёт window.globalProvideData('slide', ...));
//   - .js файлом с вызовом window.globalProvideData('slide', '<JSON>') —
//     тогда JSON извлекается тем же кодом, что и в background.js.

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Корень проекта — каталог уровнем выше tools/.
const ROOT = path.resolve(__dirname, '..');

const USAGE = [
  'Проверка парсеров Atom Answer на готовом JSON.',
  '',
  'Использование:',
  '  node tools/test-parsers.js <файл|папка> [ещё файлы...] [параметры]',
  '',
  'Параметры:',
  '  --json    вывести результат в виде JSON (удобно для сравнения);',
  '  --all     загрузить также парсеры из parsers/, отсутствующие в manifest.json;',
  '  --strict  не запускать парсеры, если title не входит в ALLOWED_TITLES;',
  '  --help    показать эту справку.',
  '',
  'Примеры:',
  '  node tools/test-parsers.js .test/test_01.json',
  '  node tools/test-parsers.js .test',
  '  node tools/test-parsers.js .test/test_01.json --json'
].join('\n');

// --- Разбор аргументов ------------------------------------------------------

/**
 * Разбирает аргументы командной строки.
 * @param {string[]} argv
 * @returns {{files: string[], json: boolean, all: boolean, strict: boolean, help: boolean}}
 */
function parseArgs(argv) {
  const options = {
    files: [],
    json: false,
    all: false,
    strict: false,
    help: false
  };

  for (const arg of argv) {
    if (arg === '--json') {
      options.json = true;
    } else if (arg === '--all') {
      options.all = true;
    } else if (arg === '--strict') {
      options.strict = true;
    } else if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Неизвестный параметр: ${arg}`);
    } else {
      options.files.push(arg);
    }
  }

  return options;
}

/**
 * Разворачивает список файлов и папок в список конкретных файлов.
 * Для папок берутся все .json и .js файлы (по алфавиту).
 * @param {string[]} entries
 * @returns {string[]}
 */
function resolveInputs(entries) {
  const files = [];

  for (const entry of entries) {
    const full = path.resolve(process.cwd(), entry);

    let stat;
    try {
      stat = fs.statSync(full);
    } catch (error) {
      throw new Error(`Не найден путь: ${entry}`);
    }

    if (!stat.isDirectory()) {
      files.push(full);
      continue;
    }

    const names = fs.readdirSync(full)
      .filter((name) => /\.(json|js)$/i.test(name))
      .sort((a, b) => a.localeCompare(b, 'ru'));

    if (names.length === 0) {
      throw new Error(`В папке нет .json/.js файлов: ${entry}`);
    }

    for (const name of names) files.push(path.join(full, name));
  }

  return files;
}

/**
 * Путь для вывода в консоль: относительный от текущего каталога, если возможно.
 * @param {string} fullPath
 * @returns {string}
 */
function displayPath(fullPath) {
  const relative = path.relative(process.cwd(), fullPath);
  return relative && !relative.startsWith('..') ? relative : fullPath;
}

// --- Загрузка кода дополнения ----------------------------------------------

/**
 * Список файлов парсеров из папки parsers/ (пути с прямыми слэшами).
 * @returns {string[]}
 */
function listParserFiles() {
  const dir = path.join(ROOT, 'parsers');

  try {
    return fs.readdirSync(dir)
      .filter((name) => /\.js$/i.test(name))
      .map((name) => `parsers/${name}`);
  } catch (error) {
    return [];
  }
}

/**
 * Формирует список фоновых скриптов для загрузки: порядок и состав берутся из
 * manifest.json (background.scripts) — так тест повторяет поведение дополнения.
 * @param {{all: boolean}} options
 * @returns {{scripts: string[], unlisted: string[]}}
 */
function buildScriptList(options) {
  const manifestPath = path.join(ROOT, 'manifest.json');
  let scripts = [];

  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const background = manifest && manifest.background;
      if (background && Array.isArray(background.scripts)) {
        scripts = background.scripts.slice();
      }
    } catch (error) {
      throw new Error(`Не удалось прочитать manifest.json: ${error.message}`);
    }
  }

  const parserFiles = listParserFiles();

  if (scripts.length === 0) {
    // manifest.json отсутствует или пуст — загружаем всё, что есть.
    scripts = ['config.js', 'background.js'].concat(
      parserFiles.slice().sort((a, b) => {
        const aCommon = /common\.js$/i.test(a) ? 0 : 1;
        const bCommon = /common\.js$/i.test(b) ? 0 : 1;
        return aCommon - bCommon || a.localeCompare(b);
      })
    );
  }

  const unlisted = parserFiles.filter((file) => !scripts.includes(file));

  if (options.all && unlisted.length > 0) {
    // common.js должен загрузиться раньше остальных парсеров.
    const extra = unlisted.slice().sort((a, b) => {
      const aCommon = /common\.js$/i.test(a) ? 0 : 1;
      const bCommon = /common\.js$/i.test(b) ? 0 : 1;
      return aCommon - bCommon || a.localeCompare(b);
    });
    scripts = scripts.concat(extra);
  }

  return { scripts, unlisted };
}

/**
 * Создаёт изолированный контекст, имитирующий окружение фоновой страницы
 * дополнения: self === globalThis, заглушки browser.*, доступ к console и URL.
 * @returns {vm.Context}
 */
function createContext() {
  const sandbox = {
    console,
    URL,
    URLSearchParams,
    TextDecoder,
    TextEncoder,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    browser: {
      webRequest: {
        // background.js регистрирует слушатель при загрузке — заглушка.
        onHeadersReceived: { addListener() {} },
        filterResponseData() {
          throw new Error('filterResponseData недоступен вне браузера');
        }
      },
      tabs: {
        // Уведомление контент-скрипта в тестовом режиме не требуется.
        sendMessage() {}
      }
    }
  };

  const context = vm.createContext(sandbox, { name: 'atom-answer-test' });
  vm.runInContext('globalThis.self = globalThis;', context);
  return context;
}

/**
 * Загружает скрипты в контекст по одному (как это делает браузер).
 * Ошибки загрузки не прерывают остальные скрипты — они собираются в список.
 * @param {vm.Context} context
 * @param {string[]} scripts
 * @returns {{loaded: string[], errors: Array<{script: string, error: string}>}}
 */
function loadScripts(context, scripts) {
  const loaded = [];
  const errors = [];

  for (const scriptPath of scripts) {
    const full = path.join(ROOT, scriptPath);

    try {
      if (!fs.existsSync(full)) throw new Error('файл не найден');
      const code = fs.readFileSync(full, 'utf8');
      new vm.Script(code, { filename: scriptPath }).runInContext(context);
      loaded.push(scriptPath);
    } catch (error) {
      errors.push({
        script: scriptPath,
        error: error && error.message ? error.message : String(error)
      });
    }
  }

  return { loaded, errors };
}

/**
 * Читает ALLOWED_TITLES из загруженного config.js (константа живёт в
 * лексической области контекста, поэтому читаем её через vm).
 * @param {vm.Context} context
 * @returns {string[]}
 */
function getAllowedTitles(context) {
  try {
    return vm.runInContext(
      'Array.isArray(ALLOWED_TITLES) ? ALLOWED_TITLES.slice() : []',
      context
    );
  } catch (error) {
    return [];
  }
}

// --- Загрузка и разбор входного файла ---------------------------------------

/**
 * Читает входной файл и получает из него JSON слайда.
 * Поддерживаются готовый JSON и .js файл с window.globalProvideData('slide', ...).
 * @param {vm.Context} context
 * @param {string} filePath
 * @returns {{data: any, size: number, source: 'json'|'js'}}
 */
function loadSlide(context, filePath) {
  const buffer = fs.readFileSync(filePath);
  // Убираем BOM, чтобы JSON.parse не спотыкался.
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const trimmed = text.trim();

  if (!trimmed) throw new Error('файл пуст');

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return { data: JSON.parse(trimmed), size: buffer.length, source: 'json' };
    } catch (error) {
      throw new Error(`некорректный JSON: ${error.message}`);
    }
  }

  if (typeof context.extractSlideData === 'function') {
    const extracted = context.extractSlideData(text);
    if (extracted && extracted.parsed) {
      return { data: extracted.data, size: buffer.length, source: 'js' };
    }
  }

  throw new Error(
    "не удалось получить JSON: файл не является JSON и не содержит window.globalProvideData('slide', ...)"
  );
}

// --- Вывод результатов ------------------------------------------------------

/**
 * Текст ответа для консоли.
 * @param {any} answer
 * @returns {string}
 */
function formatAnswerText(answer) {
  const text = answer && answer.text !== null && answer.text !== undefined
    ? answer.text
    : '(текст отсутствует)';
  const id = answer && answer.id !== undefined && answer.id !== null
    ? ` [id: ${answer.id}]`
    : '';
  return `${text}${id}`;
}

/**
 * Строка соответствия для Drag and Drop.
 * @param {any} item
 * @returns {string}
 */
function formatDragDropItem(item) {
  const dropTarget = item && item.dropTarget !== null && item.dropTarget !== undefined
    ? item.dropTarget
    : 'null';
  const text = item && typeof item.text === 'string' ? item.text : 'null';
  return `DropTarget ${dropTarget} должен содержать: ${text}`;
}

/**
 * Короткое описание результата парсера.
 * @param {object} result
 * @returns {string}
 */
function describeResult(result) {
  return [
    result.topic ? `тема: ${result.topic}` : 'тема: не найдена',
    `ответов: ${result.answers.length}`,
    `drag and drop: ${result.dragDrop.length}`
  ].join(', ');
}

/**
 * Печатает подробные результаты всех парсеров.
 * @param {object} competition — результат runParsers()
 */
function printParserResults(competition) {
  console.log('Результаты парсеров:');

  if (competition.results.length === 0) {
    console.log('  (нет зарегистрированных парсеров)');
    return;
  }

  for (const result of competition.results) {
    const marker = result === competition.winner ? '★' : ' ';
    console.log(`${marker} [${result.parser}] ${describeResult(result)}`);

    if (result.error) {
      console.log(`    ошибка: ${result.error}`);
      continue;
    }

    for (const answer of result.answers) {
      console.log(`    ✓ ${formatAnswerText(answer)}`);
    }
    for (const item of result.dragDrop) {
      console.log(`    • ${formatDragDropItem(item)}`);
    }
    if (!result.topic && result.answers.length === 0 && result.dragDrop.length === 0) {
      console.log('    данных не найдено');
    }
  }
}

/**
 * Формирует итоговый JSON — тот же набор полей, что background.js отправляет
 * в контент-скрипт.
 * @param {object|null} winner
 * @param {string|null} title
 * @returns {object}
 */
function buildPayload(winner, title) {
  return {
    title: title || null,
    parser: winner ? winner.parser : null,
    topic: winner ? winner.topic : null,
    answers: winner ? winner.answers : [],
    dragDrop: winner ? winner.dragDrop : []
  };
}

/**
 * Обрабатывает один файл и печатает отчёт.
 * @param {vm.Context} context
 * @param {string} filePath
 * @param {object} options
 * @returns {object} сводка по файлу (для режима --json)
 */
function runFile(context, filePath, options) {
  const relative = displayPath(filePath);
  const { data, size, source } = loadSlide(context, filePath);

  const rawTitle = data && typeof data === 'object' && !Array.isArray(data)
    ? data.title
    : undefined;
  const title = typeof context.getSlideTitle === 'function'
    ? context.getSlideTitle(data)
    : null;

  // title === null означает, что значение не входит в ALLOWED_TITLES.
  // Пустая строка (в т.ч. при отсутствии поля title) — допустимый вариант.
  const skipped = title === null && options.strict;

  let competition = null;
  if (!skipped) {
    competition = context.runParsers(data);
  }

  const winner = competition ? competition.winner : null;
  const payload = buildPayload(winner, title);

  const summary = {
    file: relative,
    source,
    size,
    rawTitle: rawTitle === undefined ? null : rawTitle,
    title: title || null,
    skipped,
    parsers: competition
      ? competition.results.map((result) => ({
        parser: result.parser,
        topic: result.topic,
        answers: result.answers,
        dragDrop: result.dragDrop,
        error: result.error
      }))
      : [],
    winner: winner ? winner.parser : null,
    result: payload
  };

  if (options.json) return summary;

  console.log('');
  console.log('='.repeat(72));
  console.log(`Файл:   ${relative}`);
  console.log(`Размер: ${context.formatBytes(size)}`);
  console.log(`Источник: ${source === 'json' ? 'готовый JSON' : "вызов globalProvideData('slide', ...)"}`);
  console.log(`Title:  ${rawTitle === undefined ? 'не найден' : JSON.stringify(rawTitle)}`);

  if (title === null) {
    const allowed = getAllowedTitles(context);
    console.log(
      `Внимание: title не входит в ALLOWED_TITLES (${allowed.join(', ') || 'список пуст'}).`
    );
  }

  if (skipped) {
    console.log('Парсеры не запускались: включён режим --strict (поведение background.js).');
    return summary;
  }

  printParserResults(competition);

  console.log('');
  if (winner) {
    console.log(`Победитель: ${winner.parser} (${describeResult(winner)})`);
  } else {
    console.log('Победитель: нет (ни один парсер не вернул данных)');
  }

  if (competition.failed.length > 0) {
    console.log(`Ошибки парсеров: ${competition.failed.length}`);
  }

  console.log('');
  console.log('Итоговый JSON (как для content.js):');
  console.log(JSON.stringify(payload, null, 2));

  return summary;
}

// --- Точка входа ------------------------------------------------------------

function main() {
  let options;

  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error('');
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }

  if (options.help) {
    console.log(USAGE);
    return;
  }

  if (options.files.length === 0) {
    console.error('Не указан файл или папка с JSON.');
    console.error('');
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }

  let files;
  try {
    files = resolveInputs(options.files);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  let scriptList;
  try {
    scriptList = buildScriptList(options);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  const context = createContext();
  const { loaded, errors: loadErrors } = loadScripts(context, scriptList.scripts);

  // Предупреждения о незарегистрированных парсерах — в stderr, чтобы не
  // ломать машиночитаемый вывод в режиме --json.
  if (scriptList.unlisted.length > 0) {
    console.warn(
      `Внимание: парсеры не подключены в manifest.json: ${scriptList.unlisted.join(', ')}`
    );
    console.warn('Чтобы протестировать их, запустите с параметром --all.');
  }

  if (loadErrors.length > 0) {
    console.error('Ошибки загрузки скриптов:');
    for (const item of loadErrors) {
      console.error(`  [${item.script}] ${item.error}`);
    }
  }

  const criticalFailed = loadErrors.some(
    (item) => item.script === 'config.js' || item.script === 'background.js'
  );
  if (criticalFailed) {
    console.error('Не удалось загрузить базовые скрипты — проверка невозможна.');
    process.exitCode = 1;
    return;
  }

  if (typeof context.runParsers !== 'function') {
    console.error('background.js загружен, но runParsers недоступен.');
    process.exitCode = 1;
    return;
  }

  const registered = context.AtomAnswer && Array.isArray(context.AtomAnswer.parsers)
    ? context.AtomAnswer.parsers.map((parser) => parser.name)
    : [];

  if (registered.length === 0) {
    console.error('Не зарегистрировано ни одного парсера.');
    process.exitCode = 1;
    return;
  }

  if (!options.json) {
    console.log(`Загружено скриптов: ${loaded.length}, парсеров: ${registered.length} (${registered.join(', ')})`);
  }

  const summaries = [];
  let failedFiles = 0;

  for (const filePath of files) {
    try {
      summaries.push(runFile(context, filePath, options));
    } catch (error) {
      failedFiles += 1;
      const message = error && error.message ? error.message : String(error);
      if (options.json) {
        summaries.push({ file: displayPath(filePath), error: message });
      } else {
        console.error('');
        console.error(`Ошибка при обработке ${displayPath(filePath)}: ${message}`);
      }
    }
  }

  if (options.json) {
    const output = summaries.length === 1 ? summaries[0] : summaries;
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  }

  if (failedFiles > 0) process.exitCode = 1;
}

main();
