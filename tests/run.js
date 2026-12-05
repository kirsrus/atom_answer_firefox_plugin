#!/usr/bin/env node
// tests/run.js
//
// Минимальные проверки вне браузера: извлечение слайда, экранирование,
// обход дерева, конкурс парсеров, отрисовка записей панели и счётчик
// времени. Используются только фикстуры из tests/fixtures; папка .test не
// читается.

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

// --- Минимальный DOM для проверки отрисовки --------------------------------
//
// render.js нужны только создание элементов, текст, дочерние узлы и поиск по
// классу, поэтому полноценный DOM-эмулятор здесь не требуется.

class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName || 'div').toUpperCase();
    this.className = '';
    this.title = '';
    this.children = [];
    this.parentNode = null;
    this.ownText = '';
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this.clientHeight = 0;
  }

  appendChild(child) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.children.indexOf(this);
    if (index !== -1) this.parentNode.children.splice(index, 1);
    this.parentNode = null;
  }

  get textContent() {
    return this.ownText + this.children.map((child) => child.textContent).join('');
  }

  set textContent(value) {
    this.ownText = String(value);
    for (const child of this.children) child.parentNode = null;
    this.children = [];
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    if (!/^\.[\w-]+$/.test(selector)) {
      throw new Error(`упрощённый DOM не поддерживает селектор: ${selector}`);
    }

    const className = selector.slice(1);
    const found = [];

    const collect = (node) => {
      for (const child of node.children) {
        if (child.className.split(/\s+/).includes(className)) found.push(child);
        collect(child);
      }
    };

    collect(this);
    return found;
  }
}

const fakeDocument = {
  createElement(tagName) {
    return new FakeElement(tagName);
  }
};

let fakeNow = 0;
let intervalCalls = [];
let nextIntervalId = 0;

const sandbox = {
  console,
  URL,
  TextDecoder,
  TextEncoder,
  setTimeout,
  clearTimeout,
  setInterval(callback, ms) {
    nextIntervalId += 1;
    intervalCalls.push({ id: nextIntervalId, callback, ms });
    return nextIntervalId;
  },
  clearInterval(id) {
    intervalCalls = intervalCalls.filter((item) => item.id !== id);
  },
  // Управляемые часы: счётчик проверяется без реального ожидания.
  performance: { now: () => fakeNow },
  document: fakeDocument,
  browser: {
    webRequest: {
      onHeadersReceived: { addListener() {} },
      filterResponseData() {
        throw new Error('недоступно вне браузера');
      }
    },
    tabs: { sendMessage() {} }
  }
};

vm.createContext(sandbox, { name: 'atom-answer-tests' });
vm.runInContext('globalThis.self = globalThis;', sandbox);

function loadScript(scriptPath) {
  const full = path.join(ROOT, scriptPath);
  new vm.Script(fs.readFileSync(full, 'utf8'), { filename: scriptPath }).runInContext(sandbox);
}

for (const scriptPath of manifest.background.scripts) {
  loadScript(scriptPath);
}

// Отрисовка панели: из content_scripts нужны только стили, таймер и render.js.
for (const scriptPath of [
  'src/content/styles.js',
  'src/content/timer.js',
  'src/content/render.js'
]) {
  loadScript(scriptPath);
}

const AA = sandbox.AA;

function mountPanel() {
  const contentEl = new FakeElement('div');
  contentEl.className = 'aa-content';

  AA.ui.state = { contentEl };
  AA.ui.ensureMounted = () => true;
  AA.ui.showPanel = () => {};

  return contentEl;
}

function readFixture(name) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', name), 'utf8'));
}

function jsLiteral(value) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function slideCall(value) {
  return `window.globalProvideData('slide', '${jsLiteral(value)}');`;
}

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

