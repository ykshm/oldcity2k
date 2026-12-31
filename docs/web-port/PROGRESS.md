# 進捗

新しい会話は、`CLAUDE.md` とこのファイルを読めば、再調査なしで続きから始められる。詳細は各段階のファイルにある。

## 今の状態(2026-12-31)

- 方針: Godot を使わない。`native/core` を `wasm32-unknown-unknown` にして、画面は `web/` に TypeScript と canvas で作る(`CLAUDE.md` の「方針」)。
- **段階1(最小の実験)は合格**(2026-12-30)。持ち主の了承を得てから段階2へ進む。詳細は `docs/web-port/stage1.md` の「やり直し」以降。
  - 経緯: 最初は、ネイティブの `--render` が `packs/standalone-graphics` を読めずに止まった(Rust の `core/assets` は索引色の形式だけに対応)。調査(`docs/web-port/stage1-gap.md`)のあと、持ち主が案A(読み込みを新しい部品に書く)と新しい合格の条件を了承した。
  - 作ったもの: `native/web`(crate 名 `sc2k_web`。standalone の素材の読み込み、中と小の生成、`Builder` を直接使う描画、橋渡しの関数、ネイティブの画像を出す `render_city`)。`web/`(TypeScript と esbuild。`npm run build` で `web/dist`)。既存の crate のソースと GDScript は変更していない。既存のファイルの変更は `native/Cargo.toml`、`native/Cargo.lock`、`.gitignore` だけ。
  - 結果: Godot 版の `create_image`、ネイティブ、ヘッドレスの Chrome の canvas の3つで、都市全体の画像(4160×2944)の全画素が一致(sha256 `e37099ad…57e1f9`)。コンソールのエラーは0件。ネイティブと canvas の一致は主の会話でも再実行して確かめた。
  - 数字(クラウドのVMの Chrome): 表示まで約1.8秒(うち全体の描画が約1.6秒)。wasm は494KB(gzip 189KB)。表示に使う素材は1.3MB。wasm のメモリは約45MiB。
  - 橋渡しは wasm-bindgen を使わず、`extern "C"` の関数とメモリの受け渡しで作った(関数の一覧は `stage1.md`)。
  - スレッドと時刻取得の箇所には、この経路では当たらなかった(`Session` と1日分の計算をまだ動かしていない)。
