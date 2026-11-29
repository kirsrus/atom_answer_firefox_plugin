#!/usr/bin/env node
/**
 * Подставляет версию из git-тега в manifest.json перед сборкой web-ext.
 *
 * Использование:
 *   node tools/set-manifest-version.js <version>   # записать версию (создав бэкап)
 *   node tools/set-manifest-version.js --restore   # вернуть исходный manifest.json
 *
 * Бэкап хранится рядом: manifest.json.orig
 * (исключается из пакета через --ignore-files в Taskfile.yml).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const manifestPath = path.resolve(__dirname, '..', 'manifest.json');
const backupPath = manifestPath + '.orig';

const args = process.argv.slice(2);

if (args.includes('--restore')) {
  if (!fs.existsSync(backupPath)) {
    console.log('manifest.json.orig не найден — восстанавливать нечего');
    process.exit(0);
  }
  fs.copyFileSync(backupPath, manifestPath);
  fs.unlinkSync(backupPath);
  console.log('manifest.json: исходная версия восстановлена');
  process.exit(0);
}

const version = args[0];

if (!version) {
  console.error(
    'Ошибка: не указана версия. Использование: node tools/set-manifest-version.js <version>'
  );
  process.exit(1);
}

// Firefox допускает 1–4 числовых компонента, разделённых точками (например 0.0.0).
if (!/^\d+(\.\d+){0,3}$/.test(version)) {
  console.error(
    `Ошибка: версия "${version}" не подходит для manifest.json (ожидается формат 0.0.0).`
  );
  process.exit(1);
}

if (!fs.existsSync(backupPath)) {
  fs.copyFileSync(manifestPath, backupPath);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const previous = manifest.version;
manifest.version = version;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

console.log(`manifest.json: версия ${previous} -> ${version}`);
