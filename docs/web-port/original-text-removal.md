# 原作の文言の削除

2026-12-30 の作業の記録。持ち主の決定により、原作(EA・Maxis の製品)から取り出した文言が入ったファイルを、作業ツリーから削除した。スーパーモールとランドマークの絵と同じ扱いで、履歴には残っている。

## 結論

- 翻訳のカタログ7個(`*.po` 6個と `messages.pot`)、合計 8,648,071 バイトを削除した。
- Godot 版は起動する。ただし、どの言語を選んでも表示は英語になる。
- ソースコードに埋め込まれていた原作の文章は、最初の作業では残し、その後の持ち主の決定で消した(下の「追加の削除」)。
- Web版(`web/dist`)には、削除したファイルも、原作の文章も入っていない。

## ファイルごとの判断

`game/assets/localization/` の中。件数は、ファイル内の `msgctxt` と出どころのコメント(`#.` の行)を機械的に数えた。

| ファイル | 大きさ(バイト) | 判断 | 根拠 |
| --- | ---: | --- | --- |
| `de.po` | 1,210,244 | 含む | 全5,503件。`original` 1,906件、`scenario` 36件。コメントに `Verbatim German SC2000.DAT resource`、`German newspaper wording` とある |
| `es.po` | 1,289,926 | 含む | 全5,797件。`original` 2,200件、`scenario` 36件(シナリオの訳は上流が補ったもの、原文の英語は原作)。`Original es newspaper phrase` |
| `fr.po` | 1,971,930 | 含む | 全5,726件。`original` 2,129件、`scenario` 36件。`Original French SIMCITY.EXE STRINGTABLE` |
| `it.po` | 1,980,019 | 含む | 全5,308件。`original` 1,711件、`scenario` 36件。`Original it newspaper phrase` |
| `pt_BR.po` | 1,358,479 | 含む | 全5,711件。`original` 2,114件、`scenario` 36件。新聞の句は上流が英語から訳したもの(原作の翻訳)、ヘルプの文と画面の文言は原作のCDから |
| `ko.po` | 495,423 | 含む(英語の原文) | 全3,242件。韓国語は上流の訳で、原作の韓国語版からは取っていない。ただし、訳の見出し(`msgid`)に原作の英語の文がある(下記) |
| `messages.pot` | 342,050 | 含む(英語の原文) | 全3,561件。大半は上流が書いた画面の文。原作の英語の文が見出しにある(下記) |
| `formatted_messages.json` | 2,828 | 含まない | 対戦と更新確認の英語のひな形。上流が書いた機能の文 |
| `source_audit.json` | 7,733 | 含まない | 検査用のパスと内部の名前の一覧 |
| `README.md` | 3,601 | 含まない | 上流の手順の説明 |

`ko.po` と `messages.pot` を「含む」とした理由: 予算の助言の英語33文(`game/src/view/budget_advice.gd` と同じ文)が、両方に33文とも入っている。`fr.po` と `pt_BR.po` のコメントは、同じ文を原作の `SIMCITY.EXE` の文字列表(例 297、302、324番)に対応づけている。コメントに出どころが無い項目が多く(`ko.po` では978件)、原作の部分だけを確実に取り除けないので、ファイルごと削除した。

`.import` と `.translation` のファイルは、もともと無かった。

ほかの場所。

| 場所 | 判断 | 根拠 |
| --- | --- | --- |
| `docs/localization-sources.md` | 含まない | 件数と出どころの説明だけ。原作の文の引用は、メニューの語が2つだけ |
| `game/tests/fixtures/` | 含まない | `golden*.json` は原作のファイル名とハッシュ値、上流の検査の文だけ。`generated-*` は生成した都市 |
| `game/` の `.csv`、`.translation` | 該当なし | ファイルが無い |
| `native/`(Rust) | 文章は含まない | 短い施設名だけ(下記)。新聞の処理は、利用者が持つ原作のファイルを実行時に読む。テストの文は上流が作ったもの |

調べ方: 5言語の `original` と `scenario` の項目を、改行と置き換えの印で区切った22文字以上の断片9,919個について、リポジトリの文字のファイル2,703個と照合した(`game/assets/localization` は除く)。一致は0件。原作の英語の新聞とヘルプの原文は手元に無いので、英語はソースのコメントと、上の対応づけを手がかりに調べた。

## 変更したもの

