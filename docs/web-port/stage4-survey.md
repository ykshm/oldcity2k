# 段階4の材料集め(2026-12-30)

段階4(新しい都市、予算、グラフ、地図の表示切替、災害、保存)の計画と画面の案を作るための調査。ソースは変更していない。

- パスの `core/` は `native/core/`、`web/` は `native/web/src/`、`gd/` は `game/src/` の略。画面側の TypeScript は `ページ web/src/` と書く。
- **事実**はソースを読んだか、動かして確かめたもの。**見立て**と書いたものは推測。
- 作業量は、橋渡し(Rust)と画面(TypeScript)を合わせた見立て。小=関数1〜数個と小さな表示、中=新しい画面1つと数個の関数、大=文章や大きな処理を新しく書く。
- 橋渡しの関数名(`rs_…`)のうち「案」と書いたものは、まだ無い。

## 要約

| 項目 | core | 作業量 | 要点 |
|---|---|---|---|
| 1 保存と再開 | できる(災害中と乱数は条件つき) | 小〜中 | 今の `rs_city_save` で足りる。約67KB、1ms未満。災害中に保存すると、開き直したとき災害が消える |
| 2 新しい都市 | できる | 中 | 地形の生成は約1ms。生成して予告し、決めたら作る形にできる |
| 2' 始める前の地形の編集 | できる | 中 | 専用の処理が core にある |
| 3 予算 | できる(見込み額と助言の文は core に無い) | 中〜大 | 読む、変える、条例、債券は core。見込み額の計算は GDScript だけにある |
| 4 グラフと窓 | できる | 小(グラフ)、中(人口・産業・隣の街) | 16系列。履歴は毎月自動で記録済み |
| 5 小地図 | できる | 小〜中 | 18種類を作る関数がある |
| 5' 大きな地図の色分け | 条件つき | 中 | 色と値は core にある。今の `Builder` には重ね表示が無い |
| 6 災害 | できる | 中 | 起こす、進める、出動まで core にある |
| 7 知らせ | できる(番号だけ) | 小〜中 | 文は日本語で書く |
| 7' 新聞 | 条件つき | 大 | 本文は原作の文章データが要る。使わず、番号から見出しを新しく書くのがよい |
| 8 都市の回転 | 条件つき | 小〜中 | スレッド1か所を wasm32 だけ順番の実行に変える |
| 8 文字の入力 | 条件つき | 中 | 今の形式はASCIIだけ。日本語は保存できない |
| 8 動く絵 | 条件つき | 中〜大 | 絵は素材にある。こまの切替は `web` に無い |
| 8 速度6 | できるが不要 | なし | 上流が足した速度。原作に無い |
| 9 効果音 | できる | 小〜中 | WAV30個、7.8MB。圧縮すると約0.58MB |

## 共通の土台(先に要るもの)

事実:

- `web/game.rs:53` の `Game::advance` は、`TickResult`(`core/game/src/results.rs:127`)から、進んだ数だけを取る。`notice_ids`(通知)、`news_items`(新聞の種)、`sound_events`、`effect_events`、`view_center_requests`、`newspaper_requested`、`game_over_events`、`disaster_slowed` は捨てている。
- `web/game.rs:86` の `Game::answer` が返す `TickResult` も、`ok` と `error` 以外は捨てている。
- 橋渡しで文字列を返す出口は `rs_error_ptr/len` だけ。バイト列は `rs_file_ptr/len`、数値は `rs_numbers_ptr/len` で返せる(`web/exports.rs:113,180,373`)。

見立て: 進めた結果を貯め、番号の列として渡す関数(案 `rs_events`)を最初に作る。段階4の6と7、段階5の効果音が、どれもこれを使う。作業量は小。

## 1. 保存と再開

事実:

