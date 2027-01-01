// Plays the maps, the graphs, the population, the industries and the neighbors
// of web/dist in headless Chrome, as an iPhone with touch, and measures the
// frames while the page of the maps shows. Refer to ../stage4.md.
//
// node check_stats.cjs <web/dist> <output folder for the screenshots> [quick]
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const [dist, output, quick] = process.argv.slice(2);
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const number = (value) => value.toLocaleString('en-US');

// ---- the colors of ../stage4.md ----

const [LAND, WATER, INK, WITHOUT, WITH] = ['#ECEAE2', '#C3D9E6', '#2B3947', '#E0661B', '#2A66B8'];
const BAD = ['#F2A65A', '#E07B28', '#BB5510', '#8C3A08', '#5C2304'];
const PLAIN = ['#84B1EA', '#5189D6', '#2A66B8', '#0F458C', '#072B5C'];
const levels = (steps, others = {}) => ({ ...Object.fromEntries(Array.from({ length: 15 }, (_, at) => [at + 1, steps[Math.floor(at / 3)]])), ...others });
// Chrome blends the outermost tiles with their edge: a step or two of 255
const same = (one, other) => [1, 3, 5].every((at) => Math.abs(parseInt(one.slice(at, at + 2), 16) - parseInt(other.slice(at, at + 2), 16)) <= 2);
const marked = (color) => ({ 1: color });
const MAPS = [
  ['建物', { 1: WATER, 2: '#B3421A', 3: '#5E9E62', 4: '#4A5663' }],
  ['区画', { 1: '#93D0A4', 2: '#1B8F43', 3: '#9DBBF0', 4: '#1F5FD0', 5: '#F6D28A', 6: '#E39A00', 7: '#C2337F', 8: INK, 9: '#12A5C9' }],
  ['道路', marked(INK)],
  ['線路', marked(INK)],
  ['交通量', levels(BAD, { 16: '#A9B3BB' })],
  ['電気', { 1: WITHOUT, 2: WITH, 3: INK }],
  ['水道', { 1: WITHOUT, 2: WITH, 3: INK }],
  ['人口密度', levels(PLAIN)],
  ['人口の増減', { 1: WITHOUT, 2: WITH }],
  ['犯罪', levels(BAD)],
  ['警察の力', levels(PLAIN)],
  ['警察署', marked(WITH)],
  ['汚染', levels(BAD)],
  ['地価', levels(PLAIN)],
  ['消防の力', levels(PLAIN)],
  ['消防署', marked(WITH)],
  ['学校', marked(WITH)],
  ['大学', marked(WITH)],
];
const [LOW_LAND, HIGH_LAND] = ['#E9E3CF', '#A08B5F'];
const mix = (part) => `#${[1, 3, 5].map((at) => [LOW_LAND, HIGH_LAND].map((color) => parseInt(color.slice(at, at + 2), 16))).map(([a, b]) => Math.round(a + (b - a) * part).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
for (let height = 0; height < 32; height++) MAPS[0][1][16 + height] = mix(height / 31);

// ---- the values of the graphs ----

const GRAPHS = ['人口', '住宅', '商業', '工業', '交通量', '汚染', '地価', '犯罪', '電気の余り', '水の余り', '寿命', '教育', '失業率', '国の生産', '国の人口', '国の金利'];
const UNITS = { 0: '人', 1: '人', 2: '人', 3: '人', 8: '%', 9: '%', 10: '年', 12: '%', 15: '%' };
/** A number with 万 or 億. */
const parse = (text) => {
  const [, value, unit] = text.replaceAll(',', '').match(/^([\d.]+)(万|億)?/);
  return Math.round(Number(value) * (unit === '億' ? 1e8 : unit === '万' ? 1e4 : 1));
};
const PERIODS = [['1年', 'year', 1], ['10年', 'decade', 6], ['100年', 'century', 60]];

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const problems = [];
  let where = '';
  const check = (ok, text) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${where} ${text}`);
    if (!ok) problems.push(`${where} ${text}`);
  };

  const openPage = async (size, density, name, font = 'smooth') => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    await context.addInitScript((font) => localStorage.getItem('oldcity2k') || localStorage.setItem('oldcity2k', JSON.stringify({ font, meter: false })), font);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (message) => problems.push(`console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`HTTP ${response.status()} ${response.url()}`));
    const ready = () => page.waitForFunction(() => document.documentElement.dataset.state, null, { timeout: 60000 });
    await page.goto(base);
    await ready();
    const own = {
      page,
      context,
      reload: async () => {
        await page.reload();
        await ready();
        await wait(400);
      },
      press: async (label) => {
        await page.getByRole('button', { name: label, exact: true }).first().tap();
        await wait(300);
      },
      title: async () => ((await page.locator('#sheet.open').count()) ? page.locator('#sheet h2').textContent() : ''),
      info: async (id) => {
        if (await own.title()) await own.press('閉じる');
        await page.locator('.tab').last().tap();
        await wait(300);
        await page.locator(`.menu-entry[data-page="${id}"]`).tap();
        await wait(450);
      },
      pick: async (label) => {
        await page.getByRole('radio', { name: label, exact: true }).tap();
        await wait(120);
      },
      engine: (name, ...values) => page.evaluate(([name, values]) => window.oldcity2k.engine[name](...values), [name, values]),
      status: () => page.evaluate(() => ({ ...window.oldcity2k.status })),
      pause: () => page.evaluate(() => window.oldcity2k.engine.setSpeed(1)),
      /** Let the days pass in one call, and answer what the city asks. */
      days: (count) =>
        page.evaluate((count) => {
          const { engine } = window.oldcity2k;
          const end = engine.status().ageInDays + count;
          engine.setSpeed(5);
          for (let turn = 0; turn < 400000 && engine.status().ageInDays < end; turn++) {
            engine.advance(50, performance.now() + turn * 50);
            if (engine.status().question) engine.answer(false);
          }
          engine.setSpeed(1);
          return engine.status().ageInDays;
        }, count),
      facts: () => page.locator('#sheet .facts dd').allTextContents(),
      fits: async (what) => {
        const bad = await page.evaluate(() => {
          const seen = [...document.querySelectorAll('button, button *, h1, h2, h3, p, b, small, span, output, dt, dd, input')].filter((part) => {
            const box = part.getBoundingClientRect();
            return part.offsetParent && box.width && getComputedStyle(part).visibility === 'visible';
          });
          const cut = seen.filter((part) => part.textContent.trim() && part.clientWidth && part.scrollWidth > part.clientWidth + 1);
          // a finger moves the row of chips
          const wide = seen.filter((part) => !part.closest('.chips') && (part.getBoundingClientRect().right > innerWidth + 0.5 || part.getBoundingClientRect().left < -0.5));
          const small = seen.filter((part) => part.matches('button:not(.corner), input') && Math.min(part.offsetWidth, part.offsetHeight) < 44);
          const lines = [...document.querySelectorAll('.rate-head, .sums > div, .facts, .neighbor, .industry-tax, .age, .age .amount-bar, .legend')].filter((line) => line.offsetParent && line.scrollWidth > line.clientWidth + 1);
          // the letters of the graph
          const plot = document.querySelector('.graph svg')?.getBoundingClientRect();
          const letters = plot ? [...document.querySelectorAll('.graph text')].filter((text) => { const box = text.getBoundingClientRect(); return box.left < plot.left - 1 || box.right > plot.right + 1 || box.bottom > plot.bottom + 1; }) : [];
          const boxes = [...document.querySelectorAll('.graph text')].map((text) => [text, text.getBoundingClientRect()]);
          const over = boxes.filter(([, one], at) => boxes.some(([, other], own) => own > at && one.left < other.right + 2 && other.left < one.right + 2 && one.top < other.bottom - 3 && other.top < one.bottom - 3)).map(([text]) => text);
          return [...cut, ...wide, ...small, ...lines, ...letters, ...over].map((part) => `${part.tagName} ${part.textContent.slice(0, 24)}`);
        });
        check(bad.length === 0, `${what}: no text is cut and no button is small ${bad.join(' | ')}`);
      },
      shot: async (picture) => {
        await page.waitForFunction(() => window.oldcity2k.map.complete, null, { timeout: 20000 });
        await wait(350);
        await page.screenshot({ path: path.join(output, `stats-${name}-${picture}.png`) });
      },
      /** The color of the middle of each tile, and its value. */
      tiles: (kind) =>
        page.evaluate((kind) => {
          const { engine } = window.oldcity2k;
          const canvas = document.querySelector('.whole-map canvas');
          // from a copy, so that the page's own canvas stays as it is
          const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
          const context = copy.getContext('2d', { willReadFrequently: true });
          context.drawImage(canvas, 0, 0);
          const { data, width } = context.getImageData(0, 0, canvas.width, canvas.height);
          const [values, ground, edge] = [engine.dataMap(kind), engine.dataMap(0), engine.status().edge];
          const half = canvas.width / edge / 2;
          const colors = [];
          for (let x = 0; x < edge; x++) for (let y = 0; y < edge; y++) {
            const at = (Math.floor(((x + y + 1) * half) / 2) * width + Math.floor((x - y + edge) * half)) * 4;
            colors.push(`#${[0, 1, 2].map((part) => data[at + part].toString(16).padStart(2, '0')).join('')}`.toUpperCase());
          }
          return { colors, values: [...values], ground: [...ground] };
        }, kind),
    };
    return own;
  };

  for (const [name, size, density, font] of [
    ['page', { width: 393, height: 736 }, 3, 'smooth'],
    ['small', { width: 375, height: 549 }, 2, 'smooth'],
    ['page-dots', { width: 393, height: 736 }, 3, 'pixel'],
    ['small-dots', { width: 375, height: 549 }, 2, 'pixel'],
  ]) {
    where = name;
    const own = await openPage(size, density, name, font);
    const { page } = own;
    await own.press('見本の都市で始める');
    await own.pause();
    // the same months in each run; the sample begins in 2055
    await own.days(1000 / 4);

    // the funds
    await page.locator('#funds').tap();
    await wait(350);
    check((await own.title()) === '予算' && (await page.locator('.rate').count()) >= 3, `the funds open: ${await own.title()}`);
    await own.press('戻る');
    check((await own.title()) === '情報', 'and the arrow goes to the list');
    await own.fits('the bar');

    // ---- maps ----
    await own.info('maps');
    check((await own.title()) === '地図', 'the maps open');
    const pictures = new Set();
    for (const [kind, [label, colors]] of MAPS.entries()) {
      await own.pick(label);
      const { colors: seen, values, ground } = await own.tiles(kind);
      const wrong = seen.flatMap((color, at) => (same(color, (colors[values[at]] ?? (ground[at] === 1 ? WATER : LAND)).toUpperCase()) ? [] : [`${Math.floor(at / 128)},${at % 128}: value ${values[at]} is ${color}`]));
      pictures.add(seen.join(''));
      check(wrong.length === 0, `${label}: the colors of ${seen.length} tiles are those of the ${new Set(values).size} values ${wrong.slice(0, 3).join(' | ')}`);
      const chip = await page.getByRole('radio', { name: label, exact: true }).boundingBox();
      await wait(350);
      if (kind % 6 === 5) check(chip !== null && (await page.evaluate((label) => { const box = [...document.querySelectorAll('.chips button')].find((part) => part.textContent === label).getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth; }, label)), `${label}: its button is on the screen`);
      await own.fits(label);
      if ([1, 4, 5, 13].includes(kind)) await own.shot(`map-${{ 1: 'zones', 4: 'traffic', 5: 'power', 13: 'value' }[kind]}`);
    }
    check(pictures.size === 18, `the 18 kinds give ${pictures.size} pictures`);
    await own.pick('建物');
    await wait(400);
    await own.shot('map-structures');

    // the frame, and a finger on the small map
    const looks = () =>
      page.evaluate(() => {
        const { engine, camera, status } = window.oldcity2k;
        const [canvas, frame, sheet, bar] = ['.whole-map canvas', '.seen', '#sheet', '#bar'].map((part) => document.querySelector(part).getBoundingClientRect());
        const middle = (bar.bottom + sheet.top) / 2;
        const tile = engine.tileAt(...camera.toCity(innerWidth / 2, middle));
        const spot = (x, y) => [canvas.left + ((x - y + status.edge) * canvas.width) / status.edge / 2, canvas.top + ((x + y + 1) * canvas.height) / status.edge / 2];
        return {
          tile,
          open: document.querySelector('#sheet h2').textContent,
          frame: [frame.left, frame.top, frame.right, frame.bottom],
          // the picture is 32 large pixels of the city wide for each tile
          wide: ((innerWidth / camera.zoom) * canvas.width) / (status.edge * 32),
          high: (((sheet.top - bar.bottom) / camera.zoom) * canvas.width) / (status.edge * 32),
          spot: tile && spot(tile.x, tile.y),
        };
      });
    const framed = async (what) => {
      await wait(350);
      const { tile, frame, wide, high, spot } = await looks();
      const [middleX, middleY] = [(frame[0] + frame[2]) / 2, (frame[1] + frame[3]) / 2];
      const off = Math.max(Math.abs(middleX - spot[0]), Math.abs(middleY - spot[1]));
      check(off < 3 && Math.abs(frame[2] - frame[0] - wide) < 1.5 && Math.abs(frame[3] - frame[1] - high) < 1.5, `${what}: the frame lies around tile ${tile.x},${tile.y} of the middle, ${off.toFixed(1)} px off, ${wide.toFixed(0)}x${high.toFixed(0)} px`);
    };
    await framed('the first place');
    for (const [x, y] of [[40, 70], [90, 60], [64, 20], [20, 64]]) {
      const at = await page.evaluate(([x, y]) => {
        const box = document.querySelector('.whole-map canvas').getBoundingClientRect();
        return [box.left + ((x - y + 128) * box.width) / 256, box.top + ((x + y + 1) * box.height) / 256];
      }, [x, y]);
      await page.touchscreen.tap(...at);
      await wait(200);
      const { tile, open } = await looks();
      check(tile && Math.abs(tile.x - x) <= 2 && Math.abs(tile.y - y) <= 2 && open === '地図' && (await own.title()) === '地図', `a tap on ${x},${y} of the small map: the large map shows ${tile?.x},${tile?.y}, the sheet stays`);
      await framed(`tile ${x},${y}`);
    }
    await own.press('縮小');
    await own.press('縮小');
    await framed('a lower zoom');
    // a finger on the large map
    const before = await looks();
    const client = await own.context.newCDPSession(page);
    const touch = (type, x, y) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', 150, 100);
    for (let step = 1; step <= 6; step++) await touch('touchMove', 150 - step * 10, 100);
    await wait(120);
    await touch('touchEnd');
    const after = await looks();
    check((await own.title()) === '地図' && (after.tile.x !== before.tile.x || after.tile.y !== before.tile.y), `a finger moves the large map and the sheet stays: ${before.tile.x},${before.tile.y} -> ${after.tile.x},${after.tile.y}`);
    await framed('after the move');
    // the speeds do not close it either
    await own.press('速さを選ぶ');
    const calls = await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      window.drawn = 0;
      const read = engine.dataMap;
      engine.dataMap = (kind) => (window.drawn++, read.call(engine, kind));
      return engine.status().month;
    });
    await own.press('最速');
    await page.waitForFunction((month) => window.oldcity2k.status.month !== month, calls, { timeout: 60000 });
    await wait(300);
    check((await own.title()) === '地図' && (await page.evaluate(() => window.drawn)) >= 1, `a new month draws the small map again (${await page.evaluate(() => window.drawn)} readings)`);
    await own.pause();
    await page.evaluate(() => delete window.oldcity2k.engine.dataMap);
    await wait(300);
    if (await page.locator('#sheet.fixed').count()) await own.press('この予算で進める');
    if ((await own.title()) !== '地図') await own.info('maps');
    await page.touchscreen.tap(60, 90);
    await wait(350);
    check((await own.title()) === '', 'a tap on the large map closes the sheet');

    // ---- graphs ----
    await own.info('graphs');
    const graph = () =>
      page.evaluate(() => ({
        date: document.querySelector('.graph-head small').textContent,
        value: document.querySelector('.graph-head b').textContent,
        ends: [...document.querySelectorAll('.graphs .sums b')].map((part) => part.textContent),
        points: (document.querySelector('.graph .line')?.getAttribute('points') ?? '').split(' ').filter(Boolean).map((point) => point.split(',').map(Number)),
        dots: document.querySelectorAll('.graph .dot').length,
        lines: [...document.querySelectorAll('.graph .grid, .graph .base')].map((line) => Number(line.getAttribute('y1'))),
        labels: [...document.querySelectorAll('.graph text')].map((text) => [text.textContent, Number(text.getAttribute('y'))]),
        text: document.querySelector('.graph').innerHTML,
      }));
    const follows = async (index, [button, key, months], values, dayOfCity) => {
      const shown = await graph();
      const count = Math.min(values.length, Math.floor((Math.floor((dayOfCity - 21) / 25)) / months) + 1);
      const own = values.slice(0, count);
      const factor = index === 14 ? 1000 : 1;
      const [low, high] = [shown.lines[0], shown.lines[shown.lines.length - 1]];
      const ticks = shown.labels.slice(0, shown.lines.length).map(([text]) => parse(text) / factor);
      const [first, last] = [ticks[0], ticks[ticks.length - 1]];
      const off = Math.max(...own.map((value, at) => Math.abs(low + ((value - first) / (last - first)) * (high - low) - (shown.points[at]?.[1] ?? 1e9))));
      const texts = index === 14 ? parse(shown.value) === own[0] * 1000 : shown.value === number(own[0]) + (UNITS[index] ?? '');
      const ends = [Math.max(...own), Math.min(...own)].map((value) => value * factor).join() === shown.ends.map(parse).join();
      return { ok: texts && ends && shown.points.length === count && off < 0.2 && !/NaN|Infinity/.test(shown.text), text: `${GRAPHS[index]} ${button}: ${shown.date} ${shown.value}, ${shown.ends.join(' to ')}, ${shown.points.length} points, ${off.toFixed(2)} px off, axis ${shown.labels.slice(0, shown.lines.length).map(([text]) => text).join(' ')}` };
    };
    const history = await own.engine('graphs');
    const { ageInDays } = await own.status();
    for (const period of PERIODS) {
      await own.pick(period[0]);
      for (const [index, label] of GRAPHS.entries()) {
        await own.pick(label);
        const { ok, text } = await follows(index, period, history[index][period[1]], ageInDays);
        check(ok, text);
      }
      await own.fits(`graphs of ${period[0]}`);
      await own.pick('人口');
      await wait(400);
      await own.shot(`graph-${period[1]}`);
    }
    await own.pick('交通量');
    await own.fits('graph');
    // a finger on the graph shows an older value
    await own.pick('10年');
    await own.pick('人口');
    const plot = await page.locator('.graph svg').boundingBox();
    const { points } = await graph();
    await page.locator('.graph svg').dispatchEvent('pointerdown', { clientX: plot.x + points[3][0], clientY: plot.y + 60, pointerId: 5, bubbles: true });
    const touched = await graph();
    check(touched.value === `${number(history[0].decade[3])}人` && touched.points.length === points.length, `a finger on the graph: ${touched.date} ${touched.value}`);
    await page.locator('.graph svg').dispatchEvent('pointerup', { pointerId: 5, bubbles: true });
    check((await graph()).value === `${number(history[0].decade[0])}人`, 'and the newest one after it');

    // ---- population ----
    await own.info('population');
    const people = await own.engine('population');
    const facts = await own.facts();
    check(facts.join('|') === [`${number((await own.status()).population)}人`, `${number(people.zones)}人`, `${number(people.arcologies)}人`, `${people.workforcePercent}%`, `${people.workforceLifeExpectancy}年`, String(people.workforceEducation)].join('|'), `population: ${facts.join(' ')}`);
    const ages = await page.evaluate(() => [...document.querySelectorAll('.age')].map((row) => [row.firstChild.textContent, row.querySelector('b').textContent, row.querySelector('i').getBoundingClientRect().width]));
    const top = Math.max(...people.cohorts.map(({ residents }) => residents));
    const widest = Math.max(...ages.map(([, , width]) => width));
    check(ages.length === 20 && ages.every(([, count, width], at) => count === number(people.cohorts[at].residents) && Math.abs(width / widest - people.cohorts[at].residents / top) < 0.01), `20 ages with their numbers and bars: ${ages[0].slice(0, 2)}, ${ages[19].slice(0, 2)}`);
    await own.fits('population');
    await own.shot('population');

    // ---- industries ----
    await own.info('industries');
    const industries = await own.engine('industries');
    const whole = industries.items.reduce((sum, { share }) => sum + share, 0);
    const rows = await page.evaluate(() => [...document.querySelectorAll('.industry')].map((row) => [row.querySelector('b').textContent, row.querySelector('.amount').textContent, row.querySelector('.demand').textContent, row.querySelector('output').textContent, row.querySelector('.amount-bar i').getBoundingClientRect().width / row.querySelector('.amount-bar').getBoundingClientRect().width]));
    check(rows.length === 11 && rows.every(([, share, demand, tax, width], at) => { const item = industries.items[at]; return share === `${((item.share * 100) / whole).toFixed(1)}%` && demand === `国の需要 ${item.demand}` && tax === `${item.tax}%` && Math.abs(width - item.share / whole) < 0.01; }), `11 industries: ${rows.map((row) => row.slice(0, 2).join(' ')).join(', ')}`);
    await own.fits('industries');
    await own.shot('industries');
    const estimate = (await own.engine('budget')).estimate;
    const add = page.getByRole('button', { name: '繊維の税を上げる' });
    await add.tap();
    await add.tap();
    await page.getByRole('button', { name: '自動車の税を下げる' }).tap();
    await wait(200);
    const taxed = (await own.engine('industries')).items.map(({ tax }) => tax);
    check(taxed[1] === industries.items[1].tax + 2 && taxed[5] === industries.items[5].tax - 1 && (await page.locator('.industry[data-industry="1"] output').textContent()) === `${taxed[1]}%`, `the taxes change: ${taxed}`);
    check((await own.engine('budget')).estimate === estimate, 'the estimate of the budget stays the same');
    for (let turn = taxed[0]; turn < 20; turn++) await page.getByRole('button', { name: '鉄鋼・鉱業の税を上げる' }).tap();
    check(await page.getByRole('button', { name: '鉄鋼・鉱業の税を上げる' }).isDisabled(), `not above ${(await own.engine('industries')).items[0].tax}%`);

    // ---- neighbors ----
    await own.info('neighbors');
    const near = await own.engine('neighbors');
    const sides = await page.evaluate(() => [...document.querySelectorAll('.neighbor')].map((row) => [Number(row.dataset.side), row.querySelector('b').textContent, row.querySelector('.amount').textContent]));
    const SIDES = ['右下', '左下', '左上', '右上'];
    check(sides.length === 4 && sides.every(([side, label, text]) => { const city = near.cities.find((known) => known.side === side); return label === SIDES[side] && text === (city.name ? `${number(city.population)}人` : '海'); }), `neighbors: ${sides.map((row) => row.slice(1).join(' ')).join(', ')}`);
    check((await own.facts())[0] === `${number(near.nationalPopulation * 1000)}人`, `the nation: ${(await own.facts())[0]}`);
    // where the sides lie on the screen
    const corners = await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      const middle = engine.tileCorners(64, 64)[0];
      return [[127, 64], [64, 127], [0, 64], [64, 0]].map(([x, y]) => { const [at] = engine.tileCorners(x, y); return `${at[1] < middle[1] ? '上' : '下'}${at[0] < middle[0] ? '左' : '右'}`; });
    });
    check(corners.join() === ['下右', '下左', '上左', '上右'].join(), `the sides on the large map: ${corners}`);
    await own.fits('neighbors');
    await own.shot('neighbors');

    // the taxes after a reload
    await own.press('閉じる');
    await page.evaluate(() => window.oldcity2k.cities.save());
    await own.reload();
    const again = (await own.engine('industries')).items.map(({ tax }) => tax);
    check(again.join() === [20, ...taxed.slice(1)].join(), `the taxes after a reload: ${again}`);
    await own.pause();
    if (await page.locator('#sheet.fixed').count()) await own.press('この予算で進める');

    // ---- a new city: no values yet ----
    await own.press('メニュー');
    await own.press('新しい都市');
    await wait(500);
    await page.getByRole('switch', { name: '海' }).tap();
    await wait(800);
    await own.press('この地形で始める');
    await wait(900);
    await own.pause();
    const fresh = await own.status();
    await own.info('graphs');
    for (const [button] of PERIODS) {
      await own.pick(button);
      const now = await graph();
      check(now.value === 'まだ値がありません' && now.points.length === 0 && now.dots === 0 && !/NaN|Infinity/.test(now.text), `a new city, day ${fresh.ageInDays}, ${button}: ${now.value}`);
    }
    await own.fits('a graph without values');
    await own.shot('graph-empty');
    await own.press('閉じる');
    for (const months of [1, 3]) {
      // the screen itself lets the days pass
      await own.press('速さを選ぶ');
      await own.press('最速');
      await page.waitForFunction((day) => window.oldcity2k.engine.status().ageInDays >= day, months * 25 - 3, { timeout: 60000 });
      await own.pause();
      await wait(300);
      const age = (await own.status()).ageInDays;
      const count = Math.floor((age - 21) / 25) + 1;
      const nation = (await own.engine('graphs'))[14].year;
      await own.info('graphs');
      await own.pick('1年');
      await own.pick('国の人口');
      const now = await graph();
      check(count >= months && now.dots === 1 && now.points.length === (count === 1 ? 0 : count) && parse(now.value) === nation[0] * 1000 && !/NaN|Infinity/.test(now.text), `day ${age}: ${now.date} ${now.value}, ${now.points.length || now.dots} values`);
      await own.press('閉じる');
    }
    await own.info('population');
    await own.fits('the population of a new city');
    await own.info('industries');
    check(!/NaN/.test(await page.locator('#sheet-body').innerText()) && (await page.locator('#sheet-body').innerText()).includes('まだ工業がありません'), 'a new city has no industry');
    await own.fits('the industries of a new city');
    await own.info('maps');
    for (const label of ['地価', '人口密度', '建物']) await own.pick(label);
    await wait(300);
    await own.info('neighbors');
    const ocean = await page.evaluate(() => {
      const { engine } = window.oldcity2k;
      const map = engine.dataMap(0);
      const wet = [0, 0, 0, 0];
      for (let at = 0; at < 128; at++) [map[127 * 128 + at], map[at * 128 + 127], map[at], map[at * 128]].forEach((value, side) => (wet[side] += Number(value === 1)));
      return { wet, seas: engine.neighbors().cities.filter(({ name }) => name === 0).map(({ side }) => side) };
    });
    check(ocean.seas.length > 0 && ocean.seas.every((side) => ocean.wet[side] === Math.max(...ocean.wet) || ocean.wet[side] >= 64), `the sea is at the sides ${ocean.seas.map((side) => SIDES[side])}; water tiles at each side: ${ocean.wet}`);
    await own.context.close();
  }

  // ---- the times ----
  where = 'times';
  {
    const own = await openPage({ width: 393, height: 736 }, 3, 'times');
    const { page } = own;
    await own.press('見本の都市で始める');
    await own.pause();
    await own.info('maps');
    const client = await own.context.newCDPSession(page);
    for (const rate of [1, 4]) {
      await client.send('Emulation.setCPUThrottlingRate', { rate });
      const times = await page.evaluate(() => {
        const times = [];
        for (let round = 0; round < 10; round++) for (const chip of document.querySelectorAll('.chips button')) {
          const begin = performance.now();
          chip.click();
          times.push(performance.now() - begin);
        }
        return times.sort((a, b) => a - b);
      });
      check(times[Math.floor(times.length / 2)] < 16, `CPU 1/${rate}: another kind of map, drawn ${times.length} times: median ${times[Math.floor(times.length / 2)].toFixed(2)} ms, most ${times[times.length - 1].toFixed(2)} ms`);
    }
    await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    if (!quick) {
      await page.evaluate(() => {
        const { engine, cities } = window.oldcity2k;
        engine.setBudget(Object.values(engine.budget().items).map(({ rate }) => rate), true);
        cities.tick = () => undefined;
      });
      const measure = async (label, rate) => {
        await own.press('速さを選ぶ');
        await own.press('最速');
        await client.send('Emulation.setCPUThrottlingRate', { rate });
        await wait(1000);
        const result = await page.evaluate(async () => {
          const { camera, meter, engine } = window.oldcity2k;
          const [x, y] = [camera.x, camera.y];
          meter.reset();
          const gaps = [];
          const day = engine.status().ageInDays;
          await new Promise((resolve) => {
            let last = 0;
            const begin = performance.now();
            const frame = (now) => {
              if (last) gaps.push(now - last);
              last = now;
              const part = (now - begin) / 1000;
              camera.goTo(x + Math.sin(part * 1.3) * 150, y + Math.sin(part * 0.9) * 90);
              if (now - begin < 10000) requestAnimationFrame(frame);
              else resolve();
            };
            requestAnimationFrame(frame);
          });
          camera.goTo(x, y);
          return { days: engine.status().ageInDays - day, mean: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length, most: Math.max(...gaps), late: (gaps.filter((gap) => gap > 17).length * 100) / gaps.length, work: meter.work.mean, workMost: meter.work.most };
        });
        await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        await own.pause();
        console.log(`     CPU 1/${rate}, ${label}: ${Object.entries(result).map(([key, value]) => `${key} ${Number(value.toFixed(2))}`).join(', ')}`);
        check(result.days > 0, `the time ran: ${result.days} days`);
        return result;
      };
      for (const turn of [1, 2, 3]) for (const rate of [1, 4]) {
        if (await own.title()) await own.press('閉じる');
        await measure(`no sheet (${turn})`, rate);
        await own.info('maps');
        await own.pick('地価');
        const result = await measure(`map of the land value (${turn})`, rate);
        check((await own.title()) === '地図', 'the sheet stayed open');
        if (rate === 1) check(result.late < 2, `on time with the map: ${result.late.toFixed(1)}% late`);
      }
    }
    await own.context.close();
  }

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS: no console messages, no failed requests');
  process.exitCode = problems.length ? 1 : 0;
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
