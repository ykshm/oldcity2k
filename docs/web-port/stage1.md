# 段階1: 最小の実験(手順1で停止)

実施日: 2026-12-30(UTC)。

## 結論

**未達。手順1(ネイティブの基準画像)で止めた。** ネイティブの `--render` は `packs/standalone-graphics` を読めず、画像を1枚も出さない。
原作データからの代用や、素材の変換による代用はしていない。`native/web`、`web/`、画像は作っていない。既存のコードの変更は無い。

原因は WebAssembly ではない。core の部品は、変更なしで wasm32 の型検査(`cargo check`)を通る。

## 確かめたこと

### 1. `--render` の実行

バイナリは上流975eee8のリリースビルド。素材のフォルダは引数で渡せず、Godotのユーザーフォルダの `packs/graphics` から読む。そこで一時的な HOME にリンクを置いた。

```sh
R=/home/user/oldcity2k
H=$(mktemp -d)
D=$H/.local/share/godot/app_userdata/OpenSC2K/packs
mkdir -p $D && ln -s $R/packs/standalone-graphics/graphics $D/graphics
env -u XDG_DATA_HOME HOME=$H /home/user/work/rs/native/target/release/opensc2k \
  $R/game/tests/fixtures/cities/generated-128.SC2 --render $H/out.png 2
```

結果は、表示の大きさ `0`、`2`、`2 underground` の3通りとも `Sprite lists must be nonempty arrays`、終了コード1。出力ファイルは無い。
素材の読み込みは都市の読み込みより先にあるので、都市のファイルの読み込みと描画には到達していない。

### 2. 原因

素材の形式が2種類あり、Rust 側は片方だけに対応している。

| | 索引色の形式 | standalone の形式 |
| --- | --- | --- |
| `pack.json` | `large_sprites` と `small_medium_sprites` | `pixel_format: rgba8`、`master_sprites`(499個)、`semantic_images` |
| 画像 | パレット番号のPNG。大中小の3組 | RGBAのPNG。大だけ。中と小は読み込み時に作る |
| Rust(`core/assets/src/packs/graphics.rs` の `GraphicsPack::load`) | 対応 | **未対応** |
| GDScript(`game/src/assets/graphics_pack.gd`) | 対応 | 対応 |

- `native/` のRustのコードに `master_sprites` と `semantic_images` を扱う箇所は無い(検索で0件)。
- この形式の読み込みは GDScript だけにある。`graphics_pack.gd`(451行)、`master_sprite_source.gd`(338行)、`true_color_pack_image.gd`(24行)。
- リポジトリ内のグラフィックの素材は standalone だけで、索引色の形式のものは無い。上流の検証は `ext/graphics` を使うが、これは原作のデータから取り込んだもので、公開リポジトリに無い。
- したがって、今の `--render` をそのまま使うには原作由来の素材が要る。ただし、読み込み処理を Rust に足せば、原作データなしで描ける見込みがある(未検証)。

`CLAUDE.md` の「都市全体を画像として描く処理が Rust 側にある」は正しいが、手元の素材では動かない。

### 3. 色の扱い

`whole_city`(`core/view/src/present.rs`)は、パレット番号の画像にパレットの色を付けて出力する。standalone では見た目の色はRGBA画像にあり、`semantic_images` の番号は道路や水などの材質を示す(`docs/media-pack-format.md`)。

499枚の不透明な画素470,749個を調べた結果:

- 番号の色とRGBAの色が一致: 446,305個(94.8%)。残り5.2%は、番号だけで描くと色が違う。
- RGBAの色がパレットのどれかと完全に一致: 468,956個(99.6%)。

正しい色で描くには、番号とRGBAの両方を使う必要がある。フルカラーの描画は `core/view/src/regions.rs` の `Regions::new_hd` にあるが、出力の経路 `whole_city` は使っていない。`new_hd` は縦横2倍(`ARTWORK_FACTOR = 2`)で描く。

### 4. wasm32 の型検査

```sh
cd /home/user/oldcity2k/native
CARGO_TARGET_DIR=$(mktemp -d) cargo check --locked --target wasm32-unknown-unknown -p sc2k_view -p sc2k_game
```

成功。`sc2k_render`、`sc2k_formats`、`sc2k_assets`、`sc2k_sim`、`sc2k_view`、`sc2k_game` の6つを、変更なしで検査できた。
これは型検査だけで、リンクと実行は確かめていない。スレッドと時刻取得は型検査を通るが、`wasm32-unknown-unknown` では実行時に失敗する。