- 読む: `web/game.rs:41 Game::open` = `Document::parse`(`core/sim/src/formats/document.rs:150`)→ `Session::from_document`(`core/game/src/session.rs:48`)。書く: `web/game.rs:227 Game::save` = `sync_document`(`session.rs:117`)→ `serialize`(`document.rs:200`)。既に `rs_city_open` と `rs_city_save` として出ている。ファイルは読まない。
- `Session::open`(41行)と `Session::save`(130行)はファイルを直接使うので、使わない。
- 測定(VMのネイティブ、`generated-128.SC2`): 元のファイルは 66,618 バイト。10年進めた後の保存は 67,332 バイト、0.25ms。開き直しは 0.43ms。新しい都市は 37〜62KB。wasm と iPhone では測っていない。
- 今の `.SC2` に入らないもの: 乱数の3つの状態、進行中の災害、災害の残り回数、船の位置、日の途中の刻み。これらを取り出す関数は `core/game/src/checkpoint.rs` の `capture`(45行)、`restore`(96行)。対象は上流の形式 SC2X。
- 測定: 火災、洪水、暴動、竜巻、怪獣、ハリケーン、飛行機事故を起こした直後に保存して開き直すと、**進行中の災害は 0(無し)になり、日付は普通に進む。都市のモード(MISC の 0x4)は 2(災害中)のまま残った**。モード2の間は出動の道具が使える(`core/sim/src/sim/tools/availability.rs:139`)。地震は起こした時点で終わるので影響が無かった。
- `checkpoint.rs:31 save_error` は、質問(年次予算、軍の基地)を待っている間の保存を断る。
- Godot 版の自動保存は `gd/application/autosave.gd`。60秒ごと、前回から変わっているときだけ。10分より古いものを消す。災害中かどうかは見ていない。Godot の橋渡しは `native/simulation/src/bridge/document.rs`。

見立て:

- 保存先はブラウザの IndexedDB。1件67KBなので、容量は問題にならない。
- 自動保存は、月が変わったとき(`status` の月)と、画面が裏に回ったとき(`visibilitychange`)。条件は `question()==0` かつ災害なし。災害の開始直前の保存が残るので、災害中に閉じた場合は開始前に戻る。
- 災害中も正確に再開するには、`capture` の値を `.SC2` とは別に数値の列で持つ。後から足せる。
- 乱数が残らないので、再開後の出来事は続けた場合と変わる。今も同じで、遊ぶ上の問題は小さい。
- iPhone の Safari は、長く開かないサイトの保存を消すことがある(知識による。今回は確かめていない)。`.SC2` の書き出しと読み込みも画面に置くと安全。

## 2. 新しい都市の作成

事実:

- 入力は `core/sim/src/sim/new_city/mod.rs:61 Options`: 海、川(あり/なし)、山、水、木(0〜47)、配置、追加の地形、なだらかな斜面。原作に当たるのは配置 `"classic"`、追加なし、斜面 false、大きさ128。ほかは上流の拡張。
- 予告: `mod.rs:272 preview(&Preview)`。都市の文書、地形の数(水、木、最低と最高の高さ)、その後の乱数を返す。隣の街4つもここで決まる(`template.rs:154 draw_neighbors`)。
- 確定: `setup.rs:59 create(template, founding, random, game)`。都市名、市長名、難しさ1〜3、開始年(1900/1950/2000/2050)。`terrain: None` にすると、予告した地形のまま作る。
- 資金: やさしい $20,000、普通 $10,000、難しい $10,000(債券1つ付き)。
- 時間(VMのネイティブ、3通り): 予告 0.5〜1.5ms、確定 0.1ms未満。スレッド、時刻、ファイルは使わない。
- 名前はASCIIに変換される(`document.rs:524 ascii_byte`)。
- 地形の編集: `core/sim/src/sim/tools/commands/landscape/editor.rs:42 apply(city, group, subtool, point, random, stretch_levels)`。引き伸ばし、海面の上げ下げ(0〜31)、森、川。都市の写しで試してから反映し、費用は0。上げ下げと木などは普通の道具を `free_mode` で使う。
- Godot 版の流れ: `gd/ui/startup/new_city_terrain_dialog.gd` で名前、市長、難しさ、年、海、川、3本のスライダーを決め、作り直しながら風景と小地図を見る → 時間を止めた地形の編集(`gd/ui/shell/city_toolbar.gd:640 set_landscape_editor`、`gd/application/new_city.gd`)→ 「Start City」で開始。橋渡しは `document.rs` の `found_city`、`ops.rs` の `new_terrain`。

見立て:

- 案: `rs_new_preview(海, 川, 山, 水, 木, 種)`、`rs_new_found(難しさ, 年, 名前)`。生成が速いので、スライダーを動かすたびに予告を描き直せる。描画の時間は別に要る。
- 種は JavaScript の乱数から渡す。`Session` の乱数は開くたびに決まった値(`PROCESS_SEED`、`GAME_SEED`)なので、確定後の値も入れる必要がある。入れないと、同じ操作の都市が似た経過になる。
- 地形の編集は、段階3の道具(置いてから確定)をそのまま使える。足すのは海面の上げ下げ、川、森、費用0の指定。後回しにもできる。

