# 段階7: 条例の説明

実施日: 2026-12-31(UTC)。クラウドのVM、ヘッドレスの Chrome。iPhone と Safari では動かしていない。

「条例」の画面の20行に、道具のカードと同じ小さい「i」の印を付けた。押すと、道具の説明と同じ板が画面の下から出る。

## 作ったもの

- 印は、行のスイッチの左。見た目18px、押せる範囲32×32px(道具のカードと同じ値を使う)。スイッチとの間は22pxで、指の幅44pxの半分。行の高さとスイッチの位置は変えていない。
- 行の右上の角には置かなかった。スイッチがそこまであり、押せる範囲が重なるため。
- 印は、行のボタンの中ではなく兄弟の要素。印を押しても条例は変わらない。行のほかの所を押すと、今までどおり入と切が変わる。
- 板の中身は、条例の名前と「×」、値(「年間の収入」か「年間の費用」、「今」の「入」か「切」)、説明の行。スイッチは行にあるので、板にはボタンを付けない。
- 金額は `Engine.ordinances()` の値で、切のときは、入れた場合の額。月が進んで値が変わると、開いている板の値も変わる(時間は止まらない)。
- 板の外の暗い所か「×」で板だけが閉じ、条例のページは残る。年の予算の質問から開いた条例のページでも同じ。
- `guard.ts` は変えていない。印を続けて2回押しても、板は開いたままで、条例は変わらない。「×」は画面の右端、印はその左なので、印の下に「×」が出ることは無い。板の外の暗い所を続けて2回押しても、下のスイッチは動かない。

| ファイル | 内容 |
| --- | --- |
| `web/src/ordinance-texts.ts` | 説明の文の全部。直すときはここと、下の表の両方を直す |
| `web/src/help.ts` の `ordinanceHelp`、`helpSign` | 板の中身と、印(道具のカードと共通) |
| `web/src/finance.ts`、`info.ts` | 行の印と、板を開く `InfoPlace.explain` |
| `web/src/style.css` の `.sign-row` | 印の位置 |

`native/`、`game/` は変えていない。

## 調べたこと

条例のビット(`MISC` の 0x0fa0)を読む所を、`native/core` と `native/web` の全部から探した。効果の計算に使うのは次の所だけ。

| 所 | 使う条例 |
| --- | --- |
| `growth/demand.rs` の `ordinance_adjusted_tax_rate` | 売上への税、所得への税、観光の宣伝、企業の誘致、街の美化、年1回の祭り、家の無い人の宿泊所、公害の規制 |
| `growth/demand.rs` の `industry` | 公害の規制 |
| `civic/education.rs` | 公共の場所の禁煙、無料の診療所、読書の推進、薬物の防止、心肺蘇生の講習 |
| `data_maps/coarse.rs` | 賭博の許可、住民の消防団、近所の見回り |
| `data_maps/mod.rs` の `pollution_divisor` | 公害の規制 |
| `infrastructure/power.rs` | 省エネの推進 |
| `tools/availability.rs` | 核施設の禁止 |

`economy/ordinances.rs` は金額の計算と入り切り、`economy/budget.rs` は月の金額と、市議会が条例を始める処理(「自然に起きる災害」が入で、資金が$50,000より多いとき、月に8分の1の判定から始まる。どの条例も同じなので、説明には書いていない)。

**費用か収入のほかに、計算で使っている所が見つからなかった条例は2つ: 「駐車違反の罰金」と「子どもの運動の支援」。** 画面には金額のことだけを出す。

「家の無い人の宿泊所」は、名前からは住宅に効くように見えるが、コードでは商業の需要を上げる。画面にはコードのとおりに書いた。

## 文に書いた数の計算

