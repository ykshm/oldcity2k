# 段階0: 改修前の基準(旧方針の記録)

実施日: 2026-12-30(UTC)。対象: 上流のコミット `975eee8`(`/home/user/work/rs` に複製。ソースは変更していない)。
途中で方針が変わった(Godotを使わず、Rustの core を `wasm32-unknown-unknown` にする)ため、Godot側の確認は行っていない。

## 結果

| 項目 | 結果 | 時間 |
| --- | --- | --- |
| ネイティブ部品5つのビルド(Linux x86_64) | 成功 | 4分50秒(Rustは4分04秒。残りの大半はFluidSynth) |
| `cargo xtask check-cores` | 成功(core の10個がGodotに依存しない) | 1.4秒 |
| `cargo test --release --workspace --no-fail-fast` | 614件合格、0件不合格、0件 ignored。ただし6件は中身を実行していない(下記) | 2分57秒(うちビルド2分54秒) |
| Godot側のテスト | **方針変更のため未実行** | - |
| Godotエディタでの取り込みとGDExtensionの読み込み確認 | **方針変更のため未実行** | - |

4 vCPUでの初回ビルドの時間。テストは、ビルド済みの依存を使った時間。

### 実際には確かめていないテスト(6件)

次のテストは、入力ファイルが無いと何も確かめずに戻り、合格と数えられる。必要な `references/`(原作のデータ)と `ext/graphics` は上流の公開リポジトリに無い。実質の合格は608件。

- `core/view/tests/renders.rs`: `renders_match_the_godot_painter`
- `core/game/tests/corpus.rs`: `supplied_city_days_match_the_corpus`
- `core/sim/src/formats/corpus_tests.rs`: `supplied_cities_and_scenarios_match_the_corpus`
- `core/game/src/edits/tests.rs`: `metropolis_tools_do_not_alias_road_slots_and_undo_as_one_building`、`an_edit_undoes`、`demolition_raises_dust`

都市全体の描画を検証するテスト `renders.rs` は、この環境では検証になっていない。新方針の段階1では、`generated-128.SC2` と `packs/standalone-graphics` を使ってネイティブの `--render` の画像を作り、それと比べる必要がある。
生成済みの都市を使う `generated_city_days_match_the_corpus`、`generated_cities_match_the_corpus` は入力がそろっており、実際に確かめて合格した。

## 入れた道具の版

| 道具 | 版 |
| --- | --- |
| rustup | 1.29.2 |
| Rust 1.94(`native/rust-toolchain.toml` の指定) | rustc 1.94.1 (e408947bf 2026-03-25)、clippy、rustfmt |
| 1.94 のターゲット | `x86_64-unknown-linux-gnu`、`wasm32-unknown-unknown`(新方針用) |
| nightly(旧方針用) | rustc 1.103.0-nightly (86e1353db 2026-12-29)。`rustup` の日付は 2026-12-30。`rust-src` と `wasm32-unknown-emscripten` を含む |
| apt | `libasound2-dev` 1.2.11-1ubuntu0.6(`native/app` の cpal が使う) |
| 最初からあったもの | Ubuntu 24.04.5、gcc、clang、cmake 3.28.3、ninja、Python 3.13.18 |

`wasm32-unknown-unknown` は導入だけで、ビルドは試していない。

## 手順

```sh
export PATH=/root/.cargo/bin:$PATH
apt-get update && apt-get install -y --no-install-recommends libasound2-dev
rustup toolchain install 1.94 --profile minimal -c clippy -c rustfmt
cd /home/user/work/rs/native
rustup target add wasm32-unknown-unknown
rustup target list --installed

# 旧方針に戻る場合だけ
rustup toolchain install nightly-2026-12-30 --profile minimal -c rust-src -t wasm32-unknown-emscripten

# ネイティブ部品のビルド(バックグラウンドで実行する)
cd /home/user/work/rs && python3 tools/build_native.py

# テスト
cd /home/user/work/rs/native
export OPENSC2K_FLUIDSYNTH=/home/user/work/rs/game/bin/opensc2k_audio/linux-x86_64/libfluidsynth.so.3
export OPENSC2K_REQUIRE_FLUIDSYNTH=1
cargo xtask check-cores
cargo test --release --workspace --no-fail-fast
```

nightly は、実際には日付なしの `nightly` で入れた。上の日付つきの指定は再現用の案で、実行していない。

## 生成物

`/home/user/work/rs/game/bin/` の下。`native/target` は約1.1GB。

| ファイル | バイト |
| --- | --- |
| `opensc2k_simulation/linux-x86_64/libopensc2k_simulation.so` | 8,016,840 |
| `opensc2k_rendering/linux-x86_64/libopensc2k_rendering.so` | 4,491,136 |
| `opensc2k_formats/linux-x86_64/libopensc2k_formats.so` | 4,737,624 |
| `opensc2k_audio/linux-x86_64/libopensc2k_audio.so` | 3,611,264 |
| `opensc2k_scripting/linux-x86_64/libopensc2k_scripting.so` | 4,931,760 |
| `opensc2k_audio/linux-x86_64/libfluidsynth.so.3` | 5,873,160 |

ログ: `/home/user/work/logs/`(`build_native.log`、`cargo_test.log`、`rustup.log`、`apt.log`)。セッションが終わると消える。

## セットアップスクリプトに入れる行の案(新方針用)

スクリプト全体を通しての実行はしていない。

```sh
apt-get update && apt-get install -y --no-install-recommends libasound2-dev
/root/.cargo/bin/rustup toolchain install 1.94 --profile minimal -c clippy -c rustfmt -t wasm32-unknown-unknown
```

rustup が最初から無い環境では、先に rustup を入れる行が要る。`libasound2-dev` はネイティブのゲーム(`--render`)とワークスペース全体のビルドに要る。

## 未解決の点

- Godot側のテストとGDExtensionの読み込みは未確認。旧方針に戻る場合に行う。コマンドの案(未実行): `tools/validate_project.sh --suite headless --keep-going --skip-native-tests --godot /home/user/tools/godot/godot`。登録は302件。`references/` などが要るテストは飛ばされる。
- 上流のCIは Godot 4.7.2 と、非公開の素材のリポジトリを使う。その素材に依存する検証は、ここでは再現できない。
- `docs/development.md` は、このコミットの上流に無い。手順は `AGENTS.md`、`docs/native-workspace.md`、`.github/workflows/test.yml` に従った。
- ビルド中に `redirector.gvt1.com` への接続が3回拒否された(HTTP 403)。どのプログラムの接続かは確かめていない。ビルドは成功した。
