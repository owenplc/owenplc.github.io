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

  const added = new Set();
  for (const [tag, title] of [['SOURCE', 'Карточка ОВЕН'], ['MANUAL', 'Руководство'], ['PROTOCOL', 'Источник Modbus']]) {
    const ref = element.querySelector(tag);
    const url = tag === 'PROTOCOL' ? ref?.getAttribute('source') : ref?.textContent;
    if (!url || added.has(url)) continue;
    added.add(url);
    const a = document.createElement('a');
    a.href = url;
    a.textContent = title;
    document.getElementById('links').append(a);
  }
  // В файле сохранена марка по умолчанию для генератора. В предпросмотре
  // спецификация должна следовать за выбором исполнения наравне со схемой.
  if (element.querySelector('var[id="MARK"]')) element.querySelector('MARK').textContent = '{MARK}';
  // Позиция и количество принадлежат экземпляру OBJ. Для предпросмотра
  // создаём один экземпляр, не меняя файл типового элемента.
  for (const [id, label] of [['POS', 'Позиционное обозначение'], ['QTY', 'Количество']]) {
    if (element.querySelector(':scope > ' + id)) continue;
    if (!element.querySelector('var[id="' + id + '"]')) {
      const field = doc.createElement('var');
      field.setAttribute('id', id);
      field.setAttribute('default', '1');
      field.setAttribute('name', label);
      if (id === 'QTY') {
        field.setAttribute('type', 'i');
        field.setAttribute('min', '1');
      }
      element.append(field);
    }
    const value = doc.createElement(id);
    value.textContent = '{' + id + '}';
    element.prepend(value);
  }
  showTerminalLabels(element);
  connectViewer();
  return new Response(new XMLSerializer().serializeToString(doc));
};

// Изображения в исходных координатах используют те же внешние блоки,
// что и автоматическая компоновка. При отборе клемм размеры не меняются.
function drawSource(device, svg) {
  const layout = svg.ownerDocument.createElementNS(svg.namespaceURI, 'g');
  const pins = new Map(Array.from(device.querySelectorAll('Pin'), pin => [pin.getAttribute('n'), pin]));
  const selection = device.getAttribute('pins')?.trim() || '*';
  const visible = new Set(['*', 'auto'].includes(selection) ? pins.keys() : selection.split(/\s+/));
  for (const n of visible) {
    const pin = pins.get(n);
    if (!pin) throw Error('Нет клеммы ' + n);
    for (const other of (pin.getAttribute('requires') || '').split(/\s+/)) if (other) visible.add(other);
  }
  for (const group of [...device.children]) {
    if (group.localName !== 'Group') {
      layout.append(group);
      continue;
    }
    const shown = pin => visible.has(pin.getAttribute('n'));
    if (![...group.querySelectorAll('Pin')].some(shown)) continue;
    for (const pin of [...group.children]) {
      if (pin.localName !== 'Pin') {
        layout.append(pin);
      } else if (shown(pin)) {
        const block = svg.ownerDocument.createElementNS(svg.namespaceURI, 'Bl');
        block.setAttribute('Name', pin.getAttribute('source-block') || 'Trm');
        block.setAttribute('transform', pin.getAttribute('transform'));
        pin.querySelector('Pr[bid="4"]').setAttribute('PIN', pin.getAttribute('n'));
        block.append(...pin.children);
        layout.append(block);
      }
    }
  }
  svg.setAttribute('viewBox', device.getAttribute('source-box'));
  device.replaceWith(layout);
}

function showSpecifications(root) {
  const spec = document.querySelector('#spec tbody tr');
  if (!spec) return;
  const [pos, name, mark, , unit, qty] = Array.from(spec.cells, cell => cell.textContent);
  const props = children(root, 'PRM').map(n => n.textContent.trim()).filter(Boolean);
  spec.cells[1].textContent = [name, ...props].join(', ');
  document.querySelector('#spec h2').textContent = 'Общая спецификация';
  const row = [pos, [name, mark].filter(Boolean).join(', '), qty + ' ' + unit, text(root, 'NOTE')];
  const corner = document.querySelector('#SP tbody tr');
  if (corner) {
    document.querySelector('#SP > h3').id = 'corner';
    row.forEach((value, i) => { corner.cells[i].textContent = value; });
  } else {
    // SV включает в угловую спецификацию только кабели и трубы.
    // Без вида SP показываем строку отдельно от состава листа.
    const example = el('details', null, document.getElementById('spec'), 'corner-example');
    el('summary', 'Образец строки угловой спецификации', example);
    el('p', 'Вид SP для этого элемента не задан. Образец показывает заполнение полей при включении в принципиальную схему.', example);
    table(example, ['Обозначение', 'Наименование', 'Количество', 'Примечание'], [row]);
  }
  return mark;
}

