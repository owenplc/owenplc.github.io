'use strict';

// Запускается при работающем локальном HTTP-сервере каталога.
// Одна сессия браузера использует общий кэш внешних блоков pravtru.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');

async function inspect(entry) {
  const report = {file: entry.file, checks: 0, graphics: 0, noMap: [], errors: []};
  const views = entry.views || [];
  const pick = original.querySelector('var[id="MARK"], var[id="drive"]');
  const layouts = [...original.querySelectorAll('var[id="device_layout"] opt')];
  const marks = pick ? [...pick.querySelectorAll('opt')] : [null];
  report.marks = marks.length;

  function check(condition, message) {
    if (!condition) report.errors.push([message, {...values}]);
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function row(selector) {
    return Array.from(document.querySelector(selector)?.cells || [], cell => cell.textContent.trim());
  }
  function checkDrawing(svg, resolved, pins) {
    report.graphics++;
    const tip = svg.closest('section').id;
    const frame = svg.viewBox.baseVal;
    const box = svg.getBBox();
    check(svg.clientWidth && svg.clientHeight && box.width && box.height, tip + ' пуст');
    check(!svg.querySelector('Bl, Bl0, Device') && !/\{[\w+-]+\}/.test(svg.outerHTML), tip + ' не раскрыт');
    check(box.x >= frame.x - 0.6 && box.y >= frame.y - 0.6 &&
          box.x + box.width <= frame.x + frame.width + 0.6 &&
          box.y + box.height <= frame.y + frame.height + 0.6, tip + ' выходит за viewBox');
    const actual = [...svg.querySelectorAll('circle[pin]')].map(e => e.getAttribute('pin')).sort();
    if (!pins[tip]) pins[tip] = actual;
    check(same(pins[tip], actual), tip + ' при смене компоновки изменились клеммы');
    const device = resolved.querySelector('svg[tip="' + tip + '"] Device');
    if (device) {
      const expected = [...device.querySelectorAll('Pin')].map(e => e.getAttribute('n')).sort();
      check(same(actual, expected), tip + ' клеммы расходятся с Device');
    }
  }

  check(!document.querySelector('.text-danger') && document.querySelectorAll('.drawing svg').length === views.length &&
        document.querySelector('#spec tbody tr'), 'Исходный вид');
  if (values.pins === 'auto') check(!document.querySelector('.drawing [pin="ETH"]'), 'Режим auto');
  for (const choice of marks) {
    if (pick) values[pick.id] = choice.getAttribute('value');
    const mark = choice?.getAttribute('data-art') || choice?.getAttribute('value') || text(original, 'MARK');
    const pins = {};
    for (const opt of layouts.length ? layouts : [null]) {
      if (opt) values.device_layout = opt.getAttribute('value');
      if ('pins' in values) values.pins = '*';
      values.POS = 'X12';
      values.QTY = '3';
      await render();
      const resolved = original.cloneNode(true);
      apply(resolved, deviceOptions(original, values));
      const name = text(resolved, 'SNAME');
      const props = children(resolved, 'PRM').map(n => n.textContent.trim()).filter(Boolean);
      const general = row('#spec > .table-wrap tbody tr');
      const corner = row(views.includes('SP') ? '#SP tbody tr' : '#spec details.corner-example tbody tr');
      check(mark && name && !general.join('').includes('{') &&
            same(general, ['X12', [name, ...props].join(', '), mark, 'ОВЕН', 'шт', '3']), 'Общая спецификация');
      check(!corner.join('').includes('{') &&
            same(corner, ['X12', name + ', ' + mark, '3 шт', text(resolved, 'NOTE')]), 'Угловая спецификация');
      if (!views.includes('SP')) check(!document.querySelector('#SP tbody tr'), 'Лишняя строка SP');
      check(!document.querySelector('.text-danger'), 'Ошибка просмотрщика');
      const drawings = [...document.querySelectorAll('.drawing svg')];
      const tips = drawings.map(svg => svg.closest('section').id);
      check(same(views.slice().sort(), tips.sort()), 'Список схем');
      for (const svg of drawings) checkDrawing(svg, resolved, pins);
      const protocol = document.getElementById('protocol');
      check(!!entry.modbus === !!protocol && !!entry.modbus === !!document.getElementById('parameters'), 'Modbus');
      if (entry.registers && !protocol?.querySelector('.ref-pager')) {
        report.noMap.push(mark);
        check(/^(ПВТ(20|110)-)/.test(mark) && !mark.includes('RS') ||
              mark.startsWith('СУНА-121.') && /\.0[09]\.00$/.test(mark) ||
              mark.startsWith('КТР-121.') && !mark.endsWith('.01.10'), 'Отсутствует карта');
      } else if (original.querySelector('REGISTER[model]')) {
        const masks = [...original.querySelectorAll('REGISTER[model]')];
        const expected = masks.filter(r => appliesTo(r.getAttribute('model'), mark)).length;
        const counter = protocol.querySelector('[role=status]')?.textContent;
        check(expected > 0 && counter?.endsWith(' ' + expected), 'Состав карты исполнения');
      }
      check(document.documentElement.scrollWidth <= innerWidth, 'Ширина страницы');
      report.checks++;
    }
  }
  return report;
}

async function main() {
  const baseURL = process.argv[2] || 'http://127.0.0.1:8000/';
  const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'chrome'});
  try {
    const context = await browser.newContext({baseURL, viewport: {width: 1250, height: 860}});
    const pages = await Promise.all(Array.from({length: 4}, () => context.newPage()));
    const catalogPage = pages[0];
    await catalogPage.goto('index.html');
    const entries = await catalogPage.evaluate(() =>
      catalog.flatMap(g => g.sections.flatMap(s => s.items.flatMap(item => item.xml))));
    assert(entries.length > 0);
    assert.equal(await catalogPage.locator('.filename').count(), entries.length);
    for (const [anchor, selected] of [
      ['spec', entries],
      ['corner', entries.filter(e => e.views?.includes('SP'))],
      ['protocol', entries.filter(e => e.modbus)],
      ['parameters', entries.filter(e => e.modbus)]
    ]) {
      assert.equal(await catalogPage.locator('a[href$="#' + anchor + '"]').count(), selected.length);
    }
    const results = [];
    await Promise.all(pages.map(async (page, index) => {
      for (let i = index; i < entries.length; i += pages.length) {
        const entry = entries[i];
        await page.goto('View.html?name=' + entry.file);
        await page.waitForFunction(() => document.getElementById('status')?.textContent !== 'Загрузка…');
        const status = await page.locator('#status').allTextContents();
        assert.equal(status.length, 0, entry.file + ' ' + status.join(' '));
        results[i] = await page.evaluate(inspect, entry);
      }
    }));
    const failed = results.filter(r => r.errors.length);
    if (failed.length) console.error(JSON.stringify(failed.slice(0, 5), null, 2));
    assert.equal(failed.length, 0, 'Есть ошибки отображения');
    const sum = key => results.reduce((total, r) => total + r[key], 0);
    console.log('XML', results.length, 'исполнений', sum('marks'), 'проверок', sum('checks'), 'SVG', sum('graphics'));
    for (const r of results) if (r.noMap.length) console.log(r.file, 'без карты', r.noMap.length);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