## 3. 予算

事実:

- 16項目(`core/sim/src/sim/ids.rs:670`): 住宅税、商業税、工業税、条例、債券、警察、消防、医療、学校、大学、道路、高速、橋、鉄道、地下鉄、トンネル。
- `core/sim/src/sim/economy/budget.rs`: 読む `funding_values`(310行)、書く `set_funding`(317行)、年末か `requires_annual_budget`(306行)、月ごと `run_month`(141行)。月の履歴(12か月の費用と割合)も都市のデータにある。
- **「今年ここまで」と「年末の見込み」の計算は Rust に無い**。`gd/view/budget_report.gd` にある(式の本体は約60行)。画面は8つにまとめる(10行 `GROUPS`)。式の係数 `ANNUAL_DIVISOR_FACTORS`(`budget.rs:17`)は非公開。
- 顧問の助言の文と選び方は `gd/view/budget_advice.gd`(169行)だけにある。
- 画面は `gd/ui/city_windows/budget_dialog.gd`(612行)。税率 0〜22%、支出 0〜100%、毎年自動で続けるかの選択、月ごとの履歴、債券と条例のタブ。
- 自動の年次予算をやめる方法: 今は `answer` が今の割合のまま `resolve_annual_budget` を呼び、ページ側(`web/src/main.ts:110`)が知らせだけを出している。`Speed::resolve_annual_budget(&funding, automatic)`(`core/game/src/speed.rs:226`)は16個の値を受け取るので、画面で決めた値を渡すだけでよい。都市のデータに自動の印があれば core は質問しない。
- 自動の予算で資金が負になると、自動が切れて通知292が出る。資金が -100,000 を下回ると破産(`economy/mod.rs`)。
- **条例**: `economy/ordinances.rs` の `snapshot`(114行)、`synchronize_current`(164行。窓を開くとき)、`set_enabled`(189行)。毎月、乱数で勝手に可決されることがある。
- **債券**: `economy/bonds.rs` の `issue`(150行)、`repay`(232行)。1つ $10,000、最大50。確認の値は -1 未選択、0 取消、1 確定。信用が無いと断られる。先に `city_value::calculate` が要る。
- 産業別の税率(0〜20)は Rust に関数が無く、`gd/simulation/economy/industry_tax_command.gd` が値を書いている。
- 隣の街との取引の収入を見せる欄は、Godot 版の予算の画面に無い。接続は需要に効く。
- 橋渡しは `native/simulation/src/bridge/reports.rs`(`bond_issue`、`ordinance_set_enabled` など)。

条例の一覧(効果は `gd/view/ordinance_window_control.gd:11 EFFECTS` の英文から):

| 分類 | 条例 | 主な効果 |
|---|---|---|
| 財政 | 売上税、所得税、賭博の合法化、駐車違反の罰金 | 収入が増える。売上税は商業、所得税は住宅の税率が1上がったのと同じ扱い。賭博は犯罪が増える。駐車は追加の効果なし |
| 安全と健康 | 志願消防団、公共の場の禁煙、無料診療所、少年スポーツ | 消防の範囲、寿命など。少年スポーツは追加の効果なし |
| 教育 | 読書推進、反麻薬運動、CPR訓練、近隣監視 | 教育、寿命、警察の範囲 |
| 宣伝 | 観光宣伝、企業宣伝、都市美化、年に一度のカーニバル | 商業、工業、住宅、商業の順に、税率が1下がったのと同じ扱いで需要が増える |
| その他 | 省エネ、非核地帯、ホームレス保護施設、公害規制 | 発電の容量 +1/12、原発が建てられない、保護施設は商業の需要が増える、公害規制は公害と工業の需要が減る |

見立て:

- 案: `rs_budget`(16項目の割合、費用、今年ここまで、見込みと自動の印)、`rs_budget_set`(16個と自動の印)、`rs_budget_answer`(同じ値で年次予算に答える)、`rs_ordinances`、`rs_ordinance_set`、`rs_bond`。
- 見込みの式は `native/web` に書き直す。上流のランドマークの補正は、その絵を使わないので不要。スライダーを動かすと見込みが変わる必要があるので、試しの値を受け取る形にする。
- 画面が最も大きい項目。助言の文は省ける。省けば「中」、入れれば「大」。

## 4. グラフ、人口、産業、隣の街

事実:

