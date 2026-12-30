# 進捗

新しい会話は、`CLAUDE.md` とこのファイルを読めば、再調査なしで続きから始められる。詳細は各段階のファイルにある。

## 今の状態(2026-12-30)

- 方針: Godot を使わない。`native/core` を `wasm32-unknown-unknown` にして、画面は `web/` に TypeScript と canvas で作る(`CLAUDE.md` の「方針」)。
- 段階1(最小の実験)を実行中。結果は `docs/web-port/stage1.md` に書く。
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

- 表示言語(上流の翻訳に日本語は無い)。段階3より前に決める。
- 既定のブランチへの反映の時期。

## 届かなかったホスト

- `redirector.gvt1.com`(基準のビルド中に拒否された。接続元は不明。ビルドへの影響は無い)。
