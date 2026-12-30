# 原作の文言の削除

2026-12-30 の作業の記録。持ち主の決定により、原作(EA・Maxis の製品)から取り出した文言が入ったファイルを、作業ツリーから削除した。スーパーモールとランドマークの絵と同じ扱いで、履歴には残っている。

## 結論

- 翻訳のカタログ7個(`*.po` 6個と `messages.pot`)、合計 8,648,071 バイトを削除した。
- Godot 版は起動する。ただし、どの言語を選んでも表示は英語になる。
- ソースコードに、原作の文章が約180件埋め込まれている。変更しない決まりのため残してある。**扱いは持ち主の判断が要る**(下の「削除しなかったもの」)。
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
| `game/src/ui/shell/button_help.gd` | 道具のボタンのヘルプの文 | 25文字以上の文字列が137個、約1.1万文字。ほぼファイル全体(264行) | 先頭のコメントに、Macintosh 版 1.2 の TEXT 1100〜1133、1200〜1222、1686番から取ったと書いてある(一部を変更) |
| `game/src/view/budget_advice.gd` 8〜42行 | 予算の助言 | 33文 | 上の対応づけ |
| `game/src/application/reports.gd` 8行から | お知らせの文 | 10文 | 「supplied string table」から取ったというコメントと番号 |
| `game/src/tools/city/demolish/constants.gd` 11行 | 森の伐採への抗議 | 1文 | `SIMCITY.EXE string 236` というコメント |
| `game/src/ui/shared/original_newspaper_tables.gd`(全体)と `localized_newspaper_text.gd` 143行から | 新聞の句を選ぶ表 | 20,305 バイトと1つの表 | 文章は無く、番号と個数だけ。前者は原作の各国版から取ったとコメントにある。カタログが無いので、今は使われない |
| `game/src/tools/city/building/constants.gd` と `native/core/sim/src/sim/tools/commands/building/facilities.rs` | 施設の既定の名前(`SimPark System` など) | 約35語ずつ | 原作の保存ファイルに書かれる短い名前。出どころのコメントは無い |

判断できないもの。

- `game/src/tools/city/building/constants.gd` の `NUISANCE_OBJECTION`(1文)と、`game/src/application/budget.gd` の債券の文(「Sorry, your city may not issue more bonds…」など4文)。原作の文に見えるが、出どころの記述が無い。
- 画面の短い語(道具、条例、新聞の名前など)。削除したカタログのコメントは、画面の英語のうち300件余りを原作の画面の語に対応づけていた。大半は短い語。
- `.github/screenshots/`: `german-translation/newspaper.png`(ドイツ語版の新聞)と `website/city-newspaper.jpg`(英語版の新聞)には、原作の新聞の文章が写っている。後者には、原作のものと見える絵も写っている。ほかの画像は開いていない。指示の対象の外なので残した。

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