test('парсеры зарегистрированы', () => {
  assert.strictEqual(AA.parsers.length, 5);
  // Объекты приходят из vm-контекста, поэтому сравниваем через JSON.
  assert.strictEqual(
    JSON.stringify(AA.parsers.map((parser) => parser.name)),
    JSON.stringify(['slide', 'pick-answers', 'drag-drop', 'recursive-answers', 'filter01'])
  );
});

test('extractSlide: вызов в одну строку', () => {
  const payload = JSON.stringify({ name: 'x', value: 1 });
  const result = AA.extractSlide(slideCall(payload));
  assert.strictEqual(result.status, 'ok');
  assert.strictEqual(JSON.stringify(result.data), JSON.stringify({ name: 'x', value: 1 }));
});

test('extractSlide: завершающий перевод строки', () => {
  const payload = JSON.stringify({ value: 2 });
  const result = AA.extractSlide(`${slideCall(payload)}\n`);
  assert.strictEqual(result.status, 'ok');
  assert.strictEqual(result.data.value, 2);
});

test('extractSlide: BOM в начале файла', () => {
  const payload = JSON.stringify({ value: 3 });
  const result = AA.extractSlide(`\uFEFF${slideCall(payload)}`);
  assert.strictEqual(result.status, 'ok');
  assert.strictEqual(result.data.value, 3);
});

test('extractSlide: вызов внутри обёртки', () => {
  const payload = JSON.stringify({ value: 4 });
  const result = AA.extractSlide(`(function () { ${slideCall(payload)} })();`);
  assert.strictEqual(result.status, 'ok');
  assert.strictEqual(result.data.value, 4);
});

test('extractSlide: битый JSON', () => {
  const result = AA.extractSlide("window.globalProvideData('slide', '{bad');");
  assert.strictEqual(result.status, 'invalid');
  assert.ok(result.error);
});

test('extractSlide: вызова нет', () => {
  assert.strictEqual(AA.extractSlide('console.log(1);').status, 'not-found');
});

test('extractSlide: другое имя вызова', () => {
  const result = AA.extractSlide("window.globalProvideData('quiz', '{}');");
  assert.strictEqual(result.status, 'unsupported');
  assert.strictEqual(result.name, 'quiz');
});

test('unescapeJsString: escape-последовательности', () => {
  assert.strictEqual(
    AA.unescapeJsString('a\\nb\\u0041\\x42\\\'c'),
    "a\nbAB'c"
  );
});

test('cleanText: пробелы и переносы', () => {
  assert.strictEqual(AA.cleanText('  a \r\n b  '), 'a b');
});

test('walkObjects: порядок и вложенность', () => {
  const visited = [];
  AA.walkObjects({ a: { id: 'a' }, b: [{ id: 'b1' }, { id: 'b2' }] }, (obj) => {
    if (typeof obj.id === 'string') visited.push(obj.id);
  });
  assert.deepStrictEqual(visited, ['a', 'b1', 'b2']);
});

test('конкурс: slide находит ответ', () => {
  const competition = AA.runParsers(readFixture('slide.json'));
  assert.ok(competition.winner);
  assert.strictEqual(competition.winner.parser, 'slide');
  assert.strictEqual(competition.winner.answers.length, 1);
  assert.strictEqual(competition.winner.answers[0].text, 'Правильный ответ');
  assert.strictEqual('topic' in competition.winner, false);
});

test('конкурс: drag-drop находит соответствие', () => {
  const competition = AA.runParsers(readFixture('drag-drop.json'));
  assert.ok(competition.winner);
  assert.strictEqual(competition.winner.parser, 'drag-drop');
  assert.strictEqual(competition.winner.dragDrop.length, 1);
  assert.strictEqual(competition.winner.dragDrop[0].dropTarget, 'target1');
  assert.strictEqual(competition.winner.dragDrop[0].text, 'Элемент');
});