function appliesTo(pattern, mark) {
  if (pattern === '01.00–03.00') return /\.0[123]\.00$/.test(mark);
  if (pattern === '01.00–08.00') return /\.0[1-8]\.00$/.test(mark);
  if (pattern === '05.00–06.00') return /\.0[56]\.00$/.test(mark);
  if (pattern === 'ПВТ20-RS') return mark.startsWith(pattern + '.');
  if (['01.10', '04.00', '03.ПЧ', '04.ПЧ'].includes(pattern)) return mark.endsWith('.' + pattern);
  return pattern.length === mark.length && Array.from(pattern).every((c, i) =>
    c === mark[i] || (/[хx]/i.test(c) && /\d/.test(mark[i])));
}

// Подключаем расширения после загрузки object-view.js, до первого render().
// Эта функция вызывается один раз при чтении выбранного XML.
function connectViewer() {
  // Поля object-view перечитываются при каждом change. Проверяем значения
  // до передачи их обработчику просмотрщика, в том числе при очистке поля.
  document.getElementById('content').addEventListener('change', event => {
    const input = event.target;
    if (!input.matches('#general .params input')) return;
    const index = [...document.querySelectorAll('#general .params .form-control')].indexOf(input);
    const field = children(original, 'var')[index];
    if (field?.id === 'QTY' && (!Number.isSafeInteger(input.valueAsNumber) || input.valueAsNumber < 1)) {
      input.value = values.QTY;
    }
    if (field?.id === 'POS') input.value = input.value.trim() || values.POS;
  }, true);
  const layout = window.layoutDevices;
  window.layoutDevices = svg => {
    for (const device of svg.querySelectorAll('Device[source-box][layout="source"]')) drawSource(device, svg);
    layout(svg);
  };
  const display = window.renderDeviceReference;
  window.renderDeviceReference = (root, content, nav) => {
    document.title = root.getAttribute('Name') + ' — ОВЕН';
    const mark = showSpecifications(root);
    let current = root;
    if (root.querySelector('PROTOCOL REGISTER[model]') && root.querySelector('var[id="MARK"]')) {
      current = root.cloneNode(true);
      for (const entry of current.querySelectorAll('REGISTER[model], PARAM[model]')) {
        if (appliesTo(entry.getAttribute('model'), mark)) entry.removeAttribute('model');
        else entry.remove();
      }
      for (const group of current.querySelectorAll('GROUP')) if (!group.childElementCount) group.remove();
    }
    display(current, content, nav);
    const protocol = document.getElementById('protocol');
    if (!protocol) return;
    const heading = protocol.querySelector('h3');
    const parameters = document.getElementById('parameters');
    const analog = /^ПВТ(20|110)-/.test(mark) && !mark.includes('RS');
    if (analog) {
      heading.textContent = mark + ' · аналоговый выход';
      parameters.replaceChildren();
      el('h2', 'Параметры настройки', parameters);
      el('p', 'Для просмотра параметров Modbus выберите исполнение RS-485.', parameters);
    } else {
      heading.prepend(mark + ' · ');
      parameters.querySelector('h2').append(' · ' + mark);
    }
    if (!current.querySelector('PROTOCOL REGISTER, PARAMETERS PARAM[address]')) {
      for (const box of protocol.querySelectorAll('h3:not(:first-of-type), .ref-help, .ref-filters, .ref-pager, .ref-hint, .ref-scroll')) box.remove();
      if (current !== root && !analog) el('p', 'Для выбранного исполнения адреса не подтверждены.', protocol);
    }
    const src = current.querySelector('PROTOCOL')?.getAttribute('source');
    if (src) {
      const link = el('a', 'Источник ОВЕН', null, 'reference-source');
      link.href = src;
      heading.after(link);
    }
    if (!current.querySelector('PARAM[ram]')) {
      const help = protocol.querySelector('p.ref-help');
      if (help) help.textContent = 'Для поиска укажите адрес в HEX или часть названия.';
      const search = protocol.querySelector('input[type="search"]');
      if (search) search.placeholder = 'Адрес или название регистра';
    }
  };
}

window.addEventListener('DOMContentLoaded', () => {
  if (typeof render !== 'function' || typeof renderDeviceReference !== 'function') {
    document.getElementById('status').textContent = 'Не удалось загрузить просмотрщик pravtru. Откройте XML по ссылке выше.';
  }
});
