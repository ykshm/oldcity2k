# 段階1の補足: standalone の素材で描くために Rust に足りない処理

調査日: 2026-12-30(UTC)。読むだけの調査で、ビルドと実行はしていない。コードの変更は無い。
パスはリポジトリ直下から。`<ファイル>:<行>` の形で根拠を示す。

## 結論

- **都市の絵を描く本体は Rust にある。** GDScript にだけあって段階1に必須なのは、standalone の素材の読み込みと、中・小の番号画像の生成。ほかに、`Regions::new_hd` の設定の差(建物の下の地面)を埋める必要がある。
- 読み込みのうち RGBA の PNG の展開と、フルカラーの合成は Rust にある。段階1で新しく書くのは数百行の見立て。**既存の部品を変えずに**新しい部品だけで書ける見込み(未実行)。
- 段階2以降に要るのは、絵の動きの再生(118個、各8こま)と、標識の文字の描画。どちらも描画の大きな作り直しではない。
- 夜の光、天候、雲、水面の反射、歩行者などは GDScript とシェーダー側の量が多いが、原作に無い表示の追加で、持ち主の要件では不要。
- 道具、問い合わせ、予算、新しい都市、保存は、処理の本体が Rust にある。画面と対話の流れだけが GDScript にある。

## 1. Godot 版が描く経路(確かめた事実)

| 順 | 場所 | 役割 |
| --- | --- | --- |
| 1 | `game/src/assets/game_asset_source.gd:34` → `graphics_pack.gd:30` `load_root` | 素材を読む |
| 2 | `graphics_pack.gd:201-212` → `master_sprite_source.gd:20` `load_records` | 番号の画像(3つの大きさ)とRGBAの画像を作る |
| 3 | `game/src/view/city_gpu_region_batch.gd:110` → `city_gpu_region_renderer.gd:7` → `city_gpu_build_context.gd:45` `render` | 256画素などの範囲ごとに要求する |
| 4 | 橋渡し `native/rendering/src/bridge/region_builder.rs:412` `configure`、`:586` `build` | Godot の値を Rust の型に変える |
| 5 | `native/core/render/src/lib.rs:377` `Builder::new`、`region.rs:417` `Builder::region`、`painter.rs` | **絵の選択、位置、重なり、頂点と絵の一覧(atlas)を作る** |
| 6 | `game/src/view/map/palette_cycle_body.gdshaderinc`(606行)などのシェーダー | 画面に出す。絵のこまの選択と色の追加効果 |

CPU で描く経路もある。`game/src/view/city_region_renderer.gd:13` と、都市全体の画像の出力 `game/src/view/isometric/image_render.gd:26`・`:247` が、橋渡しの `raster_artwork`(`region_builder.rs:728`)を通り、`native/core/render/src/raster.rs:337` `Builder::raster_artwork` を呼ぶ。画素の合成まで Rust で終わる(`raster.rs:117` `composite_artwork`)。

- 描画の本体は Rust。GDScript は設定を渡し、結果を表示する。
- Godot 版は `Regions::new_hd` を**使わない**。`sc2k_view`(`native/core/view`)は Godot なしのネイティブ版(`native/app`)専用(`docs/native-workspace.md` の表)。`new_hd` も中では同じ `Builder::raster_artwork` を呼ぶ(`core/view/src/regions.rs:87`、`:310` 付近)。
- `native/app`(約1,600行)は、core だけで動く小さなゲーム本体である。`city_view.rs` が Web 版の表示の手本になる。`native/app/src/city_view.rs:173-177` は、HD の絵があれば `new_hd` を使う。

## 2. GDScript 側だけにある処理

### 素材の読み込み