## 続けるために必要なこと(主の会話か持ち主の判断が要る)

standalone の形式を読む処理を Rust に書くこと。内容は次のとおり。

1. `master_sprites` と `semantic_images` を読み、番号の画像とRGBAの画像を作る。中と小は `master_sprite_source.gd` の `_sample_indices` と同じ規則で作る。
2. 表示にRGBAの色を使う(上の3)。
3. メモリ上のバイト列から読む経路(`GraphicsPack::load` は `std::fs` で直接読む)。

決める必要がある点:

- **置き場所。** 基準の画像を `--render` で作るには、ネイティブでも効く変更が `core/assets` と `native/app` に要る。これは「既存の部品の変更は wasm32 のときだけ」という条件に反する。
  - 案A(推奨): 既存の部品は変えず、読み込み処理を新しい部品 `native/web` に置く。同じ部品に、ネイティブで画像を書き出す小さなプログラムも置いて、それを基準にする。合格の条件は「ネイティブの `--render`」から「同じRustの処理をネイティブで動かした出力」に変わる。
  - 案B: 条件の例外を認め、`core/assets` にこの形式を足す。`--render` も動くようになるが、上流の更新と衝突しやすい。
- **比べる相手の限界。** どちらの案でも、比べるのは同じRustの処理どうしで、確かめられるのは wasm とネイティブの差だけ。読み込み処理の正しさは確かめられない。それには、Godot版の描画と見比べるなど、別の確認が要る。

## 段階2に向けて分かったこと

- スレッド: `core/game/src/runner.rs`、`core/sim/src/sim/budget.rs`(214行と221行付近)、`core/sim/src/sim/tools/rotation.rs`(49行)。今回は実行していないので、描画の経路で当たるかは未確認。
- 時刻取得: `core/sim/src/sim/budget.rs`、`core/sim/src/formats/store.rs`(保存)、`core/game/src/speed.rs`(94行。最高速のときだけ)。同じく未確認。
- ファイル: `Session::open` は `std::fs` で読むが、`Document::parse(&bytes)` と `Session::from_document` を使えばファイルなしで都市を開ける。

## 未実施と未確認

- `native/web`、`web/` の作成、wasm の生成、Chrome での表示、画素の比較、速度と大きさの測定。
- ネイティブの `cargo check --workspace`(コードも workspace も変更していないため、行っていない)。
- 削除済みの `game/assets/expanded` の絵を描画の経路が必要とするか。

---

# やり直し(案A。新しい合格の条件)

実施日: 2026-12-30(UTC)。上の節は前回の記録で、そのまま残している。

## 結論: 段階1の条件1〜3にすべて合格

| 条件 | 結果 | 確かめ方 |
| --- | --- | --- |
| 1. Rust の画像が Godot 版の `create_image` と一致 | **合格** | 大(4160×2944)、中(2080×1472)、小(1040×736)の3枚とも、全画素が一致。加えて、読み込んだスプライト1,497個の番号の画像とRGBAの画像も一致 |
| 2. wasm の出力がネイティブの出力と一致 | **合格** | ヘッドレスの Chrome 159 で、canvas から取り出した大の全画素がネイティブと一致 |
| 3. canvas に表示され、コンソールにエラーが無い | **合格** | 5回開いて、コンソールの出力も失敗した通信も0件。`stage1/web-render.png` |

Godot、ネイティブ、canvas の3つの生のRGBA(大)の sha256 は同じ: `e37099adbdc3abf932d8d1b817814ac520d7b7455575da2d02ce80191e57e1f9`。

既存の crate のソース、GDScript、`game/` は変更していない。`game/assets/expanded` の絵は、この都市の描画では要求されなかった(素材に無い絵を必要とすると描画は失敗するが、失敗しなかった)。

確かめたのはこの都市1つと Chrome だけである。Safari と iPhone の実機では動かしていない。

## 再実行の手順

道具は `stage0-baseline.md` のもの。中間の画像はリポジトリに置いていない(合計約80MB)。

