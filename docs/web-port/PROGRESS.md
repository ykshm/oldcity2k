# 進捗

新しい会話は、`CLAUDE.md` とこのファイルを読めば、再調査なしで続きから始められる。詳細は各段階のファイルにある。

## 今の状態(2026-12-30)

- 方針: Godot を使わない。`native/core` を `wasm32-unknown-unknown` にして、画面は `web/` に TypeScript と canvas で作る(`CLAUDE.md` の「方針」)。
- 段階1(最小の実験)は、手順1(ネイティブの基準の画像)で止まった。不合格の扱いで、持ち主の判断を待っている。詳細は `docs/web-port/stage1.md`。
  - ネイティブの `--render` は `packs/standalone-graphics` を読めない(`Sprite lists must be nonempty arrays`)。Rust の `core/assets` の `GraphicsPack::load` は索引色の形式だけに対応する。standalone の形式(`master_sprites`、RGBA、`semantic_images`)を読む処理は GDScript にだけある(`game/src/assets/graphics_pack.gd`、`master_sprite_source.gd`、`true_color_pack_image.gd`)。索引色の形式の素材はリポジトリに無い(上流の検証は原作由来の `ext/graphics` を使う)。
  - core の6部品(`sc2k_render`、`sc2k_formats`、`sc2k_assets`、`sc2k_sim`、`sc2k_view`、`sc2k_game`)は、変更なしで `wasm32-unknown-unknown` の `cargo check` を通った。リンクと実行は未確認。
  - `native/web` と `web/` は未作成。コードの変更は無い。
  - 追加の調査(`docs/web-port/stage1-gap.md`。読むだけで、ビルドと実行はしていない): 都市を描く本体は Rust にある(`core/render` の `Builder`、`raster_artwork`)。段階1に足りないのは、standalone の形式の読み込み、中と小の番号画像の生成、建物の下の地面の設定(`Regions::new_hd` は無効に固定。`Builder` を直接使えば避けられる)。新しい部品だけで書ける見込みで、300〜650行の見立て。RGBA の PNG の展開は Rust にある(`core/formats/src/png.rs` の `decode_rgba`)。道具、問い合わせ、予算、新しい都市、保存の本体も Rust にある。段階2以降に、動く絵(118個)の再生と標識の文字の表示が要る。夜の光、天候、雲などは Rust に一部しか無く、Web版の見た目は Godot 版の「Vanilla」の設定に相当するものになる。
  - 比較用の画像の候補: Godot 版の `game/src/view/isometric/image_render.gd` の `create_image`(同じ `raster_artwork` を使う)。ヘッドレスで動くかは未確認。
  - 決める必要があること: standalone の形式を読む処理を Rust に書くか。書く場合の置き場所(新しい部品 `native/web` か、`core/assets` か)と、合格の条件の変更。
- 既定のブランチ `main` は README.md だけ。作業は `claude/gifted-ptolemy-l8amjq`。`main` への反映は持ち主の了承が要る。

## リポジトリの成り立ち

- `ykshm/oldcity2k` は GitHub の Fork ではない。空のリポジトリに、上流 `Realm667/Reticulating-Splines` の `reticulating-splines`(975eee8、2412コミット)を、関係の無い履歴どうしの統合として取り込んだ。README.md は上流のものにした。
- remote `upstream` は読むだけ(push先は無効にしてある)。上流の更新は `git fetch upstream reticulating-splines` と `git merge` で取り込める。
- Wren M. Weburg 氏の絵を作業ツリーから削除した(持ち主の判断)。対象は `game/assets/expanded/` の `supermall.png`、`supermall-light.png`、`supermall.json`、その `.import` 2つ、`landmarks.json`。`THIRD_PARTY_NOTICES.md` に削除した旨を書いた。削除前のコミットの履歴には残っている。
- 削除の影響は未確認。Rust はこれらのファイルを埋め込んでいない(`include_bytes!` などは無い)。GDScript 側(`game/src/assets/expanded_graphics.gd` など)と `game/tests/expanded_city_test.gd`、`game/export_presets.cfg` は参照している。デスクトップ版でスーパーモールとランドマークがどうなるかは、Godot で動かして確かめていない。

## 道具(このセッションのVMに入れたもの。次のセッションには残らない)

新方針で使うもの:

| 道具 | 版 | 備考 |
|---|---|---|
| Rust | 1.94.1(`native/rust-toolchain.toml` の固定) | `rustup target add wasm32-unknown-unknown` を追加済み |
| node / npm | 22.24.0 | 最初から入っている |
| Chromium と Playwright | 最初から入っている | `require('playwright')` がどこからでも動く |
| apt | `libasound2-dev` | ネイティブのビルドに必要 |

セットアップスクリプトの案は、段階1が終わって道具の構成が決まってから示す。

## 基準(改修前の上流 975eee8。`/home/user/work/rs` で実行)

- Linux x86_64 向けのネイティブ部品5つのビルド: 成功(4分50秒)。
- `cargo test`: 614件合格、不合格0(2分57秒)。うち6件(`core/view/tests/renders.rs` を含む)は、原作データなどが無いと何も確かめずに合格になる。
- Godot 側のテストと、エディタでの取り込み確認: 方針変更のため未実行。
- 詳細: `docs/web-port/stage0-baseline.md`。

## 旧方針の記録(Godot ごとWebに書き出す。2026-12-30 に中断)

後で戻る可能性があるので残す。旧方針のためのコードの変更は無い。

- Godot は 4.7.2(上流のCIと同じ)。公式の書き出しテンプレートに、単一スレッド用かつ拡張対応のもの(`web_dlink_nothreads_debug.zip`、`web_dlink_nothreads_release.zip`)が含まれる。自前のビルドは不要。
- 公式のWeb用テンプレートのビルドに使われた Emscripten は 4.0.20(テンプレートの `godot.js` に記載)。Godot のソースのCI設定の 4.0.11 とは違う。
- 最小のプロジェクト(GDExtension なし)を debug のテンプレートで書き出し、ヘッドレスの Chrome で起動した。GDExtension の読み込みと、release での起動は未確認。
- テンプレートの `side.wasm` は約42〜44MBで、Cloudflare Pages の1ファイル25MiBを超える(debug は gzip で約10.8MB)。
- Rust の nightly は 1.103.0(2026-12-29)。`rust-src` と `wasm32-unknown-emscripten` を入れた。ビルドは試していない。
- 道具の導入はGodot側が約1分(Rustを含まない)。手順、ダウンロード元、セットアップスクリプトの案: `docs/web-port/stage0-tools.md`。
- 未着手で残ったこと: 旧方針の段階1(`opensc2k_formats` を emscripten 向けにビルドして最小のプロジェクトで呼ぶ)以降すべて。`experimental-threads` と単一スレッドの両立は未確認。

## 持ち主に確認すること

- (決定済み)表示言語は日本語。
- 既定のブランチへの反映の時期。

## 届かなかったホスト

- `redirector.gvt1.com`(基準のビルド中に拒否された。接続元は不明。ビルドへの影響は無い)。