- 履歴は都市のデータ `XGRP`。`core/sim/src/sim/reports/graphs.rs`(`run` 149行、`advance` 107行)が毎月記録する。16系列、1系列52個(1年=12点、10年=20点、100年=20点)、新しい順。
- 系列: 都市の大きさ、住民、商業、工業、交通、公害、地価、犯罪、電力、水道、健康、教育、失業、国の総生産、国の人口、連邦金利。
- 読む専用の関数は無い。`city.chunk("XGRP")` をそのまま渡せばよい。
- Godot 版: `gd/ui/city_windows/city_graph_window.gd`(系列16個の入り切りと期間3つ)、`gd/view/city_graph_control.gd`(系列ごとに縦の目盛りを決める)。
- 人口: `gd/view/population_window_control.gd`(人口、健康、教育。5歳ごと20階級)。産業: `gd/view/industry_window_control.gd`(11業種の割合、税率、需要。税率は棒を動かして変える)。隣の街: `gd/view/simnation_window_control.gd`(街の名前、人口、価値)、`core/sim/src/sim/civic/neighbors.rs`。いずれも元の値は都市のデータ `MISC` にあり、表示の計算は GDScript 側。
- 土地利用の割合(市役所の分析)は core にある: `core/sim/src/sim/tools/query/actions.rs city_analysis`。

見立て: 案 `rs_graphs` 1つ(832個の数値)でグラフは足りる。人口、産業、隣の街は `MISC` の範囲を返す関数を1つずつ足し、描くのは canvas。

## 5. 地図の表示切替

事実:

- **小地図**: `core/render/src/minimap.rs` の `indices(city, mode)`(249行)と `colorize`(264行)。18種類: 建物、区画、道路、線路、交通、電力、水道、密度、成長、犯罪、警察の範囲、警察署、公害、地価、消防の範囲、消防署、学校、大学。ファイルを使わない。
- Godot 版の窓 `gd/view/city_map_window_control.gd` は9つのタブ(都市、交通、電力、水道、人口、警察、公害、地価、サービス)。押すとその場所へ移動し、今見えている範囲を枠で示す。
- **大きな地図の色分け**: `core/view/src/data_view.rs` の `Mode` 11種(11行)。`color`(147行)、`values`(189行)、`draw`(263行)。Godot 版は建物を隠し、地面を色で塗る。
- 今の `Builder` の設定(`web/painter.rs`)に、重ね表示の選択肢は無い。

見立て:

- 小地図は案 `rs_minimap(種類)` で RGBA を返すだけなので、最初に作る。画面の案1に置く場所を決める必要がある(持ち主の選択)。
- 大きな地図は、`values` と `color` を渡して canvas で菱形を塗るか、`draw` を区画(regions)ごとの描画に使う。後者は今の `rs_view_paint` と同じ流れに乗る。小地図があれば、後回しにできる。

## 6. 災害

事実:

- 種類の番号は `core/sim/src/sim/disasters/start.rs:26-44`。原作のメニューにあるのは8つ(`gd/ui/shell/city_menu_bar.gd:68`): 火災1、洪水2、飛行機事故18、竜巻7、地震6、怪獣8、ハリケーン16、暴動3。残り(炉心溶融9、マイクロ波10、火山11、大火12、大暴動13、大洪水14、有毒物質4、公害15)は原作の隠しメニューか、計算の中で起きる。
- 起こす: `core/game/src/engine.rs:394 menu_disaster_point` → `430 start_disaster`。その後に `core/game/src/speed.rs:421 slow_for_disaster`。上の8つを `generated-128.SC2` で起こし、すべて成功した。質問を待っている間と、終わった都市では失敗する。
- 入り切り: `MISC` の `NO_DISASTERS`(0x1000)。Godot 版ではメニューの「No Disasters」。
- 進行: `status` の「進行中の災害」で分かる。災害中は日付が進まない。位置は `core/sim/src/sim/disasters/focus.rs:21 find_point`、または `view_center_requests`。
- 出動: `core/sim/src/sim/tools/commands/dispatch.rs` の `availability`(71行)、`apply`(191行)、`recall_all`(301行)。警察、消防、軍。費用なし。軍の基地も警察も消防も無いと、州兵1つが使える。水の上には置けない。
- 軍の基地: `answer(true)` で今も受け入れられる。ページ側が自動で見送っている(`web/src/main.ts:111`)。人口6万超で提案される。結果の通知は 0xf1 陸軍、0xf2 空軍、0xf3 海軍、0xf4 ミサイル、0x19b 場所なし。

見立て:

