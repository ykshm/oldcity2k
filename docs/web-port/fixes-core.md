# 上流の計算の部品(core)の不具合の直し

直した日: 2027-01-01(UTC)。直す前のコミットは 43bd08f6。番号は `upstream-bugs.md` の一覧のもの。

パスは、`native/core/sim/src/sim/` からの相対を `sim/` と書く。行番号は直した後のもの。

## 切り替えの値

- `sim/city.rs:58-72` の `Fixes`(4つの真偽値)を、`City.fixes` に持つ。初期値は全部「切」で、上流の動きのまま。
- 「入」にするのは `native/web` だけ。`native/web/src/lib.rs` の `FIXES` を、`Game::new`(`native/web/src/game.rs:62`)が入れる。続きから始めるときは `native/web/src/save.rs:120-122` が引き継ぐ。
- `.sc2` にも、Web版の状態のファイルにも書かない。
- **`EngineState.stage_arcology_launch` と同じ所に置かなかった理由**: Godot 用の橋渡し(`native/simulation/src/bridge/convert.rs:368`)が `EngineState` の全部の項目を書き並べて作っているので、項目を足すと橋渡しも変えないとビルドできない。道具の処理は `EngineState` を受け取らない。`City` には、保存しない実行時の値(`disaster_damage_class`、`region_connections`)がすでにある。
- 撤去の処理は都市の一部(`Maps`)だけを受け取るので、`Maps` にも `fixes` を足した(`sim/tools/mod.rs:31-32, 57, 92, 115`、`sim/disasters/mod.rs:107, 130`、`sim/tools/new_terrain.rs:144`)。

## 12. 木の撤去で抗議が出たとき、木を残す(`protest_keeps_tree`)

- 場所: `sim/tools/demolish.rs:338-346`。
- 前: 20回に1回の抗議が出ても、木は消えた。
- 後: 抗議が出たら、木が残る。**費用の$1はかかる。土ぼこりは出ない**(爆発の音も出ず、抗議の音だけ)。新聞の記事と知らせは前と同じ。
- 根拠: 上流のコミット 383dfbb0 の前の形が、木を残して `changed: true`(料金がかかる)を返し、土ぼこりの前に戻っていた。同じコミットの前の試験の文も「charges one dollar, keeps the tree」。今の上流のコメントは「The original keeps the tree」(番地 `0x00443270`)。原作そのものでは確かめていない。
- **災害でも同じになる。** 火と竜巻も同じ処理を通るので、20回に1回は木が残る(知らせは出ない。竜巻の1マスずつの撤去と、燃え広がる先の木)。383dfbb0 の前の形も同じだった。地形の道具(上げる、下げる、平らにする)は木の撤去にこの処理を使わないので、変わらない。
- 予定(`native/web/src/tools.rs` の `attempt`)は、どの木が残るかを示さない。予定を作る間だけ、この値を切にする。そのままだと、木が1本の予定が「変わらない」になって確定できず、時間が止まっている間は乱数が進まないので、何度押しても同じになる。費用は同じなので、予定と実際の費用は一致する。確定のあとの結果には、残った木の番号を入れる。

## 3. 住民の反対を数える範囲(`nuisance_reach_from_site`)

- 場所: `sim/tools/commands/building/mod.rs:212-219`。予定の数は `native/web/src/tools.rs` の `plan_building` と `residents_near`。
- 前: 4×4マスの施設で、選んだマスから数え、片側7マス、反対側9マス。
- 後: 敷地の始まりから数え、どの側も8マス。2×2マスの浄水場は、選んだマスが敷地の始まりなので変わらない。
- 根拠: 定数のコメント「counts the residential tiles this far around its site」。原作が片寄っていたかは分からない。
- 乱数を引く回数は同じ。

## 4. 地下の撤去で、何も変わらないときの費用(`free_idle_underground`)

- 場所: `sim/tools/commands/demolish.rs:261-269`。
- 前: 建物の下の、管も地下鉄も無いマスで$1かかった。
- 後: 「変わらない」として、料金を取らない。範囲の中に混ざっているときも、そのマスの分は入らない。
- 予定の費用は同じ処理を試して出すので、`native/web` の追加の変更は要らなかった。
- 確かめ方: `native/web/tests/fixes.rs` が、見本の都市にトンネルを足し、全部の16,384マスを1マスずつ撤去する。料金がかかった534マスは、どれも資金のほかに都市のデータが変わった。

## 5. 居住塔の打ち上げの入金(`launch_pays_each_arcology`)

