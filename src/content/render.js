// src/content/render.js
//
// Отрисовка записей в панели: только правильные ответы, соответствия
// Drag and Drop и диагностика. Темы теста здесь нет.

'use strict';

(function (AA) {
  if (!AA) return;
  AA.ui = AA.ui || {};

  function createDiv(className) {
    const element = document.createElement('div');
    element.className = className;
    return element;
  }

  function createWarning(text) {
    const element = createDiv('aa-warning');
    element.textContent = text;
    return element;
  }

  /**
   * Заголовок-разделитель записи: имя файла, из которого получены ответы.
   *
   * @param {{name?: string, url?: string}} data
   * @returns {HTMLElement}
   */
  function createEntryHeader(data) {
    const header = createDiv('aa-entry-header');

    const name = document.createElement('span');
    name.className = 'aa-entry-name';

    const fileName = data && typeof data.name === 'string' && data.name.trim()
      ? data.name.trim()
      : '(имя файла не определено)';
    name.textContent = fileName;

    // Полный URL виден в подсказке: одинаковые имена файлов из разных
    // каталогов остаются различимыми.
    const url = data && typeof data.url === 'string' ? data.url : '';
    if (url) name.title = url;

    header.appendChild(name);
    return header;
  }

  function createAnswerRow(text) {
    const row = createDiv('aa-answer');

    const check = document.createElement('span');
    check.className = 'aa-check';
    check.textContent = '✅';

    const label = document.createElement('span');
    label.className = 'aa-answer-text';
    label.textContent = text;

    row.appendChild(check);
    row.appendChild(label);
    return row;
  }

  function createDragDropRow(item) {
    const row = createDiv('aa-answer');

    const marker = document.createElement('span');
    marker.className = 'aa-check';
    marker.textContent = '🎯';

    const label = document.createElement('span');
    label.className = 'aa-answer-text';

    const dropTarget = item && item.dropTarget !== null && item.dropTarget !== undefined
      ? item.dropTarget
      : 'null';
    const text = item && typeof item.text === 'string' ? item.text : 'null';

    label.textContent = `DropTarget ${dropTarget} должен содержать: ${text}`;

    row.appendChild(marker);
    row.appendChild(label);
    return row;
  }

  function textOf(answer) {
    return answer && typeof answer.text === 'string' && answer.text.trim()
      ? answer.text
      : '(текст отсутствует)';
  }

  /**
   * Добавляет в панель одну запись с ответами.
   *
   * Каждая запись начинается с заголовка-разделителя, в котором выведено имя
   * файла, вернувшего этот набор ответов.
   *
   * @param {{name?: string, url?: string, answers?: Array, dragDrop?: Array, diagnostics?: Array}} data
   */
  AA.ui.appendEntry = function (data) {
    if (!data || typeof data !== 'object') return;
    if (!AA.ui.ensureMounted()) return;

    const state = AA.ui.state;
    const contentEl = state.contentEl;
    if (!contentEl) return;

    AA.ui.showPanel();

    const answers = Array.isArray(data.answers) ? data.answers : [];
    const dragDrop = Array.isArray(data.dragDrop) ? data.dragDrop : [];
    const diagnostics = Array.isArray(data.diagnostics) ? data.diagnostics : [];

    const entry = createDiv('aa-entry');
    entry.appendChild(createEntryHeader(data));

    answers.forEach((answer, index) => {
      if (index > 0) entry.appendChild(createDiv('aa-divider'));
      entry.appendChild(createAnswerRow(textOf(answer)));
    });

    if (dragDrop.length > 0) {
      if (answers.length > 0) entry.appendChild(createDiv('aa-divider'));
      dragDrop.forEach((item) => entry.appendChild(createDragDropRow(item)));
    }

    for (const diagnostic of diagnostics) {
      entry.appendChild(createWarning(`⚠️ ${diagnostic}`));
    }

    if (answers.length === 0 && dragDrop.length === 0 && diagnostics.length === 0) {
      entry.appendChild(createWarning('⚠️ Ответы не найдены'));
    }

    // Не дёргаем прокрутку, если пользователь читает предыдущие записи.
    const nearBottom = (
      contentEl.scrollHeight - contentEl.scrollTop - contentEl.clientHeight < 40
    );

    contentEl.appendChild(entry);

    const maxEntries = AA.config.maxConsoleEntries;
    let entries = contentEl.querySelectorAll('.aa-entry');
    while (entries.length > maxEntries) {
      entries[0].remove();
      entries = contentEl.querySelectorAll('.aa-entry');
    }

    if (nearBottom) contentEl.scrollTop = contentEl.scrollHeight;
  };
})(self.AA);
