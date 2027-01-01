# CLAUDE.md

このリポジトリで作業する Claude Code への常設の指示。毎回読み込まれるので短く保つ。進捗と調査結果はここに書かず `docs/web-port/` に書く。

## 目的

Reticulating Splines(シムシティ2000の再実装。以下RS)を、iPhone のブラウザで遊べるようにできるかを、段階を区切った実験で確かめる。各段階に合格の条件がある。不合格なら、先へ進まずに止まって報告する。成功する保証は無い。

## 持ち主の要件

- 対象は iPhone の Safari。Web版は単一スレッドにする。
- PC のブラウザ向けの画面も作る(持ち主の決定。2027-01-01)。配置は、遊ぶ人が使いやすいことを優先し、できれば原作の配置に合わせる。合わせるのは配置と操作の流れで、原作の絵、窓の飾り、文言は写さない(主の会話による読み方。条件2)。原作の配置の参考は、上流の Godot 版の画面のコード。iPhone 向けの画面は今のまま残す。
- 画面のデザインを最も重視する。スマホへの移植なので、使い心地への影響が最も大きい。画面に関わる実装は、案を示して持ち主が選んでから行う。
- 対戦は不要。BGMは不要。効果音は可能なら入れる。
- 原作にあった機能だけでよい。拡張機能、スクリプト、クラウド保存、更新の確認は不要。
- リポジトリもサイトも公開する。

## このリポジトリ(上流のコミット 975eee8、2026-12-22 の時点で確認した内容)

- https://github.com/Realm667/Reticulating-Splines (上流の既定のブランチは `reticulating-splines`)の履歴を取り込んだ複製。GitHub のForkではない。このリポジトリの既定のブランチは `main`。上流は remote `upstream` として読むだけに使う。
- Godot 4.7。GDScriptが約15万行(`game/src`)、Rustが約11万行(`native/`)。Rustは 1.94 に固定(`native/rust-toolchain.toml`)。
- Rustのネイティブ部品(GDExtension)は5つ。`opensc2k_simulation`、`opensc2k_rendering`、`opensc2k_formats`、`opensc2k_audio`、`opensc2k_scripting`。設定は `game/*.gdextension`。godot crate は 0.5.5(`api-4-7`。scripting 以外は `experimental-threads` も有効)。
- Web用の設定は無い。`game/export_presets.cfg` は macOS、Windows、Linux、Android だけ。`.gdextension` にもWeb用の行は無い。
- 描画はデスクトップで `gl_compatibility`。RenderingDevice は使っていない。Androidは、OpenGL系で不具合が出たためVulkanに切り替えている(`docs/android.md`)。
- スレッド: GDScriptの `Thread` が11ファイル(例 `game/src/simulation/core/frame_simulation_runner.gd`)、`WorkerThreadPool` が14ファイル。Rustの `std::thread` が3か所(`native/core/game/src/runner.rs`、`native/core/sim/src/sim/budget.rs`、`native/core/sim/src/sim/tools/rotation.rs`)。
- 音: MIDIの音楽は `opensc2k_audio` と FluidSynth(実行時に読み込む)。効果音はWAVが30個(`packs/standalone-audio/sound`、約7.6MB)で、Godot標準の再生(`game/src/audio/controller/effects.gd`)。
- サイズ: `game/assets` が約137MB(うち `soundfonts` が約83MB)。`packs/standalone-graphics` が約17MB。`packs/standalone-audio/music` が約62MB。
- 上流の文書は `AGENTS.md`、`docs/`(`native-workspace.md`、`native-simulation.md`、`native-rendering.md`、`android.md` など)、ビルドは `tools/build_native.py`。上流の決まりとして参照する。この CLAUDE.md と食い違う場合は、この CLAUDE.md を優先する。

## 守る条件

1. Claude Code の設定(`~/.claude/`)は変えない。道具(Godot、書き出しテンプレート、emsdk、Rust の nightly)はセッションのVMに入れてよいが、リポジトリにコミットしない。
2. ライセンスを守る。
   - コードはMIT(`LICENSE`)。作者自作の画像と音はCC BY 4.0(Daniel Gimmer / Realm667)。`LICENSE`、`THIRD_PARTY_NOTICES.md`、`game/assets/licenses/`、ゲーム内のライセンス画面を残す。素材を変更した場合は、変更した旨を書く。
   - スーパーモールと14個のランドマークの絵(Wren M. Weburg)は、上流のプロジェクトでの使用許可しか確認できていない。このリポジトリの作業ツリーから削除済み(`game/assets/expanded/supermall*` と `landmarks.json`。`THIRD_PARTY_NOTICES.md` に記載)。戻さない。公開するものに含めない。
   - 音源ファイル(`game/assets/soundfonts`)とBGMは、公開するものに含めない。
   - 上流のファイルに入っていた原作の文言は、作業ツリーから削除する(持ち主の決定。2026-12-30)。翻訳のファイル(`game/assets/localization/*.po`、`messages.pot`)は削除済み。GDScript の中の原作の英文と、原作から取った表も消す(条件7の例外。代わりの文は入れず、空にする)。原作の文章が写った画像(`.github/screenshots/`)も消す。施設の既定の名前(`SimPark System` など。保存ファイルに書かれる短い名前)は権利と関係が無いので残す(持ち主の判断)。記録は `docs/web-port/original-text-removal.md`。
   - EA・Maxisの原作データを入れない。「SimCity」を名前や説明に使わない。EAやMaxisと無関係であることの表記を残す。
