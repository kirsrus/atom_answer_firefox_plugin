# Архитектура Atom Answer

## Принципы

- **Только ответы.** Тема теста и другие метаданные не извлекаются и не выводятся.
- **MV2 и классические скрипты.** `webRequestBlocking` + `filterResponseData`
  недоступны в MV3; модули общаются через `self.AA`, порядок задан в
  `manifest.json`.
- **Один обходчик дерева.** `src/shared/walk.js`; парсеры не реализуют
  собственные рекурсивные обходы.
- **Страница получает исходное тело.** `filterResponseData` только читает
  копию; `filter.write` передаёт данные без изменений.

## Порядок загрузки

Фон (`background.scripts`):

1. `src/shared/namespace.js` — создаёт `AA`, реестр парсеров.
2. `config.js` — `AA.config`, `AA.isTargetUrl`, `AA.isJavaScriptFile`.
3. `src/shared/text.js` — `cleanText`, `getVectorAltText`, `getHeader`,
   `getFileName`, `parseContentLength`, `formatBytes`, `decodeBody`,
   `unescapeJsString`.
4. `src/shared/walk.js` — `walkObjects`.
5. `parsers/slide.js`, `pick-answers.js`, `drag-drop.js`,
   `recursive-answers.js`, `filter01.js` — регистрируют парсеры.
6. `src/background/extract.js` — `extractSlide`.
7. `src/background/contest.js` — `runParsers`.
8. `src/background/report.js` — `logFile`, `logSkip`.
9. `src/background/messaging.js` — `notifyContentScript`.
10. `src/background/webrequest.js` — `handleHeaders`, `processBody`.
11. `background.js` — регистрирует `onHeadersReceived`.

Контент (`content_scripts[0].js`):

1. `src/shared/namespace.js`
2. `config.js`
3. `src/content/styles.js` — `AA.ui.PANEL_HTML`, `AA.ui.SHADOW_CSS`.
4. `src/content/panel.js` — состояние, монтирование, геометрия.
5. `src/content/timer.js` — `AA.ui.timer`, `AA.ui.formatDuration`.
6. `src/content/render.js` — `appendEntry`.
7. `src/content/interactions.js` — `bindEvents`, `endInteraction`.
8. `src/content/messaging.js` — `handleMessage`.
9. `content.js` — проверка origin, подписка, `mount()`.

`panel.js` вызывает `AA.ui.bindEvents` и запускает `AA.ui.timer` только в
момент создания панели, когда все модули уже загружены.

## Контракты

### Парсер

```js
AA.registerParser({
  name: 'slide',
  parse(slide) {
    return {
      answers: [{ id: 'answer1', text: 'Правильный ответ' }],
      dragDrop: []
    };
  }
});
```

- `answers`: `{ id, text }`, `text` — непустая строка. Ответы без текста
  отбрасываются конкурсом, чтобы в панель не попадали «пустые» записи.
- `dragDrop`: `{ dropTarget, correctItem, text }`.
- Поле `topic` отсутствует.
- Исключение парсера перехватывается `runParsers` и попадает в
  `competition.failed` / `diagnostics`.

### Извлечение

```js
AA.extractSlide(body) -> {
  status: 'ok' | 'empty' | 'not-found' | 'invalid' | 'unsupported',
  data?: any,
  error?: string,
  name?: string
}
```

Поиск не привязан к границам файла: вызов может стоять в обёртке, с BOM,
завершающим `\n` и пробелами. Строковый литерал разбирается с учётом
экранирования.

### Конкурс

`AA.runParsers(slide)` возвращает:

```js
{
  results: [{ parser, answers, dragDrop, error }],
  winner: object | null,
  filtered: object[],
  failed: object[]
}
```

Победитель — максимум по `answers.length + dragDrop.length`, затем по
`answers.length`, затем по `dragDrop.length`. При равенстве выигрывает
парсер, зарегистрированный раньше.

### Панель

`AA.ui.appendEntry({ name, url, answers, dragDrop, diagnostics })` добавляет
одну запись: сначала заголовок-разделитель с именем файла (`name`), затем
ответы, соответствия Drag and Drop и диагностику. Полный `url` выводится в
подсказке заголовка, чтобы различать одинаковые имена из разных каталогов.

### Счётчик

При создании панели `panel.js` вызывает `AA.ui.timer.setElement(el)` и
`AA.ui.timer.start()`. Время считается как `now − startedAt` по монотонным
часам (`performance.now()`, запасной вариант — `Date.now()`), поэтому тики
раз в секунду не накапливают ошибку, а скрытая вкладка и сон компьютера не
теряют время: при возврате на вкладку и по `pageshow` счётчик
перерисовывается сразу.

`AA.ui.formatDuration(ms)` возвращает `HH:MM:SS`; часы не ограничены двумя
разрядами. Кнопка `↺` (`data-aa-action="reset-timer"`) вызывает
`AA.ui.timer.reset()`: счётчик показывает `00:00:00`, интервал
перезапускается. «Очистить» счётчик не сбрасывает.

### Перехват

`AA.handleHeaders(details)`:

- цель и `.js` проверяются по `AA.isTargetUrl` / `AA.isJavaScriptFile`;
- `304` → `cached`, `206` → `partial`, остальные не-2xx/204/205 → `no-body`;
- тело читается через `filterResponseData`, в память копируется не более
  `AA.config.maxBodyBytes`, странице уходит исходный поток;
- `onstop` закрывает фильтр и вызывает `AA.processBody`;
- ошибка записи вызывает `filter.disconnect()`, чтобы остаток ответа ушёл
  странице.

`AA.processBody` классифицирует результат (`parsed`, `no-parser`,
`truncated`, `invalid`, ...), пишет лог и отправляет сообщение в контент.

## События контент-скрипта

- `pointerdown` — только drag/resize; кнопки обрабатываются по `click`,
  поэтому не вызывается `preventDefault` и click генерируется.
- `click` и `keydown` (Enter/Space) — действия «Очистить», «Свернуть»,
  «Развернуть», «Сбросить счётчик». Кнопки имеют обычный `tabindex` и
  доступны с клавиатуры.
- `contextmenu` не перехватывается: работает системное копирование.
- Проглатываются только события, нужные для изоляции панели от страницы.
- `lostpointercapture`, `blur`, `visibilitychange` завершают перетаскивание;
  возврат на вкладку дополнительно перерисовывает счётчик.
- `fullscreenchange` переносит панель внутрь fullscreen-элемента и обратно.
- `toggle` (popover) и `close` (dialog) поднимают панель в top layer.
- `pageshow` и MutationObserver восстанавливают панель после bfcache/SPA.

## Ограничения

- Кэш/`304`: тело может не попасть в фильтр; файл пропускается с логом.
- `206`: частичный ответ не разбирается.
- Лимит 5 МБ: больше — пропуск с логом.
- Только точный origin; CDN и поддомены не перехватываются.
- MV2: при переходе на MV3 потребуется другой механизм перехвата.
