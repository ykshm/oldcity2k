# 段階2の前半: 範囲ごとの描画と時間(Rust 側)

実施日: 2026-12-30(UTC)。クラウドのVM(4 vCPU)、ヘッドレスの Chrome 159。iPhone と Safari では動かしていない。

## 結論

- 時間を進める、止める、速度を変える、範囲を描く、変わった場所を知る、状態の値を読む、が wasm で動く。
- 同じ日数を進めたネイティブと wasm で、**保存した都市のバイト列が5通りすべて一致した**(速度4つと、火災と年次予算を含む1つ。最長3,000日)。1年ごとの年月日、資金、人口も一致した。
- 範囲を並べた絵は、全体を1回で描いた絵と全画素一致した(大中小、256と512、時間を進めた後と火災中を含む)。
- コンソールのエラーと panic は無い。段階1の sha256(`e37099ad…57e1f9`)も再び一致した。
- 既存の crate への変更は `core/sim` の3か所(下の一覧)。デスクトップ版のビルドの結果は、シンボルの名前とビルドIDを除いて1バイトも変わらない。
- **画面を作るときの注意**: 1日の計算は約0.4msで軽い。重いのは描き直しで、256×256の範囲1つに、建物が多い所で約20ms(最大28ms)かかる。毎日すべての範囲を描き直すと間に合わない。対策は「描き直しの量」に書いた。

## 再実行の手順

Rust 1.94.1、`wasm32-unknown-unknown`、node 22、Playwright が要る。

```sh
export PATH=/root/.cargo/bin:$PATH
R=/home/user/oldcity2k
O=$(mktemp -d)

cd $R/native && cargo build --release --locked -p sc2k_web
cd $R/web && npm ci && npm run build
$R/docs/web-port/stage2/run_checks.sh $O     # 約5分。ネイティブと wasm の比較、画面の試験、段階1の比較

cd $R/native
cargo test --release --locked -p sc2k_web    # 約2分。範囲と全体の一致、停止と速度、年次予算
cargo test --locked -p sc2k_sim
cargo check --workspace --locked
cargo xtask check-cores
```

`stage1.md` のコマンドもそのまま動く。`check_web.cjs` が開くページだけを `check-export.html` に変えた。Godot の画像の出力は再実行していない(段階1で、下の sha256 と同じことを確かめてある)。

## 橋渡しの関数

型と使い方は `web/src/engine.ts` の `Engine` にある。画面は `Engine` だけを使えばよい。wasm が取り込む(import する)関数は無い。

- 失敗しうる関数は、成功で0、失敗で1を返す。`Engine` はそれを例外にする。失敗の文(英語)は開発用で、画面には出さない。
- panic のあとは、その wasm を使い続けられない。読み込みからやり直す。
- 「大の画素」は、大の絵の1画素。中は2、小は4で割った大きさになる。

### 呼ぶ順序

1. `Engine.load(url)`、`decodeGraphics(graphics.bin)`、`deriveGraphics()`。最初に1回。
2. `openCity(ファイル, 種)`。種は `Date.now()` でよい。同じ種と同じ呼び出しなら、同じ結果になる。開いた表示はすべて閉じる。
3. `setSpeed(...)`。開いた直後の速度は、ファイルに保存された速度である。止めて始めるなら `Speed.pause` を渡す。
4. `openView(大きさ)`、必要な範囲を `paint` して、画面側で保持する。
5. 毎フレーム: `advance` → `status` → `question` が0でなければ `answer` → `syncView` → 返った範囲を描き直す。

### 都市と時間

| `Engine` の関数 | wasm の関数 | 役割 |
| --- | --- | --- |
| `openCity(file, seed)` | `rs_city_open(ptr, len, seed)` | 都市を開く |
| `advance(delta, now)` | `rs_advance(delta, now)` | `delta` ミリ秒だけ進める。`now` は `performance.now()`。止まっているときも呼んでよい |
| `setSpeed(speed)` | `rs_set_speed(speed)` | 1から5。ほかの値は失敗 |
| `status()` | `rs_status()`、`rs_numbers_ptr/len()` | 状態の数値(下の表) |
| `answer(accept)` | `rs_answer(0か1)` | 時間を止めている問いに答える |
| `saveCity()` | `rs_city_save()`、`rs_file_ptr/len()` | 保存用のバイト列。`openCity` に渡せる |

