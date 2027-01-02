//! The RGBA graphics packs of `packs/standalone-graphics`, as GraphicsPack,
//! TrueColorPackImage and MasterSpriteSource of the Godot version load them.
//!
//! Each master gives an RGBA image that every graphics size shares, and index
//! pixels that name the material of each pixel. The index pixels of the small
//! and medium sizes are samples of the master.
//!
//! Only the parts of the format that the standalone pack uses are here. A pack
//! with another part fails. Lightmaps are not read. The first frame of each
//! animation is its master image; `Animations` holds the others, which the page
//! can load later.
//!
//! One sprite gets other colors than in the pack: refer to `recolor_power_mark`.

use sc2k_assets::packs::graphics::{GraphicsPack, SpriteImage};
use sc2k_assets::packs::hd::{HdPack, HdSprite, Image};
use sc2k_formats::json::{self, Object, Value};
use sc2k_formats::png;
use sc2k_view::art::CityArt;
use std::collections::HashMap;
use std::sync::Arc;

const PALETTE_EDGE: u32 = 16;
const FIRST_MASTER: i64 = 1000;
const VIEW_SPRITES: i64 = 500;
/// The largest logical edge of a master at scale one.
const MAX_EDGE: usize = 4096;
/// The parts of a master record that change the picture and that this loader lacks.
const UNSUPPORTED_FIELDS: [&str; 4] = ["artwork_rgba", "parcel", "traffic_mask", "visual_registration"];

/// The mark of a building without electricity. Its bolt is dark brown for half a
/// second, then almost black, and the eye cannot tell them apart on a roof. Here
/// the bolt is yellow, then dark brown. Refer to `docs/web-port/nopower.md`.
pub const POWER_MARK: i64 = 1386;
/// The color in the pack, and the color on the page.
pub const POWER_MARK_COLORS: [([u8; 4], [u8; 4]); 2] = [([64, 16, 3, 255], [255, 249, 6, 255]), ([13, 3, 1, 255], [64, 16, 3, 255])];

/// The decoded master of one sprite.
pub struct Master {
    /// The ID in the large size, 1000 through 1499.
    pub id: i64,
    pub image: Arc<Image>,
    /// The palette index of the material of each pixel, or -1.
    pub indices: Vec<i32>,
}

/// The decoded files of a pack, before the small and medium sizes exist.
pub struct Masters {
    pub palette: Vec<u8>,
    pub redraw_small_highway_ground: bool,
    pub masters: Vec<Master>,
}

/// The frames of all animations show for the same time.
pub const FRAMES_PER_SECOND: i64 = 8;
const MOST_FRAMES: usize = 32;

/// The frames of an animated master.
#[derive(Clone, Debug)]
pub struct Animation {
    pub frames: Vec<Image>,
    /// The columns and rows in which the frames differ: x, y, width and height.
    pub changes: [i32; 4],
}

/// The animations by the ID of the master, 1000 through 1499.
pub type Animations = HashMap<i64, Arc<Animation>>;

fn manifest<'a>(file: &impl Fn(&str) -> Option<&'a [u8]>) -> Result<Object, String> {
    let text = file("pack.json").ok_or("Missing pack.json")?;
    let text = std::str::from_utf8(text).map_err(|_| "pack.json is not UTF-8")?;

    match json::parse(text) {
        Ok(Value::Object(manifest)) => Ok(manifest),
        _ => Err("pack.json must contain a JSON object".into()),
    }
}

fn read_image<'a>(file: &impl Fn(&str) -> Option<&'a [u8]>, path: &str) -> Result<Image, String> {
    let bytes = file(path).ok_or_else(|| format!("Missing {path}"))?;
    let decoded = png::decode_rgba(bytes).map_err(|error| format!("{path}: {error}"))?;

    Ok(Image {
        width: decoded.width,
        height: decoded.height,
        pixels: decoded.pixels,
    })
}