| 処理 | 場所と行数 | Rust の同等 |
| --- | --- | --- |
| standalone の `pack.json` の解釈 | `graphics_pack.gd`(451行) | **無い**。`core/assets/src/packs/graphics.rs`(234行)は索引色だけ |
| 番号の画像とRGBAの対応付け | `true_color_pack_image.gd`(24行) | **無い** |
| 中・小の番号画像の生成 | `master_sprite_source.gd`(338行)の `:150-182`、`_sample_indices` `:283`、`_covered_index` `:311`(この3か所で約90行) | **無い**。RGBA の絵は縮小版を作らず、1枚を3つの大きさで共有する。縮小は描画時に Rust がする(`raster.rs:241`) |
| 動く絵のこまを縦に連結 | `master_frame_animation.gd`(118行) | 連結は**無い**。連結済みの絵を受け取る型はある(`core/render/src/sprites.rs:36` `Artwork`、`core/assets/src/packs/hd.rs:26` `HdSprite`) |
| 連番ファイルの検出 | `numbered_frame_sequence.gd`(50行) | 無いが、この素材では不要(こまは `pack.json` に全部書かれている) |

この素材が使う機能は形式の一部だけである(`pack.json` を集計)。

- 項目は `id`、`png`、`logical_size`、`lightmap`(499個すべて)と `animation`(118個)だけ。`master_scale` は1、`master_canvas` は `legacy`。
- `traffic_mask`、`visual_registration`、`parcel`、`artwork_rgba` は0個。動く絵はすべて8こま、毎秒8こまで、`durations_ms` と `playback` は無い。
- 番号の画像(`semantic_images`)は554個で、499個の絵すべてに対応がある。1001〜1499がそろい、欠番は1000だけ。
- 大きさ(展開後): 静止画 約4.4MB、動く絵 約8.1MB。

### 表示

| 処理 | GDScript 側 | Rust の同等 |
| --- | --- | --- |
| パレットの色の循環 | `sc2_palette.gd`、`palette_animation_clock.gd`(86行) | ある(`core/assets/src/palette.rs`、`core/view/src/present.rs` `cycled_colors`)。ただし standalone では**循環を止める**(`graphics_pack.gd:192`)。水などの動きは8こまの絵で表す |
| 動く絵の再生(水、滝、建物、火など) | シェーダー `palette_cycle_body.gdshaderinc:524`(秒×毎秒こま数でこまを選ぶ) | 部分的。`raster_artwork` は `frame` を受け取るが、`Regions` は常に0(`core/view/src/regions.rs` の `region`)。頂点の色には、こま数などが入る(`region.rs:330-365` 付近) |
| 建物の下の地面 | `master_sprite_source.gd:24-25` が `draw_building_ground = true` にする | 描く処理はある(`painter.rs:334`)。しかし `Regions::new_hd` は `building_ground: false` に固定で、外から変えられない。Godot版とは描き方が違う |
| 車、船、飛行機、列車、災害の印 | `view/isometric/dynamic_commands.gd`(330行)、`moving_visuals.gd`(418行)、`application/moving_sprites.gd`(809行) | ある(`core/view/src/moving.rs:545` `moving_draws`、`:494`、`:528`) |
| 撤去のほこり、煙、地震の揺れ | `city_effect_timing.gd`(195行)、`effects_audio.gd`(504行) | ある(`core/view/src/effects.rs`、440行) |
| 地下の表示 | `city_underground_view.gd`(161行) | 描画はある(`Options.underground`)。GDScript だけなのは、枠線の絵の1〜2画素の汚れ取り(`:15` `clean_wireframe`)。水道管の水の流れは、CPU の経路には無く、頂点とシェーダーの経路だけ(`region.rs:381-414`) |
| 地下の暗い配色 | `sc2_palette.gd:147` | ある(`present.rs` `dark_underground`)が、フルカラーの経路では効かない(`draw_map_hd` は配色を受け取らない) |
| データの地図、小さい地図 | `city_data_view.gd`、`city_minimap.gd` | ある(`core/view/src/data_view.rs`、`core/render/src/minimap.rs`) |
| 標識と文字 | `view/map/signs.gd`(279行)、`sign_atlas.gd`(108行)、`city_sign_callout.gd`(84行) | **描画は無い**(`core/view`、`core/render`、`native/app` を `sign` で検索して該当なし)。標識の内容を扱う処理はある(`core/sim/src/sim/tools/query/mod.rs:256` `label`、`commands/sign.rs:104` `set_sign`) |
| 夜の光 | `view/environment/city_night_*.gd`、`building_light_*.gd`、シェーダー | 部分的。光の絵の合成はある(`core/render/src/visual_auxiliary.rs`)。明るさ、にじみ、時刻は GDScript とシェーダー |
| 時刻、季節、天候、雲、水の反射、歩行者、鳥 | `view/environment/`、`clouds/`、`city_life/`、`water/` | 一部の画素計算だけ(`water_reflections.rs` など)。残りは GDScript とシェーダー |