速度は、原作の停止1、Turtle 2、Llama 3、Cheetah 4、African Swallow 5。
1秒あたりの日数は、2が1.25日、3が2.5日、4が5日。5は**1回の `advance` につき1日**なので、画面の更新回数で変わる(毎秒60回なら60日)。災害の間、5は4に下がり、終わっても戻らない(元の処理のまま)。
上流が足した速度6(Peregrine Falcon)は、原作に無いので受け付けない。

`advance` には、たまった時間を全部渡さない。ページが隠れていた後は `delta` が大きくなり、その分の日数を一度に計算する。上限(例 250ms)を画面側で付ける。

`status()` の値(すべて数値。wasm では f64 がこの順に並ぶ):

| 名前 | 意味 |
| --- | --- |
| `year`、`month`、`day` | 年、月(1〜12)、日(1〜25)。1か月は25日、1年は300日 |
| `ageInDays` | 都市の開始からの日数 |
| `funds`、`population` | 資金、人口 |
| `speed` | 今の速度 |
| `edge` | 土地の1辺のます目(128など) |
| `rotation` | 都市の向き(0〜3) |
| `question` | 時間を止めている問い。0なし、1年次予算、2軍事基地の提案、3その結果の通知、4ゲームかシナリオの終わり |
| `disaster` | 起きている災害の種類。0はなし |
| `ended` | 1なら終わっていて、もう進まない |
| `automaticBudget` | 1なら年次予算を聞かない |
| `baseTicks`、`days`、`disasterTicks` | 直前の `advance` で進んだ回数(200msごとの刻み、日、災害の刻み) |

`answer` は、年次予算なら今の割合のまま続ける。軍事基地の提案では `accept` が受け入れるかどうか。ほかでは `accept` を使わない。予算の割合を変える関数は段階4で足す。
ニュース、効果音の合図、画面を動かす合図は計算されているが、まだ渡していない。

### 描画

| `Engine` の関数 | wasm の関数 | 役割 |
| --- | --- | --- |
| `viewSize(view)` | `rs_view_width/height(view)` | 都市全体の画素数。`view` は0が小、1が中、2が大。開いていなくてもよい |
| `openView(view)` | `rs_view_open(view)` | 描画の準備(大で約25ms) |
| `closeView(view)` | `rs_view_close(view)` | メモリを返す |
| `paint(view, x, y, 幅, 高さ)` | `rs_view_paint(...)`、`rs_pixels_ptr/len()` | 任意の範囲を今の状態で描く。`ImageData` は、次に何かを呼ぶまで有効。すぐ canvas に移す |
| `syncView(view, 辺, phase, vehicles)` | `rs_view_sync(...)`、`rs_regions_ptr/len()` | 都市の変化を取り込み、描き直す範囲の [列, 行] を返す |

- 128×128の都市の画素数: 大 4160×2944、中 2080×1472、小 1040×736。
- `paint` は、`syncView` を呼んだ時点の都市を描く。`advance` だけでは絵は変わらない。
- `syncView` は、前の `syncView`(または `openView`)からの変化を**1回だけ**返す。画面の外の範囲も返るので、見えていない範囲には「古い」という印を付け、見えたときに描く。印を付けずに捨てると、古い絵が残る。
- 複数の大きさを同時に開ける。`syncView` は大きさごとに呼ぶ。拡大縮小で大きさを変えるときは、開き直すか、両方を取り込み続ける。
- 辺は呼ぶたびに自由に選べる。描く範囲の大きさとそろえる必要は無い。
- 絵の外側は背景色(`18242c`、不透明)で埋まるので、端でも同じ大きさの範囲を描ける。
- `phase` は0.1秒を1とする時計。火災などの印の動きだけに使う。0のままなら動かない。`vehicles` が偽なら、飛行機、ヘリコプター、船、列車を描かない。
- 水の上のます目の線は出ない。陸の線は出る。

