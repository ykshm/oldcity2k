// The smallest page that shows the city and lets time pass, to test the engine.
// It is no design; the real page replaces it.
import { Engine, Question, Speed, type View } from './engine';

const VIEW: View = 1;
const REGION = 256;
// a page that was hidden must not run its missed days at once
const LONGEST_FRAME = 250;
const LABELS: [Speed, string][] = [
  [Speed.pause, '停止'],
  [Speed.turtle, '遅い'],
  [Speed.llama, '普通'],
  [Speed.cheetah, '速い'],
  [Speed.swallow, '最速'],
];

const line = document.querySelector<HTMLElement>('#status')!;
const canvas = document.querySelector<HTMLCanvasElement>('#city')!;

async function file(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.arrayBuffer();
}

async function start(): Promise<void> {
  const [engine, graphics, city] = await Promise.all([Engine.load('sc2k_web.wasm'), file('graphics.bin'), file('generated-128.SC2')]);
  engine.decodeGraphics(graphics);
  engine.deriveGraphics();
  engine.openCity(city, Date.now());
  engine.setSpeed(Speed.pause);
  engine.openView(VIEW);

  const { width, height } = engine.viewSize(VIEW);
  Object.assign(canvas, { width, height });
  const context = canvas.getContext('2d', { alpha: false })!;
  const paint = (column: number, row: number): void =>
    context.putImageData(engine.paint(VIEW, column * REGION, row * REGION, REGION, REGION), column * REGION, row * REGION);

  for (let row = 0; row * REGION < height; row++) {
    for (let column = 0; column * REGION < width; column++) paint(column, row);
  }

  for (const [speed, label] of LABELS) {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = () => engine.setSpeed(speed);
    document.querySelector('#speeds')!.append(button);
  }

  let last = performance.now();
  const frame = (now: number): void => {
    engine.advance(Math.min(Math.max(now - last, 0), LONGEST_FRAME), now);
    last = now;
    const status = engine.status();
    if (status.question !== Question.none) engine.answer(false);
    for (const [column, row] of engine.syncView(VIEW, REGION, Math.floor(now / 100))) paint(column, row);
    line.textContent = `${status.year}年${status.month}月${status.day}日 資金${status.funds} 人口${status.population} 速度${status.speed}`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  document.documentElement.dataset.state = 'ready';
}

start().catch((error: unknown) => {
  console.error(error);
  document.documentElement.dataset.state = 'failed';
  line.textContent = `表示できませんでした: ${error instanceof Error ? error.message : String(error)}`;
});