最後の2行は、設定の初期値では多くが有効である(`view/environment/visual_enhancement_options.gd` の `FIELDS`)。同じファイルの `PRESET_NAMES` の先頭に、これらを切る「Vanilla SimCity 2000」がある。**Web版の見た目は、この「Vanilla」相当になる。** Godot版の初期状態と同じ見た目にはならない。

## 3. Rust の PNG の展開(確かめた事実)

- ある。`native/core/formats/src/png.rs:534` `decode_rgba(&[u8])`。ファイルではなくバイト列を受け取る。
- 対応: グレー、RGB、パレット、グレー+透明度、RGBA。1、2、4、8、16ビット。インターレースあり。`tRNS` に対応。1辺16384画素まで。出力は8ビットのRGBA。
- 素材のPNG(3,606個)は、8ビットのRGBAが3,558個、8ビットのパレットが48個で、インターレースは無い。形式の上ではすべて対応範囲に入る。`palette.png` はパレット形式で16×16、256色。
- `decode_indexed`(`:476`)は索引色だけ。`encode_rgba`(`:295`)もある。
- JSON の読み取りも Rust にある(`sc2k_formats::json`)。

## 4. 新しく書く処理

### 使える部品(確かめた事実)

`GraphicsPack`、`SpriteImage`、`HdPack`、`HdSprite`、`Image`、`CityArt` は、フィールドがすべて公開で、ファイルを通さずに組み立てられる。`CityArt::new(&GraphicsPack)` は番号の画像を、`art.hd` はRGBAの絵を受け取る(`core/view/src/art.rs`)。
したがって、standalone の素材を「番号の画像の `GraphicsPack`」と「RGBAの `HdPack`」の2つに組み立てれば、`Regions::new_hd` にそのまま渡せる型になる。
`Builder`、`Config`、`raster_artwork` も公開なので、`new_hd` の設定が合わない点は、新しい部品から `Builder` を直接使えば避けられる。

`new_hd` は道路の交通の表示で「色が 0xa1 番と同じ画素」を道路とみなす(`sprites.rs:190`)。standalone のパレットでは0xa1番の色(143,143,143)を持つ番号は1つだけなので、この点は問題にならない。

### 一覧(規模は見立て)

| 処理 | 段階 | 規模の見立て | 備考 |
| --- | --- | --- | --- |
| `pack.json` を読み、番号とRGBAの画像を作る | 1 | 100〜200行 | この素材が使う項目だけに絞る |
| 中・小の番号画像の生成 | 1 | 50〜100行 | GDScript の約90行の移植 |
| 動く絵の連結 | 1か2 | 数十行 | 段階1の静止画には不要 |
| `Builder` の設定と、範囲ごとの描画・保持 | 1 | 100〜300行 | `building_ground: true` にする。`regions.rs`(444行)を手本にする |
| 都市全体のフルカラー画像の出力 | 1 | 50行前後 | `whole_city` は番号の画像だけに対応 |
| 動く絵の再生 | 2 | CPUなら100〜300行。WebGLなら、加えてシェーダー数十〜200行 | 下の選択肢 |
| 標識の表示 | 2〜3 | 100〜300行(TypeScript) | canvas の文字描画でよい |
| 地下の枠線の汚れ取り | 4 | 数十行 | 必要かは見てから決める |