/// Change the bolt in the picture of sprite `id`, when it is the mark.
fn recolor_power_mark(id: i64, image: &mut Image) {
    if id != POWER_MARK {
        return;
    }

    for pixel in image.pixels.chunks_exact_mut(4) {
        if let Some((_, color)) = POWER_MARK_COLORS.iter().find(|(from, _)| pixel == from) {
            pixel.copy_from_slice(color);
        }
    }
}

fn master_id(record: &Object) -> i64 {
    record.get("id").and_then(Value::as_whole).unwrap_or(-1.0) as i64
}

/// Decode `count` animations of the pack from number `first` on, into `into`.
/// Gives how many the pack has. As MasterFrameAnimation, for the parts of the
/// format that the standalone pack uses.
pub fn decode_animations<'a>(
    file: impl Fn(&str) -> Option<&'a [u8]>,
    first: usize,
    count: usize,
    into: &mut Animations,
) -> Result<usize, String> {
    let manifest = manifest(&file)?;
    let records: Vec<(i64, &Object)> = manifest
        .get("master_sprites")
        .and_then(Value::as_array)
        .ok_or("The pack has no master sprites")?
        .iter()
        .filter_map(Value::as_object)
        .filter_map(|record| Some((master_id(record), record.get("animation")?.as_object()?)))
        .collect();

    for (id, spec) in records.iter().skip(first).take(count) {
        let fail = |text: &str| format!("Sprite {id}: {text}");

        if spec.get("fps").and_then(Value::as_whole) != Some(FRAMES_PER_SECOND as f64)
            || ["durations_ms", "playback"].iter().any(|field| spec.contains(field))
        {
            return Err(fail("the timing of the animation is not supported"));
        }

        let paths = spec.get("frames").and_then(Value::as_array).unwrap_or_default();
        let frames = paths
            .iter()
            .map(|path| {
                let mut frame = read_image(&file, path.as_str().unwrap_or_default())?;
                recolor_power_mark(*id, &mut frame);
                Ok::<_, String>(frame)
            })
            .collect::<Result<Vec<_>, _>>()?;

        if !(2..=MOST_FRAMES).contains(&frames.len())
            || frames
                .iter()
                .any(|frame| (frame.width, frame.height) != (frames[0].width, frames[0].height))
        {
            return Err(fail("the frames differ in size, or their number is wrong"));
        }

        let changes = changes(&frames);
        into.insert(*id, Arc::new(Animation { frames, changes }));
    }

    Ok(records.len())
}

/// The rectangle of the pixels that are not the same in all frames.
fn changes(frames: &[Image]) -> [i32; 4] {
    let width = frames[0].width.max(1) as usize;
    let (mut left, mut right, mut top, mut bottom) = (usize::MAX, 0, usize::MAX, 0);

    for frame in &frames[1..] {
        for (at, _) in frames[0]
            .pixels
            .chunks_exact(4)
            .zip(frame.pixels.chunks_exact(4))
            .enumerate()
            .filter(|(_, (a, b))| a != b)
        {
            let (x, y) = (at % width, at / width);
            (left, right) = (left.min(x), right.max(x + 1));
            (top, bottom) = (top.min(y), bottom.max(y + 1));
        }
    }

    if right == 0 {
        [0; 4]
    } else {
        [left, top, right - left, bottom - top].map(|side| side as i32)
    }
}

