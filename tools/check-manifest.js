// tools/check-manifest.js
//
// Проверяет согласованность manifest.json, config.js и файлов проекта:
//   * все перечисленные файлы существуют;
//   * namespace загружается первым, entry-файл — последним;
//   * content_scripts и permissions сужены до целевого origin;
//   * все парсеры из parsers/ перечислены, удалённые — отсутствуют;
//   * все файлы src/** упомянуты в манифесте.

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const REMOVED_PARSERS = new Set(['common.js', 'topic.js', 'checkbox2.js']);
const errors = [];

function rel(fullPath) {
  return path.relative(ROOT, fullPath).split(path.sep).join('/');
}

function checkFile(scriptPath) {
  const full = path.join(ROOT, scriptPath);
  if (!fs.existsSync(full)) {
    errors.push(`файл не найден: ${scriptPath}`);
  }
}

function listFiles(dir) {
  const result = [];
  if (!fs.existsSync(dir)) return result;

  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      result.push(...listFiles(full));
    } else if (/\.js$/i.test(name)) {
      result.push(rel(full));
    }
  }

  return result;
}

const manifestPath = path.join(ROOT, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const background = manifest.background && Array.isArray(manifest.background.scripts)
  ? manifest.background.scripts
  : [];
const contentScript = manifest.content_scripts && manifest.content_scripts[0];
const content = contentScript && Array.isArray(contentScript.js) ? contentScript.js : [];

if (background.length === 0) errors.push('background.scripts пуст');
if (content.length === 0) errors.push('content_scripts[0].js пуст');

for (const scriptPath of background.concat(content)) checkFile(scriptPath);

if (background[0] !== 'src/shared/namespace.js') {
  errors.push('background.scripts должен начинаться с src/shared/namespace.js');
}
if (background[background.length - 1] !== 'background.js') {
  errors.push('background.scripts должен заканчиваться background.js');
}
if (content[0] !== 'src/shared/namespace.js') {
  errors.push('content_scripts[0].js должен начинаться с src/shared/namespace.js');
}
if (content[content.length - 1] !== 'content.js') {
  errors.push('content_scripts[0].js должен заканчиваться content.js');
}

// Загружаем namespace + config, чтобы получить целевой шаблон.
const sandbox = { console, URL };
vm.createContext(sandbox, { name: 'atom-answer-manifest-check' });
vm.runInContext('globalThis.self = globalThis;', sandbox);

for (const scriptPath of ['src/shared/namespace.js', 'config.js']) {
  const full = path.join(ROOT, scriptPath);
  try {
    new vm.Script(fs.readFileSync(full, 'utf8'), { filename: scriptPath }).runInContext(sandbox);
  } catch (error) {
    errors.push(`не удалось загрузить ${scriptPath}: ${error.message}`);
  }
}

const AA = sandbox.AA;

if (!AA || !AA.config || typeof AA.config.targetUrlPattern !== 'string') {
  errors.push('config.js не создал AA.config.targetUrlPattern');
} else {
  const pattern = AA.config.targetUrlPattern;

  if (!Array.isArray(contentScript.matches) || !contentScript.matches.includes(pattern)) {
    errors.push(`content_scripts[0].matches не содержит ${pattern}`);
  }

  if (!Array.isArray(manifest.permissions) || !manifest.permissions.includes(pattern)) {
    errors.push(`permissions не содержит ${pattern}`);
  }
}

const parserDir = path.join(ROOT, 'parsers');
const parserFiles = fs.existsSync(parserDir)
  ? fs.readdirSync(parserDir)
    .filter((name) => /\.js$/i.test(name))
    .filter((name) => !REMOVED_PARSERS.has(name))
    .map((name) => `parsers/${name}`)
  : [];

for (const parserFile of parserFiles) {
  if (!background.includes(parserFile)) {
    errors.push(`парсер не подключён в manifest.json: ${parserFile}`);
  }
}

for (const removed of REMOVED_PARSERS) {
  const scriptPath = `parsers/${removed}`;
  if (background.includes(scriptPath)) {
    errors.push(`удалённый парсер всё ещё подключён: ${scriptPath}`);
  }
}

const srcFiles = [
  ...listFiles(path.join(ROOT, 'src', 'shared')),
  ...listFiles(path.join(ROOT, 'src', 'background')),
  ...listFiles(path.join(ROOT, 'src', 'content'))
];

for (const srcFile of srcFiles) {
  if (!background.includes(srcFile) && !content.includes(srcFile)) {
    errors.push(`файл src не подключён в manifest.json: ${srcFile}`);
  }
}

if (errors.length > 0) {
  console.error('manifest.json не согласован:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exitCode = 1;
} else {
  console.log(
    `manifest.json согласован: ${background.length} фоновых скриптов, ` +
    `${content.length} скриптов контента, ${parserFiles.length} парсеров.`
  );
}
