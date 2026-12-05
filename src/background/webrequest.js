// src/background/webrequest.js
//
// Перехват ответов .js: классификация, чтение тела через filterResponseData,
// разбор слайда, конкурс парсеров и передача результата в контент-скрипт.
//
// Тело странице всегда передаётся без изменений. Для разбора в памяти
// сохраняется не больше maxBodyBytes.

'use strict';

(function (AA) {
  if (!AA) return;

  /**
   * Создаёт объект с информацией о перехваченном файле.
   *
   * @param {object} details
   * @returns {object}
   */
  function createMeta(details) {
    return {
      name: AA.getFileName(details.url),
      url: details.url,
      documentUrl: details.documentUrl || null,
      requestType: details.type,
      tabId: details.tabId,
      frameId: details.frameId,
      statusCode: details.statusCode,
      fromCache: details.fromCache === true,
      contentType: AA.getHeader(details.responseHeaders, 'content-type'),
      declaredSize: AA.parseContentLength(
        AA.getHeader(details.responseHeaders, 'content-length')
      ),
      receivedSize: null,
      truncated: false,
      bodyError: null,
      outcome: 'pending',
      parserName: null,
      answers: [],
      dragDrop: [],
      diagnostics: [],
      finished: false
    };
  }

  function canHaveBody(statusCode) {
    return (
      Number.isInteger(statusCode) &&
      statusCode >= 200 &&
      statusCode < 300 &&
      statusCode !== 204 &&
      statusCode !== 205 &&
      statusCode !== 206
    );
  }

  function markFinished(meta) {
    if (meta.finished) return false;
    meta.finished = true;
    return true;
  }

  /**
   * Разбирает тело ответа и запускает конкурс парсеров.
   *
   * @param {object} meta
   * @param {string} text
   */
  AA.processBody = function (meta, text) {
    if (!markFinished(meta)) return;

    if (meta.bodyError) {
      meta.outcome = 'body-error';
      AA.logSkip(meta);
      return;
    }

    const extracted = AA.extractSlide(text);

    if (extracted.status !== 'ok') {
      meta.outcome = meta.truncated ? 'truncated' : extracted.status;
      if (extracted.error) meta.diagnostics.push(`JSON: ${extracted.error}`);
      if (extracted.name) meta.diagnostics.push(`globalProvideData('${extracted.name}')`);
      AA.logSkip(meta);
      return;
    }

    const competition = AA.runParsers(extracted.data);
    meta.competition = competition;

    for (const failed of competition.failed) {
      meta.diagnostics.push(`[${failed.parser}] ${failed.error}`);
    }

    const winner = competition.winner;

    if (winner) {
      meta.parserName = winner.parser;
      meta.answers = winner.answers;
      meta.dragDrop = winner.dragDrop;
      meta.outcome = 'parsed';
    } else {
      meta.outcome = 'no-parser';
    }

    AA.logFile(meta, competition);
    AA.notifyContentScript(meta);
  };

  /**
   * Обрабатывает onHeadersReceived для целевого .js файла.
   *
   * @param {object} details
   */
  AA.handleHeaders = function (details) {
    if (!details || typeof details.url !== 'string') return;
    if (!AA.isTargetUrl(details.url) || !AA.isJavaScriptFile(details.url)) return;

    const meta = createMeta(details);

    // 304 — тело берётся из кэша браузера и фильтру недоступно.
    if (details.statusCode === 304) {
      meta.outcome = 'cached';
      AA.logSkip(meta);
      return;
    }

    // 206 — только часть тела; разбирать как полный ответ нельзя.
    if (details.statusCode === 206) {
      meta.outcome = 'partial';
      AA.logSkip(meta);
      return;
    }

    if (!canHaveBody(details.statusCode)) {
      meta.outcome = 'no-body';
      AA.logSkip(meta);
      return;
    }

    let filter;
    try {
      filter = browser.webRequest.filterResponseData(details.requestId);
    } catch (error) {
      meta.outcome = 'filter-error';
      meta.bodyError = error && error.message ? error.message : String(error);
      AA.logSkip(meta);
      return;
    }

    const bodyChunks = [];
    let receivedBytes = 0;
    let storedBytes = 0;

    filter.ondata = (event) => {
      const chunk = event.data;
      const length = chunk.byteLength;
      receivedBytes += length;

      // Сначала сохраняем копию для разбора (с ограничением объёма).
      if (storedBytes < AA.config.maxBodyBytes) {
        const size = Math.min(length, AA.config.maxBodyBytes - storedBytes);
        bodyChunks.push(new Uint8Array(chunk.slice(0, size)));
        storedBytes += size;
        if (size < length) meta.truncated = true;
      }

      // Затем прозрачно отдаём данные странице.
      try {
        filter.write(chunk);
      } catch (error) {
        meta.bodyError = `ошибка передачи данных странице: ${error && error.message ? error.message : error}`;
        try {
          // Отключаем фильтр, чтобы остаток ответа ушёл странице как обычно.
          filter.disconnect();
        } catch (disconnectError) {
          // фильтр уже отключён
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

      if (meta.bodyError) {
        meta.outcome = 'body-error';
        if (markFinished(meta)) AA.logSkip(meta);
        return;
      }

      AA.processBody(meta, AA.decodeBody(bodyChunks));
    };

    filter.onerror = () => {
      meta.bodyError = 'ошибка перехвата тела ответа';
      meta.outcome = 'filter-error';

      try {
        filter.disconnect();
      } catch (error) {
        // уже отключён
      }

      if (markFinished(meta)) AA.logSkip(meta);
    };
  };
})(self.AA);
