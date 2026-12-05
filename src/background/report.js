// src/background/report.js
//
// Логирование перехваченных файлов и результатов конкурса парсеров.
// Тема теста не выводится: плагин показывает только ответы.

'use strict';

(function (AA) {
  if (!AA) return;

  /**
   * Человекочитаемое описание исхода обработки файла.
   *
   * @param {object} meta
   * @returns {string}
   */
  function outcomeLabel(meta) {
    switch (meta.outcome) {
      case 'parsed':
        return 'слайд разобран';
      case 'no-parser':
        return 'слайд найден, но парсеры не дали ответов';
      case 'not-found':
        return "вызов globalProvideData('slide', ...) не найден";
      case 'empty':
        return 'пустое тело ответа';
      case 'invalid':
        return 'JSON не разобран';
      case 'unsupported':
        return 'найден globalProvideData с другим именем';
      case 'truncated':
        return 'тело усечено, слайд не разобран';
      case 'body-error':
        return 'ошибка тела ответа';
      case 'filter-error':
        return 'не удалось перехватить тело ответа';
      case 'cached':
        return 'ответ из кэша без тела';
      case 'partial':
        return 'частичный ответ (206)';
      case 'no-body':
        return 'у ответа нет тела';
      default:
        return meta.outcome || 'неизвестный исход';
    }
  }

  function isProblem(meta) {
    return (
      meta.outcome === 'invalid' ||
      meta.outcome === 'unsupported' ||
      meta.outcome === 'truncated' ||
      meta.outcome === 'body-error' ||
      meta.outcome === 'filter-error' ||
      meta.outcome === 'cached' ||
      meta.outcome === 'partial' ||
      meta.outcome === 'no-body'
    );
  }

  /**
   * Короткая строка для пропущенного файла.
   *
   * @param {object} meta
   */
  AA.logSkip = function (meta) {
    if (!AA.config.logSkippedFiles && !isProblem(meta)) return;

    const details = meta.bodyError
      || (Array.isArray(meta.diagnostics) && meta.diagnostics.length > 0
        ? meta.diagnostics[0]
        : '');
    console.log(
      `[Atom Answer] ${meta.name}: ${outcomeLabel(meta)}${details ? ` (${details})` : ''}`
    );
  };

  /**
   * Формирует строку вида "DropTarget <id> должен содержать: <текст>".
   *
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
   *
   * @param {object} result
   * @returns {string}
   */
  function formatFilteredResult(result) {
    const parts = [`[${result.parser}]`];

    if (result.answers.length > 0) {
      const answers = result.answers.map((answer) => (
        answer && answer.text !== null && answer.text !== undefined
          ? answer.text
          : '(текст отсутствует)'
      ));
      parts.push(`ответы: ${answers.join('; ')}`);
    } else if (result.dragDrop.length > 0) {
      parts.push(`drag and drop: ${result.dragDrop.map(formatDragDropLine).join('; ')}`);
    } else {
      parts.push('ответов нет');
    }

    return `    ${parts.join(', ')}`;
  }

  /**
   * Печатает подробную информацию о файле со слайдом.
   *
   * @param {object} meta
   * @param {object|null} competition
   */
  AA.logFile = function (meta, competition) {
    if (meta.outcome !== 'parsed' && meta.outcome !== 'no-parser') {
      AA.logSkip(meta);
      return;
    }

    const source = meta.fromCache ? 'кэш' : 'сеть (онлайн)';
    const lines = [
      `[Atom Answer] Перехвачен .js файл: ${meta.name}`,
      `  Источник:       ${source}`,
      `  URL:            ${meta.url}`,
      `  Размер:         ${meta.receivedSize === null ? 'не определён' : AA.formatBytes(meta.receivedSize)}`,
      `  Content-Length: ${AA.formatBytes(meta.declaredSize)}`,
      `  Content-Type:   ${meta.contentType || 'не указан'}`,
      `  Запрос:         тип "${meta.requestType}", вкладка ${meta.tabId}, фрейм ${meta.frameId}, HTTP ${meta.statusCode}`
    ];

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
    }

    if (meta.diagnostics.length > 0) {
      lines.push('  Ошибки:');
      for (const diagnostic of meta.diagnostics) {
        lines.push(`    ${diagnostic}`);
      }
    }

    if (meta.answers.length > 0) {
      lines.push(`  Правильные ответы (${meta.answers.length}):`);
      for (const answer of meta.answers) {
        const text = answer.text === null || answer.text === undefined
          ? '(текст отсутствует)'
          : answer.text;
        lines.push(`    ✓ ${text} [id: ${answer.id}]`);
      }
    } else if (meta.dragDrop.length === 0) {
      lines.push('  Правильные ответы: не найдены');
    }

    if (meta.dragDrop.length > 0) {
      lines.push(`  Drag and Drop (${meta.dragDrop.length}):`);
      for (const item of meta.dragDrop) {
        lines.push(`    ${formatDragDropLine(item)}`);
      }
    }

    if (meta.truncated) {
      lines.push(`  Примечание:     тело усечено в памяти до ${AA.formatBytes(AA.config.maxBodyBytes)}`);
    }
    if (meta.bodyError) {
      lines.push(`  Примечание:     ${meta.bodyError}`);
    }
    if (meta.receivedSize === 0 && meta.declaredSize > 0) {
      lines.push('  Примечание:     тело не передано фильтру (возможно, ответ целиком отдан из кэша)');
    }

    console.log(lines.join('\n'));
  };
})(self.AA);