3. 上流( Realm667/Reticulating-Splines )へのpush、issue、プルリクエストを、持ち主の指示なしに出さない。
4. Cloudflare などの管理画面の操作は持ち主が行う。支払い方法の登録が必要なサービスは使わない。
5. 秘密情報をコミットしない。公開リポジトリなので、持ち主の個人情報をファイルやコミットメッセージに書かない。
6. 作業はブランチで行う。既定のブランチへのマージは、持ち主の了承を得てから行う。
7. 既存のデスクトップ版とAndroid版を壊さない。既存のRustの部品への変更は、対象が wasm32 のときだけ効く条件分岐(`cfg(target_arch = "wasm32")`)で入れる。上流の不具合を直すときは例外(「作り方の決まり」の、切り替えの値を足す方法)。GDScript は変更しない。上流の更新を取り込みやすいように、変更は最小限にする。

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

## 方針(2026-12-30 に変更)

- Godot を使わない。Rust のシミュレーション(`native/core`)を WebAssembly にして、画面と操作は TypeScript と canvas で新しく作る。GDScript と GDExtension は使わない。
- 旧方針(Godot ごとWebに書き出す)は中断した。そこまでの記録は `docs/web-port/PROGRESS.md` の「旧方針の記録」にある。戻すかどうかは持ち主が決める。

## 技術上の要点(上流 975eee8 で持ち主が確認した内容)

- Godot に依存しない部品: `native/core/sim`(約5.6万行)、`core/render`(約1.1万行)、`core/assets`、`core/formats`、`core/view`、`core/game`。外部ライブラリは `core/formats` の miniz_oxide だけ。
- `core/sim`、`core/game`、`core/render`、`core/view` はファイルを直接読まない。ファイルを読むのは `core/assets`(packs、import)と `core/platform`。
- 都市全体を画像として描く処理が Rust 側にある(`native/app` の `--render`。`core/view/tests/renders.rs` が検証している)。
  - ただし、Rust の素材の読み込み(`core/assets` の `GraphicsPack::load`)は索引色の形式だけに対応する。`packs/standalone-graphics` の形式(`master_sprites`、RGBA)は GDScript でしか読めず、`--render` は手元の素材では動かない(段階1で確認。`docs/web-port/stage1.md`)。
- 新しい都市の生成は `core/sim/src/sim/new_city` にある。
- テスト用の都市が `game/tests/fixtures/cities/generated-128.SC2` にある。
- 直す必要がある箇所: `std::thread` の3か所(`core/game/src/runner.rs`、`core/sim/src/sim/budget.rs`、`core/sim/src/sim/tools/rotation.rs`)。`Instant::now` などの時刻取得(`core/sim/src/sim/budget.rs`、`core/game/src/speed.rs`、`core/sim/src/formats/store.rs`)。
- Godot 用の橋渡しの部品(`native/simulation`、`native/rendering`、`native/formats`)は、画面側が必要とする呼び出しの参考になる。`game/src` の各画面は、挙動の参考にしてよい。

## 作り方の決まり

