// Makes web/dist: the pages, the scripts, the WebAssembly module, the test city,
// the packed graphics, and the license files. `npm run build` checks the types first.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(WEB);
const DIST = join(WEB, 'dist');
const GRAPHICS = join(ROOT, 'packs/standalone-graphics/graphics');
const TARGET = 'wasm32-unknown-unknown';
// Cloudflare Pages takes no larger file
const MAX_FILE_BYTES = 25 * 1024 * 1024;

function buildModule() {
  const cargo = spawnSync('cargo', ['build', '--release', '--locked', '--lib', '--package', 'sc2k_web', '--target', TARGET], {
    cwd: join(ROOT, 'native'),
    stdio: 'inherit',
    // the browser does not need the function names
    env: { ...process.env, CARGO_PROFILE_RELEASE_STRIP: 'symbols' },
  });

  if (cargo.error) throw cargo.error;
  if (cargo.status !== 0) process.exit(cargo.status ?? 1);

  cpSync(join(process.env.CARGO_TARGET_DIR ?? join(ROOT, 'native/target'), TARGET, 'release/sc2k_web.wasm'), join(DIST, 'sc2k_web.wasm'));
}

// The format of native/web/src/bundle.rs.
function pack(output, folders, files = []) {
  const names = [
    ...files,
    ...folders.flatMap((folder) =>
      readdirSync(join(GRAPHICS, folder), { recursive: true })
        .filter((name) => name.endsWith('.png'))
        .map((name) => `${folder}/${name.replaceAll('\\', '/')}`)
        .sort(),
    ),
  ];
  const word = (value) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32LE(value);
    return bytes;
  };
  const parts = [Buffer.from('RSB1'), word(names.length)];

  for (const name of names) {
    const path = Buffer.from(name);
    const bytes = readFileSync(join(GRAPHICS, name));
    parts.push(word(path.length), word(bytes.length), path, bytes);
  }

  writeFileSync(join(DIST, output), Buffer.concat(parts));
  console.log(`${output}: ${names.length} files`);
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(DIST, 'licenses'), { recursive: true });
buildModule();
await build({
  entryPoints: { main: join(WEB, 'src/main.ts'), style: join(WEB, 'src/style.css'), 'check-export': join(WEB, 'src/check/export.ts') },
  outdir: DIST,
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['safari16', 'chrome110'],
  // copied below, and fetched only when the player chooses the font made of dots
  external: ['*.woff2'],
});
for (const name of ['index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png']) cpSync(join(WEB, 'src', name), join(DIST, name));
cpSync(join(WEB, 'src/check/export.html'), join(DIST, 'check-export.html'));
cpSync(join(ROOT, 'game/tests/fixtures/cities/generated-128.SC2'), join(DIST, 'generated-128.SC2'));
mkdirSync(join(DIST, 'fonts'));
for (const style of ['Regular', 'Bold']) cpSync(join(WEB, `src/fonts/PixelMplus12-OldCity-${style}.woff2`), join(DIST, `fonts/PixelMplus12-OldCity-${style}.woff2`));
cpSync(join(WEB, 'src/fonts/PixelMplus-LICENSE.txt'), join(DIST, 'licenses/PixelMplus-LICENSE.txt'));
pack('graphics.bin', ['masters', 'semantics'], ['pack.json', 'palette.png']);
// no code reads these yet: animation frames, lightmaps, and interface images
pack('graphics-extra.bin', ['animation', 'lights', 'ui']);
cpSync(join(ROOT, 'LICENSE'), join(DIST, 'licenses/LICENSE.txt'));
// as .txt, so that every browser shows it
cpSync(join(ROOT, 'THIRD_PARTY_NOTICES.md'), join(DIST, 'licenses/THIRD_PARTY_NOTICES.txt'));
cpSync(join(GRAPHICS, 'LICENSE-STATUS.txt'), join(DIST, 'licenses/graphics.txt'));
cpSync(join(ROOT, 'game/assets/licenses/CC-BY-4.0.txt'), join(DIST, 'licenses/CC-BY-4.0.txt'));

for (const name of readdirSync(DIST, { recursive: true })) {
  if (statSync(join(DIST, name)).size >= MAX_FILE_BYTES) throw new Error(`${name} is 25 MiB or larger`);
}
