// The windows of the screen for a mouse, on the page of web/dist in headless Chrome. Refer to
// ../pc.md.
//
// node check_windows.cjs <web/dist> <output folder for the screenshots>
const { begin, near, wait } = require('./page.cjs');

const [dist, output] = process.argv.slice(2);
/** The entry of the menu, the key of the window, and the key of the keyboard. */
const PAGES = [
  ['予算', 'budget', 'b'],
  ['条例', 'ordinances', 'o'],
  ['公債', 'bonds', ''],
  ['人口', 'population', 'p'],
  ['産業', 'industries', 'i'],
  ['グラフ', 'graphs', 'g'],
  ['地図', 'maps', 'm'],
  ['隣の街', 'neighbors', ''],
  ['情報の一覧', 'list', ''],
];

(async () => {
  const { state, problems, check, openPage, sample, places, finish } = await begin(dist, output);

  try {
    for (const [size, font] of [
      [{ width: 1280, height: 800 }, 'smooth'],
      [{ width: 1920, height: 1080 }, 'pixel'],
    ]) {
      const name = `${size.width}x${size.height}`;
      const first = size.width === 1280;
      state.where = name;
      const own = await openPage(size, { font });
      const { page, key, run, title, windows, funds, show, pick, pull, menu, frames, eye, still } = own;
      await sample(own);
      const shot = (what) => own.shot(`${name}-${what}`);
      const at = (id) => page.locator(`.window[data-window="${id}"]`);
      const box = async (id) => at(id).boundingBox();
      const age = () => run(() => window.oldcity2k.engine.status().ageInDays);
      const inside = ({ x, y, width, height }, { width: most, height: tall } = size) => x >= 180 && y >= 32 && x + width <= most && y + height <= tall - 32;
      const drag = async (id, x, y, part = 'header h2', up = true) => {
        // in front of the others
        await run((id) => window.oldcity2k.desk.parts.windows.front(id), id);
        const from = await at(id).locator(part).boundingBox();
        const [startX, startY] = part === '.grip' ? [from.x + from.width - 5, from.y + from.height - 5] : [from.x + 12, from.y + from.height / 2];
        await page.mouse.move(startX, startY);
        await page.mouse.down();
        await page.mouse.move(startX + x / 2, startY + y / 2);
        await page.mouse.move(startX + x, startY + y);
        if (up) await page.mouse.up();
        await frames();
      };
      /** Put the left top corner of a window on a place of the page. */
      const put = async (id, x, y) => {
        const from = await box(id);
        await drag(id, x - from.x, y - from.y);
      };
      const open = async (entry) => (entry === '災害' ? run(() => document.querySelector('#statusbar > button.city-only').click()) : menu(entry === '知らせ' ? '知らせ' : '窓', entry === '知らせ' ? '知らせの一覧' : entry));
      const ALL = [...PAGES, ['災害', 'disasters', ''], ['知らせ', 'news', 'n']];

      // ---- every page is a window ----
      for (const [entry, id, letter] of ALL) {
        await open(entry);
        const wanted = entry === '情報の一覧' ? '情報' : entry;
        check((await windows()).join() === wanted && (await at(id).count()) === 1 && inside(await box(id)), `${entry} opens as a window over the map`);
        const wide = await run(() => {
          const body = document.querySelector('.window-body');
          const cut = [...body.querySelectorAll('b, small, span, h3, dt, dd, button')].filter((part) => part.textContent.trim() && part.clientWidth && getComputedStyle(part).display !== 'inline' && part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent.slice(0, 20));
          return [body.scrollWidth - body.clientWidth, ...cut].join(' | ');
        });
        check(wide === '0', `nothing of ${entry} is cut: ${wide}`);
        await at(id).locator('.window-close').click();
        check((await windows()).length === 0, `${entry} closes`);
        if (!letter) continue;
        await key(letter);
        check((await windows()).join() === wanted, `the key ${letter} opens it`);
        await key(letter);
        check((await windows()).length === 0, `the key ${letter} closes it`);
      }

      // ---- two side by side, and the time ----
      await key('m');
      await key('g');
      const [map, graph] = [await box('maps'), await box('graphs')];
      check(map.x + map.width <= graph.x || graph.x + graph.width <= map.x || map.y + map.height <= graph.y || graph.y + graph.height <= map.y, 'a second window lies beside the first one');
      if (first) await shot('windows');
      await key('Escape');
      await key('Escape');
      await key('p');
      await key('i');
      await key('g');
      await menu('窓', '公債');
      const texts = () => run(() => ['population', 'industries', 'graphs', 'bonds'].map((id) => document.querySelector(`.window[data-window="${id}"] .window-body`).textContent));
      const before = await texts();
      await key('4');
      const changed = await page
        .waitForFunction((before) => ['population', 'industries', 'graphs', 'bonds'].every((id, at) => document.querySelector(`.window[data-window="${id}"] .window-body`).textContent !== before[at]), before, { timeout: 60000 })
        .then(() => true, () => false);
      check(changed, 'with the time, the numbers of four open windows change');
      await key('Space');
      await wait(400);
      const facts = await run(() => {
        const text = (id) => document.querySelector(`.window[data-window="${id}"] .facts dd`).textContent;
        const { population, funds } = window.oldcity2k.engine.status();
        return [text('population') === `${population.toLocaleString('en-US')}人`, text('bonds') === `${funds < 0 ? '-' : ''}$${Math.abs(funds).toLocaleString('en-US')}`];
      });
      check(facts.join() === 'true,true', `they show the values of this day: ${facts}`);

      // ---- the front ----
      check((await windows()).join() === '公債,グラフ,産業,人口', `the last one is in front: ${await windows()}`);
      await menu('窓', '人口');
      check((await windows()).join() === '人口,公債,グラフ,産業', 'a page that is open comes to the front');
      await menu('窓', '全部閉じる');
      check((await windows()).length === 0, 'the menu closes all');
      await key('p');
      await key('i');
      await put('population', 192, 60);
      await put('industries', 400, 120);
      check((await windows())[0] === '産業', 'the pulled one is in front');
      await page.mouse.click(300, 200);
      await frames();
      check((await windows()).join() === '人口,産業', 'a press brings a window to the front');
      const ink = await run(() => [...document.querySelectorAll('.window')].map((part) => getComputedStyle(part.querySelector('header')).backgroundColor));
      check(new Set(ink).size === 2, 'the front one has a dark head');
      const colors = () => run(() => [...document.querySelectorAll('.menu-list button')].map((row) => `${row.querySelector('i').textContent}${row.querySelector('span').textContent}`));
      await page.locator('.menu-name', { hasText: '窓' }).click();
      const list = await colors();
      check(list.slice(-4).join() === '●人口,産業,いちばん前の窓を閉じる,全部閉じる', `the menu lists the open windows: ${list.slice(-4)}`);
      if (first) await shot('windows-menu');
      await page.locator('.menu-list button').nth(-3).click();
      await frames();
      check((await windows()).join() === '産業,人口', 'an entry of the list brings its window to the front');

      // ---- the edges of the map ----
      for (const [x, y] of [[-3000, -3000], [3000, -3000], [3000, 3000], [-3000, 3000]]) {
        await drag('industries', x, y);
        const now = await box('industries');
        check(inside(now) && (x < 0 ? now.x === 180 : now.x + now.width === size.width) && (y < 0 ? now.y === 32 : now.y + now.height === size.height - 32), `a pull out of the map ends at its edge: ${Math.round(now.x)}, ${Math.round(now.y)}`);
      }
      await key('Escape');
      await key('Escape');

      // ---- the size, and what the browser keeps ----
      await key('g');
      await key('m');
      await put('graphs', 200, 60);
      await put('maps', 300, 100);
      const inner = () => run(() => ['.graph svg', '.whole-map canvas'].flatMap((part) => [document.querySelector(part).clientWidth || document.querySelector(part).getBoundingClientRect().width, document.querySelector(part).getBoundingClientRect().height]));
      const small = await inner();
      check(small[2] === 512 && small[3] === 256, `the map has whole pixels for each tile: ${small}`);
      const sizeOf = async (id) => (({ width, height }) => [width, height])(await box(id));
      const [oldMap, oldGraph] = [await sizeOf('maps'), await sizeOf('graphs')];
      await drag('maps', 120, 90, '.grip');
      await page.mouse.click(210, 76);
      await drag('graphs', 150, 100, '.grip');
      const large = await inner();
      const [newMap, newGraph] = [await sizeOf('maps'), await sizeOf('graphs')];
      check(newMap[0] - oldMap[0] === 120 && newMap[1] - oldMap[1] === 90 && newGraph[0] - oldGraph[0] === 150 && newGraph[1] - oldGraph[1] === 100, `the corner changes the size: ${newMap}, ${newGraph}`);
      check(large[0] > small[0] + 140 && large[1] > small[1] + 90 && large[2] > small[2] + 90 && large[3] > small[3] + 40, `the graph and the map grow: ${small.map(Math.round)}, ${large.map(Math.round)}`);
      const scrolls = () => run(() => [...document.querySelectorAll('.window-body')].map((body) => [body.scrollWidth - body.clientWidth, body.scrollHeight - body.clientHeight]).flat().join());
      check((await scrolls()) === '0,0,0,0', `they fill their windows: ${await scrolls()}`);
      await shot('windows-size');
      const middle = await at('maps').locator('canvas').boundingBox();
      await page.mouse.click(210, 76);
      await menu('窓', '地図');
      const eyeBefore = await eye();
      await page.mouse.click(middle.x + middle.width / 2, middle.y + middle.height * 0.3);
      await still();
      check((await eye()).join() !== eyeBefore.join(), 'a press on the map in the window moves the large one');
      await frames();
      const seen = await at('maps').locator('.seen').boundingBox();
      check(near(seen.x + seen.width / 2, middle.x + middle.width / 2, 6) && near(seen.y + seen.height / 2, middle.y + middle.height * 0.3, 20), 'the frame in it goes along');
      const kept = [await box('graphs'), await box('maps')];
      await menu('窓', '全部閉じる');
      await key('m');
      await key('g');
      check(JSON.stringify([await box('graphs'), await box('maps')]) === JSON.stringify(kept), 'they open again at the same place with the same size');
      await page.reload();
      await page.waitForFunction(() => document.documentElement.dataset.state === 'ready');
      await frames();
      check((await windows()).length === 0, 'after another visit no window is open');
      if ((await run(() => window.oldcity2k.engine.status().speed)) !== 1) await key('Space');
      await run(() => window.oldcity2k.engine.allowDisasters(false));
      await key('g');
      await key('m');
      check(JSON.stringify([await box('graphs'), await box('maps')]) === JSON.stringify(kept), 'and the place and the size are the same');
      await drag('graphs', -2000, -2000, '.grip');
      const least = await sizeOf('graphs');
      check(least[0] === 420 && least[1] === 400, `the least size: ${least}`);
      await drag('graphs', 5000, 5000, '.grip');
      check(inside(await box('graphs')), 'the largest one still lies in the map');
      const largest = await box('graphs');
      await drag('graphs', 560 - largest.width, 560 - largest.height, '.grip');

      // ---- a smaller window of the browser ----
      await put('maps', size.width, size.height);
      const far = await box('maps');
      const less = { width: 1110, height: 640 };
      await page.setViewportSize(less);
      await wait(200);
      check(inside(await box('maps'), less) && inside(await box('graphs'), less), 'a smaller browser window keeps them in the map');
      await page.setViewportSize(size);
      await wait(200);
      check(JSON.stringify(await box('maps')) === JSON.stringify(far), 'a larger one puts them back');
      await menu('窓', '全部閉じる');

      // ---- the map beside the windows ----
      const land = await places(own);
      const [rx, ry] = land.road;
      await menu('窓', '公債');
      await key('p');
      await put('bonds', 180, 40);
      await put('population', size.width, 40);
      const [bonds, population] = [await box('bonds'), await box('population')];
      const middleX = (bonds.x + bonds.width + population.x) / 2;
      const roadAt = async (tiles) => {
        await show(tiles);
        const center = 180 + (size.width - 180) / 2;
        await run((x) => window.oldcity2k.camera.pan(x, 0), middleX - center);
        await frames();
        return run((tiles) => tiles.map(([x, y]) => window.oldcity2k.camera.toScreen(...window.oldcity2k.engine.tileCorners(x, y).reduce((sum, corner) => [sum[0] + corner[0] / 4, sum[1] + corner[1] / 4], [0, 0]))), tiles);
      };
      await pick(72);
      const road = await roadAt([[rx + 2, ry], [rx + 4, ry]]);
      const rich = await funds();
      const tag = await pull(road);
      check(tag?.cost > 0 && rich - (await funds()) === tag.cost, `a road between two windows costs $${tag?.cost}`);
      await wait(400);
      check((await at('bonds').locator('.facts dd').first().innerText()) === `$${(await funds()).toLocaleString('en-US')}`, 'the window shows the new funds while the time stands');
      if (first) await shot('windows-build');
      await key('Escape');
      const zoom = (await eye())[2];
      await page.mouse.move(population.x + 200, population.y + 300);
      await page.mouse.wheel(0, 100);
      await wait(300);
      check((await eye())[2] === zoom, 'the wheel over a window leaves the zoom');
      await key('i');
      await put('industries', 200, 100);
      const industries = await box('industries');
      await page.mouse.move(industries.x + 200, industries.y + 200);
      await page.mouse.wheel(0, 120);
      await wait(300);
      const body = await run(() => (({ scrollTop, scrollHeight, clientHeight }) => [scrollTop, scrollHeight - clientHeight])(document.querySelector('.window[data-window=industries] .window-body')));
      check((await eye())[2] === zoom && (body[1] === 0 || body[0] > 0), `and scrolls what is in it: ${body}`);
      await page.mouse.move(middleX + (first ? 60 : 200), size.height - 60);
      await page.mouse.wheel(0, 100);
      await still();
      check((await eye())[2] !== zoom, 'beside them the wheel changes the zoom');
      await key('0');
      await menu('窓', '全部閉じる');

      // ---- what stops the time ----
      const goes = async () => {
        const from = await age();
        await wait(500);
        return (await age()) > from;
      };
      await key('3');
      await key('g');
      check(await goes(), 'the time goes on with the graphs');
      await key('b');
      check(!(await goes()), 'the budget stops it');
      await key('o');
      await key('b');
      check((await windows()).join() === '条例,グラフ' && !(await goes()), 'the ordinances, too');
      await key('o');
      check(await goes(), 'without them it goes on');
      await key('Space');
      await key('b');
      await at('budget').locator('.choice.link', { hasText: '条例' }).click();
      await frames();
      check((await windows()).slice(0, 2).join() === '条例,予算', 'the budget opens the ordinances in another window');
      await key('o');
      const slider = at('budget').locator('.slider input').first();
      const rate = await slider.inputValue();
      await at('budget').locator('.slider button').last().scrollIntoViewIfNeeded();
      await at('budget').locator('.slider button').nth(1).click();
      check(Number(await slider.inputValue()) === Number(rate) + 1 && (await at('budget').locator('footer .primary').isVisible()), 'a tax that the player tries');
      await run(() => window.oldcity2k.desk.parts.changed());
      await wait(400);
      check(Number(await slider.inputValue()) === Number(rate) + 1, 'it stays when the city changes');
      await at('budget').locator('.rate-head').first().click();
      await frames();
      check((await windows())[0] !== '予算' && (await windows()).length === 2, `the months open in the same window: ${(await windows())[0]}`);
      await at('budget').locator('header button').first().click();
      await frames();
      check((await windows())[0] === '予算' && Number(await slider.inputValue()) === Number(rate) + 1, 'its arrow goes back');
      const line = await slider.boundingBox();
      await page.mouse.click(line.x + line.width / 2, line.y + line.height / 2);
      await key('b');
      check((await windows()).join() === 'グラフ', 'a key works after a press on a slider');
      await menu('窓', '全部閉じる');

      // ---- several queries ----
      await pick(156);
      const [hx, hy] = land.house;
      const [house] = await show([[hx + 2, hy + 2]]);
      await page.mouse.click(...house);
      await key('Escape');
      const ask = async (x, y) => {
        await page.mouse.click(x, y);
        await frames();
      };
      const queries = () => page.locator('.window[data-window^="query-"]');
      const tile = (number) => run((number) => {
        const { x, y } = window.oldcity2k.engine.tileCorners(number[0], number[1]).reduce((sum, corner) => ({ x: sum.x + corner[0] / 4, y: sum.y + corner[1] / 4 }), { x: 0, y: 0 });
        return window.oldcity2k.camera.toScreen(x, y);
      }, number);
      const free = [size.width - 260, size.height - 120];
      /** Ask about a tile that the map shows at a place without a window. */
      const askTile = async (x, y) => {
        await show([[x, y]]);
        const now = await tile([x, y]);
        await run(([x, y]) => window.oldcity2k.camera.pan(x, y), [free[0] - now[0], free[1] - now[1]]);
        await frames();
        await ask(...(await tile([x, y])));
      };
      await askTile(hx + 2, hy + 2);
      check((await windows()).join() === '警察署', 'a click asks in a window');
      await askTile(rx + 3, ry);
      check((await queries().count()) === 2 && (await windows())[1] === '警察署', `another click opens another one: ${await windows()}`);
      const [one, two] = [await queries().nth(0).boundingBox(), await queries().nth(1).boundingBox()];
      check(one.x + one.width <= two.x || two.x + two.width <= one.x || one.y + one.height <= two.y || two.y + two.height <= one.y, 'they lie side by side');
      await shot('windows-queries');
      await askTile(hx + 1, hy + 1);
      check((await queries().count()) === 2 && (await windows())[0] === '警察署', 'a click on the same building brings its window to the front');
      await page.locator('.window.front .window-aside button').click();
      await page.locator('#sheet input').fill('北の署');
      await page.keyboard.press('Enter');
      await wait(400);
      check((await page.locator('.window.front dl').innerText()).includes('北の署') && !(await own.shows('#sheet.open')), 'the window shows the new name');
      await key('.');
      await wait(400);
      check((await page.locator('.window.front dl').innerText()).includes('北の署'), 'a turn of the map keeps what it is about');
      await key(',');
      await wait(400);
      await run(([x, y]) => window.oldcity2k.desk.demolish({ x, y }), [hx + 2, hy + 2]);
      await wait(500);
      check((await windows())[0] !== '警察署', `the window follows what happens to the place: ${(await windows())[0]}`);
      await key('Escape');
      for (const [x, y] of [[rx + 1, ry + 3], [rx + 3, ry + 3], [rx + 5, ry + 3], [rx + 6, ry + 6]]) await askTile(x, y);
      check((await queries().count()) === 4, 'there are never more than four of them');
      await menu('窓', '全部閉じる');

      // ---- Esc ----
      await key('p');
      await key('g');
      await key('?');
      await pick(72);
      const order = [];
      for (let step = 0; step < 4; step++) {
        await key('Escape');
        order.push(`${(await own.tool()) === null ? '' : 'tool '}${await title()} ${(await windows()).length}`);
      }
      check(order.join() === 'キーとマウス 2,グラフ 2,人口 1, 0', `Esc: the tool, the list of the keys, the front window, the next one: ${order}`);

      // ---- many at once ----
      for (const [entry] of ALL.filter(([, id]) => !['budget', 'ordinances'].includes(id))) await open(entry);
      check((await windows()).length === 9, 'nine windows at once');
      const boxes = await Promise.all(ALL.filter(([, id]) => !['budget', 'ordinances'].includes(id)).map(([, id]) => box(id)));
      check(boxes.every((area) => inside(area)), 'all of them lie in the map');
      if (!first) await shot('windows-many');
      await key('4');
      const slow = await run(
        () =>
          new Promise((resolve) => {
            const times = [];
            let last = performance.now();
            const next = (now) => {
              times.push(now - last);
              last = now;
              if (times.length < 120) requestAnimationFrame(next);
              else resolve(times.slice(1).sort((one, other) => one - other));
            };
            requestAnimationFrame(next);
          }),
      );
      console.log(`     ${name} frames with nine windows at the highest speed: middle ${slow[60].toFixed(1)} ms, 95% ${slow[113].toFixed(1)} ms`);
      await key('Space');
      await run(() => window.oldcity2k.engine.allowDisasters(true));
      const rows = () => page.locator('.window .news li').count();
      const news = await rows();
      await menu('災害', '火災');
      await page.getByRole('button', { name: '起こす', exact: true }).click();
      await key('1');
      await page.waitForFunction((news) => document.querySelectorAll('.window .news li').length > news, news, { timeout: 15000 });
      check(true, 'the list of the messages grows while it is open');
      await key('Space');

      // ---- the screen for a phone ----
      await page.setViewportSize({ width: 1099, height: 800 });
      await wait(300);
      check((await page.locator('.window, #windows').count()) === 0 && (await own.shows('#tools')), '1099 pixels: the screen for a phone, without windows');
      await page.locator('#tools .tab').last().click();
      await page.locator('#sheet .menu-entry[data-page=graphs]').click();
      await wait(300);
      check((await title()) === 'グラフ' && (await own.shows('#sheet-back')) && (await page.locator('.window').count()) === 0, 'a page shows in the one sheet');
      await page.locator('#sheet-back').click();
      await page.locator('#sheet .menu-entry[data-page=population]').click();
      await wait(300);
      check((await title()) === '人口' && (await page.locator('.graph').count()) === 0, 'and the next one takes its place');
      await page.setViewportSize(size);
      await wait(300);
      check((await windows()).join() === '人口' && !(await own.shows('#sheet.open')), 'a wider window makes the page a window');
      await own.context.close();
    }

    // ---- a finger ----
    state.where = 'touch';
    const tablet = await openPage({ width: 1280, height: 800 }, { screen: 'desk' }, { isMobile: true, hasTouch: true });
    await tablet.page.getByRole('button', { name: '見本の都市で始める' }).tap();
    await tablet.page.waitForFunction(() => window.oldcity2k.cities.current);
    await wait(600);
    await tablet.page.locator('#column [aria-label="地図の窓"]').tap();
    await wait(600);
    const from = await tablet.box('.window');
    const client = await tablet.context.newCDPSession(tablet.page);
    const touch = (type, x, y) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', from.x + 40, from.y + 16);
    for (const part of [20, 60, 100]) await touch('touchMove', from.x + 40 + part, from.y + 16 + part / 2);
    await touch('touchEnd');
    await wait(200);
    const to = await tablet.box('.window');
    check(near(to.x - from.x, 100, 1) && near(to.y - from.y, 50, 1), `a finger moves a window: ${to.x - from.x}, ${to.y - from.y}`);
    await tablet.page.locator('.window-close').tap();
    await wait(200);
    check((await tablet.windows()).length === 0, 'and closes it');
    await tablet.context.close();
  } catch (error) {
    problems.push(`${state.where} ${error.stack}`);
  }
  await finish();
})();