### 画面の位置と土地

| `Engine` の関数 | wasm の関数 | 役割 |
| --- | --- | --- |
| `tileAt(x, y)` | `rs_tile_at(x, y)` | 大の画素の位置にある土地。無ければ `null`(wasm では-1、あれば `x * edge + y`) |
| `tileCorners(x, y)` | `rs_tile_corners(x, y)` | 土地の表面の上、右、下、左の角(大の画素)。選んだ土地を囲む線に使う |

どちらも、大きさを1つ以上開いておく。標高を考えて選ぶ(`picking.rs`)。

画面の位置と拡大率は画面側が持つ。指での拡大は途中の倍率も使い、`camera.rs` の段階(10%、25%、50%、100%〜400%)に合わないため、`Camera` は橋渡しに入れていない。式は同じでよい。

- 大の画素 = 画面の中心の大の画素 + (画面の点 - 画面の中心) ÷ 倍率
- 動かせる範囲(`Camera::bounds`): 横は -480 から 幅+480、縦は 0 から 高さ
- `camera.rs` の既定の使い分け: 25%以下は小、50%以下は中、それより上は大

### 段階1の比較用

`openExport(view)`、`exportRows(top, rows, width)`(`rs_export_open`、`rs_export_rows`)。水の上の線を含む、Godot の画像の出力と同じ設定で描く。画面には使わない。段階1の `rs_painter_*` の代わりである。`saveCity` を呼ぶ前に使う。

## 変わった場所の見つけ方

- 変わったます目を見つける処理は core にある(`core/view/src/sync.rs` の `sync` と `Builder::edit_city`)。それを使った。
- 描き直す範囲を決める処理(`core/view/src/regions.rs` の `potential_bounds`)は使わなかった。1ますごとに、最も大きい絵が最も高い標高で占めうる範囲を返すので広すぎ、非公開でもある。
- 代わりに、変わったます目とその隣について、描く絵の一覧を前回と比べ、違う絵の範囲だけを返す(`native/web/src/screen.rs` の `Screen::sync`)。電気の状態だけが変わったときのように、絵が変わらなければ何も返さない。
- `building_ground` を有効にすると、建物の代表のます目が、敷地全体(最大4×4)の地面を描く。core は隣のます目しか描き直さないので、敷地の中が変わったら代表のます目も描き直すようにした(`add_buildings`)。
- 乗り物と災害の印は、同じ処理で扱う。
- 対応していないこと: 都市の回転(回したら `openView` をやり直す)、上流が足した建物(ランドマークなど)の増減。

## 既存の crate への変更(全部)

どれも `native/core/sim/src/sim/` の中。

| ファイル | 行 | 変更前 | 変更後 |
| --- | --- | --- | --- |
| `budget.rs` | 前11、後8 | `use std::time::Instant;` | `use super::clock::Instant;`(rustfmt の順序に従い、`use` の先頭へ移した) |
| `mod.rs` | 7 | (無し) | `pub mod clock;` |
| `clock.rs` | 新しいファイル、35行 | (無し) | wasm32 以外では `pub use std::time::Instant;` だけ。wasm32 では、JavaScript から渡された時刻を返す `Instant` と、時刻を入れる `set_now_usec` |

`budget.rs` の中で `cfg` を使わなかった理由: 行が増えると、その後ろの panic の位置(行番号)が変わり、デスクトップ版の中身が変わる。実際に試して確かめた。コメントを1行足すだけでも変わる。上の形なら `budget.rs` の行数が変わらない。

ほかの既存のファイルの変更は `native/Cargo.lock`(`sc2k_web` の依存に `sc2k_game` を1行追加。外部の crate と版は変わらない)と `docs/web-port/stage1/check_web.cjs`(開くページ)。GDScript と `game/` は変更していない。

### デスクトップ版への影響