- **金額**: 予算の記録にある人口(住宅、商業、工業)を、条例ごとの割合で掛けるか割り、75で割ると1年の額になる(`DISPLAY_CURRENT_DIVISOR`)。例えば「住民の消防団」は住宅の人口÷3÷75なので、225人につき$1。端数は切り捨て。人口は、区画の人口に、居住塔の人口の一部(住宅は6分の1、商業と工業は12分の1)を足したもの。「省エネの推進」だけは総人口(居住塔は全員)。
- **需要**: 税率が1%違うと、需要の値(-2000〜2000)に毎月足す数が変わる。税率7%で0、6%で25、8%で-25(`TAX_EFFECT`)。税率22%では、1%高くしても変わらない。需要の値が上限か下限にあるときも変わらない。税の収入の計算は、元の税率のまま。
- **賭博の許可と犯罪**: 区画、道路、建物のある2×2マスごとに16を足し、隣の4つと平均して、0〜255に収める。だから増えるのは最大16。
- **近所の見回りと犯罪**: 警察の強さの半分を犯罪から引く。建物が4×4マスに16マスあると強さは32なので、減るのは最大16。地図の外周のマスは数えない。
- **住民の消防団と火災**: 火のマスを調べる1回の判定で、消える確率が(強さ+8)÷256。強さが32上がると、12.5ポイント上がる。
- **寿命**: 生まれた人の寿命は35年で、病院などが受け持つ人は85年。禁煙、薬物、心肺蘇生の3つは、受け持つ人の85年にそれぞれ5年を足す。
- **省エネの推進**: 発電所からつながった範囲ごとに、送れるマスの数に、その12分の1(端数は切り捨て)を足す。
- **公害の規制**: 値は(自分×2+隣の4つの合計)÷割る数。割る数は、下水処理場と工業の割合によって6〜10で、条例で1増える。だから7分の1(6→7)から11分の1(10→11)小さくなる。地図の端は隣が少ないので、もう少し大きく減る。前の月の公害も計算に入るので、続けると減り方は積み重なる。
- **公害の規制と産業**: 4つの産業(番号0、1、2、5)の需要に0.9を掛ける。工業の人口が増えるとき、増えた分は需要の割合で産業に分かれる。

## 確認

`stage7/check_ordinances.cjs`(`run_checks_c.sh`。393×852 と 375×667、それぞれなめらかな字体とドットの字体)。

- 20行の全部に印があり、読み上げの名前が「(条例の名前)の説明」。押せる範囲が32×32px、見た目が18pxで、その外の行はスイッチに届く。
- 行の高さが、印の無い同じ行と等しい。印を付ける前のページとも、行とスイッチの位置を比べて同じだった(この比較は1回だけ行い、スクリプトには入れていない)。
- 20枚の板の名前と文が、下の表と1文字ずつ一致する。金額と入り切りが Engine の値と一致する。1行目の「◯人につき$◯」から計算した額も、Engine の値と$1以内で一致する。
- 板の高さが画面の45%以内で、文を最後まで送れる。欠け、重なり、はみ出しが無い。
- 板を閉じても条例のページが残り、スクロールの位置が変わらない。印を押しても条例は変わらない。20個のスイッチは、どれも入と切ができる。
- 月が進むと、開いている板の値が変わる。2回押しで別のボタンが働かない。年の予算の質問からも同じに使える。コンソールは空。

文の効果の部分は、コードを読んで確かめた。条例を入れた都市と入れない都市を動かして比べることはしていない。

`stage4/check_info.cjs` の「44px未満のボタンが無い」の確認は、ほかの確認と同じように、印(`button.corner`)だけを除くように直した。

ほかの確認も1本ずつ動かし、全部 exit 0 だった: stage7 の `run_checks.sh`、`run_checks_b.sh`、stage4 の `run_checks.sh`、`run_checks_b.sh`、`run_checks_c.sh`、`run_checks_d.sh`、stage6 の `run_checks_d.sh`。

画面の写しは `stage7/ord-*.png`(9枚)。

## 説明の全文と出どころ

出どころのパスは、`native/` で始まるもの以外は `native/core/sim/src/sim/` からのパス。対象は、Web版が作る 128×128 マスの都市の計算(`data_maps/coarse.rs`)。

### 売上への税(0)

| 文 | 出どころ |
|---|---|
| 入れている間、商業の人口(居住塔の人口の12分の1を含む)75人につき、年に$1の収入です | economy/ordinances.rs:28、economy/ordinances.rs:23、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 商業の需要が下がります。需要の計算で、商業の税率を1%高いものとして扱います | growth/demand.rs:112-114、growth/demand.rs:204-215、growth/demand.rs:23-25 |

### 所得への税(1)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)75人につき、年に$1の収入です | economy/ordinances.rs:29、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 住宅の需要が下がります。需要の計算で、住宅の税率を1%高いものとして扱います | growth/demand.rs:103-105、growth/demand.rs:204-215、growth/demand.rs:23-25 |

### 賭博の許可(2)

