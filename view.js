'use strict';

const libraryURL = 'https://pravtru.github.io/';
const selectedFile = (new URLSearchParams(location.search).get('name') || '') + '.xml';
const validFile = /^[A-Za-z0-9_]+\.xml$/;
const fileLink = document.getElementById('file');
if (validFile.test(selectedFile)) {
  fileLink.href = selectedFile;
  fileLink.textContent = selectedFile;
}
if (document.referrer) {
  const previous = new URL(document.referrer);
  if (previous.origin === location.origin && /\/(index\.html)?$/.test(previous.pathname)) {
    document.getElementById('back').href = previous.href;
  }
}

// Старые версии просмотрщика печатают n вместо text на клемме Trm.
// Сохраняем уникальный PIN для связей, меняем только подпись в ячейке.
function showTerminalLabels(element) {
  const labels = new Map(Array.from(element.querySelectorAll('Pin[text]'),
    pin => [pin.getAttribute('n'), pin.getAttribute('text')]));
  if (!labels.size) return;
  const observer = new MutationObserver(changes => {
    for (const {addedNodes} of changes) {
      for (const svg of addedNodes) {
        if (svg.localName !== 'svg') continue;
        for (const point of svg.querySelectorAll('circle[pin]')) {
          const number = point.getAttribute('pin');
          const caption = point.parentElement.querySelector('text[text-anchor="middle"]');
          if (labels.has(number) && caption?.textContent === number) caption.textContent = labels.get(number);
        }
      }
    }
  });
  observer.observe(document.getElementById('content'), {childList: true, subtree: true});
}

// object-view.js запрашивает и элемент, и его блоки по коротким именам.
// Только на этой странице направляем запросы блоков в библиотеку из xml:base.
// Штатный window.fetch остаётся доступен без изменений.
let blockBase = libraryURL;
const fetch = async (path, options) => {
  if (typeof path !== 'string' || !validFile.test(path)) throw Error('Некорректное имя XML.');
  if (path !== selectedFile) return window.fetch(new URL(path, blockBase), options);
  if (location.protocol === 'file:') throw Error('Для просмотра схем откройте каталог через HTTP. Исходный XML доступен выше.');
  const response = await window.fetch(path, options);
  if (!response.ok) return response;
  const doc = new DOMParser().parseFromString(await response.text(), 'application/xml');
  const element = doc.documentElement;
  if (element.tagName !== 'El') throw Error('Ожидался XML элемента ОВЕН.');
  blockBase = element.getAttribute('xml:base') || libraryURL;
  if (blockBase !== libraryURL) throw Error('Неизвестный адрес библиотеки блоков.');

  for (const [tag, title] of [['SOURCE', 'Карточка ОВЕН'], ['MANUAL', 'Руководство']]) {
    const url = element.querySelector(tag)?.textContent;
    if (!url) continue;
    const a = document.createElement('a');
    a.href = url;
    a.textContent = title;
    document.getElementById('links').append(a);
  }
  // В файле сохранена марка по умолчанию для генератора. В предпросмотре
  // спецификация должна следовать за выбором исполнения наравне со схемой.
  if (element.querySelector('var[id="MARK"]')) element.querySelector('MARK').textContent = '{MARK}';
  if (element.querySelector('var[id="POS"]') && !element.querySelector('POS')) {
    const position = doc.createElement('POS');
    position.textContent = '{POS}';
    element.prepend(position);
  }
  showTerminalLabels(element);
  // Опубликованный просмотрщик поддерживает обычную и компактную компоновку.
  const layout = element.querySelector('var[id="device_layout"][default="source"]');
  if (layout) {
    layout.setAttribute('default', 'standard');
    layout.querySelector('opt[value="source"]').remove();
  }
  return new Response(new XMLSerializer().serializeToString(doc));
};

window.addEventListener('DOMContentLoaded', () => {
  if (typeof render !== 'function' || typeof renderDeviceReference !== 'function') {
    document.getElementById('status').textContent = 'Не удалось загрузить просмотрщик pravtru. Откройте XML по ссылке выше.';
  }
});
