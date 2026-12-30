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