| 文 | 出どころ |
|---|---|
| 入れている間、商業の人口(居住塔の人口の12分の1を含む)75人につき、年に$2の収入です | economy/ordinances.rs:30、economy/ordinances.rs:23、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 犯罪が増えます。犯罪の値は場所ごとに0〜255で、1回の計算で足す量は最大16です | data_maps/mod.rs:20、data_maps/coarse.rs:465-467、data_maps/coarse.rs:480-506 |

### 駐車違反の罰金(3)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)150人につき、年に$1の収入です | economy/ordinances.rs:31、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |

費用(または収入)のほかに、計算で使っている所は見つからなかった。

### 住民の消防団(4)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)225人につき、年に$1の費用です | economy/ordinances.rs:32、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 火災の火が、消えやすくなります | disasters/map.rs:584-590 |
| 区画に建った建物の1マスにつき、そこを含む4×4マスの区切りの消防の強さが2上がります。上がるのは最大32です | data_maps/coarse.rs:392-407、data_maps/coarse.rs:404-406 |
| 消防署が無くても効きます。消防署は、電気が届いていて、予算の割合が100%のとき、置いた所の強さが250です | data_maps/coarse.rs:392-407、data_maps/mod.rs:163 |

### 公共の場所の禁煙(5)

| 文 | 出どころ |
|---|---|
| 入れている間、商業の人口(居住塔の人口の12分の1を含む)450人につき、年に$1の費用です | economy/ordinances.rs:33、economy/ordinances.rs:23、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 病院か「無料の診療所」が受け持つ、毎月生まれる人の寿命が5年延びます。元は85年です | civic/education.rs:133-143、civic/education.rs:171-173 |
| 病院が無く、「無料の診療所」も切のときは、寿命は変わりません | civic/education.rs:172-173、civic/education.rs:145-147 |

### 無料の診療所(6)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)150人につき、年に$1の費用です | economy/ordinances.rs:34、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 毎月生まれる人のうち、住宅の人口400人につき1人までの寿命を、35年から85年に延ばします | civic/education.rs:145-147、civic/education.rs:171-173 |
| 病院が受け持つ人数に足します。病院が無くても効きます | civic/education.rs:104、civic/education.rs:145-147 |

### 子どもの運動の支援(7)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)300人につき、年に$1の費用です | economy/ordinances.rs:35、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |

費用(または収入)のほかに、計算で使っている所は見つからなかった。

### 読書の推進(8)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)450人につき、年に$1の費用です | economy/ordinances.rs:36、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 年をとっても、教育の値が下がらなくなります | civic/education.rs:314-317 |
| 切のときは、年齢の5歳ごとの段階を1つ上がるたびに、1人の教育の値が1下がります | civic/education.rs:284-292、civic/education.rs:314-317 |

### 薬物の防止(9)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)375人につき、年に$1の費用です | economy/ordinances.rs:37、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 病院か「無料の診療所」が受け持つ、毎月生まれる人の寿命が5年延びます。元は85年です | civic/education.rs:133-143、civic/education.rs:171-173 |
| 病院が無く、「無料の診療所」も切のときは、寿命は変わりません | civic/education.rs:172-173、civic/education.rs:145-147 |

### 心肺蘇生の講習(10)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)450人につき、年に$1の費用です | economy/ordinances.rs:38、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 病院か「無料の診療所」が受け持つ、毎月生まれる人の寿命が5年延びます。元は85年です | civic/education.rs:133-143、civic/education.rs:171-173 |
| 病院が無く、「無料の診療所」も切のときは、寿命は変わりません | civic/education.rs:172-173、civic/education.rs:145-147 |

### 近所の見回り(11)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)225人につき、年に$1の費用です | economy/ordinances.rs:39、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 犯罪が減ります。犯罪の値は場所ごとに0〜255で、1回の計算で引く量は最大16です | data_maps/coarse.rs:400-402、data_maps/coarse.rs:461-463、data_maps/coarse.rs:480-506 |
| 区画に建った建物の1マスにつき、そこを含む4×4マスの区切りの警察の強さが2上がります。上がるのは最大32です | data_maps/coarse.rs:392-407、data_maps/coarse.rs:400-402 |
| 警察署が無くても効きます。警察署は、電気が届いていて、予算の割合が100%のとき、置いた所の強さが250です(刑務所の効果があると255) | data_maps/coarse.rs:392-407、data_maps/mod.rs:162 |

### 観光の宣伝(12)

