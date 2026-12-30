// Runs the calls of manage.txt with web/src/engine.ts in Chrome, and compares
// every printed value and the saved bytes with `manage_city run`. Then it
// measures how long each call takes.
//
// NODE_PATH=$(npm root -g) node check_manage.cjs <city> <script> <native output> <native city file> [<timing output>]
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '../../..');
const esbuild = require(path.join(root, 'web/node_modules/esbuild'));
const [cityPath, scriptPath, outputPath, savedPath, timingPath] = process.argv.slice(2);
const DELTA_MSEC = 200;
const MEASURED_CALLS = 200;

async function main() {
  const bundle = await esbuild.build({
    entryPoints: [path.join(root, 'web/src/engine.ts')],
    bundle: true,
    format: 'esm',
    write: false,
  });
  const files = {
    '/': ['text/html', Buffer.from('<!doctype html><title>check</title>')],
    '/engine.js': ['text/javascript', Buffer.from(bundle.outputFiles[0].contents)],
    '/city': ['application/octet-stream', fs.readFileSync(cityPath)],
    '/wasm': ['application/wasm', fs.readFileSync(path.join(root, 'web/dist/sc2k_web.wasm'))],
  };
  const server = http.createServer((request, response) => {
    const file = files[request.url];
    response.writeHead(file ? 200 : 404, { 'content-type': file ? file[0] : 'text/plain' });
    response.end(file?.[1]);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(play, [fs.readFileSync(scriptPath, 'utf8'), DELTA_MSEC, MEASURED_CALLS]);
  await browser.close();
  server.close();

  const native = fs.readFileSync(outputPath, 'utf8').trimEnd().split('\n');
  const different = native.findIndex((line, at) => line !== result.lines[at]);

  if (different >= 0 || native.length !== result.lines.length) {
    console.error(`line ${different + 1} of ${native.length}, ${result.lines.length} in Chrome`);
    console.error(`native ${native[different]}\nchrome ${result.lines[different]}`);
    process.exitCode = 1;
  }

  for (const [name, bytes] of [['', result.city], ['.state', result.state]]) {
    if (!fs.readFileSync(savedPath + name).equals(Buffer.from(bytes, 'base64'))) {
      console.error(`the saved bytes differ: ${savedPath}${name}`);
      process.exitCode = 1;
    }
  }

  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  }

  const timing = Object.entries(result.timing).map(([name, [mean, most]]) => `${name} ${mean.toFixed(3)} ${most.toFixed(1)}`);
  if (timingPath) {
    fs.writeFileSync(timingPath, `call, mean ms, most ms\n${timing.join('\n')}\n`);
  }
  console.log(`${native.length} lines, ${process.exitCode ? 'DIFFERENT' : 'the same'}`);
}

// runs in the page
async function play([script, deltaMsec, measuredCalls]) {
  const { Engine, BUDGET_ITEMS } = await import('/engine.js');
  const read = async (name) => (await fetch(name)).arrayBuffer();
  const engine = await Engine.load('/wasm');
  engine.openCity(await read('/city'), 1);
  engine.setSpeed(4);
  const lines = [];
  let now = 0;
  let rates;
  let accepts = false;

  const flat = (value) => (typeof value === 'object' ? Object.values(value).flatMap(flat) : [Number(value)]);
  const print = (name, value) => lines.push(`${name} ${flat(value).join(' ')}`);
  const budget = (name) => print(name, engine.budget(rates));
  const hash = (bytes) => bytes.reduce((value, byte) => Math.imul(value ^ byte, 0x01000193) >>> 0, 0x811c9dc5);
  const events = () => {
    for (const { kind, ...values } of engine.events()) {
      print(kind[0].toUpperCase() + kind.slice(1), values);
    }
  };
  const tick = () => {
    now += deltaMsec;
    engine.advance(deltaMsec, now);

    for (let question; (question = engine.status().question) !== 0; ) {
      print('question', engine.question());

      if (question === 1) {
        budget('asked');
        engine.answerBudget(rates ?? BUDGET_ITEMS.map((name) => engine.budget().items[name].rate), false);
      } else {
        engine.answer(accepts);
      }
    }

    events();
  };
  const commands = {
    speed: (speed) => engine.setSpeed(speed),
    days: (days) => {
      const last = engine.status().ageInDays + days;
      while (engine.status().ageInDays < last) tick();
    },
    ticks: (ticks) => {
      for (let done = 0; done < ticks; done++) tick();
    },
    rates: (...wanted) => (rates = wanted),
    accepts: (value) => (accepts = value !== 0),
    set: (automatic) => engine.setBudget(rates ?? [], automatic !== 0),
    ordinance: (ordinance, enabled) => engine.setOrdinance(ordinance, enabled !== 0),
    issue: () => print('bond', engine.issueBond()),
    repay: () => print('bond', engine.repayBond()),
    tax: (industry, rate) => engine.setIndustryTax(industry < 0 ? 'all' : industry, rate),
    allow: (allow) => engine.allowDisasters(allow !== 0),
    disaster: (disaster, x, y) => {
      lines.push(`started ${engine.startDisaster(disaster, { x, y })}`);
      events();
      print('emergency', engine.emergency());
    },
    send: (kind, x, y) => print('sent', engine.sendUnit(kind, x, y)),
    recall: () => engine.recallUnits(),
    reopen: () => {
      lines.push(`restored ${engine.openGame(engine.saveGame(), 1)}`);
    },
    show: () => {
      budget('budget');
      print('months', engine.budgetMonths(rates));
      print('ordinances', engine.ordinances());
      const { rates: bonds, ...terms } = engine.bonds();
      print('bonds', [terms, bonds]);
      print('graphs', engine.graphs());
      print('population', engine.population());
      print('industries', engine.industries());
      print('neighbors', engine.neighbors());
      print('emergency', engine.emergency());
      print('status', engine.status());
      for (let kind = 0; kind < 18; kind++) print(`map ${kind}`, hash(engine.dataMap(kind)));
    },
  };

  for (const line of script.split('\n').filter((line) => line && !line.startsWith('#'))) {
    lines.push(line);
    const [name, ...numbers] = line.split(' ');
    commands[name](...numbers.map(Number));
  }

  const saved = engine.saveGame();
  const base64 = (bytes) => btoa(Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join(''));
  const timing = {};
  const measure = (name, call) => {
    // the clock of the page has steps of 0.1 ms
    const times = Array.from({ length: measuredCalls }, () => {
      const before = performance.now();
      call();
      return performance.now() - before;
    });
    timing[name] = [times.reduce((sum, time) => sum + time, 0) / times.length, Math.max(...times)];
  };
  measure('question', () => engine.question());
  measure('budget', () => engine.budget(rates));
  measure('budgetMonths', () => engine.budgetMonths(rates));
  measure('setBudget', () => engine.setBudget(rates, true));
  measure('ordinances', () => engine.ordinances());
  measure('setOrdinance', () => engine.setOrdinance(0, true));
  measure('bonds', () => engine.bonds());
  measure('issueBond', () => engine.issueBond());
  measure('repayBond', () => engine.repayBond());
  measure('graphs', () => engine.graphs());
  measure('population', () => engine.population());
  measure('industries', () => engine.industries());
  measure('setIndustryTax', () => engine.setIndustryTax('all', 5));
  measure('neighbors', () => engine.neighbors());
  for (let kind = 0; kind < 18; kind++) measure(`dataMap ${kind}`, () => engine.dataMap(kind));
  measure('emergency', () => engine.emergency());
  measure('startDisaster', () => engine.startDisaster(1, { x: 64, y: 64 }));
  measure('sendUnit', () => engine.sendUnit(0, 62, 66));
  measure('recallUnits', () => engine.recallUnits());

  return { lines, city: base64(saved.city), state: base64(saved.state), timing };
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