- **段階3(建設)を実行中(持ち主が了承。2026-12-30)。** 先に Rust 側(道具の一覧、予定と費用、確定、選択が要る場面、整地と撤去、元に戻す、問い合わせ)を `native/web` に作り、記録は `docs/web-port/stage3.md`。そのあと画面側(案1の道具のシート、方式イ、対象から離したつまみ、問い合わせ)を作る。つまみは見本の仕組みのまま作り、持ち主が本物で触ってから直す。
  - 前半(Rust 側)は完了(`docs/web-port/stage3.md`)。道具61個の予定、確定、問い合わせが wasm で動く。予定の費用と確定の費用は一致し、71回の編集と100日のあとの保存のバイト列がネイティブと wasm で一致した。予定1回は0.1ms前後(VM)。既存の crate は変更していない。橋の種類、隣の街への接続、トンネルの選択に対応。看板、競技場のチーム、施設の名前(文字が要るもの)は未対応。
  - 主の会話の判断: (1) 線の道具の経路は、見本と同じ「角は1つ」にする(core は階段状。`native/web` で1回の編集として扱う)。(2) 「元に戻す」のボタンは今は出さない(core の仕組みは直前の1回、日が進むまでしか効かず、時間が動いていると1秒以内に使えなくなる。方式イは確定の前に確かめられる。関数は残す)。(3) 水道管と地下鉄のために、地下の表示を `native/web` に足す。
  - 追加(Rust 側)も完了: 線の道具は角が1つの折れ線を1回の編集として扱う。地下の表示を切り替えられる(`stage3.md` の「追加」)。
  - 後半(画面側)も完了(`stage3.md` の「後半(画面側)」)。道具のシート、方式イ、つまみ(`web/src/handles.ts`)、費用の帯、橋と隣の街の選択、トンネル、問い合わせ、地上と地下の切り替え。ヘッドレスの Chrome の2つの大きさで、23通りの建設すべてで帯の費用と資金の減りが一致。主の会話が `stage3/run_checks.sh` を再実行し、428項目が通り、コンソールは空だった。`web/dist` は4.8MB、最大のファイルは1.7MB。
  - **持ち主は段階4へ進むことを了承した(2026-12-30)。** 段階3の iPhone での確認の結果は、まだ報告を受けていない。指摘が来たら、その時点で直す。段階4の事前調査は完了(`docs/web-port/stage4-survey.md`)。9項目とも計算の中心は core にある。先に要る土台は、`Game::advance` が捨てている知らせと音の番号を画面に渡す関数。主の会話が示した方針(4a 保存・新しい都市・メニュー → 4b 予算・グラフ・地図の表示・災害・知らせ。各回で画面の案を示して選んでもらう)への返事を待っている。
  - **持ち主の指示(2026-12-30 の夜)**: 方針を了承。原作の文言は、提案どおり作業ツリーから削除する。持ち主が寝ている間は、段階の終わりで止まらずに続ける。主の会話の読み替え: 画面は見本での選択を省き、案1の形(下のバー、下からのシート)に合わせて主の会話が1案に決めて本物を作り、持ち主が触ってから直す。既存の部品の変更は wasm32 のときだけ効くものに限り、前後を朝に報告する。3回失敗した項目は止めて別の項目へ進む。順番: 原作の文言の削除 → 4a(保存と再開、新しい都市、メニュー、ライセンスの表示)→ 4b(予算、グラフ、地図の表示切替、災害、知らせ)→ 5a(効果音)→ 5b(動く絵、回転、文字の入力)。今夜は行わない: `main` へのマージ、Cloudflare の設定、サイトの名前、上流への連絡、始める前の地形の編集、原作の新聞の本文の使用。
  - **原作の文言の削除は実施済み**(`docs/web-port/original-text-removal.md`)。`game/assets/localization/` の `*.po` 6個と `messages.pot`(約8.6MB)を作業ツリーから削除し、`THIRD_PARTY_NOTICES.md` に記載した。cargo の check と test、Web版のビルドと確認は通る。Godot 版は起動するが、どの言語の設定でも英語の表示になり、上流の翻訳の検査2つは通らない。履歴には残っている。**持ち主の判断が要る残り**: (1) GDScript に原作の英文が約180件残る(`game/src/ui/shell/button_help.gd` のほぼ全体、`game/src/view/budget_advice.gd` の33文、`game/src/application/reports.gd` の10文など。GDScript は変更しない決まりなので残した)。(2) `.github/screenshots/` の2枚に原作の新聞の文章が写っている。(3) 施設の既定の名前(`SimPark System` など約35語)が既存の crate `facilities.rs` にあり、`sc2k_web.wasm` にも入る。
  - **追加の削除も実施済み(持ち主の決定: GDScript の原作の英文は消す、代わりの文は入れない。原作の文章が写った画像は消す。施設の既定の名前は残す)。** GDScript 6ファイルの文と表を空にした(`button_help.gd` 80件、`budget_advice.gd` 33文、`reports.gd` 10文、`demolish/constants.gd` 1文、新聞の句を選ぶ表)。`.github/screenshots/` の24枚(原作の街やボタンの絵、新聞が写るもの)を削除し、`README.md` の「Screenshots」の節を取り除いた。Godot の読み込みと起動のエラーは前後とも0、`cargo check` は通る。Godot 版ではヘルプが開かず、助言と一部の知らせの文が空になる。上流のテスト `simulation_suspension_test` は失敗が増え、`control_dispatch_test` も不合格の見込み。**残り(持ち主に報告する)**: 出どころの記述が無い5文ほど(`NUISANCE_OBJECTION`、債券の4文)、`german-translation/budget.png`(判断に迷い残した)、`native/core` の `query/strings.rs` の名前の表、上のテストの期待値にある原作の文3つの引用。
  - **4a(保存と再開、新しい都市、メニュー、ライセンスの表示、字体の設定)は完了**(`docs/web-port/stage4.md`。前半が Rust 側、後半が画面側)。
    - Rust 側(`native/web` の `events.rs`、`save.rs`、`founding.rs`): 知らせと音の番号を画面に渡す、保存と再開(`.sc2` と、`.sc2` に入らない値 `state` 約440バイト)、新しい都市の作成。災害の最中に保存しても続きから再開できる。壊れたファイルは失敗が返り、開いている都市は変わらない。
    - 画面側(`web/src` の `menu.ts`、`cities.ts`、`store.ts`、`files.ts`、`newcity.ts`、`settings.ts`、`texts.ts`): はじめの画面、右の列のメニューのボタン、都市の一覧(複製を残す、削除)、新しい都市(予告の絵、海、川、山・水・木の量、難易度、始める年)、ファイルの書き出しと読み込み、設定(文字の形、計測の表示)、ライセンス。都市は IndexedDB に自動で保存する(月の変わり目、確定の後、災害の始まりと終わり、止めた時、ページが隠れる時)。
    - 字体: 「なめらか」(初期値)と「ドット」(PixelMplus12 の加工版。`ykshm/oldcity` と同じファイル)。初期値は `web/src/index.html` の `data-default-font` の1か所。`THIRD_PARTY_NOTICES.md` に記載した。
    - 主の会話の確認: ビルドと、`stage2`・`stage3`・`stage4` の `run_checks.sh` を再実行し、すべて通った(58、428、212項目。cargo test 15件。コンソールは空)。wasm のメモリは新しい都市30回と読み込み30回で 67.8 MiB のまま。`web/dist` は5.2MB、最大のファイルは1.8MB。
    - CPUを4分の1にした測定は、遅れたこまが9割(平均40〜48ms)。作業役が変更前と交互に測り、差はばらつきの範囲と報告した。通常のCPUでは遅れは0%。iPhone の計測の表示(設定で出す)で確かめる必要がある。
    - 未確認: iPhone の Safari(見る点は `stage4.md` の「iPhone で確かめる点」)。Safari が保存を消す条件(`webkit.org` に届かない)。
    - 仮に置いたもの: サイトの名前の表示は `oldcity2k`(`web/src/texts.ts` の `SITE`。名前は持ち主が決める)。
  - **4b の前半(Rust 側)は完了**(`stage4.md` の「4b 前半(Rust 側)」。画面が使う関数の一覧と値の表がある)。`native/web` に `finance.rs`(予算、条例、公債、年末の見込み)、`statistics.rs`(グラフ16種類、人口、産業、近隣都市)、`data_map.rs`(地図の表示18種類。1マス1バイト)、`emergency.rs`(災害を始める、部隊を出す)を足した。年の予算の質問に画面の率で答えられる。報酬の建物などが使えるようになると、出来事 `tool` が来る。既存の crate は変更していない。
    - 主の会話の確認: cargo test(47件)、`stage4/run_checks_b.sh`(ネイティブと Chrome で17,994行の値が一致。Godot 版の計算と10通りで一致)、`stage2`・`stage3`・`stage4` の `run_checks.sh` が通った。
    - 分かったこと: 暴動は警察を出さないと長く続き、その間は日付が進まない(上流の規則のまま)。画面で、部隊を出す操作に気づけるようにする。金は年に1回、決算でまとめて動く。
    - 作っていない: 本体の地図への色の重ね描き、シナリオ、部隊を1つだけ戻す操作。
  - **4b の後半(画面側)その1は完了**(`stage4.md` の「4b 後半(画面側)その1」)。「情報」のシート(項目の並び。`web/src/info.ts` に登録する)、予算(率を変えると見込みが変わる。「この率にする」で決まる)、年の予算の質問(「この予算で進める」)、軍の基地の申し出、都市の終わり、条例、公債、知らせ(地図の上の帯と、新しい順の一覧100件。新聞の本文は作らず、事実だけを1行にする)、災害の帯と部隊の出動(方式イと同じつまみ)、災害を起こす画面。自動で答える処理は外した。
    - 主の会話の確認: ビルド、`stage4/run_checks_c.sh`(435項目)、`stage2`・`stage3`・`stage4` の `run_checks.sh`、`run_checks_b.sh` が通った。コンソールは空。画面の写しは `stage4/info-*.png`。
    - 分かったこと: 暴動は、警察を出しても終わらないことがある(暴動が火災を起こし、広がった例。15回のうち1回)。上流の規則のまま。
  - **4b の後半(画面側)その2と、5a(効果音)は完了し、作業ブランチに入った**(コミット 53cea184。記録は `stage4.md` の「4b 後半(画面側)その2」と `stage5.md`)。
    - 情報のシートに、地図(都市全体の小さい地図。18種類の表示、凡例、今見ている範囲の枠、押すと本体の地図が動く)、グラフ(16種類、1年・10年・100年)、人口、産業(産業ごとの税)、隣の街(向きは 右上・右下・左下・左上。名前は出さない)を足した。資金を押すと予算が開く。暴動の帯の文を「暴動は、警察を近くに出さないと長く続きます」にした。
    - 効果音: ビルドのときに30個の WAV を1チャンネル・22,050Hz に変換して `web/dist/sounds` に置く(2.95MB。コミットしない)。`web/src/sound.ts`、`soundgate.ts`。設定「効果音」(初期値は入り)。`web/dist/licenses/provenance.json` は効果音の項目だけ。`THIRD_PARTY_NOTICES.md` に節を足した。
    - 主の会話の確認: ビルドと、`stage2`・`stage3`・`stage4` の `run_checks.sh`、`stage4` の `run_checks_b.sh`・`run_checks_c.sh`・`run_checks_d.sh`、`stage5/run_checks.sh` の7つを再実行し、すべて通った(58、428、214、455、563、169項目。コンソールは空)。`web/dist` は8.4MB、最大のファイルは1.8MB。BGM、音源、スーパーモールとランドマークの絵は無い。
    - 未確認: iPhone での音(最初に画面に触れた後に鳴るか、消音スイッチに従うか)。地震の追加の音、都市の終わりの音、乗り物の音、軍の出動の音(525)。産業の税の説明文のうち、増え方への影響は上流のコードから読んだもので、動かして確かめていない。区画の地図は、色覚によって色だけでは見分けにくい組がある(凡例で補う)。
    - 作っていない: 本体の地図への色の重ね描き(小さい地図だけ)。
  - **5b の前半(Rust 側)は完了し、作業ブランチに入った**(コミット 600789e9。記録は `docs/web-port/stage5b.md`。画面が使う関数、回転のあとに画面がすること、動く絵の描き方の提案、文字の持ち方がある)。
    - 回転: `turn(counterClockwise)`。1回約5ms。4回で絵も `.sc2` も元に戻る。回した都市の絵は Godot 版と全画素一致。マスの番号は、いつも今の向きの値。
    - 動く絵: `paint` にこまの番号を渡す。動く範囲の一覧 `animated`。新しいファイル `web/dist/animation.bin`(1.2MB)。毎秒8こま。画面全体の1こま分は、原寸で約4〜5ms、半分の大きさで約10〜17ms(VM)。描く処理は新しい部品 `native/web/src/compositor.rs`。
    - 文字: 看板(`signs`、`signAt`、`setSign`。50枚まで)、施設の名前(`facilityName`、`nameFacility`)、競技場のチーム(`stadium`、`setTeam`)。23文字まで。日本語は `.sc2` に入らないので `state` に持つ(`.sc2` だけを書き出すと日本語は消える)。
    - **既存の crate の変更**: `native/core/sim/src/sim/tools/rotation.rs` だけ。`std::thread::scope` の呼び出しを `threads::scope` にし、wasm32 以外では `threads` を `std::thread` の別名にした(wasm32 では順に実行する)。前後の行は `stage5b.md`。作業役の報告では、変更の前後でネイティブの成果物は、記号の名前とビルドの識別番号を除いて一致。朝に持ち主へ報告する。
    - 主の会話の確認: cargo test(失敗0)、`stage5/run_checks_b.sh`(ネイティブと Chrome で317行が一致。回した都市の絵が Godot 版と9通りで一致)。
    - 残る違い(上流の計算の順番による。向きで結果が変わる): 電気と水が足りないときの配分、複数のマスを一度に上げ下げしたときの費用、範囲の撤去の跡。
    - 作っていない: 隣の街への接続の看板、効果の動き(煙、爆発)の絵、夜の光、市長の名前の変更。
  - **5b の後半(画面側)を実行中**: 回転のボタン、動く絵、看板と名前の入力。
  - 経過(判断の前の記録): 上流から取り込んだ `game/assets/localization/`(8.3MB。`*.po` など)に、原作の各国語版から取り出した文言と新聞の句が入っている(上流の `docs/localization-sources.md` の記述)。「原作データを入れない」に当たる可能性がある。公開サイト(`web/dist`)には入っていない。英語の原文がどのファイルに入っているかは未確認。
  - **残り: 持ち主の iPhone の Safari での確認。** 見る点は `stage3.md` の「iPhone で確かめてほしい点」。その結果で段階3の合否を決め、了承を得てから段階4へ進む。
  - 分かっている制限: 「元に戻す」は出していない。看板、競技場のチーム選び、施設の名前は未対応。整地は一度に20×20マスまで。地下の撤去は空のマスでも$1。住民の反対で確定が断られることがある(資金は減らない)。問い合わせの枠は押した1マスだけ。