| 文 | 出どころ |
|---|---|
| 入れている間、商業の人口(居住塔の人口の12分の1を含む)75人につき、年に$1の費用です | economy/ordinances.rs:40、economy/ordinances.rs:23、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 商業の需要が上がります。需要の計算で、商業の税率を1%低いものとして扱います | growth/demand.rs:116-124、growth/demand.rs:204-215、growth/demand.rs:23-25 |
| 計算の中の税率は、0%より低くなりません | growth/demand.rs:137 |

### 企業の誘致(13)

| 文 | 出どころ |
|---|---|
| 入れている間、工業の人口(居住塔の人口の12分の1を含む)75人につき、年に$1の費用です | economy/ordinances.rs:41、economy/ordinances.rs:24、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 工業の需要が上がります。需要の計算で、工業の税率を1%低いものとして扱います | growth/demand.rs:127-129、growth/demand.rs:204-215、growth/demand.rs:23-25 |
| 計算の中の税率は、0%より低くなりません | growth/demand.rs:137 |

### 街の美化(14)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)300人につき、年に$1の費用です | economy/ordinances.rs:42、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 住宅の需要が上がります。需要の計算で、住宅の税率を1%低いものとして扱います | growth/demand.rs:107-109、growth/demand.rs:204-215、growth/demand.rs:23-25 |
| 計算の中の税率は、0%より低くなりません | growth/demand.rs:137 |

### 年1回の祭り(15)

| 文 | 出どころ |
|---|---|
| 入れている間、商業の人口(居住塔の人口の12分の1を含む)225人につき、年に$1の費用です | economy/ordinances.rs:43、economy/ordinances.rs:23、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 商業の需要が上がります。需要の計算で、商業の税率を1%低いものとして扱います | growth/demand.rs:116-124、growth/demand.rs:204-215、growth/demand.rs:23-25 |
| 計算の中の税率は、0%より低くなりません | growth/demand.rs:137 |

### 省エネの推進(16)

| 文 | 出どころ |
|---|---|
| 入れている間、総人口75人につき、年に$1の費用です | economy/ordinances.rs:44、economy/ordinances.rs:25、economy/ordinances.rs:69-71 |
| 発電所が電気を送れる建物のマスの数が、12分の1(約8%)増えます | infrastructure/power.rs:95-97、infrastructure/power.rs:257-267 |
| 発電所の最大出力の数字は変わりません | infrastructure/power.rs:95-97、infrastructure/power.rs:92、native/web/src/tools.rs:318-327 |

### 核施設の禁止(17)

| 文 | 出どころ |
|---|---|
| 費用も収入もありません | economy/ordinances.rs:45 |
| 原子力発電所を建てられなくなります | tools/availability.rs:87-89 |
| もう建っている原子力発電所は、そのまま動きます | infrastructure/power.rs:47(発電の計算は条例を見ない)、tools/availability.rs:87-89(条例を見るのはここだけ) |

### 家の無い人の宿泊所(18)

| 文 | 出どころ |
|---|---|
| 入れている間、住宅の人口(居住塔の人口の6分の1を含む)150人につき、年に$1の費用です | economy/ordinances.rs:46、economy/ordinances.rs:22、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 商業の需要が上がります。需要の計算で、商業の税率を1%低いものとして扱います | growth/demand.rs:116-124、growth/demand.rs:204-215、growth/demand.rs:23-25 |
| 計算の中の税率は、0%より低くなりません | growth/demand.rs:137 |

### 公害の規制(19)

| 文 | 出どころ |
|---|---|
| 入れている間、工業の人口(居住塔の人口の12分の1を含む)75人につき、年に$1の費用です | economy/ordinances.rs:47、economy/ordinances.rs:24、economy/ordinances.rs:69-71、growth/demand.rs:225-233 |
| 公害が減ります。1回の計算で、場所ごとの値がおよそ7分の1から11分の1小さくなります | data_maps/mod.rs:139-153、data_maps/coarse.rs:169-203 |
| 工業の需要が下がります。需要の計算で、工業の税率を1%高いものとして扱います | growth/demand.rs:131-133、growth/demand.rs:204-215、growth/demand.rs:23-25 |
| 「鉄鋼・鉱業」「繊維」「石油・化学」「自動車」の需要を、計算の中で10%低くします。この4つの産業は増えにくくなります | growth/demand.rs:363-365、growth/demand.rs:260、growth/demand.rs:409-420 |

## 照合の後に直した行(2027-01-01)

別の作業役の照合(`stage7-ordinances-verify.md`)で合っていないとされた4行を、その案のとおりに直した(主の会話)。「合っているが、抜けている条件」の5つは足していない(持ち主は説明を短くしたい)。