- 削除: `game/assets/localization/{de,es,fr,it,ko,pt_BR}.po`、`game/assets/localization/messages.pot`
- `THIRD_PARTY_NOTICES.md`: 「Removed in this derived repository」に、削除したもの、理由、履歴に残ること、Godot 版への影響を足した。`web/` のビルドが `web/dist/licenses/` に写すので、公開するサイトにも載る。
- `docs/localization-sources.md` と `game/assets/localization/README.md`: 残して、先頭に削除した旨を足した。原作の文章が無く、前者は何が原作から来たかの記録、後者は残した `formatted_messages.json` と `source_audit.json` の説明になるため。

## 削除しなかったもの(持ち主の判断が要る)

GDScript と既存の Rust の部品は変更しない決まりなので、残した。

| 場所 | 内容 | 量 | 根拠 |
| --- | --- | --- | --- |
| `game/src/ui/shell/button_help.gd` | **2026-12-30 に消した(下の「追加の削除」)。** 道具のボタンのヘルプの文 | 25文字以上の文字列が137個、約1.1万文字。ほぼファイル全体(264行) | 先頭のコメントに、Macintosh 版 1.2 の TEXT 1100〜1133、1200〜1222、1686番から取ったと書いてある(一部を変更) |
| `game/src/view/budget_advice.gd` 8〜42行 | **2026-12-30 に消した(下の「追加の削除」)。** 予算の助言 | 33文 | 上の対応づけ |
| `game/src/application/reports.gd` 8行から | **2026-12-30 に消した(下の「追加の削除」)。** お知らせの文 | 10文 | 「supplied string table」から取ったというコメントと番号 |
| `game/src/tools/city/demolish/constants.gd` 11行 | **2026-12-30 に消した(下の「追加の削除」)。** 森の伐採への抗議 | 1文 | `SIMCITY.EXE string 236` というコメント |
| `game/src/ui/shared/original_newspaper_tables.gd`(全体)と `localized_newspaper_text.gd` 143行から | **2026-12-30 に消した(下の「追加の削除」)。** 新聞の句を選ぶ表 | 20,305 バイトと1つの表 | 文章は無く、番号と個数だけ。前者は原作の各国版から取ったとコメントにある。カタログが無いので、今は使われない |
| `game/src/tools/city/building/constants.gd` と `native/core/sim/src/sim/tools/commands/building/facilities.rs` | **残す(持ち主の決定)。** 施設の既定の名前(`SimPark System` など) | 約35語ずつ | 原作の保存ファイルに書かれる短い名前。出どころのコメントは無い |

判断できないもの。

- `game/src/tools/city/building/constants.gd` の `NUISANCE_OBJECTION`(1文)と、`game/src/application/budget.gd` の債券の4文。原作の文に見えるが、出どころの記述が無い。→ **2026-12-31 に消した(下の「3回目」)。**
- 画面の短い語(道具、条例、新聞の名前など)。削除したカタログのコメントは、画面の英語のうち300件余りを原作の画面の語に対応づけていた。大半は短い語。
- `.github/screenshots/`: `german-translation/newspaper.png`(ドイツ語版の新聞)と `website/city-newspaper.jpg`(英語版の新聞)には、原作の新聞の文章が写っている。後者には、原作のものと見える絵も写っている。ほかの画像は開いていない。指示の対象の外なので残した。→ 2枚とも消した。ほかの画像もすべて見た(下の「追加の削除」)。

## 追加の削除(持ち主の決定 2026-12-30)

持ち主の決定: GDScript の中の原作の英文を消す(代わりの文は入れない)。原作の新聞の文章が写った画像を消す。施設の既定の名前は残す。画像は、作業の指示により、原作の絵が写っているものも対象にした。

### 空にした文と表

定数の名前と型、関数、ファイルは残した。原作から取ったというコメントは、削除した旨の1行に替えた。

| ファイル | 消したもの | 消した後 |
| --- | --- | --- |
| `game/src/ui/shell/button_help.gd` | ヘルプの文 80件(41の題) | `TOPICS` は空の表。題の名前(短い語)は残る |
| `game/src/view/budget_advice.gd` | 33文 | 33個の `""`(番号で引くため、数は変えない) |
| `game/src/application/reports.gd` | 10文 | 番号は残し、値を `""` にした |
| `game/src/tools/city/demolish/constants.gd` | 1文 | `""` |
| `game/src/ui/shared/original_newspaper_tables.gd` | 4言語の表、796行 | `LANGUAGES` は空の表。参照があるのでファイルは残した |
| `game/src/ui/shared/localized_newspaper_text.gd` | ドイツ語版の表、181行 | `TABLES` は空の表 |