/// Decode the palette and every master. `file` gives the bytes of a pack path.
pub fn decode<'a>(file: impl Fn(&str) -> Option<&'a [u8]>) -> Result<Masters, String> {
    let manifest = manifest(&file)?;
    let word = |key: &str| manifest.get(key).and_then(Value::as_str);
    let whole = |key: &str| manifest.get(key).and_then(Value::as_whole);

    if word("format") != Some("opensc2k-graphics")
        || whole("version") != Some(1.0)
        || word("pixel_format") != Some("rgba8")
        || whole("master_scale") != Some(1.0)
        || word("master_canvas").unwrap_or("legacy") != "legacy"
    {
        return Err("Unsupported graphics pack format or version".into());
    }

    let image = |path: &str| read_image(&file, path);
    let colors = image(word("palette").ok_or("The pack has no palette")?)?;

    if (colors.width, colors.height) != (PALETTE_EDGE, PALETTE_EDGE) {
        return Err("The palette must have 16 by 16 pixels".into());
    }

    let semantics = manifest.get("semantic_images").and_then(Value::as_object);
    let records = manifest
        .get("master_sprites")
        .and_then(Value::as_array)
        .ok_or("The pack has no master sprites")?;
    let mut masters: Vec<Master> = Vec::with_capacity(records.len());

    for record in records {
        let record = record.as_object().ok_or("Sprite record must be an object")?;
        let master = decode_master(record, semantics, &image)?;

        if masters.iter().any(|other| other.id == master.id) {
            return Err(format!("Sprite {} occurs twice", master.id));
        }

        masters.push(master);
    }

    Ok(Masters {
        palette: colors.pixels.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect(),
        redraw_small_highway_ground: manifest
            .get("redraw_small_highway_ground")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        masters,
    })
}

fn decode_master(record: &Object, semantics: Option<&Object>, image: &impl Fn(&str) -> Result<Image, String>) -> Result<Master, String> {
    let id = master_id(record);

    if !(FIRST_MASTER..FIRST_MASTER + VIEW_SPRITES).contains(&id) {
        return Err("Sprite id must be 1000 through 1499".into());
    }

    if let Some(field) = UNSUPPORTED_FIELDS.iter().find(|field| record.contains(field)) {
        return Err(format!("Sprite {id}: {field} is not supported"));
    }

    let path = record
        .get("png")
        .and_then(Value::as_str)
        .ok_or_else(|| format!("Sprite {id} has no image"))?;
    let mut art = image(path)?;
    recolor_power_mark(id, &mut art);
    let (width, height) = (art.width as usize, art.height as usize);
    let logical: Vec<f64> = record
        .get("logical_size")
        .and_then(Value::as_array)
        .map(|sides| sides.iter().filter_map(Value::as_whole).collect())
        .unwrap_or_default();

    if logical != [width as f64, height as f64] || width > MAX_EDGE || height > MAX_EDGE {
        return Err(format!("Sprite {id} differs from its logical size"));
    }

    let mask = match semantics.and_then(|paths| paths.get(path)) {
        Some(value) => Some(image(value.as_str().ok_or("A semantic image path must be a string")?)?),
        None => None,
    };

    if mask
        .as_ref()
        .is_some_and(|mask| (mask.width, mask.height) != (art.width, art.height))
    {
        return Err(format!("Sprite {id} differs in size from its semantic image"));
    }

    Ok(Master {
        id,
        indices: material_indices(&art.pixels, mask.as_ref().map(|mask| &mask.pixels[..])),
        image: Arc::new(art),
    })
}

/// As TrueColorPackImage.decode: the red value of the mask where the mask has
/// alpha, else 0, and -1 where the art is transparent.
fn material_indices(art: &[u8], mask: Option<&[u8]>) -> Vec<i32> {
    let material = |pixel: usize| match mask {
        Some(mask) if mask[pixel * 4 + 3] > 0 => i32::from(mask[pixel * 4]),
        _ => 0,
    };

    art.chunks_exact(4)
        .enumerate()
        .map(|(pixel, color)| if color[3] == 0 { -1 } else { material(pixel) })
        .collect()
}