- 案: `rs_disaster_start(種類)`、`rs_disasters_allowed(入/切)`、`rs_dispatch(種類, x, y)`、`rs_dispatch_left`、`rs_disaster_point`。`dispatch::apply` は今の `rs_build` を通らないので、直接呼ぶ。置いた順の記録を `web` が持つ。
- 出動は急ぐ操作なので、「置いてから確定」にするか、タップで直接置くかを持ち主に聞くほうがよい。
- 開始後は `revision` と `map_revision` を上げる(`answer` と同じ)。上げないと絵が変わらない。

## 7. 知らせ、報酬、新聞

事実:

- core が出すのは番号だけ。通知の文は `gd/application/reports.gd:8 NOTICE_TEXT`(10個。241〜244、411、119、284、292、529、530)、状態の帯の文は `gd/model/city_status_messages.gd`(「発電所が必要」などの要望15個、停電280、警報281〜283、天気33200から12個、災害)。どれも英語。番号は `engine.day.city_status_resource_id` で読める。
- 報酬: `core/sim/src/sim/civic/milestones.rs:11`。人口 2,000、10,000、30,000、60,000、90,000、120,000 などを超えると、市長の家、市役所、記念像、軍の提案、ドーム、居住塔。解禁は今の `rs_tools` の「使える」に反映されている。
- 新聞の種: `core/sim/src/sim/reports/news.rs`(番号と引数。`story_record` 273行)。
- 新聞の文章: `core/game/src/newspaper/mod.rs:153 render_story` は、原作の文章データ(DATA_USA)が要る。**このデータはリポジトリのファイル名の検索では見つからなかった**。`render_story` は1バイトの文字を並べる方式。
- 上流の翻訳 `game/assets/localization/*.po` には、**原作の各国版から取った新聞の句と画面の文言が入っている**(`docs/localization-sources.md` 3〜64行)。

見立て:

- 知らせは、番号→日本語の表を画面側に新しく書く。小〜中。
- 新聞は、原作の文章を使わず、番号と引数から短い日本語の見出しを新しく書く。種類が多いので、よく出るものから。全部で「大」、見出しだけなら「中」。
- **持ち主の判断が要る点**: 上の `.po` は原作の文章を含む。公開するサイト(`web/dist`)には入っていないが、公開リポジトリには入っている。「EA・Maxisの原作データを入れない」に当たるかの判断が要る。日本語の文言を書くときは、これを訳して使わない。

## 8. 段階3までに残したもの

事実:

- **都市の回転**: `core/game/src/session.rs` の `Session::rotate` が、地図、乗り物、看板、計算中の座標を回す。`core/sim/src/sim/tools/rotation.rs:49` の `std::thread::scope` が wasm では動かない(段階2で直したのは時刻だけで、ここは残っている)。中の処理は互いに独立。ネイティブで 2ms。回すと「元に戻す」は消える。
- **速度6**: `core/game/src/speed.rs:94` は、速度6のときだけ `std::time::Instant` を使う。wasm で使うと止まる。今は `set_speed` が1〜5だけを受け付けるので起きない。
- **看板**: `core/sim/src/sim/tools/commands/sign.rs set_sign(city, point, text)`。空の文字で消す。23文字まで、**ASCII以外は空白になる**。
- **都市の名前**: `document.rs:298 set_city_name`。ASCIIで30文字まで。
- **施設の名前とチームの名前**: `rename_facility`(`gd/tools/city/query_actions.gd:6`)と `assign_stadium_team`(`gd/tools/city/building/facilities.gd:45`)は GDScript だけにある。ラベルを書く部品 `write_label` は core にある(`core/sim/src/sim/tools/commands/building/facilities.rs:369`)。
- 上流の形式 SC2X は UTF-8 の名前を持てる。`core/sim/src/formats/sc2x/document.rs:462 from_legacy` で変換でき、「みなと市」が保存と読み直しで残ることを確かめた。変換 0.7ms、保存 5ms、23KB(同じ都市の `.SC2` は 67KB)。ただし**計算の結果が変わる**: 同じ都市を300日進めた人口は、SC2 が 186,873、SC2X が 186,215。データの地図が細かくなるため(見立て)。
- **動く絵**: `packs/standalone-graphics/graphics/pack.json` の 118 個の絵に、8こま(毎秒8こま)がある。`graphics/animation` は明かりの絵も含めて約1.25MB。`web/graphics.rs` は読んでいない。`web/painter.rs:93` の `phase` は 0 固定。Godot 版は GPU でこまを切り替える(`gd/assets/master_frame_animation.gd`)。
- core の `core/view/src/present.rs:10 cycled_colors` は索引色用なので、この素材には使えない。爆発などの効果は `core/view/src/effects.rs` にある。