### 画像

`.github/screenshots/` の26枚をすべて見て、24枚を消した。

- 新聞の文章: `german-translation/newspaper.png`、`website/city-newspaper.jpg`(原作の写真の絵も写っている)
- 街の絵: `image1.png`、`image1-preview.png`、`image2.png`、`image3.png`、`image5.png`、`image6.png`、`thumbnails/image1.png`、`image2.png`、`image3.png`、`image5.png`、`image6.png`、`visual-enhancements-package/` の3枚、`website/` の `annual-budget.jpg`、`kraddock-night-disaster.jpg`、`kraddock-rain-clouds.jpg`、`kraddock-snow.jpg`
- 道具のボタンの絵だけ: `image4.png`、`thumbnails/image4.png`、`multiplayer/session.png`、`website/density-view.jpg`

街の絵とボタンの絵を原作のものとした根拠: `README.md` が `website/` の画像を「imported SimCity 2000 artwork」と説明していた。それ以外の画像は 2026-10-10 までに追加されていて、作者自作の絵(`packs/standalone-graphics`、2026-10-13 に追加)より前のもの。ボタンの絵も、自作の絵とは形が違い、自作の `game/src/ui/shell/icons/` の追加(2026-10-29)より前に撮られている。

残した2枚:

- `german-translation/budget.png`: **判断に迷うもの**。絵は無い。ドイツ語の画面の短い語が写っている。原作のドイツ語版の語が含まれている可能性がある。→ 2026-12-31 に消した(下の「3回目」)。
- `multiplayer/lobby.png`: 対戦の画面。上流が書いた文だけに見える。

`README.md` の画像の参照は6枚とも消した対象だったので、「Screenshots」の節ごと取り除いた。ほかの文書に参照は無い。

ほかの場所: `docs/web-port/` の画面の写しは作者自作の絵で作ったもの。`game/assets` と `game/src` の画像に、画面の写しは無い。

### ほかに見つけて、変更しなかったもの

- `native/core/sim/src/sim/tools/query/strings.rs`: 問い合わせの名前の表(`TILE_NAMES` 154個など)。コメントに「The spelling follows the executable」とある。短い名前で、既存の Rust の部品なので変更していない。
- `game/tests/simulation_suspension_test.gd` 153、163、166行付近: お知らせの文3つの、全文または書き出しが、試験の期待値に入っている。変更してよい範囲の外なので残した。
- `game/src/ui/newspaper/newspaper_dialog.gd` の新聞の名前、欄の見出し、値段(`Merely Five Bucks` など): 原作の語に見えるが、出どころの記述が無い。
- `game/src/audio/music_track_title.gd`: 曲名19個。`docs/quality-of-life.md` によると、出どころは市販のサウンドトラックの曲名。
- `game/src/model/newspaper_layout.gd`: 実行ファイルから取った紙面の位置と文字の大きさ。数値だけで、文は無い。
- 持ち主への確認の前から「判断できない」としていたもの(`NUISANCE_OBJECTION`、債券の4文、画面の短い語)は、そのまま。→ 前の2つは 2026-12-31 に消した(下の「3回目」)。

### 影響の確認の結果

変更の前(HEAD の複製)と後(それに今回の6ファイルを加えた複製)を、Godot 4.7.2 のヘッドレスで比べた。ネイティブの部品は作成済みのものを使った。

- `--import` と、600フレームの起動: 前後ともエラー0。
- 確認用のスクリプトで都市の画面を開き、操作した結果(変更後にエラーは無い):
  - ヘルプは、文が空なので開かない。
  - お知らせは10件とも開く。8件は文が空。119番(州兵)と284番(パレード)は、もともと上流が書いた別の文に差し替えて表示しているので、文が出る。
  - 森の伐採への抗議は、文が空のまま開く。
  - 予算の画面は開く。助言の窓は開いていないが、コードでは空の文をそのまま表示する。
  - 6つの言語の設定で、新聞は翻訳の表を使わない経路になる(翻訳のファイルが無いので、変更前と同じ)。
