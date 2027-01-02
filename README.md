# oldcity2k

[Reticulating Splines](https://github.com/Realm667/Reticulating-Splines)(Daniel Gimmer / Realm667 が公開している、1990年代の都市づくりゲームの再実装)から派生したリポジトリです。その計算の部分(Rust)を WebAssembly にして、iPhone の Safari と PC のブラウザで遊べる Web版を作る実験をしています。

- 遊べる場所: https://oldcity2k.ykshm.com (https://oldcity2k.pages.dev でも同じものが開きます。保存した都市は、アドレスごとに別に入ります)
- 状態: 実験中です。動作を確かめた範囲と、まだ確かめていない点は `docs/web-port/PROGRESS.md` にあります。

This repository is derived from Reticulating Splines by Daniel Gimmer (Realm667). It adds an experimental web version for iPhone Safari and desktop browsers, built from the Rust simulation core as WebAssembly with a new screen in TypeScript.

## Web版にあるもの

- 都市の建設(道路、線路、電線、区画、発電所、水道、公共施設、整地、撤去)、問い合わせ
- 新しい都市の作成、始める前の地形の編集、ブラウザ内への保存と再開、`.sc2` ファイルの読み込みと書き出し
- 予算、条例、公債、グラフ、地図、人口、産業、隣の街、災害、知らせ
- 地図の回転、動く絵、看板、効果音
- 画面は2つ。スマホ向け(縦持ち、指で操作)と、PC向け(窓の幅が1100px以上でマウスのとき。上にメニュー、左に道具、下に状態、情報は動かせる窓)。「設定」の「画面」で選べます

対戦、BGM、上流の拡張機能、スクリプト、クラウド保存は、Web版にはありません。表示は日本語です。

## 上流との違い

上流のコミット 975eee8 の履歴を取り込んだ複製です(GitHub の Fork ではありません)。上流の README は `README.upstream.md` に残しています。

足したもの:

- `native/web`: Rust の計算と描画を JavaScript から呼ぶための部品(対象は `wasm32-unknown-unknown`)
- `web/`: 画面(TypeScript と canvas)
- `docs/web-port/`: 実験の記録

既存の Rust の部品(`native/core`)への変更は2種類で、デスクトップ版と Android 版の動きは変わりません。

- 対象が wasm32 のときだけ効く変更(時刻の取得、地図の回転のスレッド)
- 上流の不具合を直すための切り替えの値(`City.fixes`。初期値は上流の動きのままで、値を入れるのは `native/web` だけ)。直した内容は `docs/web-port/upstream-bugs.md` にあります

作業ツリーから削除したもの(履歴には残っています):

- 翻訳のファイル(`game/assets/localization/*.po`、`messages.pot`)と、GDScript の中にあった原作の文と表
- スーパーモールとランドマークの絵(`game/assets/expanded/`)。上流のプロジェクトでの使用許可しか確認できなかったためです
- 画面の写真(`.github/screenshots/` のほとんど)

このため、このリポジトリの Godot 版は、上流と同じには動きません(ヘルプや一部の知らせの文が空になります)。Godot 版を使う場合は、上流のリポジトリを使ってください。削除の記録は `docs/web-port/original-text-removal.md` と `THIRD_PARTY_NOTICES.md` にあります。

## Web版の作り方

Rust 1.94(`native/rust-toolchain.toml`。ターゲット `wasm32-unknown-unknown`)と Node.js 22 が要ります。

```sh
cd web
npm ci
npm run build   # web/dist に出力します
```

### 開発環境の準備

rustup と Node.js 22 が入っている Debian か Ubuntu で、次の1つを root で実行します(10秒から数分)。

```sh
bash docs/web-port/setup.sh
```

入れるもの:

- `libasound2-dev`(apt。ネイティブのビルドとテストに要ります。Web版のビルドだけなら要りません)
- Rust のターゲット `wasm32-unknown-unknown`
- `web/` の npm の部品(`npm ci`)

確認の台本(`docs/web-port/stage2`〜`stage7` と `docs/web-port/pc` の `run_checks*.sh`)は、Chromium と Playwright を使います(`require('playwright')` が動く環境。`NODE_PATH=$(npm root -g)` を付けます)。実行の例:

```sh
export NODE_PATH=$(npm root -g)
bash docs/web-port/pc/run_checks.sh /tmp/out   # 引数は、結果を書くフォルダ
```

Godot 4.7.2 は、Godot 版の出力との比較をやり直すときだけ要ります(`docs/web-port/stage0-tools.md`)。

Claude Code のクラウドのセッションでは、環境のセットアップスクリプトに次を入れると、セッションの始まりに同じ準備が済みます(スクリプトは、リポジトリの1つ上のフォルダで動きます)。

```sh
#!/bin/bash
set -e
export PATH="$HOME/.cargo/bin:$PATH"
apt-get update
apt-get install -y libasound2-dev
if [ -d oldcity2k/native ]; then (cd oldcity2k/native && rustup target add wasm32-unknown-unknown); fi
if [ -d oldcity2k/web ]; then (cd oldcity2k/web && npm ci); fi
```

Cloudflare Pages では、ビルドコマンドを `bash web/pages-build.sh`、出力フォルダを `web/dist` にします。

## ライセンスと表記 / License and notices

- コードは [MIT license](LICENSE) です。
- 絵と音は、Daniel Gimmer (Realm667) による Reticulating Splines の素材で、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) です([範囲と表記](game/assets/licenses/Reticulating-Splines-assets.txt))。CC0 またはパブリックドメインと記録されている音は、その条件のままです。Web版は、効果音を1チャンネル・22,050Hz に変換して使っています。電気が来ていない建物に出る印(稲妻の形)は、読み込むときに色を変えています(暗い茶とほぼ黒の点滅を、黄と暗い茶の点滅に)。`packs/` のファイルは元のままです。BGM と音源ファイルは Web版に含めていません。
- Web版のドットの字体は、PixelMplus12 を加工したものです(M+ FONT LICENSE)。
- そのほかの第三者の著作物は [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) にあります。Web版の画面では、メニューの「ライセンス」から読めます。

Code is under the [MIT license](LICENSE). The graphics and sounds are the Reticulating Splines assets by Daniel Gimmer (Realm667) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the web version converts the sound effects to one channel at 22,050 Hz, changes the colors of the mark of buildings without electricity when it loads the graphics, and ships no music and no sound fonts. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the other works and for the list of changes.

The MIT license does not grant rights to the original game or its assets. No data of the original game is included in this repository.

This project is not affiliated with or endorsed by Maxis or Electronic Arts.

このプロジェクトは、Maxis および Electronic Arts と関係がなく、承認も受けていません。原作のゲームのデータは、このリポジトリに含まれていません。