- 場所: `sim/civic/annual.rs:533-547`。
- 前: 施設の記録の数×$100,000(最大140棟分)。
- 後: 無くなる棟の数×$100,000。1棟ずつ飛び立つとき(Web版)は、始まるときに、これから飛び立つ棟(`launch_sites`)を数える。入金の時期は前と同じで、始まるとき。
- 画面の知らせの額は `launch_arcology_records` を読む。直した後は、この値に払った棟数を入れるので、`native/web/src/events.rs` は変えていない。項目を足さなかったのは、橋渡しを通って GDScript に渡る形を変えないため。
- **住民の合計の数え方は変えていない。** 居住塔の住民の数は施設の記録にだけあり、記録の無い棟の住民はどこにも無い。数えるには作った値を足すことになり、この合計は需要、条例、天気の計算にも使われるので、ほかの動きも変わる。記録の上限の140棟でも最大は約910万人で、条件の600万人には届くので、打ち上げは起きる。
- 残る細かい違い: 飛び立つのを待つ間に、遊ぶ人が待っている棟を撤去すると、その棟の分も入金済みのまま。

## 説明文

`web/src/help-texts.ts` と `stage7.md` の表: 反対の範囲は6つの施設とも「周り8マス」(定数を1つにまとめた)。打ち上げ型は「1棟につき$100,000が入ります」。撤去に「木は1マスにつき5%の確率で、抗議が起きて残ります。費用はかかります」を足した。

`stage7.md` の表の行番号は、ずれた分を直した。「市長の家」と「水面」の3行は別の作業と重なるので直していない(`native/web/src/game.rs` は+1、`tools/new_terrain.rs` は143行目より後が+1)。

## 確認

すべて 2027-01-01 に、直した後のコードで実行した。

- `cargo test -p sc2k_sim -p sc2k_game`: 合格。`sc2k_sim` は266件から270件(足した4件)、`sc2k_game` は24件と2件のまま。不合格は前も後も0。`stage0-baseline.md` も0。
- `cargo test -p sc2k_web`: 不合格0。`native/web/tests/fixes.rs` の5件を足した。
- `cargo check --workspace`(Godot 用の橋渡しを含む): 通る。
- `npm run build`: 通る。
- `stage3/run_checks.sh`、`stage4/run_checks.sh`、`stage5/run_checks_b.sh`、`stage6/run_checks.sh`、`stage7/run_checks.sh`: exit 0。
- 頼まれていないが、計算が変わるので次も実行した: `stage2/run_checks.sh`、`stage4/run_checks_b.sh`、`stage5/run_checks.sh`、`stage5/run_checks_c.sh`、`stage6/run_checks_b.sh`、`stage6/run_checks_c.sh`。exit 0。
- `GODOT` と `UPSTREAM` を付けて実行した。Godot 版と比べる項目で、一致しなくなったものは無い。外した項目は無い。
- `stage4/run_checks.sh` は、1回目に画面の確認の1か所(小さい画面で、新しい都市の問い合わせの「閉じる」が15秒以内に見つからない)で落ちた。別のビルドが同時に動いていた。コードを変えずに単独でもう一度実行すると exit 0。1回目の原因は調べていない。

### 足したテスト

| 件 | core(値が切のときと入のとき) | Web版 |
|---|---|---|
| 12 | `sim/tools/commands/demolish.rs` の `a_protest_keeps_its_tree_only_with_the_fix` | `a_protest_keeps_its_tree` |
| 3 | `sim/tools/commands/building/mod.rs` の `a_nuisance_reaches_as_far_on_every_side_only_with_the_fix` | `the_plan_and_the_command_count_the_same_homes` |
| 4 | `sim/tools/commands/demolish.rs` の `an_idle_underground_demolition_is_free_only_with_the_fix` | `an_underground_demolition_that_changes_nothing_is_free` |
| 5 | `sim/civic/annual.rs` の `a_launch_pays_each_arcology_only_with_the_fix`(1棟ずつと一度に、の両方) | `a_launch_pays_each_arcology`(知らせの額も) |
| 共通 | | `a_resumed_city_keeps_the_repairs` |

### 変わった値

同じ台本を、直す前(43bd08f6)と後のネイティブで動かして比べた。どの台本も、直した後のネイティブと wasm の保存は一致した。

| 台本 | 保存した都市の sha256 | 途中の結果 |
|---|---|---|
| `stage3/edits.txt` | 同じ(`084d9f9b…`) | 反対の見込みの数が4行で変わる(例 42 から 27)。3の影響 |
| `stage3/turns.txt` | 同じ(`b3af5654…`) | 地下の撤去の2行で、$67 が $31 になる。4の影響。台本が取り消すので、保存は同じ |
| `stage4` の新しい都市の900日 | 同じ(`06c92cc1…`) | |
| `stage4` の火災の400日 | `692eff22…` から `276a77bb…` | 燃える木が20回に1回残り、その後の乱数が変わる。12の影響 |
| `stage5/turn.txt` | 同じ(`48df8f23…`) | |