- 上流のテスト(`game/tests`)で、通らなくなるもの:
  - `simulation_suspension_test.gd`: お知らせの文の比較で不合格。手元では、素材が無いための失敗が変更前から2件あり、変更後は5件になった。増えた3件は、お知らせの文の比較と、それに続く2件。
  - `control_dispatch_test.gd` の `_test_button_help`: ヘルプが開くことを確かめているので、不合格になる(コードを読んだ結果。手元では素材が無く、そこまで進まない)。
  - `localization_test.gd`: 翻訳のファイルを消したときから不合格。変更の前後でエラーの数は同じ(9行)。
- `budget_overflow_test.gd` は前後ともエラー0。`budget_dialog_test.gd`、`newspaper_page_test.gd`、`scene_behavior_test.gd`、`demolish_paint_test.gd` は、素材が無いため前から失敗し、エラーの数は前後で同じ。
- `cargo check --workspace --locked`: 成功。Rust のソースに、変更した GDScript と画像への参照は無いので、`cargo test` は実行していない。
- Web版(`web/`、`native/web`)に、変更した GDScript と画像への参照は無い(検索の結果)。

## 3回目(2026-12-31)

持ち主の決定: 原作の文は消す。代わりの文は入れず、空にする。

### 消したもの

| 場所 | 消したもの | 消した後 |
| --- | --- | --- |
| `game/src/tools/city/building/constants.gd` の `NUISANCE_OBJECTION` | 1文 | `""`(定数は残した) |
| `game/src/application/budget.gd` の `request_issue_bond`、`request_repay_bond`、`resolve_bond_action` | 債券の4文。2文は2か所にあるので、合わせて6か所 | `show_error("")`(分岐と呼び出しは残した) |
| `.github/screenshots/german-translation/budget.png` | 画像1枚 | 削除。README.md などに、この画像への参照は無かった |

消した所には、削除した旨のコメントを1行ずつ入れた。このファイルの上の節にあった債券の文の引用も消した。

### Godot 版への影響

- 建物の建設への抗議の窓は、文が空のまま開く。
- 債券の発行と返済が、信用、上限の数、資金、残高の理由で断られたとき、状態の欄が空になる。断る処理と、出てくる結果は変わらない(コードを読んだ結果)。

変更の前(3e7e4876)と後を、Godot 4.7.2 のヘッドレスで比べた。どちらにも作成済みのネイティブの部品を入れた。

- `--import`、`--quit`、600フレームの起動: 前後ともエラー0、終了コード0。
- 確認用のスクリプトで、`budget.gd` が読み込めること、抗議の窓が開くこと、`show_error("")` がエラーを出さないことを確かめた。
- `cargo check --locked`: 成功。

### 通らなくなるテスト

- 新しく通らなくなるものは見つからなかった。消した文を期待値に持つテストは、`game/tests`、`native`、`tools` に無い(検索の結果)。債券のテストは、文ではなく状態の名前を比べている。
- `simulation_suspension_test.gd`(エラー6行)と `demolish_paint_test.gd`(エラー2行。100秒で打ち切り)は、素材が無いことと前の削除のため、前から不合格で、エラーの数は前後で同じ。ほかの Godot のテストは実行していない。

### 残っているもの

上流のテストの期待値にある引用(持ち主の判断を待っている)。

- **主の会話が 2026-12-31 に空にした**(GDScript なので、持ち主の「GDScript の中の原作の英文は消す」の決定の範囲。期待値を `""` にし、削除した旨のコメントを1行入れた。Godot の `--check-only` の結果は変更の前後で同じ)。
- 3つとも `game/tests/simulation_suspension_test.gd` の153、163、166行にある(GDScript)。内容は、財政の危機のお知らせの書き出し、アルコロジーの打ち上げのお知らせ2つ(1つは全文、1つは書き出し)。
- `native/` の Rust のテストには、原作の文の引用を見つけられなかった。`native/core/game/src/newspaper/tests.rs` 83〜96行に新聞の句の形をした試験用の文があるが、上流が作ったものと見られる(原文が手元に無いので、照合はしていない)。

今回見つけて、消していないもの(原作の文かどうかは、原文が手元に無いので確定していない)。

**持ち主の決定(2026-12-31)**: トンネルの2文は消す。状態の欄の短い語句20個は残す(施設の既定の名前と同じく短い語)。主の会話が、`route_edits.gd` の文を `""` にし(費用を当てはめる処理ごと外した。書式の文字列を空にすると実行時の誤りになるため)、`city_dialog_registry.gd` のトンネルの窓の文を `""` にした。Godot 版では、トンネルの確認の窓は、文が空のまま「Yes」「No」が出る。この作業フォルダは Godot の取り込み(`--import`)をしていないので、Godot での読み込みは確かめていない(変更は、文字列の代入と、文字列1つの置き換えだけ)。