test('конкурс: pick-answers выигрывает у filter01', () => {
  const competition = AA.runParsers(readFixture('pick.json'));
  assert.ok(competition.winner);
  assert.strictEqual(competition.winner.parser, 'pick-answers');
  assert.strictEqual(competition.winner.answers.length, 1);
  assert.strictEqual(competition.winner.answers[0].text, 'Вариант');
});

test('в результатах нет поля topic', () => {
  const competition = AA.runParsers(readFixture('slide.json'));
  for (const result of competition.results) {
    assert.strictEqual('topic' in result, false);
  }
});

test('панель: у каждой записи заголовок-разделитель с именем файла', () => {
  const contentEl = mountPanel();

  AA.ui.appendEntry({
    name: 'slide-01.js',
    url: 'https://ml.rosatom.ru/api/slide-01.js',
    answers: [{ id: 'a1', text: 'Первый' }],
    dragDrop: [],
    diagnostics: []
  });

  AA.ui.appendEntry({
    name: 'slide-02.js',
    url: 'https://ml.rosatom.ru/api/slide-02.js',
    answers: [],
    dragDrop: [{ dropTarget: 'target1', text: 'Элемент' }],
    diagnostics: ['пример диагностики']
  });

  const entries = contentEl.querySelectorAll('.aa-entry');
  assert.strictEqual(entries.length, 2);

  const names = entries.map((entry) => entry.querySelector('.aa-entry-name'));
  assert.strictEqual(names[0].textContent, 'slide-01.js');
  assert.strictEqual(names[1].textContent, 'slide-02.js');
  assert.strictEqual(names[0].title, 'https://ml.rosatom.ru/api/slide-01.js');

  // Ответы остаются внутри своей записи, а не смешиваются с соседней.
  assert.strictEqual(entries[0].querySelectorAll('.aa-answer').length, 1);
  assert.strictEqual(entries[0].querySelector('.aa-answer-text').textContent, 'Первый');
  assert.strictEqual(entries[1].querySelectorAll('.aa-answer').length, 1);
  assert.ok(entries[1].querySelector('.aa-answer-text').textContent.includes('target1'));
});

test('панель: без имени файла выводится заглушка', () => {
  const contentEl = mountPanel();

  AA.ui.appendEntry({ answers: [{ id: 'a1', text: 'Ответ' }] });

  const name = contentEl.querySelector('.aa-entry-name');
  assert.strictEqual(name.textContent, '(имя файла не определено)');
  assert.strictEqual(name.title, '');
});

test('панель: стили заголовка записи', () => {
  assert.ok(AA.ui.SHADOW_CSS.includes('.aa-entry-header'));
  assert.ok(!AA.ui.SHADOW_CSS.includes('.aa-entry-separator'));
});

test('таймер: формат HH:MM:SS', () => {
  assert.strictEqual(AA.ui.formatDuration(0), '00:00:00');
  assert.strictEqual(AA.ui.formatDuration(9999), '00:00:09');
  assert.strictEqual(AA.ui.formatDuration(10000), '00:00:10');
  assert.strictEqual(AA.ui.formatDuration(59000), '00:00:59');
  assert.strictEqual(AA.ui.formatDuration(60000), '00:01:00');
  assert.strictEqual(AA.ui.formatDuration(3600000), '01:00:00');
  assert.strictEqual(AA.ui.formatDuration(360000000), '100:00:00');
  assert.strictEqual(AA.ui.formatDuration(-1), '00:00:00');
});

test('таймер: старт, тик и сброс', () => {
  const timerEl = new FakeElement('span');
  fakeNow = 1000;

  AA.ui.timer.setElement(timerEl);
  AA.ui.timer.start();

  assert.strictEqual(timerEl.textContent, '00:00:00');
  assert.strictEqual(intervalCalls.length, 1);
  assert.strictEqual(intervalCalls[0].ms, 1000);

  fakeNow = 11000;
  AA.ui.timer.render();
  assert.strictEqual(timerEl.textContent, '00:00:10');

  fakeNow = 16000;
  AA.ui.timer.reset();
  assert.strictEqual(timerEl.textContent, '00:00:00');
  // Старый интервал снят, вместо него один новый.
  assert.strictEqual(intervalCalls.length, 1);

  fakeNow = 17000;
  AA.ui.timer.render();
  assert.strictEqual(timerEl.textContent, '00:00:01');

  AA.ui.timer.stop();
  assert.strictEqual(intervalCalls.length, 0);
});

