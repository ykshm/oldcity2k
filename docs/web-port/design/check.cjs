// 見本の動作確認とスクリーンショット。
// 使い方: NODE_PATH=$(npm root -g) node docs/web-port/design/check.cjs
// 画面の大きさ: VW=375 VH=560、出力先: OUT=/path
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, 'proto'), OUT = process.env.OUT || path.join(__dirname, 'shots');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split(/[?#]/)[0].replace(/\/$/, '/index.html')); if (!fs.existsSync(f)) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': T[path.extname(f)] }); r.end(fs.readFileSync(f)); });
const res = []; const check = (n, ok, x = '') => { res.push(ok); console.log(ok ? 'OK ' : 'NG ', n, x); };
(async () => {
  await new Promise((r) => srv.listen(8931, r));
  const b = await chromium.launch();
  const vh = +(process.env.VH || 0), d = { ...devices['iPhone 15'] }; delete d.defaultBrowserType; if (vh) d.viewport = { width: +(process.env.VW || 393), height: vh };
  const c = await b.newContext({ ...d, locale: 'ja-JP' }); const p = await c.newPage();
  const errs = []; p.on('console', (m) => ['error', 'warning'].includes(m.type()) && errs.push(m.text())); p.on('pageerror', (e) => errs.push(String(e)));
  const out = []; p.on('request', (r) => { if (!r.url().startsWith('http://localhost:8931/')) out.push(r.url()); });
  await p.goto('http://localhost:8931/index.html'); await p.waitForSelector('html.ready');
  check('案1と方式イで始まる', await p.locator('.sample').innerText() === '案1・イ' && await p.locator('.l1-bar').isVisible());
  await p.evaluate(() => { location.hash = '#top'; }); await p.waitForTimeout(200);
  const cdp = await c.newCDPSession(p); const wait = (ms) => p.waitForTimeout(ms);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const swipe = async (from, to, n = 12, hold = 0, keep) => { await touch('touchStart', [from]); if (hold) await wait(hold); for (let i = 1; i <= n; i++) { await touch('touchMove', [[from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n]]); await wait(12); } if (!keep) await touch('touchEnd', []); };
  const two = async (a0, a1, b0, b1, n = 12) => { const L = (s, e, k) => [s[0] + (e[0] - s[0]) * k, s[1] + (e[1] - s[1]) * k]; await touch('touchStart', [a0]); await touch('touchStart', [a0, b0]); for (let i = 1; i <= n; i++) { await touch('touchMove', [L(a0, a1, i / n), L(b0, b1, i / n)]); await wait(12); } await touch('touchEnd', []); };
  const S = () => p.evaluate(() => { const { app, view, world } = window.proto; const n = (f) => world.cells.filter(f).length; return { x: view.cam.x, y: view.cam.y, z: view.cam.z, funds: app.funds, road: n((c) => c.road), zone: n((c) => c.zone === 1), b: new Set(world.cells.map((c) => c.b).filter(Boolean)).size, plan: app.plan && { n: app.plan.count, cost: app.plan.cost, ok: app.plan.ok }, tool: app.tool && app.tool.id, speed: app.speed }; });
  const at = (x, y) => p.evaluate(([x, y]) => window.proto.view.centerOf(x, y), [x, y]);
  const shot = async (n) => { if (process.env.NOSHOT) return; await wait(330); await p.screenshot({ path: `${OUT}/${n}.png` }); };
  const tap = async (s) => { await p.locator(s).filter({ visible: true }).first().tap(); await wait(60); };
  const text = (s, t) => p.locator(s, { hasText: t }).filter({ visible: true }).first();
  const go = async (n) => { await p.evaluate((n) => { location.hash = '#an' + n; }, n); await wait(200); };
  const look = async (x, y) => { await p.evaluate(([x, y]) => window.proto.view.lookAt(x, y, 2, false), [x, y]); await wait(60); };
  const mode = async (i) => { await tap('.sample'); await wait(250); await p.locator('.sheet .mode').nth(i).tap(); await tap('.sheet [aria-label=閉じる]'); await wait(260); };
  const confirm = async () => { await text('.dock button', '確定').tap(); await p.waitForFunction(() => !window.proto.app.plan, null, { timeout: 2000 }).catch(() => {}); };
  const small = async (n) => { const bad = await p.evaluate(() => [...document.querySelectorAll('button')].filter((e) => e.offsetParent && (e.offsetWidth < 44 || e.offsetHeight < 44)).map((e) => `${e.className}|${e.textContent}|${e.offsetWidth}x${e.offsetHeight}`)); check(`${n}: 44px未満のボタンが無い`, !bad.length, bad.slice(0, 4).join(' ')); const cut = await p.evaluate(() => [...document.querySelectorAll('button,b,span,small,h2,h3')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.className !== 'rci').map((e) => `${e.className}|${e.textContent.slice(0, 20)}`)); check(`${n}: 文字がはみ出さない`, !cut.length, cut.slice(0, 4).join(' ')); };
  const tapAt = async (pt) => { await touch('touchStart', [pt]); await touch('touchEnd', []); await wait(80); };
  // つまみ。part は a(始点、建物)か b(終点)。to のマスの分だけ引く
  const knobs = () => p.evaluate(() => { const { handles, view, app } = window.proto; return { bounds: [view.inset.left, view.inset.top, view.vw - view.inset.right, view.vh - view.inset.bottom], list: handles.layout().map((k) => { const [tx, ty] = handles.targetOf(k.part); return { part: k.part, x: k.x, y: k.y, tx, ty, top: document.elementFromPoint(k.x, k.y)?.id, plan: app.plan[k.part] }; }) }; });
  const knob = async (part) => (await knobs()).list.find((k) => k.part === part);
  const planAt = () => p.evaluate(() => { const q = window.proto.app.plan; return q && [q.a.x, q.a.y, q.b.x, q.b.y].join(','); });
  const pull = async (part, dx, dy, name) => { const k = await knob(part); const o = await at(0, 0), q = await at(dx, dy), to = [k.x + q[0] - o[0], k.y + q[1] - o[1]]; await swipe([k.x, k.y], to, 16, 0, true); await wait(60); const mid = await p.evaluate((part) => window.proto.handles.targetOf(part), part); if (name) await shot(name); await touch('touchEnd', []); await wait(80); return { gap: Math.hypot(mid[0] - to[0], mid[1] - to[1]) }; };
  const reachable = async (n, count) => { const { bounds: [l, t, r, b], list } = await knobs(); const bad = list.filter((k) => k.top !== 'map' || k.x - 24 < l || k.x + 24 > r || k.y - 24 < t || k.y + 24 > b || Math.hypot(k.x - k.tx, k.y - k.ty) < 70); if (list.length === 2 && Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) < 48) bad.push('重なり'); check(n, list.length === count && !bad.length, list.map((k) => `${k.part}(${Math.round(k.x - k.tx)},${Math.round(k.y - k.ty)})`).join(' ')); };
  await shot('00-top'); await small('最初の画面');
  await p.locator('#go1').scrollIntoViewIfNeeded(); await tap('#go1'); await wait(200);
  const pick = {
    1: async (tab, name) => { await text('.l1-tab', tab).tap(); await wait(260); await (tab === '区画' ? p.locator(`.sheet .tool[aria-label="${name}"]`) : text('.sheet .tool', name)).tap(); await wait(260); },
    2: async (tab, name) => { await tap('.l2-fab'); await wait(260); await text('.sheet .cats button', tab).tap(); await wait(80); await (tab === '区画' ? p.locator(`.sheet-body .tool[aria-label="${name}"]`) : p.locator('.sheet-body .tool', { hasText: name }).first()).tap(); await wait(260); },
    3: async (tab, name) => { await p.locator(`.l3-btn[data-group=${{ 交通: 'roads', 区画: 'residential', 電気水道: 'power' }[tab]}]`).tap(); await wait(80); if (tab === '電気水道') { await p.locator('.l3-btn[data-group=power]').tap(); await wait(80); await p.locator('.l3-fly button', { hasText: name }).tap(); await wait(80); } },
  };
  for (const n of [1, 2, 3]) {
    await go(n); await p.evaluate(() => window.proto.world.reset()); await mode(1); await look(38, 26); await shot(`an${n}-1-start`); await small(`案${n} 初期`);
    // 道具なしの1本指と2本指
    let a = await S(); await swipe([200, 380], [120, 330]); await wait(700); let e = await S(); check(`案${n}: 道具なし、1本指で動く`, Math.hypot(a.x - e.x, a.y - e.y) > 20);
    a = e; await two([170, 330], [110, 270], [230, 390], [290, 450]); await wait(300); e = await S(); check(`案${n}: 2本指で拡大`, e.z > a.z + 0.5, `${a.z.toFixed(2)}→${e.z.toFixed(2)}`);
    await look(38, 26);
    // シート
    if (n === 1) { await text('.l1-tab', '交通').tap(); await shot('an1-2-tools'); await small('案1 道具'); await text('.l1-tab', '施設').tap(); await shot('an1-2b-tools-civic'); await small('案1 施設'); await text('.l1-tab', '区画').tap(); await shot('an1-2c-tools-zone'); await small('案1 区画'); await tap('.sheet [aria-label=閉じる]'); await wait(250); }
    if (n === 2) { await tap('.l2-fab'); await shot('an2-2-tools'); await small('案2 道具'); await tap('.sheet [aria-label=閉じる]'); await wait(250); }
    if (n === 3) { const r = await p.locator('.l3-btn[data-group=power]').boundingBox(); await touch('touchStart', [[r.x + 20, r.y + 20]]); await wait(450); await touch('touchEnd', []); await wait(100); check('案3: 長押しで横に広がる', await p.locator('.l3-fly').isVisible()); await shot('an3-2-tools'); await small('案3 道具'); await look(38, 26); await touch('touchStart', [[60, 400]]); await touch('touchEnd', []); await wait(200); if (await p.locator('.sheet').count()) { await tap('.sheet [aria-label=閉じる]'); await wait(250); } }
    // 方式ア
    await mode(0);
    await pick[n]('交通', '道路'); await look(38, 24); a = await S();
    await swipe(await at(37, 22), await at(37, 27), 20, 0, true); await shot(`an${n}-3-trace-road`); await touch('touchEnd', []); await wait(80);
    e = await S(); check(`案${n}ア: なぞって道路`, e.road === a.road + 6 && e.funds === a.funds - 60, `${e.road - a.road}マス`);
    await small(`案${n} 道具を選択中`);
    a = await S(); await two([150, 330], [100, 300], [220, 400], [170, 370]); await wait(500); e = await S(); check(`案${n}ア: 道具ありの2本指で地図が動き、何も置かれない`, Math.hypot(a.x - e.x, a.y - e.y) > 10 && e.road === a.road);
    await pick[n]('区画', '住宅 低密度'); await look(38, 24); a = await S(); await swipe(await at(38, 22), await at(40, 25)); await wait(80); e = await S(); check(`案${n}ア: なぞって区画`, e.zone > a.zone, `${e.zone - a.zone}マス`);
    await pick[n]('電気水道', 'ガス'); await look(38, 32); a = await S(); await swipe(await at(37, 31), await at(38, 33)); await wait(80); e = await S(); check(`案${n}ア: 建物`, e.b === a.b + 1 && e.funds === a.funds - 2000);
    await text('.dock .hand', '動かす').tap(); a = await S(); await swipe([200, 380], [150, 330]); await wait(600); e = await S(); check(`案${n}ア: 「動かす」で1本指の移動`, Math.hypot(a.x - e.x, a.y - e.y) > 10 && e.b === a.b);
    a = e; await tap('.dock [aria-label=元に戻す]'); e = await S(); check(`案${n}: 元に戻す`, e.b === a.b - 1 && e.funds === a.funds + 2000);
    // 方式イ
    await mode(1); await pick[n]('交通', '道路'); await look(38, 24); a = await S();
    await swipe([200, 380], [150, 340]); await wait(600); e = await S(); check(`案${n}イ: 道具ありでも1本指で動く`, Math.hypot(a.x - e.x, a.y - e.y) > 10 && e.road === a.road);
    // 道路: 始点を押し、つまみで直し、終点を押し、つまみで直す
    await look(38, 24); await tapAt(await at(39, 21)); if (n === 1) await shot('an1-4a-plan-start');
    await reachable(`案${n}イ: 始点だけのとき、つまみが2つ出る`, 2);
    await pull('a', 1, 1); check(`案${n}イ: 始点だけのとき「始」で始点を直す`, await planAt() === '40,22,40,22', await planAt());
    await pull('a', -1, -1); await tapAt(await at(39, 27));
    a = await S(); check(`案${n}イ: 押すだけでは置かれず予定が出る`, a.plan && a.plan.n === 7, JSON.stringify(a.plan)); await shot(`an${n}-4-plan-road`); await small(`案${n} 予定`); await reachable(`案${n}イ: 道路のつまみが押せる所にある`, 2);
    let g = await pull('b', 0, -3, `an${n}-4b-pull-road`); check(`案${n}イ: 「終」を引いて縮める。対象は指から離れている`, await planAt() === '39,21,39,24' && g.gap > 60, `${await planAt()} ${Math.round(g.gap)}px`);
    await pull('a', 0, 1); check(`案${n}イ: 「始」を引いて縮める`, await planAt() === '39,22,39,24', await planAt());
    e = await S(); await confirm(); let f = await S(); check(`案${n}イ: 確定で道路`, f.road === a.road + 3 && f.funds === a.funds - e.plan.cost, `${f.road - a.road}`);
    // 長押ししてから引いても、地図が動くだけ
    a = await S(); await swipe([200, 380], [150, 340], 12, 500); await wait(600); e = await S(); check(`案${n}イ: 長押ししてから引いても地図が動く`, Math.hypot(a.x - e.x, a.y - e.y) > 10 && !e.plan);
    // 区画: 角を押し、「終」を引いて広げる
    await pick[n]('区画', '住宅 低密度'); await look(38, 26); a = await S(); await tapAt(await at(34, 24)); g = await pull('b', 3, 3, `an${n}-5b-pull-zone`); e = await S(); check(`案${n}イ: 「終」を引いて区画を広げる`, await planAt() === '34,24,37,27' && e.plan.n >= 6 && e.zone === a.zone, `${await planAt()} ${JSON.stringify(e.plan)}`); await shot(`an${n}-5-plan-zone`);
    await pull('a', 1, 0); check(`案${n}イ: 「始」を引いて区画を狭める`, await planAt() === '35,24,37,27', await planAt()); e = await S();
    await confirm(); f = await S(); check(`案${n}イ: 確定で区画`, f.zone > a.zone && f.funds === a.funds - e.plan.cost, `${f.zone - a.zone}`);
    // 建物
    await pick[n]('電気水道', 'ガス'); await look(38, 32); a = await S(); await tapAt(await at(38, 32)); await shot(`an${n}-6-plan-building`); await reachable(`案${n}イ: 建物のつまみが押せる所にある`, 1);
    const b0 = await knob('a'); g = await pull('a', 1, 1, `an${n}-6b-pull-building`); const b1 = await knob('a'); check(`案${n}イ: つまみを引いて建物を動かす`, b1.plan.x === b0.plan.x + 1 && b1.plan.y === b0.plan.y + 1 && g.gap > 60, `${b0.plan.x},${b0.plan.y}→${b1.plan.x},${b1.plan.y}`); await pull('a', -1, -1);
    await text('.dock button', '取消').tap(); await wait(60); e = await S(); check(`案${n}イ: 取消で何も置かれない`, !e.plan && e.b === a.b);
    await tapAt(await at(38, 32)); await confirm(); e = await S(); check(`案${n}イ: 確定で建物`, e.b === a.b + 1);
    if (n === 1) {
      // 画面の端の近く。覆われていない地図の下、右、左、上の端から20pxの所にあるマスを押す
      const [L, U, R, B] = await p.evaluate(() => { const { view } = window.proto; return [view.inset.left, view.inset.top, view.vw - view.inset.right, view.vh - view.inset.bottom]; });
      const spots = { 下: [200, B - 20], 右: [R - 20, 340], 左: [L + 20, 340], 上: [200, U + 20], 右下: [R - 24, B - 24], 右下の角: [R - 6, B - 6] };
      for (const [tool, tab, name] of [['道路', '交通', '道路'], ['区画', '区画', '住宅 低密度'], ['建物', '電気水道', 'ガス']]) {
        await pick[1](tab, name);
        for (const [edge, pt] of Object.entries(spots)) {
          await look(44, 34); await tapAt(pt); await wait(60); const before = await planAt();
          await reachable(`端(${edge}) ${tool}: つまみが押せる所に出る`, tool === '建物' ? 1 : 2);
          if (tool === '建物' && edge === '右下') await shot('an1-9-edge-building'); if (tool === '道路' && edge === '右下') await shot('an1-9-edge-road');
          const part = tool === '建物' ? 'a' : 'b'; const q = edge === '上' ? 2 : -2; await pull(part, q, q); const [ax, ay, bx, by] = before.split(',').map(Number);
          check(`端(${edge}) ${tool}: 引いた分だけ動く`, await planAt() === (tool === '建物' ? [ax + q, ay + q, bx + q, by + q] : [ax, ay, bx + q, by + q]).join(','), `${before}→${await planAt()}`);
          await text('.dock button', '取消').tap(); await wait(60);
        }
      }
      // 下の端へ引くと、対象が下の部品に隠れる前に地図が動く
      await pick[1]('交通', '道路'); await look(38, 24); await tapAt(await at(38, 24)); a = await S(); const k = await knob('b'); await swipe([k.x, k.y], [k.x, B + 40], 16, 0, true); await wait(700); const q = await p.evaluate(() => window.proto.handles.targetOf('b')); await touch('touchEnd', []); await wait(60); e = await S();
      check('端: 下へ引き続けると地図が動き、対象は隠れない', e.y > a.y + 20 && q[1] < B, `${Math.round(e.y - a.y)} ${Math.round(q[1])}<${Math.round(B)}`); await text('.dock button', '取消').tap();
      // 倍率を変えても押せる
      for (const z of [0.6667, 1, 4]) for (const [name, tab, count] of [['道路', '交通', 2], ['ガス', '電気水道', 1]]) { await pick[1](tab, name); await p.evaluate((z) => window.proto.view.lookAt(40, 28, z, false), z); await wait(60); await tapAt([196, 330]); await reachable(`倍率${z} ${name}: つまみが押せる所に出る`, count); await text('.dock button', '取消').tap(); await wait(60); }
    }
    await tap('.dock [aria-label=道具をやめる]');
    // 予算と速度
    if (n === 1) await tap('.l1-funds'); if (n === 2) await swipe([190, (vh || 659) - 34], [190, (vh || 659) - 120]); if (n === 3) { await tap('.l3-menu-btn'); await shot('an3-7b-menu'); await small('案3 メニュー'); await text('.l3-menu button', '予算').tap(); }
    await wait(250); check(`案${n}: 予算が開く`, await p.locator('.sheet h2', { hasText: '予算' }).count() === 1); await shot(`an${n}-7-budget`); await small(`案${n} 予算`); await tap('.sheet [aria-label=閉じる]'); await wait(260);
    if (n === 1) { await text('.l1-tab', '情報').tap(); await shot('an1-7b-info'); for (const i of ['グラフ', '地図', '条例', '人口', '産業', '近隣の街', '新聞', '災害', '出動', '表示', '保存・設定']) { await text('.info-item', i).tap(); await wait(60); await small(`情報 ${i}`); if (i === 'グラフ') await shot('info-graph'); if (i === '地図') await shot('info-map'); if (i === '条例') await shot('info-ordinance'); await tap('.sheet [aria-label=戻る]'); } await tap('.sheet [aria-label=閉じる]'); await wait(260); }
    await tap('.speed-more'); await shot(`an${n}-8-speed`); await small(`案${n} 速度`); await text('.speed-item', '速い').tap(); e = await S(); check(`案${n}: 速度`, e.speed === 3);
    await look(27, 20); await touch('touchStart', [[180, 330]]); await touch('touchEnd', []); await wait(300); check(`案${n}: 押すと問い合わせ`, await p.locator('.sheet .query').count() === 1); if (n === 1) await shot('info-query'); await tap('.sheet [aria-label=閉じる]'); await wait(260);
    if (n === 3) { await tap('.sample'); await wait(250); await shot('sample-switch'); await small('切り替え'); await text('.sheet .toggle', '左に').tap(); await tap('.sheet [aria-label=閉じる]'); await wait(260); await tap('.l3-btn[data-group=services]'); await tap('.l3-btn[data-group=services]'); await shot('an3-9-left'); await small('案3 左'); }
  }
  check('コンソールのエラーと警告が無い', !errs.length, errs.slice(0, 5).join(' / ')); check('外部のホストを読まない', !out.length, out.join(' '));
  console.log(res.filter((x) => !x).length, 'NG /', res.length); await b.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
