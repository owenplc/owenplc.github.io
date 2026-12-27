'use strict';

const $ = selector => document.querySelector(selector);
const node = (tag, text, cls) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (cls) element.className = cls;
  return element;
};
const link = (text, url, cls) => {
  const a = node('a', text, cls);
  a.href = url;
  return a;
};
const library = 'https://pravtru.github.io/';
const view = key => library + 'View.html?name=' + encodeURIComponent(key);
const xml = key => library + encodeURIComponent(key) + '.xml';
const components = {
  Dev: 'Корпус прибора', Trm: 'Клемма прибора', XT1: 'Клеммник',
  P24: 'Питание 24 В', P230: 'Питание 230 В',
  DI: 'Дискретные входы', DR: 'Релейные выходы', DT: 'Транзисторные выходы',
  AI: 'Аналоговые входы', AO: 'Аналоговые выходы',
  R485: 'Интерфейс RS-485', Eth: 'Группа Ethernet', EthP: 'Порт Ethernet',
  PriborSA: 'Прибор на схеме автоматизации', NO: 'Замыкающий контакт',
  PrQ: 'Выходной контакт реле', Post_SA3: 'Пост управления', Font: 'Шрифт и стили'
};
for (const [file, name] of Object.entries(components)) {
  const row = node('div');
  row.append(link(name, file === 'Font' ? xml(file) : view(file)), link(file + '.xml', xml(file)));
  $('#components').append(row);
}
$('#shared').onclick = () => $('dialog').showModal();

// Сравниваем марки без разделителей и с учётом похожих символов двух алфавитов.
const lookalikes = {a:'а', b:'в', c:'с', e:'е', ё:'е', h:'н', k:'к', m:'м',
  o:'о', p:'р', t:'т', x:'х', y:'у', '₂':'2'};
const normalize = value => value.toLowerCase().replace(/[abcehkmoptxyё₂]/g, c => lookalikes[c])
  .replace(/[^a-zа-я0-9]/g, '');

const q = $('#q');
const display = $('#display');
const mobile = $('#mobile');
const list = $('#list');
const params = new URLSearchParams(location.search);
let selected = catalog.some(g => g.id === params.get('section')) ? params.get('section') : '';
q.value = params.get('q') || '';
if ([...display.options].some(o => o.value === params.get('display'))) display.value = params.get('display');

// При открытии с диска браузер запрещает fetch соседних файлов.
const fromDisk = location.protocol === 'file:';
const publicCopies = new Set(['PR200', 'PR205', 'Modul_MK110', 'BKK1_220', 'DS1', 'RD55', 'PD100_DI']);
function matchesView(item) {
  const filter = display.value;
  const drawings = item.xml.filter(x => x.views);
  if (filter === 'all') return true;
  if (filter === 'spec') return !drawings.length;
  if (filter === 'graphic') return !!drawings.length;
  if (filter === 'modbus') return item.xml.some(x => x.modbus);
  if (filter === 'registers') return item.xml.some(x => x.registers);
  return drawings.some(x => x.views.includes(filter));
}
const all = {id: '', title: 'Все разделы'};
const filters = [all, ...catalog].map(group => {
  const button = node('button');
  const number = node('span');
  button.append(node('span', group.title), number);
  button.onclick = () => selectSection(group.id);
  $('#sections').append(button);
  const option = new Option(group.title, group.id);
  mobile.add(option);
  return {group, button, number, option};
});

function selectSection(id) {
  selected = id;
  update();
  if ($('.tools').getBoundingClientRect().top < 0) $('.tools').scrollIntoView();
}
mobile.onchange = () => selectSection(mobile.value);

function disclosure(title) {
  const details = node('details');
  details.append(node('summary', title));
  return details;
}

