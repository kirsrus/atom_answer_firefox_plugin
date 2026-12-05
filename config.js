// config.js
//
// Единственное место настроек плагина Atom Answer.
//
// Файл подключается и в фоновые скрипты, и в контент-скрипт, поэтому все
// значения складываются в общий объект AA.config.

'use strict';

(function (AA) {
  // Адрес сайта, на котором работает плагин.
  // Формат: "https://домен" — без пути и без завершающего слэша.
  const TARGET_SITE_URL = 'https://ml.rosatom.ru';

  // Origin целевого сайта (схема + домен + порт).
  let targetOrigin;
  try {
    targetOrigin = new URL(TARGET_SITE_URL).origin;
  } catch (e) {
    targetOrigin = String(TARGET_SITE_URL).replace(/\/+$/, '');
  }

  AA.config = {
    // Сайт и шаблон для webRequest/content_scripts.
    targetSiteUrl: TARGET_SITE_URL,
    targetOrigin,
    targetUrlPattern: `${targetOrigin}/*`,

    // Внешний вид консоли на странице.
    // Прозрачность окна в процентах: 0 — непрозрачное, 100 — прозрачное.
    consoleTransparencyPercent: 30,
    // Высота консоли в долях от высоты окна браузера.
    consoleHeightRatio: 0.5,
    // Максимум записей в консоли, чтобы страница не росла бесконечно.
    maxConsoleEntries: 200,

    // Сколько байт тела ответа максимум держим в памяти для разбора.
    // Сам ответ при этом странице передаётся целиком.
    maxBodyBytes: 5 * 1024 * 1024,

    // Файл считается .js, если URL заканчивается на ".js"
    // (query string и hash отбрасываются, регистр не важен).
    jsFileRegex: /\.js(?:$|[?#])/i,

    // Начало вызова, внутри которого лежит JSON слайда.
    slideMarker: 'window.globalProvideData',

    // Писать в консоль дополнения строку для каждого .js без слайда.
    // По умолчанию выключено, чтобы не засорять лог сайта.
    logSkippedFiles: false
  };

  /**
   * Проверяет, относится ли URL к целевому сайту.
   * Сравнение идёт по origin: протокол, домен и порт должны совпадать.
   *
   * @param {string} url
   * @returns {boolean}
   */
  AA.isTargetUrl = function (url) {
    if (!url) return false;
    try {
      return new URL(url).origin === targetOrigin;
    } catch (e) {
      return false;
    }
  };

  /**
   * Проверяет, что URL указывает на файл с расширением .js.
   *
   * @param {string} url
   * @returns {boolean}
   */
  AA.isJavaScriptFile = function (url) {
    return AA.config.jsFileRegex.test(url);
  };
})(self.AA);
