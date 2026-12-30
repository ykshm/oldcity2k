// The image export in the browser. docs/web-port/stage1/check_web.cjs compares
// it with the native and the Godot image.
import { Engine } from '../engine';

const LARGE = 2;
const BAND_ROWS = 128;

const status = document.querySelector<HTMLElement>('#status')!;
const canvas = document.querySelector<HTMLCanvasElement>('#city')!;

async function file(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.arrayBuffer();
}

/** Let the browser show the page between long calls. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

/** Run a step and record it as a performance measure, which the check reads. */
async function step<T>(name: string, text: string, run: () => T | Promise<T>): Promise<T> {
  status.textContent = text;
  await breathe();
  const start = performance.now();
  const result = await run();
  performance.measure(name, { start, end: performance.now() });
  return result;
}

async function show(): Promise<void> {
  const [engine, graphics, city] = await step('fetch', '読み込んでいます', () =>
    Promise.all([Engine.load('sc2k_web.wasm'), file('graphics.bin'), file('generated-128.SC2')]),
  );
  await step('decode', '画像を展開しています', () => engine.decodeGraphics(graphics));
  await step('derive', '縮小した画像を作っています', () => engine.deriveGraphics());
  await step('city', '都市を開いています', () => engine.openCity(city, 1));
  const size = await step('prepare', '描画の準備をしています', () => engine.openExport(LARGE));

  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('canvas を使えません');

  await step('paint', '描いています', async () => {
    for (let top = 0; top < size.height; top += BAND_ROWS) {
      const rows = Math.min(BAND_ROWS, size.height - top);
      context.putImageData(engine.exportRows(top, rows, size.width), 0, top);
      await breathe();
    }
  });

  performance.measure('total', { start: 0, end: performance.now() });
  document.documentElement.dataset.memory = String(engine.memoryBytes);
  document.documentElement.dataset.state = 'ready';
  status.textContent = `表示しました(${(performance.now() / 1000).toFixed(1)}秒)`;
}

show().catch((error: unknown) => {
  console.error(error);
  document.documentElement.dataset.state = 'failed';
  status.textContent = `表示できませんでした: ${error instanceof Error ? error.message : String(error)}`;
});