| 場所 | 内容の種類 | 原作の文と考えた理由 |
| --- | --- | --- |
| `game/src/application/route_edits.gd` 39行と40行、`game/src/ui/shell/city_dialog_registry.gd` 143行 | トンネルの費用の報告と、建設の確認の文(2文。確認の文は2か所) | 上流が書いたほかの確認の文と文体が違い、原作のトンネルの確認の文に似ている。出どころの記述は無い |
| `game/src/model/city_status_messages.gd` の `NEEDS`、`WARNINGS`、`BROWNOUTS`、`PAUSED_TEXT` | 状態の欄に出る市民の要望と警報の短い語句(20個) | 同じファイルの定数が、原作の文字列の番号(265番から、280番、281番から、528番)に対応づけている。新聞の見出し(`newspaper_dialog.gd` の `STORY_NAMES`)にも使われている |

`game/src` の `.gd` と `.tscn`、`.github` を、長い文字列と、市民・市長・議会などの語で検索し、目で見て選んだ。全部の文字列は読んでいない。`.github` に残る画像は `multiplayer/lobby.png` だけで、文字のファイルは自動の検査の設定だけ。

## 影響の確認

別の作業役が同時に `native/web` と `web/` を変更していたため、(a)と(b)は、コミット 73dd778e の内容に今回の変更だけを加えた複製で実行した。

- (a) `cargo check --workspace --locked`: 成功。`cargo test --workspace --locked`: 634件合格、不合格0。614件は `native/web` を作る前(段階0)の数で、差の20件は `native/web` のテスト。Rust のソースに、削除したファイルへの参照は無い。
- (b) `npm run build`: 成功。`docs/web-port/stage3/run_checks.sh`: 成功(コンソールのメッセージと、失敗した要求は無し)。
- (c) Godot 4.7.2 で、`game` の複製に作成済みのネイティブの部品を入れ、削除の前と後を比べた。
  - `game/project.godot` に `[internationalization]` は無い。カタログは `game/src/ui/shared/app_localization.gd` の `ensure_loaded` が、選ばれた言語の分だけ読む。読めない場合は何も登録せずに続ける。
  - `--headless --import`: 前後ともエラー0。
  - 英語での起動(600フレーム): 前後ともエラー0。
  - 設定をドイツ語にした起動: 終了コード0。`de.po` を開けないというエラーが8行出る(削除前は0行)。
  - 7言語の切り替え: エラーは出るが止まらない。画面の語は英語になる。原作の文は、利用者が取り込んだ原作のデータの文(無ければ空)に戻り、新聞も英語の経路に戻る。
  - 言語の選択肢は設定の画面に残る。選んでも英語のまま。
  - 日付の並びは、選んだ言語のものになる(コードを読んだ結果)。
  - 上流の検査は通らなくなる。`tools/check_localization.py` は `messages.pot` が無いため例外で止まる。`game/tests/localization_test.gd` は、削除前は合格、削除後は終わらない(200秒で打ち切った)。言語を切り替えるほかのテストも不合格になる見込み(未実行)。
  - `.github/workflows/test.yml` は `tools/validate_project.sh` を呼ぶ。GitHub で上流の自動の検査を動かすと、上の2つが不合格になる見込み。

## Web版の文言

- `web/src/words.ts` と、ほかの `web/src` の日本語の文を読んだ。短い操作の案内と理由の表示で、新聞、助言、ヘルプ、シナリオの文は無い。上の表の原作の文を訳したと見られる文は無かった。
- 施設や建物の名前と、問い合わせの項目名(ドアストッパー、ラマの目撃など)は、原作にある項目に対応する短い日本語で、文章ではない。
- 原作の日本語版の文言は手元に無いので、それとの比較はしていない。
- `web/dist` に `.po` と `.pot` は無い。助言の文などを検索しても出ない。ただし `sc2k_web.wasm` には、上の表の施設の既定の名前(`SimPark System` など)が入っている。

## 未確認

- Android、macOS、Windows の書き出しと、画面を出した状態での Godot 版の操作。
- 言語を切り替える Godot のテストのうち、`localization_test.gd` 以外。
- 削除したファイルを履歴からも消すかどうか(公開リポジトリなので、履歴からは今も読める)。
