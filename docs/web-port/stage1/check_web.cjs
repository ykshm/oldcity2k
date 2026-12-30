// Serves web/dist, opens it in headless Chrome, and compares the canvas pixels
// with the native output.
//
// node check_web.cjs <web/dist> <native .rgba file> <screenshot.png> [runs]
//
// It opens check-export.html, the page of the image export (index.html before stage 2).
const { chromium } = require('playwright');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const [dist, nativeFile, screenshot, runs = '1'] = process.argv.slice(2);

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  const file = path.join(dist, url === '/' ? 'index.html' : path.normalize(url));
  if (!fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  response.end(fs.readFileSync(file));
});

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  console.log(`Chrome ${browser.version()}`);
  const expected = fs.readFileSync(nativeFile);
  const problems = [];
  // the pixel comparison below makes Chrome warn about its own getImageData
  // calls, so the console counts only until the page is ready
  let comparing = false;

  for (let run = 0; run < Number(runs); run++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
    const page = await context.newPage();
    page.on('console', (message) => comparing || problems.push(`console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('response', (response) => response.status() >= 400 && problems.push(`HTTP ${response.status()} ${response.url()}`));
    page.on('requestfailed', (request) => problems.push(`request failed: ${request.url()}`));
    await page.goto(`http://127.0.0.1:${server.address().port}/check-export.html`);
    await page.waitForFunction(() => document.documentElement.dataset.state, null, { timeout: 60000 });
    const result = await page.evaluate(() => {
      const canvas = document.querySelector('#city');
      const measures = performance.getEntriesByType('measure').map((entry) => [entry.name, Math.round(entry.duration)]);
      return {
        ...document.documentElement.dataset,
        width: canvas.width,
        height: canvas.height,
        milliseconds: Object.fromEntries(measures),
      };
    });
    console.log(JSON.stringify(result));
    if (result.state !== 'ready') problems.push(`state ${result.state}`);

    if (run === 0) {
      comparing = true;
      await page.screenshot({ path: screenshot, fullPage: true });
      const parts = [];
      // base64 in bands keeps each message to the page small
      for (let top = 0; top < result.height; top += 256) {
        parts.push(
          Buffer.from(
            await page.evaluate((top) => {
              const canvas = document.querySelector('#city');
              const rows = Math.min(256, canvas.height - top);
              const { data } = canvas.getContext('2d').getImageData(0, top, canvas.width, rows);
              let text = '';
              for (let at = 0; at < data.length; at += 32768) text += String.fromCharCode(...data.subarray(at, at + 32768));
              return btoa(text);
            }, top),
            'base64',
          ),
        );
      }
      const pixels = Buffer.concat(parts);
      const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
      console.log(`canvas ${pixels.length} bytes ${hash(pixels)}\nnative ${expected.length} bytes ${hash(expected)}`);
      if (!pixels.equals(expected)) problems.push('the canvas differs from the native output');
      else console.log('identical');
    }
    await context.close();
    comparing = false;
  }

  await browser.close();
  server.close();
  problems.forEach((problem) => console.error(problem));
  console.log(problems.length ? 'FAIL' : 'PASS: no console messages, no failed requests');
  process.exitCode = problems.length ? 1 : 0;
})();
