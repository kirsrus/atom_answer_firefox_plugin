// parsers/common.js
//
// Общие вспомогательные функции, которые используют несколько парсеров JSON.
// Подключается в manifest.json как фоновый скрипт после background.js.
//
// Здесь находится только извлечение названия темы теста (перенос jq-запроса):
//   .slideLayers[].objects[]
//     | select(.accType == "text")
//     | select(.textLib[0].vartext.blocks[0].spans[0].style.foregroundColor == "#035FA1")
//     | .data.vectorData.altText
// Значения accType и цвета заданы в config.js (TOPIC_ACC_TYPE, TOPIC_TEXT_COLOR).

'use strict';

(function () {
  const AtomAnswer = self.AtomAnswer;
  if (!AtomAnswer) return;

  /**
   * Достаёт altText объекта слайда по пути .data.vectorData.altText.
   * @param {any} obj
   * @returns {string|null}
   */
  function getVectorAltText(obj) {
    const data = obj && obj.data;
    const vectorData = data && data.vectorData;
    const altText = vectorData && vectorData.altText;
    return typeof altText === 'string' ? altText : null;
  }

  /**
   * Возвращает название темы теста: altText первого текстового объекта,
   * у которого первый span первого блока окрашен в TOPIC_TEXT_COLOR.
   * Если подходящих объектов нет — возвращает null.
   * @param {any} slide
   * @returns {string|null}
   */
  function extractTopicName(slide) {
    if (!slide || typeof slide !== 'object') return null;

    const targetColor = String(TOPIC_TEXT_COLOR).toLowerCase();
    const layers = Array.isArray(slide.slideLayers) ? slide.slideLayers : [];

    for (const layer of layers) {
      const objects = layer && Array.isArray(layer.objects) ? layer.objects : [];

      for (const obj of objects) {
        if (!obj || obj.accType !== TOPIC_ACC_TYPE) continue;

        // Путь .textLib[0].vartext.blocks[0].spans[0].style.foregroundColor.
        const textLib = Array.isArray(obj.textLib) ? obj.textLib : [];
        const vartext = textLib[0] && textLib[0].vartext;
        const blocks = vartext && Array.isArray(vartext.blocks) ? vartext.blocks : [];
        const spans = blocks[0] && Array.isArray(blocks[0].spans) ? blocks[0].spans : [];
        const style = spans[0] && spans[0].style;
        const color = style && style.foregroundColor;

        // Сравнение без учёта регистра: "#035FA1" и "#035fa1" считаются равными.
        if (typeof color !== 'string' || color.toLowerCase() !== targetColor) continue;

        const altText = getVectorAltText(obj);
        if (typeof altText === 'string' && altText.trim()) return altText.trim();
      }
    }

    return null;
  }

  AtomAnswer.getVectorAltText = getVectorAltText;
  AtomAnswer.extractTopicName = extractTopicName;
})();