test('панель: разметка счётчика и кнопки сброса', () => {
  assert.ok(AA.ui.PANEL_HTML.includes('class="aa-timer"'));
  assert.ok(AA.ui.PANEL_HTML.includes('data-aa-action="reset-timer"'));
  assert.ok(AA.ui.PANEL_HTML.includes('aa-btn-clear'));
  assert.ok(AA.ui.SHADOW_CSS.includes('.aa-timer'));
  assert.ok(AA.ui.SHADOW_CSS.includes('.aa-btn-reset'));
  assert.ok(
    AA.ui.SHADOW_CSS.includes('.aa-panel.aa-collapsed .aa-header .aa-btn-clear')
  );
  // Счётчик не должен скрываться широким правилом свёрнутого режима.
  assert.ok(!AA.ui.SHADOW_CSS.includes('.aa-btn:not(.aa-btn-close)'));
});

test('handleHeaders: полный цикл перехвата', () => {
  const sent = [];
  const written = [];
  let fakeFilter = null;

  sandbox.browser.webRequest.filterResponseData = () => {
    fakeFilter = {
      ondata: null,
      onstop: null,
      onerror: null,
      write(data) {
        written.push(data);
      },
      close() {},
      disconnect() {}
    };
    return fakeFilter;
  };

  sandbox.browser.tabs.sendMessage = (tabId, message, options) => {
    sent.push({ tabId, message, options });
  };

  const payload = JSON.stringify(readFixture('slide.json'));
  const body = `window.globalProvideData('slide', '${jsLiteral(payload)}');\n`;
  const bytes = new TextEncoder().encode(body);

  AA.handleHeaders({
    url: 'https://ml.rosatom.ru/slide.js',
    requestId: 'test-1',
    type: 'script',
    tabId: 7,
    frameId: 0,
    statusCode: 200,
    documentUrl: 'https://ml.rosatom.ru/test',
    responseHeaders: [
      { name: 'Content-Type', value: 'application/javascript' },
      { name: 'Content-Length', value: String(bytes.byteLength) }
    ]
  });

  assert.ok(fakeFilter, 'фильтр должен быть создан');
  fakeFilter.ondata({ data: bytes });
  fakeFilter.onstop();

  assert.strictEqual(Buffer.from(written[0]).toString('utf8'), body);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].tabId, 7);
  assert.strictEqual(sent[0].options.frameId, 0);
  assert.strictEqual(sent[0].message.type, 'answers');
  assert.strictEqual(sent[0].message.data.answers.length, 1);
  assert.strictEqual(sent[0].message.data.answers[0].text, 'Правильный ответ');
  assert.strictEqual('topic' in sent[0].message.data, false);
});

test('handleHeaders: 206 не перехватывается', () => {
  let called = 0;
  sandbox.browser.webRequest.filterResponseData = () => {
    called += 1;
    return {};
  };

  AA.handleHeaders({
    url: 'https://ml.rosatom.ru/part.js',
    requestId: 'test-2',
    type: 'script',
    tabId: 7,
    frameId: 0,
    statusCode: 206,
    responseHeaders: []
  });

  assert.strictEqual(called, 0);
});

let failed = 0;

for (const { name, fn } of tests) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}`);
    console.error(`     ${error && error.message ? error.message : error}`);
  }
}

if (failed > 0) {
  console.error(`\nПровалено: ${failed} из ${tests.length}`);
  process.exitCode = 1;
} else {
  console.log(`\nВсе проверки прошли: ${tests.length}`);
}