function itemRow(item) {
  const row = node('tr');
  const model = node('th');
  model.scope = 'row';
  const product = link(item.model, item.url, 'external model');
  product.title = item.url.includes('.pdf') ? 'Публикация ОВЕН (PDF)' : 'Открыть на сайте ОВЕН';
  model.append(product);
  if (item.modifications) {
    model.append(link('Модификации', item.url + '/modifications', 'external options-link'));
  }
  const about = node('td', item.name);
  if (item.models) about.append(node('small', item.models));
  const options = Object.entries(item.links || {});
  const total = options.length + (item.variants?.length || 0);
  if (total) {
    const details = disclosure((item.types ? 'Типоисполнения' : 'Исполнения') + ' · ' + total);
    const variants = node('div', '', 'variants');
    for (const [mark, url] of options) variants.append(link(mark, url, 'external'));
    for (const mark of item.variants || []) variants.append(node('span', mark));
    details.append(variants);
    about.append(details);
  }
  const sources = node('td', '', 'sources');
  for (const {file, mark, views, modbus} of item.xml) {
    const entry = node('div');
    entry.append(link(file + '.xml', file + '.xml', 'filename'));
    if (mark) entry.append(node('small', mark));
    if (!fromDisk) {
      const url = 'View.html?name=' + file;
      if (views) entry.append(link('Схемы', url, 'preview'));
      for (const tip of views || []) {
        entry.append(link(tip, url + '#' + tip, 'tip'));
      }
      const specs = node('div', '', 'reference');
      specs.append(link('Спецификация', url + '#spec'));
      if (views?.includes('SP')) specs.append(link('Угловая', url + '#corner'));
      entry.append(specs);
      if (modbus) {
        const refs = node('div', '', 'reference');
        const protocol = link('Modbus', url + '#protocol');
        protocol.title = modbus;
        refs.append(protocol, link('Параметры', url + '#parameters'));
        entry.append(refs);
      }
    } else if (views) {
      if (publicCopies.has(file)) entry.append(link('Схема ↗', view(file), 'preview'));
      entry.append(node('span', views.join(' · '), 'tip'));
    }
    if (fromDisk && modbus) entry.append(node('small', modbus));
    sources.append(entry);
  }
  row.append(model, about, sources);
  return row;
}

const entries = [];
const table = node('table');
table.setAttribute('aria-label', 'Элементы оборудования ОВЕН');
const heading = table.createTHead().insertRow();
for (const label of ['Модель или серия', 'Назначение', 'XML и схемы']) {
  const th = node('th', label);
  th.scope = 'col';
  heading.append(th);
}
list.append(table);
for (const group of catalog) {
  for (const section of group.sections) {
    const body = table.createTBody();
    const label = node('th');
    label.colSpan = 3;
    label.scope = 'rowgroup';
    label.append(section.title);
    body.insertRow().append(label);
    const rows = section.items.map(item => {
      const row = itemRow(item);
      body.append(row);
      const words = [group.title, section.title, item.model, item.name, item.models,
        ...Object.keys(item.links || {}), ...(item.variants || []),
        ...item.xml.flatMap(x => [x.file, x.mark, x.modbus])];
      const index = words.filter(Boolean).map(normalize).join(' ');
      const variants = [...row.querySelectorAll('.variants > *')].map(element => ({
        element, code: normalize(element.textContent)
      }));
      return {row, item, index, variants};
    });
    entries.push({group, body, rows});
  }
}

function update() {
  const terms = q.value.trim().replace(/\.xml$/i, '').split(/\s+/).map(normalize).filter(Boolean);
  const mark = normalize(q.value);
  const counts = Object.fromEntries(filters.map(({group}) => [group.id, 0]));
  for (const {group, body, rows} of entries) {
    let count = 0;
    for (const {row, item, index, variants} of rows) {
      const matches = matchesView(item) && terms.every(t => index.includes(t));
      row.hidden = !matches;
      if (!matches) continue;
      count++;
      if (variants.length) {
        const details = variants[0].element.closest('details');
        let reveal = false;
        for (const {code, element} of variants) {
          const hit = mark.length >= 4 && code.includes(mark) && !normalize(item.model).includes(mark);
          element.classList.toggle('match', hit);
          reveal ||= hit;
        }
        if (reveal || details.dataset.revealed) details.open = reveal;
        if (reveal) details.dataset.revealed = '1';
        else delete details.dataset.revealed;
      }
    }
    counts[group.id] += count;
    counts[''] += count;
    body.hidden = count === 0 || (selected !== '' && group.id !== selected);
  }
  for (const {group, button, number, option} of filters) {
    number.textContent = counts[group.id];
    button.setAttribute('aria-pressed', group.id === selected);
    option.text = group.title + ' (' + counts[group.id] + ')';
    if (group.id === selected) $('#current').textContent = group.title;
  }
  mobile.value = selected;
  $('#count').textContent = 'Позиций · ' + counts[selected];
  $('#empty').hidden = counts[selected] !== 0;
  list.hidden = !$('#empty').hidden;
  $('.reset').hidden = !selected && !q.value && display.value === 'all';
  if (/^https?:$/.test(location.protocol)) {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({section:selected, q:q.value, display:display.value === 'all' ? '' : display.value})) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(null, '', url);
  }
}
q.oninput = update;
display.onchange = update;
for (const reset of document.querySelectorAll('.reset')) {
  reset.onclick = () => {
    q.value = '';
    display.value = 'all';
    selectSection('');
    q.focus();
  };
}
update();
