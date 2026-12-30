# 段階0: Godot 側の道具

2026-12-30 (UTC) に、このVMで実行して確かめた結果。Rust の toolchain は対象外(別の作業役が担当)。

## 結論

- Godot 4.7.2、書き出しテンプレート、emsdk 4.0.20 が入り、すべて動いた。Chrome もヘッドレスで動いた。
- **単一スレッド用かつ拡張対応のテンプレートは、公式の配布物に含まれる**(`web_dlink_nothreads_debug.zip` と `web_dlink_nothreads_release.zip`)。自前のビルドは不要。
- **emsdk は 4.0.20 を使う**。Godot のソースのCI設定には 4.0.11 と書いてあるが、公式の配布物のビルドに使われた版ではない(根拠は後述)。

## 入れた道具

| 道具 | 版 | 場所 |
|---|---|---|
| Godot (Linux x86_64、通常版) | `4.7.2.stable.official.ed1daf0bf` | `/home/user/tools/godot/godot`(シンボリックリンク) |
| 書き出しテンプレート | `4.7.2.stable` | `/root/.local/share/godot/export_templates/4.7.2.stable/`(Web用8個、Linux x86_64用2個、`version.txt` だけを展開) |
| emsdk | Emscripten `4.0.20 (6913738ec5371a88c4af5a80db0ab42bad3de681)`、同梱の Node 24.19.0 | `/home/user/tools/emsdk/`(emsdk 本体は main のコミット `edd18ad`) |
| Chrome for Testing(最初からある) | 159.0.8154.112 | `/usr/bin/google-chrome` |

emsdk は使う前に、シェルごとに `source /home/user/tools/emsdk/emsdk_env.sh` を実行する。

Godot の版を 4.7.2 とした根拠: `game/project.godot` は「4.7」としか書いていない。上流のCIが使う `tools/setup_godot_ci.sh` が `version=4.7.2`、`docs/ci.md` も 4.7.2 と書いている。`docs/development.md` は、手元の複製(975eee8)には無い。

## ダウンロードの大きさと時間

| もの | 大きさ | 時間 |
|---|---|---|
| Godot 本体(zip) | 77,860,424 バイト | 約1秒 |
| テンプレート(tpz) | 1,281,349,702 バイト | 約19秒(ほかに展開が約2秒) |
| emsdk の複製 | 小さい(未計測) | 1秒未満 |
| emsdk install と activate | Emscripten 本体 354,605,144 バイトと Node | 約33秒(展開を含む) |

Godot 本体とテンプレートは、配布元の `SHA512-SUMS.txt` と一致した。テンプレートは、上流の `tools/setup_godot_ci.sh` にある SHA-256 とも一致した。
導入後のディスク使用量は、emsdk が約1.7GB、Godot が約140MB、テンプレートが約225MB。

## Web用テンプレートの一覧

`Godot_v4.7.2-stable_export_templates.tpz` に入っているWeb用のzipは次の8個。

| ファイル | スレッド | 拡張(dlink) | zip の大きさ(バイト) | 中の wasm の大きさ(バイト) |
|---|---|---|---|---|
| `web_debug.zip` | あり | なし | 10,342,534 | 38,349,395 |
| `web_release.zip` | あり | なし | 10,290,815 | 38,820,072 |
| `web_nothreads_debug.zip` | なし | なし | 10,232,720 | 37,902,138 |
| `web_nothreads_release.zip` | なし | なし | 10,245,903 | 39,514,754 |
| `web_dlink_debug.zip` | あり | あり | 12,125,435 | side 42,560,638 + 本体 1,605,674 |
| `web_dlink_release.zip` | あり | あり | 11,568,406 | side 43,275,872 + 本体 1,601,069 |
| **`web_dlink_nothreads_debug.zip`** | なし | あり | 12,014,273 | side 42,252,770 + 本体 1,509,558 |
| **`web_dlink_nothreads_release.zip`** | なし | あり | 11,549,046 | side 44,078,870 + 本体 1,508,095 |

`web_dlink_nothreads_debug.zip` は実際に使って確かめた。GDScript だけの最小のプロジェクト(リポジトリの外に作った一時的なもの)を、`variant/extensions_support=true`、`variant/thread_support=false` で書き出し、ヘッドレスの Chrome で開いた。コンソールに次が出た。

```
Godot Engine v4.7.2.stable.official.ed1daf0bf
Build configuration: Emscripten 4.0.20, single-threaded, GDExtension support.
HELLO_WEB threads=false nothreads=true web=true 4.7.2-stable (official)
```

GDExtension の読み込みは、まだ試していない(段階1で行う)。release 版のテンプレートでの起動も試していない。

## emsdk の版の根拠

1. 公式テンプレートの `godot.js` に、版を返す関数があり、値が `"4.0.20"`。Web用の8個すべてで同じ。
2. 上の起動の記録に、エンジン自身が `Emscripten 4.0.20` と出力した。
3. 公式のビルド用コンテナの設定、`godotengine/build-containers` の `4.7` ブランチの `Dockerfile.web` が `EMSCRIPTEN_VERSION=4.0.20`。

紛らわしい記載が2つある。