- `cargo build --release --workspace --locked` を変更前と変更後で行い、`libopensc2k_*.so` 5つと `opensc2k` を比べた。4つは完全に同じ。`libopensc2k_simulation.so` と `opensc2k` は、シンボルの名前とビルドIDだけが違い、それを `objcopy --strip-all --remove-section=.note.gnu.build-id` で除くと**1バイトも違わない**。シンボルの名前は、ソースのどこかを変えれば変わる。
- `cargo test -p sc2k_sim`: 266件合格、不合格0。変更前の上流と、試験の名前と結果がすべて同じ。
- `cargo check --workspace --locked`、`cargo xtask check-cores`(core の10個): 成功。
- できた部品を Godot で動かす確認と、Android 向けのビルドはしていない。

## スレッドと時刻取得

| 箇所 | 時間を進めるときに当たるか | 結論 |
| --- | --- | --- |
| `core/sim/src/sim/budget.rs` の `Instant::now` | **当たる**。`TimingSpan` が処理時間を測るため、都市を開くだけで呼ばれる。直さずに wasm で動かし、`time not implemented on this platform` の panic を確かめた | 上の `clock.rs` で直した |
| `core/sim/src/sim/budget.rs` の `std::thread` | 当たらない。スレッドは試験の中だけ。待つ処理(`Condvar`)は、計算を区切る設定をしたときだけで、使わない | 変更しない |
| `core/game/src/runner.rs` | 当たらない。`Session` を直接使うので不要 | 変更しない |
| `core/game/src/speed.rs` の `Instant::now` | 当たらない。速度6のときだけ呼ばれ、橋渡しが6を断る。ファイルを開くときも5までに直される | 変更しない。速度6を入れるなら直す |
| `core/sim/src/sim/tools/rotation.rs` の `std::thread::scope` | 当たらない。都市を回すときだけ | 変更しない。**回転のボタンを作る段階で直す必要がある** |
| `core/sim/src/formats/store.rs` の `SystemTime::now` | 当たらない。ファイルに書くときだけ。`saveCity` はバイト列を作るので通らない | 変更しない |

時刻は、JavaScript から渡す値を使う方式にした(`rs_advance` の `now`)。理由: `now` は交通のニュースの間隔のために元から渡す必要があり、取り込み関数を足さずに済む。1回の呼び出しの間は時刻が変わらず、wasm の中の処理時間の測定は常に0になるが、その値は使っていない。

## 測った数字

`generated-128.SC2`(人口約18.8万)。ミリ秒。範囲は大の絵。

### 時間を進める計算

| | wasm | ネイティブ |
| --- | --- | --- |
| 1日(速度2) | 0.43 | 0.27 |
| 1日(速度3) | 0.41 | 0.26 |
| 1日(速度4) | 0.38 | 0.26 |
| 1日(速度5) | 0.38 | 0.28 |
| 1か月(25日。速度4の平均) | 9.6(最大31) | 約6.5(計算) |
| 1年(300日。速度4の平均) | 115 | 約78(計算) |
| 1回の呼び出しの最大(速度4) | 5.2 | 1.0 |

- 1日に含まれるのは、日の計算と、その間の乗り物の移動。遅い速度ほど1日あたりの移動の回数が多い(速度2は4回、4は1回)。それでも差は小さい。
- 火災を含む1,500日では、1回の呼び出しの最大は9.6ms。

### 描画

| | wasm | ネイティブ |
| --- | --- | --- |
| 256×256を1つ、全体の平均(何も無い端を含む) | 5.9 | 6.1 |
| 256×256を1つ、最大 | 25〜28 | 27〜28 |
| 512×512を1つ、全体の平均 | 22 | 23 |
| 512×512を1つ、最大 | 87〜97 | 97〜100 |
| 描き直しになった256×256を1つ、平均 | 約20 | 約20 |
| `openView`(大) | 24〜26 | 約10 |
| `syncView`(1か月ごと) | 約2.5 | 約1.6 |

### 描き直しの量

都市全体の大の絵(256の範囲が204個、512の範囲が54個)に対する数。