- Rust と JavaScript の橋渡しは、新しい部品として `native/` に追加する(対象は `wasm32-unknown-unknown`)。
- 画面のコードは `web/` に置く。`npm run build` で `web/dist` に出力する。
- フレームワークは使わないか、最小限にする。使う場合は理由を報告する。
- 画面は iPhone の縦持ちとタッチ操作を前提に作る。
- 画面の構成は「案1 下の道具バー」、建設の操作は「方式イ 置いてから確定」(1本指はいつも地図を動かす。範囲を指定して予定と費用を見てから「確定」)。持ち主が 2026-12-30 に見本を触って選んだ。内容は `docs/web-port/design/README.md`。
- 指の位置に出る拡大図は使わない(持ち主の指摘。指の所に出ても意味が無い)。代わりに、位置を直すための丸い印(つまみ)を、対象のマスから離して出し、線でつなぐ(見本の `docs/web-port/design/proto/js/handles.js`)。持ち主は、この仕組みのまま本物の画面に作ってから触って直す、と決めた。
- 字体は、ドットの字体となめらかな字体を設定で選べるようにする(持ち主の要望。2026-12-30)。ドットの字体は、持ち主の別のリポジトリ `ykshm/oldcity`(ブランチ `claude/loving-dijkstra-ef79ru`)が採用した PixelMplus12 の加工版(`fonts/`、`docs/ui-font-and-motion.md`)に合わせる。ライセンスの文書を付け、加工した旨を書く。
- 画面の文言は、操作と、起きたことを、字義どおりに短く書く。原作の文を訳して使わない。原作に無い作り話、冗談、人物の口調を足さない(持ち主の指示「Claudeで汚染するな」の、主の会話による読み方)。原作で文章が中心だったもの(新聞の本文、助言の文)は、作文で埋めず、数値と事実だけを出すか、出さない。
- 表示言語は日本語(持ち主の決定)。上流の翻訳に日本語は無いので、画面の文言は新しく書く。
- 素材は `packs/standalone-graphics` と効果音を使う。BGM と音源は使わない。`game/assets/expanded` の絵(スーパーモールとランドマーク)は含めない。
- Cloudflare Pages は1ファイル25MiBまで。
- 上流の不具合は、Web版で直してよい。原作に忠実になるようにする(持ち主の決定。2027-01-01)。以下は主の会話による読み方。
  - 直す場所は `native/web` と `web/` を先にする。既存の Rust の部品を変える必要があるときは、切り替えの値を足す(持ち主の了承。2027-01-01。条件7の例外)。初期値は上流の動きのままにし、値を入れるのは `native/web` だけにする。デスクトップ版とAndroid版の動きは変えない。wasm32 だけで直すと、ネイティブと wasm の結果を比べる確認が使えなくなるため。直した内容は `docs/web-port/upstream-bugs.md` に記録する。
  - 原作のデータはこの環境に無く、入れられない(条件2)。原作の動きをコードや文書で確かめられないときは、推測で決めず、根拠と一緒に持ち主に報告する。
  - 上流への連絡は、条件3のとおり、指示なしに出さない。
  - 持ち主が決めた扱い(2027-01-01。一覧は `docs/web-port/upstream-bugs.md`): 原作にもある不具合(上流がそのまま写したもの)は直さない。上流がわざと原作から変えた所は、木の撤去の抗議で木が残る動きだけ原作に戻す。「平らにする」は1回でそろうまで計算をくり返す。海だった所に置いた水面は、隣に海が無ければ淡水にする。

## 実験の段階

各段階の終わりで止まる。結果、使った手順、次の段階の見込みを報告し、持ち主の了承を得てから次へ進む。

### 段階1: 最小の実験

- core の部品を WebAssembly にビルドする。`generated-128.SC2` と画像の素材を読み込み、都市全体を1枚の画像として canvas に表示する。ヘッドレスの Chrome で確認する。
- standalone の素材を読む処理は、新しい部品 `native/web` に Rust で書く(案A。既存の部品は変えない)。
- 合格の条件(2026-12-30 に変更。ネイティブの `--render` は手元の素材では動かないため):
  1. Rust で作った画像が、Godot 版の画像の出力(`game/src/view/isometric/image_render.gd` の `create_image`)と一致する。Godot 版の出力がヘッドレスで動かない場合は、GDScript の読み込み結果とスプライトごとに比べる。
  2. wasm の出力が、同じ Rust の処理をネイティブで動かした出力と一致する。
  3. canvas に表示され、コンソールにエラーが無い。
- 不合格の場合: 原因を報告して止まる。旧方針に戻すかは持ち主が決める。

### 段階2: 表示と時間

- タッチでのスクロールと拡大縮小。時間を進める、止める、速度を変える。
- スレッドの3か所の扱いを決める。1日分の計算時間と、描画の時間を測る。
- この段階から Cloudflare Pages で公開し、持ち主が iPhone で確認する。設定値(ビルドコマンド、出力フォルダ)を持ち主に伝える。接続は持ち主が行う。

### 段階3: 建設

- 先に画面の案を2〜3個示し、持ち主が選んでから実装する。
- 原作にある道具(道路、線路、電線、区画、発電所、水道、公共施設、整地、撤去)、費用と資金、問い合わせ。

### 段階4: 情報と保存

- 新しい都市の作成、予算、グラフ、地図の表示切替、災害、ブラウザ内への保存と再開。

### 段階5: 効果音と仕上げ