- 段階2(表示と時間)は合格。 前半(Rust 側)は完了。詳細と橋渡しの関数の一覧は `docs/web-port/stage2.md`。
  - 時間を進める、止める、速度を変える、範囲を描く、変わった場所を知る、状態の値を読む、が wasm で動く。同じ日数を進めたネイティブと wasm で、保存した都市のバイト列が一致した(5通り、最長3,000日)。
  - 既存の crate への変更は `core/sim` の時刻取得だけ(`clock.rs` を追加、`budget.rs` の `use` を1行、`mod.rs` に1行)。wasm32 以外では `std::time::Instant` をそのまま使う。デスクトップ版のビルドの結果は、シンボルの名前とビルドIDを除いて同じ。
  - スレッドの3か所は、時間を進める経路では当たらないので変更していない。都市の回転(`rotation.rs`)は、回転のボタンを作る段階で直す必要がある。速度6(`speed.rs`)は橋渡しが断っている。
  - 数字(VMの Chrome): 1日の計算は約0.4ms。256×256の範囲の描画は平均約6ms、建物の多い所で約20〜28ms。毎日すべての範囲を描き直すと間に合わないので、画面側は、変わった64×64だけを描いて保持した canvas に貼る、見えている範囲だけ描く、1フレームの量に上限を付ける。
  - 水の上のます目の線は、画面では出さない(主の会話の判断)。
  - 未対応: 動く絵(水など8こま)、都市の回転。
  - 後半(画面側)も完了。`web/` に、案1の構成の画面(状態の帯、拡大縮小のボタン、下の道具バー)、1本指の移動と2本指の拡大縮小、時間の操作、計測の表示、`web/pages-build.sh`(Cloudflare Pages 用)がある。ヘッドレスの Chrome の操作の試験は合格。地図を動かし続けた測定で、17msを超えたこまは、通常のCPUで0%、CPUを4分の1にして17〜26%。
  - Cloudflare Pages の設定値: ビルドコマンド `bash web/pages-build.sh`、出力フォルダ `web/dist`、ルートは空、環境変数 `NODE_VERSION=22`、本番のブランチは作業ブランチ。接続は持ち主が別のセッションの Claude に頼む(伝言文を渡した)。Pages の環境でのビルドは未確認。
  - 今の画面の挙動: 年次の予算は自動で継続し、軍事基地の提案は自動で断る(画面が無いため)。道具の分類を押すと「次の段階で作ります」の知らせが出る。進めた時間は、ページを閉じると残らない。
  - **Cloudflare Pages で公開済み(2026-12-30)**: https://oldcity2k.pages.dev 。プロジェクト名 `oldcity2k`、本番のブランチ `claude/gifted-ptolemy-l8amjq`、自動デプロイあり(作業ブランチに push するたびにビルドされる)。Pages の環境でのビルドは成功(合計56秒。Node 22.23.4、Rust 1.94.1 を `web/pages-build.sh` が導入)。PC の Chrome で表示を確認済み(別のセッションの Claude による)。本番以外のブランチはプレビューとしてビルドされるので、`main` に push すると、`web/pages-build.sh` が無い間は失敗する(害は無い)。`main` に反映したら、本番のブランチを `main` に変える。
  - **段階2は合格(2026-12-30)。** 持ち主が iPhone の Safari で確認した。毎秒60こま、遅れたこま0.3%、1こまの処理は平均5.0ms(最大16ms)、読み込み1.47秒。数字は `docs/web-port/stage2.md` の最後の節。描画は CPU の方式のままでよい。