- Godot のソース(タグ `4.7.2-stable`)の `.github/workflows/web_builds.yml` は `EM_VERSION: 4.0.11`。これは Godot 本体のCI用で、公式の配布物のビルドには使われていない。
- `build-containers` の `main` ブランチは 6.0.12。4.7 より後の版のためのもの。

## 実行した手順

下のセットアップスクリプトと違う点は、チェックサムを `SHA512-SUMS.txt` で確かめたことと、emsdk をタグではなく main から複製したこと。

```bash
mkdir -p /home/user/tools/{godot,dl}; cd /home/user/tools/dl
B=https://github.com/godotengine/godot/releases/download/4.7.2-stable
curl -fsSLO $B/Godot_v4.7.2-stable_linux.x86_64.zip
curl -fsSLO $B/Godot_v4.7.2-stable_export_templates.tpz
curl -fsSLO $B/SHA512-SUMS.txt
sha512sum -c --ignore-missing SHA512-SUMS.txt
unzip -oq Godot_v4.7.2-stable_linux.x86_64.zip -d ../godot
ln -sfn Godot_v4.7.2-stable_linux.x86_64 ../godot/godot
/home/user/tools/godot/godot --headless --version

D=/root/.local/share/godot/export_templates/4.7.2.stable; mkdir -p $D
unzip -joq Godot_v4.7.2-stable_export_templates.tpz 'templates/web_*' templates/version.txt 'templates/linux_*x86_64' -d $D

cd /home/user/tools
git clone --depth 1 https://github.com/emscripten-core/emsdk.git
cd emsdk && ./emsdk install 4.0.20 && ./emsdk activate 4.0.20
source ./emsdk_env.sh && emcc --version

/usr/bin/google-chrome --headless --no-sandbox --version
/usr/bin/google-chrome --headless --no-sandbox --dump-dom 'data:text/html,<script>document.write(1+1)</script>'
```

書き出したものを Chrome で確かめるときの注意: `--virtual-time-budget` を付けた実行では、`loadDylibs` の待ちのまま起動しなかった。付けずに、`timeout 45` で止める形にすると起動した。使ったコマンド:

```bash
timeout 45 google-chrome --headless --no-sandbox --disable-component-update --enable-unsafe-swiftshader \
  --enable-logging=stderr --remote-debugging-port=0 --user-data-dir=<一時フォルダ> \
  http://127.0.0.1:<ポート>/index.html > chrome.log 2>&1
grep CONSOLE chrome.log
```

## 次のセッション用のセットアップスクリプトの案

別のフォルダを導入先にして最初から実行し、**1分4秒**で終わった。Rust は含まない(Rust 側の手順と合わせる必要がある)。
emsdk をタグ `4.0.20` から複製するので、同梱の Node は 22.16.0 になる。Emscripten はこのVMのものと同じコミット。

```bash
#!/bin/bash
set -euo pipefail
TOOLS="${TOOLS:-/home/user/tools}"
TPL="${TPL:-/root/.local/share/godot/export_templates/4.7.2.stable}"
V=4.7.2-stable; EM=4.0.20
B=https://github.com/godotengine/godot/releases/download/$V
mkdir -p "$TOOLS/godot" "$TOOLS/dl" "$TPL"; cd "$TOOLS/dl"
curl -fsSL --retry 3 -o godot.zip "$B/Godot_v${V}_linux.x86_64.zip"
curl -fsSL --retry 3 -o templates.tpz "$B/Godot_v${V}_export_templates.tpz"
sha256sum -c - <<'SUMS'
cadd3204e728a35d3f13adb7fd0d7902636b79f6b95c40c265eb73b6c35329e4  godot.zip
f298490b8d44d934be425a5a65a51bf15f422428b229a06a6e11d9ffea248011  templates.tpz
SUMS
unzip -oq godot.zip -d "$TOOLS/godot"
ln -sfn "Godot_v${V}_linux.x86_64" "$TOOLS/godot/godot"
unzip -joq templates.tpz 'templates/web_*' templates/version.txt 'templates/linux_*.x86_64' -d "$TPL"
rm -f godot.zip templates.tpz
[ -d "$TOOLS/emsdk" ] || git clone -q --depth 1 --branch $EM https://github.com/emscripten-core/emsdk.git "$TOOLS/emsdk"
cd "$TOOLS/emsdk"; ./emsdk install $EM; ./emsdk activate $EM
rm -rf downloads/*
"$TOOLS/godot/godot" --headless --version
"$TOOLS/emsdk/upstream/emscripten/emcc" --version | head -1
```

## 未解決の点

- 拡張対応の `side.wasm` は約42〜44MBで、Cloudflare Pages の1ファイル25MiBの制限を超える。`gzip -9` では、debug版で約10.8MBになった。段階4で方法を決める。
- セットアップスクリプトの案に Rust の導入を足した場合に、5分以内に終わるかは未確認。クラウド環境のセットアップスクリプトとしての実行も未確認。
- 必要なホストはすべて届いた。Chrome が自分の部品の更新のために `redirector.gvt1.com` へ接続しようとして拒否されたが、動作に影響は無かった。