```sh
export PATH=/root/.cargo/bin:$PATH
R=/home/user/oldcity2k
G=$R/packs/standalone-graphics/graphics
C=$R/game/tests/fixtures/cities/generated-128.SC2
T=$R/docs/web-port/stage1
O=$(mktemp -d); mkdir $O/godot $O/rust

# ネイティブの画像
cd $R/native && cargo build --release --locked -p sc2k_web
B=$R/native/target/release/render_city
$B $G $C $O/rust/sprites.bin --sprites
for v in 0 1 2; do $B $G $C $O/rust/city-$v.rgba $v; done
$B $G $C $T/rust-native.png

# Godot の基準(--import は最初の1回だけ。約10秒)
W=/home/user/work/rs/game
/home/user/tools/godot/godot --headless --path $W --import
/home/user/tools/godot/godot --headless --path $W --script $T/godot_reference.gd -- $G $C $O/godot

# 条件1
python3 $T/compare.py sprites $O/godot/sprites.bin $O/rust/sprites.bin
for v in 0 1 2; do python3 $T/compare.py image $O/godot/city-$v.rgba $O/rust/city-$v.rgba $((1040 << v)); done

# 条件2と3(npm run build は cargo も動かす)
cd $R/web && npm ci && npm run build
node $T/check_web.cjs $R/web/dist $O/rust/city-2.rgba $T/web-render.png 5

# 部品の確認
cd $R/native
cargo test --release -p sc2k_web
cargo xtask check-cores
cargo check --workspace --locked
```

## 追加と変更をしたファイル

| ファイル | 理由 |
| --- | --- |
| `native/web/`(crate 名 `sc2k_web`) | 新しい部品。外部の crate は足していない |
| ├ `src/graphics.rs` | `pack.json` の読み込み、番号とRGBAの画像、中と小の生成 |
| ├ `src/painter.rs` | `Builder` の設定と、都市全体の描画 |
| ├ `src/bundle.rs` | まとめた素材のファイルを読む |
| ├ `src/exports.rs` | 橋渡しの関数(wasm32 のときだけ) |
| └ `src/bin/render_city.rs` | ネイティブの画像を書き出す |
| `native/Cargo.toml`、`native/Cargo.lock` | workspace に1つ足した。ほかの依存の版は変わっていない |
| `web/` | 画面。`build.mjs` が `web/dist` を作る。`src/engine.ts` が橋渡しの型、`src/main.ts` が表示 |
| `.gitignore` | `web/dist`、`web/node_modules`(`native/target` は元から対象) |
| `docs/web-port/stage1/` | 比較用の道具3つと画像2枚 |

- 開発用の依存は `esbuild` 0.28.2 と `typescript` 7.1.2 だけ。
- `web/dist` には、権利の表記(`LICENSE`、`THIRD_PARTY_NOTICES.md`、画像のライセンス)も入れた。
- 画面は表示の試験用で、デザインではない。

### デスクトップ版への影響

- `cargo check --workspace --locked`: 成功。
- `cargo build --release --workspace --locked`(`tools/build_native.py` が実行するのと同じ範囲): 成功(3分37秒)。5つの部品 `libopensc2k_*.so` と `opensc2k` ができた。
- `cargo xtask check-cores`: 成功(core の10個)。`sc2k_web` の単体テスト4件: 合格。
- `build_native.py` は `--workspace` でビルドするので、`sc2k_web` も一緒にビルドされる。コピーするのは名前で指定した5つだけなので、`game/bin` には入らない。
- できた部品を Godot で動かす確認と、Android 向けのビルドは行っていない。

## 橋渡しの関数

失敗しうる関数は、成功で0、失敗で1を返す。失敗の文は `rs_error_ptr` と `rs_error_len` で読む。panic の文も同じ場所に入る。wasm が取り込む(import する)関数は無い。

| 関数 | 役割 |
| --- | --- |
| `rs_init()` | 最初に1回呼ぶ。panic の文を残す設定 |
| `rs_alloc(len)`、`rs_free(ptr, len)` | 線形メモリの確保と解放 |
| `rs_error_ptr()`、`rs_error_len()` | 失敗の文(UTF-8) |
| `rs_graphics_decode(ptr, len)` | まとめた素材を読み、PNG を展開する |
| `rs_graphics_derive()` | 中と小を作り、描画用の素材にする |
| `rs_city_open(ptr, len)` | 都市のファイルを読む |
| `rs_painter_open(view)` | 描画の準備。0が小、1が中、2が大 |
| `rs_painter_width()`、`rs_painter_height()` | 都市全体の画素数 |
| `rs_painter_rows(top, rows)` | 指定した行を描く |
| `rs_pixels_ptr()`、`rs_pixels_len()` | 描いたRGBA。次の呼び出しまで有効 |

## Godot 版とそろえた設定

`create_image` に渡した値: 絵のこま0、動く物なし、背景は不透明の `18242c`、災害の印あり、`artwork_factor` 1(画面の1画素に1画素)。
素材は `GraphicsPack.load_root` の結果をそのまま渡した。このため、季節の色、自然の絵、建物の別の絵などの追加表示は入らない。