| 取り込む間隔(速度4) | 描き直す256の範囲 | 描き直す512の範囲 |
| --- | --- | --- |
| 1か月に1回 | 1か月あたり33個 | 1か月あたり12個 |
| 1日に1回 | 1か月あたり約280個(速度2では約415個、速度3では約337個。200msごとの数) | 測っていない |

1日に1回取り込み、返った範囲をその大きさのまま描き直す時間(ネイティブ、300日の平均。都市全体):

| 辺 | 1日あたりの数 | 1日あたりの時間 | 乗り物を隠した場合の時間 |
| --- | --- | --- | --- |
| 64 | 30個 | **45ms** | 37ms |
| 128 | 19個 | 107ms | 90ms |
| 256 | 12個 | 247ms | 210ms |

速度4は毎秒5日なので、256で都市全体を毎日描き直すと1秒分を超える。次の作業役への提案:

- 保持する canvas は256か512のままにし、`syncView` の辺を64にして、返った64×64だけを `paint` して保持した canvas に貼る。
- 見えている範囲だけを描き、残りは印だけ付ける。1フレームに描く量に上限を付ける。
- 描き直しの多くは乗り物ではなく、都市の変化による。乗り物を別に重ねても、減るのは2割弱。

### 大きさとメモリ

- `sc2k_web.wasm`: 1,340,277バイト(gzip -9 で485,117)。段階1は493,677だった。時間の計算が入ったため。
- wasm のメモリ: 都市を開いた時点で25.3MiB、大を1つ開いて全体を描くと41.6MiB。3,000日進めても増えない。保持する canvas のメモリは別(4160×2944を全部保持すると約47MiB)。

## 追加と変更をしたファイル

| ファイル | 役割 |
| --- | --- |
| `native/web/src/screen.rs` | 画面用の描画と、変わった範囲 |
| `native/web/src/game.rs` | `Session` を包む。時間、問いへの答え、状態の数値、保存 |
| `native/web/src/files.rs` | ネイティブの道具と試験が、素材をフォルダーから読む |
| `native/web/src/painter.rs` | 描画の設定を、画像の出力と画面用で共有するように分けた |
| `native/web/src/exports.rs`、`web/src/engine.ts` | 橋渡しの両側 |
| `native/web/src/bin/simulate_city.rs` | ネイティブの比較と測定 |
| `native/web/tests/screen.rs` | 単体テスト |
| `web/src/main.ts`、`web/src/index.html` | 試験用の最小のページ(中の大きさ。速度のボタンと状態の1行)。**次の作業役が置き換えてよい** |
| `web/src/check/export.*` | 段階1の比較用のページ(`check-export.html`)。**残す** |
| `docs/web-port/stage2/` | `check_web.cjs`、`run_checks.sh` |

`check_web.cjs` の `page` の試験は、今の `index.html` のボタンの文言と `#status` に依存する。ページを置き換えたら直す。`simulate` の試験は `engine.ts` だけに依存する。

## 当たった問題

- 変更前から残っていたビルドの出力と、変更前のソースを今の構成でビルドし直した出力が、最初から違っていた。原因は調べていない。このため、比較の相手は、今の構成で変更前の `budget.rs` をビルドし直したものにした(2回ビルドして同じになることを確かめた)。
- 橋渡しの部品の `sc2k_game` は、`Cargo.lock` に1行足さないと `--locked` で通らなかった。

## 未解決の点

- iPhone の Safari での速さとメモリ。描き直しの量が画面の滑らかさに最も影響すると見込む。
- 範囲を描く時間の短縮。今は等倍でも画素ごとに補間の計算をしている(`core/render/src/raster.rs` の `sample_artwork`)。等倍専用の合成を `native/web` に書けば速くなる見込みだが、試していない。足りなければ WebGL を検討する。
- 水などの動く絵(8こま)は、まだ動かない。こまの素材も読んでいない。
- 都市の回転。`rotation.rs` のスレッドを直し、`openView` をやり直す必要がある。
- 時間の計算を確かめたのは、この都市と、それに火災を足したものだけ。ほかの災害、軍事基地の提案、シナリオ、大きい都市は、wasm で確かめていない。