見立て:

- 回転: 条件分岐で順番に実行する。画面側は全体の描き直しと、見ている位置の変換。小〜中。
- 文字: 日本語の名前は、`.SC2` にはASCIIの名前を入れ、日本語をブラウザ側に別に持つのがよい(地点か施設の番号をキーにする)。`.SC2` に書き出すと日本語の名前は残らない。SC2X にすると計算が原作から離れるので勧めない。
- 動く絵: 見えている範囲の動く絵だけを毎秒8回描き直す必要があり、iPhone の負荷を測ってから決める。段階5に回すのがよい。

## 9. 効果音

事実:

- `packs/standalone-audio/sound` に WAV 30個(`500.wav`〜`529.wav`)。合計 7,827,820 バイト(`pack.json` を除く)。16ビット、48kHz。最大は `518.wav` の 1.15MB。
- 番号がそのままファイル名になる(`gd/audio/controller/effects.gd` の `_load_wave_sound_cache`)。
- 主な番号(`core/sim/src/sim/tools/sounds.rs` など): 500 建設、501 失敗、502 ハリケーン、503 区画と木、504 爆発、505 移動とボタン、506 警察、507 火災・火山、508 整地、509 消防、510 ヘリ、511 水・洪水、512 暴動、513 報酬、514 電線、515 飛行機の災害、517 船、518 離陸、519 着陸、520 警報、521 バス、522 刑務所、523 教育、524 鉄道、525 軍、527 動物園。526 は居住塔の問い合わせで鳴る。516、528、529 の使い道は確かめていない。
- 鳴らす規則(同じ音を続けて鳴らさない、乗り物の音の間隔)は Rust の `core/audio/src/wave_gate.rs`、くり返しは `sound_loop.rs`。crate `sc2k_audio` は外部の依存が無い。
- 建設の音の番号は、`rs_plan` と `rs_build` の結果に既に入っている(`web/tools.rs:207`)。時間が進んで起きる音は、上の「共通の土台」が要る。
- 大きさ: 1ファイル25MiBの制限には、圧縮しなくても当たらない。`web/dist` は約4.9MB。試しに AAC(モノラル、64kbps)へ変換すると、合計 582,100 バイト(フォルダーの分を含む)になった。
- ライセンス: `packs/standalone-audio/provenance.json` に1個ずつある。CC BY 4.0(Daniel Gimmer / Realm667)が 501、502、504、505、508、512、514、515、516、525、529 の11個。残り19個は CC0 かパブリックドメイン。全体の記載は `THIRD_PARTY_NOTICES.md` 119〜124行と `game/assets/licenses/Reticulating-Splines-assets.txt`。

見立て:

- 圧縮して入れる。変換は変更に当たるので、画面の権利表記に「効果音の作者、CC BY 4.0、圧縮した」と書く。`web/build.mjs` で `provenance.json` も `licenses/` に置く。
- iPhone の Safari は、最初の画面操作の後でないと音を出せない(知識による。今回は確かめていない)。音の入り切りの設定が要る。

## 作る順の案(見立て)

1. 共通の土台(知らせと音の番号を渡す)と、保存と再開。保存が無いと、ほかを iPhone で試しにくい。
2. 新しい都市。
3. 予算(年次予算、条例、債券)。
4. 災害、出動、軍の基地、知らせ。
5. 小地図とグラフ。続けて人口、産業、隣の街。
6. 都市の回転、文字の入力。
7. 見出しだけの新聞、大きな地図の色分け。段階5で効果音と動く絵。

## 確かめられなかった点

- wasm と iPhone での、保存、地形の生成、回転の時間。上の数字は VM のネイティブだけ。
- iPhone の Safari での保存の消え方と、音の制限。
- 人口の窓の計算の細部、地図の窓のタブと18種類の対応の全部、効果音3個の使い道。
- 原作のゲームそのものとの比較はしていない。「原作にある」は上流のソースの注記による。

## 測り方

一時フォルダーに小さな実行ファイルを作り、`core/sim` と `core/game` を呼んだ(Rust 1.94、`--release`)。リポジトリには入れていない。入力は `game/tests/fixtures/cities/generated-128.SC2`、乱数の種は1、1回ずつの測定。
