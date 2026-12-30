# CLAUDE.md

このリポジトリで作業する Claude Code への常設の指示。毎回読み込まれるので短く保つ。進捗と調査結果はここに書かず `docs/web-port/` に書く。

## 目的

Reticulating Splines(シムシティ2000の再実装。以下RS)を、iPhone のブラウザで遊べるようにできるかを、段階を区切った実験で確かめる。各段階に合格の条件がある。不合格なら、先へ進まずに止まって報告する。成功する保証は無い。

## 持ち主の要件

- 対象は iPhone の Safari。Web書き出しは単一スレッドにする。
- 対戦は不要。BGMは不要。効果音は可能なら入れる。
- 原作にあった機能だけでよい。拡張機能、スクリプト、クラウド保存、更新の確認は不要。
- リポジトリもサイトも公開する。

## このリポジトリ(上流のコミット 975eee8、2026-12-22 の時点で確認した内容)

- https://github.com/Realm667/Reticulating-Splines のFork。既定のブランチは `reticulating-splines`。
- Godot 4.7。GDScriptが約15万行(`game/src`)、Rustが約11万行(`native/`)。Rustは 1.94 に固定(`native/rust-toolchain.toml`)。
- Rustのネイティブ部品(GDExtension)は5つ。`opensc2k_simulation`、`opensc2k_rendering`、`opensc2k_formats`、`opensc2k_audio`、`opensc2k_scripting`。設定は `game/*.gdextension`。godot crate は 0.5.5(`api-4-7`。scripting 以外は `experimental-threads` も有効)。
- Web用の設定は無い。`game/export_presets.cfg` は macOS、Windows、Linux、Android だけ。`.gdextension` にもWeb用の行は無い。
- 描画はデスクトップで `gl_compatibility`。RenderingDevice は使っていない。Androidは、OpenGL系で不具合が出たためVulkanに切り替えている(`docs/android.md`)。
- スレッド: GDScriptの `Thread` が11ファイル(例 `game/src/simulation/core/frame_simulation_runner.gd`)、`WorkerThreadPool` が14ファイル。Rustの `std::thread` が3か所(`native/core/game/src/runner.rs`、`native/core/sim/src/sim/budget.rs`、`native/core/sim/src/sim/tools/rotation.rs`)。
- 音: MIDIの音楽は `opensc2k_audio` と FluidSynth(実行時に読み込む)。効果音はWAVが30個(`packs/standalone-audio/sound`、約7.6MB)で、Godot標準の再生(`game/src/audio/controller/effects.gd`)。
- サイズ: `game/assets` が約137MB(うち `soundfonts` が約83MB)。`packs/standalone-graphics` が約17MB。`packs/standalone-audio/music` が約62MB。
- 上流の文書は `AGENTS.md`、`docs/`(`development.md`、`native-workspace.md`、`android.md` など)、ビルドは `tools/build_native.py`。上流の決まりとして参照する。この CLAUDE.md と食い違う場合は、この CLAUDE.md を優先する。

## 守る条件

1. Claude Code の設定(`~/.claude/`)は変えない。道具(Godot、書き出しテンプレート、emsdk、Rust の nightly)はセッションのVMに入れてよいが、リポジトリにコミットしない。
2. ライセンスを守る。
   - コードはMIT(`LICENSE`)。作者自作の画像と音はCC BY 4.0(Daniel Gimmer / Realm667)。`LICENSE`、`THIRD_PARTY_NOTICES.md`、`game/assets/licenses/`、ゲーム内のライセンス画面を残す。素材を変更した場合は、変更した旨を書く。
   - スーパーモールと14個のランドマークの絵(Wren M. Weburg)は、上流のプロジェクトでの使用許可しか確認できていない。公開する書き出しに含めない(拡張機能の素材ごと外す)。
   - 音源ファイル(`game/assets/soundfonts`)とBGMは、書き出しに含めない。
   - EA・Maxisの原作データを入れない。「SimCity」を名前や説明に使わない。EAやMaxisと無関係であることの表記を残す。
3. 上流( Realm667/Reticulating-Splines )へのpush、issue、プルリクエストを、持ち主の指示なしに出さない。
4. Cloudflare などの管理画面の操作は持ち主が行う。支払い方法の登録が必要なサービスは使わない。
5. 秘密情報をコミットしない。公開リポジトリなので、持ち主の個人情報をファイルやコミットメッセージに書かない。
6. 作業はブランチで行う。既定のブランチへのマージは、持ち主の了承を得てから行う。
7. 既存のデスクトップ版とAndroid版を壊さない。Web対応は条件分岐(Rustは対象が emscripten のとき、GDScriptは `OS.has_feature("web")`)で足す。上流の更新を取り込みやすいように、変更は最小限にする。

## 分担(週間制限の節約のため)

- **主の会話(Fable)**: 計画、判断、作業役への指示、結果の確認、持ち主への報告だけを行う。大きなファイルを自分で読まない。長いログを自分の会話に貼らない。
- **作業役(Opus)**: 調査、実装、ビルド、動作確認を行う。`.claude/agents/` に定義したサブエージェントを使う。
- 作業役への指示には、目的、対象のパス、完了の条件、報告の形式を書く。
- 作業役の報告は、結論、変更したファイルのパス、未解決の点を、合わせて400字以内で返す。詳細は `docs/web-port/` のファイルに書かせる。
- 区切りごとに `docs/web-port/PROGRESS.md` を更新する。新しい会話が、これを読めば再調査なしで続きから始められる状態にする。
- 同じ問題で3回続けて失敗したら、4回目を試さずに止まって報告する。
- `CLAUDE_CODE_SUBAGENT_MODEL` は設定しない。