- 段階2で決めること(残り):
  - 描画の方式。全体の描き直しは約1.6秒かかるので、範囲ごとに描いて保持するか、頂点を渡して WebGL で描く。実機で測って決める。
  - 水の上のます目の線。今は Godot 版の画像の出力と一致させるために再現している(`native/web/src/painter.rs` の `use_export_labels`)。外すと線は消える。
  - Cloudflare Pages でのビルド。`npm run build` は Rust 1.94 と `wasm32-unknown-unknown` を使う。Pages のビルド環境で動くかは未確認。
  - iPhone の Safari での動作、時間、メモリは未確認(4160×2944 の canvas が使えるかを含む)。
- 画面の案の見本ができた(`docs/web-port/design/`。説明は `README.md`、見本は `proto/`、画面の写しは `shots/`)。構成の案が3つ(案1 下の道具バー、案2 地図を最大に、案3 原作に近い並び)と、建設の方式が2つ(ア なぞって置く、イ 置いてから確定)。持ち主が iPhone で開けるように、claude.ai のアーティファクト「街づくりゲーム 画面の案くらべ」として作成した(持ち主だけが見られる)。**持ち主は「案1 + 方式イ」を選んだ(2026-12-30)。** 指の位置に出る拡大図は意味が無いとの指摘があり、代わりの方法(つまみを対象のマスからずらして出す)を見本で作り直している。持ち主は画面のデザインを最も重視している。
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

セットアップスクリプトの案(通しでは未実行。各行は個別に実行済み):

```sh
#!/bin/bash
set -e
apt-get update && apt-get install -y libasound2-dev
if [ -d oldcity2k/native ]; then (cd oldcity2k/native && rustup target add wasm32-unknown-unknown); fi
if [ -d oldcity2k/web ]; then (cd oldcity2k/web && npm ci); fi
```

Godot 4.7.2(`docs/web-port/stage0-tools.md`)は、合格の条件1の比較をやり直すときだけ要る。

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

- `oldcity2k.pages.dev`(このセッションのネットワークの設定で拒否される。公開したサイトをこちらから開いて確かめることはできない)。

- `webkit.org`(Safari が保存を消す条件の原文を読めなかった)。

- `sh.rustup.rs`(403)。`web/pages-build.sh` は、公式の配布元 `static.rust-lang.org` から `rustup-init` を取り、sha256 を照合する形にした。

- `redirector.gvt1.com`(基準のビルド中に拒否された。接続元は不明。ビルドへの影響は無い)。
