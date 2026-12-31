# oldcity2k

[Reticulating Splines](https://github.com/Realm667/Reticulating-Splines)(Daniel Gimmer / Realm667 が公開している、1990年代の都市づくりゲームの再実装)から派生したリポジトリです。その計算の部分(Rust)を WebAssembly にして、iPhone の Safari で遊べる Web版を作る実験をしています。

- 遊べる場所: https://oldcity2k.pages.dev
- 状態: 実験中です。動作を確かめた範囲と、まだ確かめていない点は `docs/web-port/PROGRESS.md` にあります。

This repository is derived from Reticulating Splines by Daniel Gimmer (Realm667). It adds an experimental web version for iPhone Safari, built from the Rust simulation core as WebAssembly with a new screen in TypeScript.

## Web版にあるもの

- 都市の建設(道路、線路、電線、区画、発電所、水道、公共施設、整地、撤去)、問い合わせ
- 新しい都市の作成、始める前の地形の編集、ブラウザ内への保存と再開、`.sc2` ファイルの読み込みと書き出し
- 予算、条例、公債、グラフ、地図、人口、産業、隣の街、災害、知らせ
- 地図の回転、動く絵、看板、効果音

対戦、BGM、上流の拡張機能、スクリプト、クラウド保存は、Web版にはありません。表示は日本語です。

## 上流との違い

上流のコミット 975eee8 の履歴を取り込んだ複製です(GitHub の Fork ではありません)。上流の README は `README.upstream.md` に残しています。

足したもの:

- `native/web`: Rust の計算と描画を JavaScript から呼ぶための部品(対象は `wasm32-unknown-unknown`)
- `web/`: 画面(TypeScript と canvas)
- `docs/web-port/`: 実験の記録

既存の Rust の部品への変更は2か所(時刻の取得、地図の回転のスレッド)で、対象が wasm32 以外のときの動きは変わりません。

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

Cloudflare Pages では、ビルドコマンドを `bash web/pages-build.sh`、出力フォルダを `web/dist` にします。

## ライセンスと表記 / License and notices

- コードは [MIT license](LICENSE) です。
- 絵と音は、Daniel Gimmer (Realm667) による Reticulating Splines の素材で、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) です([範囲と表記](game/assets/licenses/Reticulating-Splines-assets.txt))。CC0 またはパブリックドメインと記録されている音は、その条件のままです。Web版は、効果音を1チャンネル・22,050Hz に変換して使っています。BGM と音源ファイルは Web版に含めていません。
- Web版のドットの字体は、PixelMplus12 を加工したものです(M+ FONT LICENSE)。
- そのほかの第三者の著作物は [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) にあります。Web版の画面では、メニューの「ライセンス」から読めます。

Code is under the [MIT license](LICENSE). The graphics and sounds are the Reticulating Splines assets by Daniel Gimmer (Realm667) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the web version converts the sound effects to one channel at 22,050 Hz and ships no music and no sound fonts. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the other works and for the list of changes.

The MIT license does not grant rights to the original game or its assets. No data of the original game is included in this repository.

This project is not affiliated with or endorsed by Maxis or Electronic Arts.

このプロジェクトは、Maxis および Electronic Arts と関係がなく、承認も受けていません。原作のゲームのデータは、このリポジトリに含まれていません。