## 持ち主への報告の書き方

日本語で書く。短く、結論を先に書く。比喩や装飾を使わず、字義どおりに書く。造語を使わない。持ち主の言い方が不正確なときは訂正する。

## 実行環境(Claude Code のクラウドのセッション)

- 4 vCPU、メモリ16GB、ディスク30GB。コマンドは既定で2分、最大10分で打ち切られる。長いビルドはバックグラウンドで実行する。
- 既定のネットワーク許可には、GitHub(リリースの配布物を含む)、crates.io、static.rust-lang.org、`*.googleapis.com` が含まれる。届かないホストがあった場合は、別の経路で回避せず、ホスト名を持ち主に報告する。
- Chrome for Testing が `/usr/bin/google-chrome` にある。書き出したものをヘッドレスで開いて確認できる。
- セッションで入れた道具は、次のセッションには残らない。道具の構成が決まったら、環境のセットアップスクリプト(5分以内に終わるもの)の案を持ち主に示す。

## 技術上の要点(未検証のものを含む。段階0と1で確かめる)

- Godot 4 のWeb書き出しで使える描画は Compatibility(WebGL 2.0)だけ。
- GDExtension を使うWeb書き出しには、拡張対応(dlink)の書き出しテンプレートが要る。単一スレッド用(nothreads)の拡張対応テンプレートが、Godot 4.7 の公式の配布物に含まれるかを確認する。
- godot-rust のWeb対応は実験的な扱い。feature は `experimental-wasm`(単一スレッドは `experimental-wasm-nothreads`)。ターゲットは `wasm32-unknown-emscripten`。nightly の Rust と `-Zbuild-std` が要る。emsdk の版は、Godot のテンプレートのビルドに使われた版に合わせる。手順は https://godot-rust.github.io/book/toolchain/export-web.html 。
- `experimental-threads` と単一スレッドの書き出しを両立できるかは未確認。
- Cloudflare Pages は1ファイル25MiBまで。Godot の `.wasm` と `.pck` はこれを超える可能性が高い。分割する、圧縮して読み込み側で展開する、など無料でできる方法を段階4で決める。

## 実験の段階

各段階の終わりで止まる。結果、使った手順、次の段階の見込みを報告し、持ち主の了承を得てから次へ進む。

### 段階0: 準備(コードの改修はしない)

1. `.claude/agents/` に作業役を2つ作る(`investigator` と `implementer`。frontmatter に `model: opus` を書く)。
2. 道具を入れる。Godot 4.7(Linux、ヘッドレスで使う)、書き出しテンプレート、emsdk、Rust の nightly と `rust-src` と `wasm32-unknown-emscripten`。
3. 基準を取る。既存の Linux 向けのネイティブ部品のビルドと、上流のテストが通るかを確かめる。
4. `docs/web-port/PROGRESS.md` を作り、入れた道具の版と手順を書く。
- 合格の条件: 道具がすべて入り、Linux 向けのビルドが通る。

### 段階1: 最小の部品で確かめる

1. `opensc2k_formats` だけをWeb用(単一スレッド)にビルドする。
2. 最小のGodotプロジェクトを `experiments/web-min/` に作り、この部品を読み込む設定でWeb書き出しをする。
3. ヘッドレスのChromeで開き、部品のクラスを1つ呼び出して、結果がコンソールに出ることを確かめる。
- 合格の条件: 呼び出しが成功する。
- 不合格の場合: 原因と、解決に必要なものを報告して止まる。

### 段階2: 本体をメニューまで起動する

1. `opensc2k_simulation`、`opensc2k_rendering`、`opensc2k_formats` をWeb用にビルドする。`opensc2k_audio` と `opensc2k_scripting` はWebでは読み込まない。
2. スレッドを使う箇所を、Webでは同じスレッドで順に実行する形にする。
3. 対戦、クラウド保存、更新の確認、OSのファイル選択を、Webでは無効にする。
4. 音源、BGM、拡張機能の素材を、Web書き出しから除く。
- 合格の条件: ヘッドレスのChromeで、メインメニューがエラーなしで表示される(スクリーンショットを残す)。

### 段階3: 遊べるかを確かめる

- 新しい都市を作る。道路、区画、発電所を置く。1年進める。保存して、再読み込みで続きから始められる。
- 効果音が鳴るかを確かめる。鳴らない場合は理由を報告する(必須ではない)。
- 1フレームの処理時間と、1日分のシミュレーションにかかる時間を測る。
- 合格の条件: 上の操作がエラーなしで終わる。

### 段階4: 公開して iPhone で確かめる

1. 25MiBの制限に収まる形にする。
2. Cloudflare Pages の設定値(ビルド方法、出力フォルダ)を持ち主に伝える。接続は持ち主が行う。
3. 読み込むファイルの合計サイズを報告する。
- 合格の条件: 持ち主が iPhone の Safari で開き、起動する、タッチでスクロールと拡大縮小と建設ができる、5分間遊んで落ちない。

### 後の候補(着手前に持ち主に確認する)

- スマホ向けの画面(縦持ち、指で押せる大きさのボタン)。