段階1の合計は、試験を除いて300〜650行の見立て。GDScript の検査(エラー処理)まで全部移すと増える。

動く絵の再生の選択肢(段階2で測って決める)。

- CPU: 表示中の範囲を最大8こま分描いて切り替える。書く量は少ないが、描画時間かメモリが増える。
- WebGL: `Builder::region` が頂点と絵の一覧を Rust で作る。シェーダーでこまを選ぶだけなので、水が動いても描き直しは要らない。Godot 版と同じ方式である。

### 画像の正しさの確認(見立て)

Godot版の `image_render.gd:26` `create_image` に `artwork_factor` を渡すと、同じ `Builder::raster_artwork` で都市全体を描く。この出力と比べれば、読み込み処理の正しさも画素単位で確かめられる見込みがある。`stage1.md` に書いた「比べる相手の限界」への答えになる。
設定(`hd_effects` は7、背景は `18242c`、動く物の有無)をそろえる必要がある。Godot のヘッドレスで動くか、`game/assets/expanded` の絵を削除した今のツリーで動くかは未確認。

## 5. 操作の処理の本体

パスは `native/core/` から。いずれも**処理の本体は Rust**。

| 項目 | Rust の入口 | GDScript に残るもの |
| --- | --- | --- |
| 道具の適用 | `game/src/edits/mod.rs:196` `apply`。費用、失敗の理由、音、効果を返す | 画面と、橋や接続の選択を聞く流れ(`game/src/application/city_edits.gd:32`、`route_edits.gd`、`network_edits.gd`) |
| 設置前の可否 | `sim/src/sim/tools/commands/building/mod.rs:145`、`highway/segment.rs:402` の `preview_error` | 予告の絵と費用の表示、建設の助言(`view/network_placement_preview.gd`、`view/map/planning_hints.gd`)。道路などの費用の予告が Rust だけで取れるかは未確認 |
| 問い合わせ | `sim/src/sim/tools/query/mod.rs:528` `inspect`、文章は `text.rs:111` `format_text` | 画面(`application/query_choices.gd:202`)。Rust の文章は英語なので、日本語は `QueryInfo` の値から新しく作る |
| 予算 | `sim/src/sim/economy/budget.rs:317` `set_funding`、`game/src/speed.rs:226` `resolve_annual_budget`、`bonds.rs:150`・`:232`、`ordinances.rs:189` | 画面(`application/budget.gd:262`) |
| 新しい都市 | `sim/src/sim/new_city/setup.rs:59` `create`、`template.rs:95` `empty_city`、`mod.rs:272` `preview` | 画面(`application/new_city.gd:193`) |
| 読み込み | `sim/src/formats/document.rs:150` `Document::parse`、`game/src/session.rs:48` `Session::from_document` | ファイルの選択(`application/city_files.gd:375`) |
| 保存 | `session.rs:117` `sync_document` と `document.rs:200` `serialize`。バイト列で取れる。`Session::save`(`:130`)はファイルに書くので使わない | 保存先、控え、予告画像(`formats/city_file_store.gd`) |
| 画面の位置から土地を求める | `view/src/picking.rs:84` `tile_at`、表示位置と拡大は `view/src/camera.rs` | 指の操作の受け取りは新しく書く |

## 未確認

- 建物の下の地面(`building_ground`)の有無で、この素材の見た目がどれだけ変わるか。
- 上の「使える部品」で実際に描けるか。型と公開範囲を読んだだけで、ビルドしていない。
- wasm での描画時間とメモリ。
- 道路などの費用の予告、`Session` を1本のスレッドで進めたときの動作。
- `game/assets/expanded` の絵を、Rust の描画が必要とするか。`Regions` の経路が渡す絵は番号1499までで、その範囲は素材にそろっている。特別な都市(拡張ルールの建物を含むもの)は確かめていない。