impl Masters {
    /// Derive the small and medium index pixels and make the art of the painter.
    pub fn into_art(self) -> CityArt {
        let mut pack = GraphicsPack {
            palette: self.palette,
            ..GraphicsPack::default()
        };
        let mut hd = HdPack {
            redraw_small_highway_ground: self.redraw_small_highway_ground,
            ..HdPack::default()
        };

        for master in self.masters {
            for view in 0..3 {
                let id = master.id - FIRST_MASTER + view * VIEW_SPRITES;
                let (width, height, pixels) = view_indices(&master, 4 >> view);

                hd.logical_sizes.insert(id, (width as i64, height as i64));
                hd.sprites.insert(
                    id,
                    HdSprite {
                        image: master.image.clone(),
                        height: height as i64,
                        ..HdSprite::default()
                    },
                );

                let sprites = if view == 2 {
                    &mut pack.large_sprites
                } else {
                    &mut pack.small_medium_sprites
                };
                sprites.push(SpriteImage {
                    id,
                    duplicate_index: 0,
                    width,
                    height,
                    pixels,
                });
            }
        }

        let mut art = CityArt::new(&pack);
        art.hd = Some(Arc::new(hd));
        art
    }
}

/// As MasterSpriteSource._sample_indices at scale one: the size and the index
/// pixels of a master in the graphics size of `divisor`.
fn view_indices(master: &Master, divisor: usize) -> (usize, usize, Vec<i32>) {
    let (width, height) = (master.image.width as usize, master.image.height as usize);

    if divisor == 1 {
        return (width, height, master.indices.clone());
    }

    let (view_width, view_height) = ((width / divisor).max(1), height.div_ceil(divisor));
    let mut pixels = Vec::with_capacity(view_width * view_height);

    for y in 0..view_height {
        // the rows count from the bottom edge, which the sizes share
        let row = (height - 1).saturating_sub((view_height - 1 - y) * divisor);
        let first_row = (row + 1).saturating_sub(divisor);

        for x in 0..view_width {
            let left = x * divisor;
            let sample = master.indices[row * width + (left + divisor / 2).min(width - 1)];

            pixels.push(if sample >= 0 {
                sample
            } else {
                covered_index(&master.indices, width, left..(left + divisor).min(width), first_row..row + 1)
            });
        }
    }

    (view_width, view_height, pixels)
}

/// As MasterSpriteSource._covered_index: the first index to reach the highest
/// count in the cell, or -1 when less than one sixteenth of the cell has paint.
fn covered_index(indices: &[i32], width: usize, columns: std::ops::Range<usize>, rows: std::ops::Range<usize>) -> i32 {
    let mut counts = [0_usize; 256];
    let (mut visible, mut best, mut best_count) = (0, -1, 0);
    let area = columns.len() * rows.len();

    for row in rows {
        for &index in &indices[row * width + columns.start..row * width + columns.end] {
            if index < 0 {
                continue;
            }

            visible += 1;
            let count = &mut counts[index as usize];
            *count += 1;

            if *count > best_count {
                (best, best_count) = (index, *count);
            }
        }
    }

    if visible * 16 >= area { best } else { -1 }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn master(width: u32, height: u32, indices: Vec<i32>) -> Master {
        Master {
            id: 1001,
            image: Arc::new(Image {
                width,
                height,
                pixels: Vec::new(),
            }),
            indices,
        }
    }

    #[test]
    fn materials_come_from_the_mask_where_both_have_alpha() {
        let art = [9, 9, 9, 255, 9, 9, 9, 255, 9, 9, 9, 0];
        let mask = [161, 0, 0, 255, 161, 0, 0, 0, 161, 0, 0, 255];
        assert_eq!(material_indices(&art, Some(&mask)), [161, 0, -1]);
        assert_eq!(material_indices(&art, None), [0, 0, -1]);
    }

    #[test]
    fn a_reduced_size_keeps_the_bottom_edge() {
        let source = master(2, 3, vec![1, 2, 3, 4, 5, 6]);
        assert_eq!(view_indices(&source, 2), (1, 2, vec![2, 6]));
        assert_eq!(view_indices(&source, 1).2, [1, 2, 3, 4, 5, 6]);
    }

    #[test]
    fn a_clear_sample_takes_the_most_common_index_of_its_cell() {
        let source = master(2, 2, vec![7, 8, 8, -1]);
        assert_eq!(view_indices(&source, 2), (1, 1, vec![8]));
        let empty = master(2, 2, vec![-1; 4]);
        assert_eq!(view_indices(&empty, 2).2, [-1]);
    }
}