Rust 側の `Config` は、これに合わせて `building_ground`、`specials`、`natural_terrain`、`tree_shadows` を有効、`effects` を7、`phase` を0にした。`Regions::new_hd` とは `building_ground`、`specials`、`natural_terrain`、`effects` が違う。

## 当たった問題

**水際のます目の線。** 最初の比較で、大の22,578画素(0.18%)、中の11,626画素、小の4,920画素が違った。原因は水際の地形だけで使う判定だった。

- `Builder` は、水の上にます目の線を引かないために、番号の画像(`Sprite.la`)で水かどうかを判定する。
- Godot 版の画像の出力は、色を付けた画像を LA8 に変換して渡す。このため `la` に入るのは番号ではなく、赤緑青の平均になる。水と判定されず、水の上にも線が引かれる。
- `painter.rs` の `use_export_labels` で同じ値を作ると、3枚とも一致した。

つまり、今の画像は**上流の画像の出力の癖まで再現している**。番号をそのまま渡すと、水の上の線は消える。`use_export_labels` の呼び出しを外すだけで切り替わる。

## 測った数字

クラウドのVM(4 vCPU)。ブラウザはヘッドレスの Chrome 159、サーバーは同じVMの中。iPhone の時間ではない。

### 大きさ

| ファイル | そのまま(バイト) | gzip -9 |
| --- | --- | --- |
| `sc2k_web.wasm` | 493,677 | 188,823 |
| `graphics.bin`(表示に使う1,055個) | 1,338,309 | 1,056,114 |
| `graphics-extra.bin`(動く絵、光、画面用の2,552個。まだ読まない) | 1,727,268 | 1,016,864 |
| `generated-128.SC2` | 66,618 | 18,752 |
| `main.js` | 3,018 | 1,252 |

段階1の表示で受け取る量は、合計で約1.9MB(gzip で約1.27MB)。2つの素材のファイルには、PNG 3,606個と `pack.json` がすべて入っている。

### 時間(5回の範囲、ミリ秒)

| 内訳 | wasm | ネイティブ |
| --- | --- | --- |
| 取得(wasm の準備を含む) | 19〜25 | - |
| PNG の展開 | 117〜124 | 約60〜62 |
| 中と小の生成 | 22〜24 | 約13〜15 |
| 都市を開く | 1 | - |
| 描画の準備 | 13〜16 | 下に含む |
| 描画(12.2M画素。canvas への転送を含む) | 1,557〜1,639 | 約1,240〜1,260 |
| **ページを開いてから表示まで** | **1,761〜1,847** | - |

### メモリ

wasm の線形メモリは最大 47,579,136バイト(45.4MiB)。これとは別に、canvas が4160×2944で約47MiBを使う(画素数からの計算)。

## スレッドと時刻取得

この経路では、どの箇所にも当たらなかった。読み込みから表示まで panic は無く、wasm の修正も要らなかった。

- 使ったのは `Document::parse`、`city_of`、`Builder` で、`Session` と1日分の計算は動かしていない。
- 段階2で時間を進めると、`runner.rs`、`budget.rs`、`rotation.rs`、`speed.rs` に当たる可能性がある。未確認。

## 段階2に向けて分かったこと

- **全体を描き直すと約1.6秒かかる。** 操作のたびに全体を描くことはできない。`regions.rs` と同じく、範囲ごとに描いて保持し、変わった所だけ描く方式が要る。または頂点を渡して WebGL で描く。どちらにするかは実機で測って決める。
- `Regions` をそのまま使うと、建物の下の地面が描かれない(設定が固定)。範囲ごとの保持は `native/web` に書く。
- `npm run build` は `cargo` と `wasm32-unknown-unknown` を必要とする。Cloudflare Pages のビルド環境に Rust 1.94 があるかは未確認。無ければ、導入のコマンドを足すか、ビルド済みの出力を渡す方法が要る。
- `web/build.mjs` は wasm から関数の名前を除いている。実行時の失敗を調べるときは、`CARGO_PROFILE_RELEASE_STRIP` を外すと名前が残る。

## 未解決の点

- 水の上のます目の線を残すか、消すか。段階2の見た目として決める(合格の条件1と一致するのは残すほう)。
- iPhone の Safari での動作、時間、メモリは未確認。4160×2944の canvas が使えるかも含む。
- 光の画像(`lightmap`)と動く絵のこまは、まだ読んでいない。Godot 版が行う、それらの検査も移していない。
- `pack.json` の、この素材が使わない機能(`traffic_mask`、`parcel` など)には対応していない。あればエラーにする。
