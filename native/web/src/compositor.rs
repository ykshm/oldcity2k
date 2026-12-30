//! The pixels of the painter draws in full color, at one output pixel for each
//! view pixel, as `sc2k_render::raster::composite_artwork` gives them. That
//! function filters the art again for each pixel that it paints. This one keeps
//! the filtered art of each sprite, so that the page can paint the animations
//! again and again. `tests/animation.rs` compares the pixels of both.

use crate::graphics::Animations;
use sc2k_render::floating::{self, Ground};
use sc2k_render::sprites::{Artwork, Sprite, Sprites};
use sc2k_render::{Builder, Draw, Rect, effects, surface_grid};
use std::collections::HashMap;
use std::sync::Arc;

/// The owner of a pixel that floating draws do not meet, as in `raster`.
const OPEN: i64 = -1;
/// A shadow over full-color art darkens the art by this factor.
const ARTWORK_SHADOW: f32 = 0.62;
const FIRST_MASTER: i64 = 1000;
const VIEW_SPRITES: u64 = 500;

/// The filtered art of one image: RGBA pixels of the size of its rectangle.
struct Look {
    width: i32,
    height: i32,
    pixels: Vec<u8>,
}

#[derive(Default)]
pub struct Compositor {
    animations: Arc<Animations>,
    /// By painter image and frame. A still image has frame 0.
    looks: HashMap<(u64, usize), Look>,
}

impl Compositor {
    pub fn animate(&mut self, animations: Arc<Animations>) {
        self.animations = animations;
        self.looks.clear();
    }

    /// The part of `rect`, the rectangle of the art of `image`, that changes
    /// from frame to frame, or `None`. `mirrored` is as the painter draws it.
    pub fn changes(&self, sprites: &Sprites, image: u64, rect: Rect) -> Option<Rect> {
        let (source, mirrored) = sprites.artwork_source(image)?;
        let animation = self.animations.get(&master_of(source))?;
        let [left, top, width, height] = animation.changes;

        if width == 0 {
            return None;
        }

        let (art_width, art_height) = (animation.frames[0].width as i32, animation.frames[0].height as i32);
        let left = if mirrored { art_width - left - width } else { left };
        // the filter reads one pixel more on each side
        let span = |first: i32, count: i32, size: i32, art_size: i32| {
            let from = ((first - 1) * size).div_euclid(art_size) - 1;
            let to = ((first + count + 1) * size).div_euclid(art_size) + 2;

            (from, to - from)
        };
        let (x, w) = span(left, width, rect.w, art_width);
        let (y, h) = span(top, height, rect.h, art_height);

        Some(Rect::new(rect.x + x, rect.y + y, w, h).clip(rect)).filter(|rect| rect.area())
    }

    /// RGBA pixels of `bounds`, with frame `frame` of every animation.
    pub fn paint(&mut self, builder: &mut Builder, bounds: Rect, background: [u8; 4], frame: i64) -> Result<Vec<u8>, String> {
        let draws = builder.collect(bounds)?;
        let ground = Ground {
            edge: builder.city.edge,
            config: builder.config,
        };
        let grid = builder.config.effects & effects::GRID != 0;
        let shadows: Vec<([u8; 4], [u8; 4])> = builder.shadows.iter().map(|(from, to)| (*from, *to)).collect();
        let sprites = &builder.sprites;
        let (width, height) = (bounds.w as usize, bounds.h as usize);
        let mut pixels = background.repeat(width * height);
        let mut owners = vec![OPEN; width * height];
        let mut floating: Vec<(&Draw, Vec<i32>)> = Vec::new();
        let mut tile_depth = OPEN;

        for draw in &draws {
            if !draw.moving && draw.depth >= 0 {
                tile_depth = draw.depth;
            }

            let source = if draw.shadow { None } else { sprites.artwork_source(draw.image) };
            let rect = if source.is_some() { sprites.artwork_rect(draw) } else { draw.rect };
            let clipped = rect.clip(bounds);

            if !clipped.area() {
                continue;
            }

            let sprite = &sprites.images[&draw.image];
            let water = !draw.moving && ground.water_surface(draw.sprite);
            let owner = if draw.moving && draw.floating >= 0 {
                floating.push((draw, floating::waterline(sprite)));
                -1 - floating.len() as i64
            } else if draw.moving || water {
                OPEN
            } else {
                tile_depth
            };
            let (art, art_width) = match source {
                Some((source, mirrored)) => {
                    let look = self.look(sprites, draw.image, source, mirrored, rect, frame);
                    (&look.pixels[..], look.width)
                }
                None => (&sprite.rgba[..], sprite.w),
            };

            for y in clipped.y..clipped.y + clipped.h {
                let from = (((y - rect.y) * art_width + clipped.x - rect.x) * 4) as usize;
                let to = (y - bounds.y) as usize * width + (clipped.x - bounds.x) as usize;
                let row = &art[from..from + clipped.w as usize * 4];

                for (step, color) in row.as_chunks::<4>().0.iter().enumerate() {
                    if color[3] == 0 {
                        continue;
                    }

                    let at = to + step;

                    // without a floating draw every pixel paints over the last
                    if !floating.is_empty() && !paints_over(owners[at], owner, water, clipped.x + step as i32, &floating, ground) {
                        continue;
                    }

                    owners[at] = owner;
                    let target: &mut [u8; 4] = (&mut pixels[at * 4..at * 4 + 4]).try_into().expect("four bytes");

                    if draw.shadow {
                        match shadows.iter().find(|(from, _)| from == target) {
                            Some((_, darker)) => *target = *darker,
                            None => {
                                for channel in &mut target[..3] {
                                    *channel = (f32::from(*channel) * ARTWORK_SHADOW).round() as u8;
                                }
                            }
                        }
                    } else if source.is_none() || color[3] == 255 {
                        *target = *color;
                    } else {
                        blend_over(target, *color);
                    }
                }
            }

            if grid && source.is_some() && draw.surface_grid != 0 {
                surface_grid::raster(draw, bounds, 1, &mut pixels, &owners, owner, sprite);
            }
        }

        Ok(pixels)
    }

    fn look(&mut self, sprites: &Sprites, image: u64, source: u64, mirrored: bool, rect: Rect, frame: i64) -> &Look {
        let animation = self.animations.get(&master_of(source));
        let frame = animation.map_or(0, |animation| frame.rem_euclid(animation.frames.len() as i64) as usize);
        let make = || {
            let mask = sprites.traffic_masks.get(&image);

            match animation {
                Some(animation) => {
                    let art = &animation.frames[frame];
                    filtered(&art.pixels, art.width as i32, art.height as i32, mirrored, rect, mask)
                }
                None => {
                    let Artwork { image: art, frames, .. } = &sprites.artwork[&source];
                    filtered(&art.rgba, art.w, art.h / i32::from((*frames).max(1)), mirrored, rect, mask)
                }
            }
        };
        let look = self.looks.entry((image, frame)).or_insert_with(make);

        if (look.width, look.height) != (rect.w, rect.h) {
            *look = make();
        }

        look
    }
}

/// The master that every graphics size of the sprite `key` shows.
fn master_of(key: u64) -> i64 {
    FIRST_MASTER + (key / 2 % VIEW_SPRITES) as i64
}

/// The art of a rectangle of the size of `rect`, with the road mask of traffic.
fn filtered(art: &[u8], width: i32, height: i32, mirrored: bool, rect: Rect, mask: Option<&Sprite>) -> Look {
    let mut pixels = Vec::with_capacity((rect.w * rect.h * 4) as usize);

    for y in 0..rect.h {
        let v = (y as f32 + 0.5) / rect.h as f32;

        for x in 0..rect.w {
            let u = (x as f32 + 0.5) / rect.w as f32;
            let mut color = sample(art, width, height, if mirrored { 1.0 - u } else { u }, v);

            if let Some(mask) = mask {
                let mx = ((u * mask.w as f32) as i32).clamp(0, mask.w - 1);
                let my = ((v * mask.h as f32) as i32).clamp(0, mask.h - 1);
                color[3] = (u16::from(color[3]) * u16::from(mask.rgba[((my * mask.w + mx) * 4 + 3) as usize]) / 255) as u8;
            }

            pixels.extend(color);
        }
    }

    Look {
        width: rect.w,
        height: rect.h,
        pixels,
    }
}

/// As `sample_artwork` of `sc2k_render::raster`: bilinear filtering of
/// premultiplied colors.
fn sample(art: &[u8], width: i32, height: i32, u: f32, v: f32) -> [u8; 4] {
    let sx = u * width as f32 - 0.5;
    let sy = v * height as f32 - 0.5;
    let (x0, y0) = (sx.floor(), sy.floor());
    let (fx, fy) = (sx - x0, sy - y0);
    let mut sum = [0.0_f32; 4];

    for (dx, dy, weight) in [
        (0, 0, (1.0 - fx) * (1.0 - fy)),
        (1, 0, fx * (1.0 - fy)),
        (0, 1, (1.0 - fx) * fy),
        (1, 1, fx * fy),
    ] {
        let x = (x0 as i32 + dx).clamp(0, width - 1);
        let y = (y0 as i32 + dy).clamp(0, height - 1);
        let at = ((y * width + x) * 4) as usize;
        let alpha = f32::from(art[at + 3]) / 255.0 * weight;

        for (channel, value) in sum.iter_mut().take(3).enumerate() {
            *value += f32::from(art[at + channel]) * alpha;
        }

        sum[3] += alpha;
    }

    if sum[3] <= 0.0 {
        return [0; 4];
    }

    let whole = |value: f32| value.round().clamp(0.0, 255.0) as u8;

    [
        whole(sum[0] / sum[3]),
        whole(sum[1] / sum[3]),
        whole(sum[2] / sum[3]),
        whole(sum[3] * 255.0),
    ]
}

/// Blends `color` over `target`, both with straight alpha, as `raster` does.
fn blend_over(target: &mut [u8; 4], color: [u8; 4]) {
    let alpha = f32::from(color[3]) / 255.0;
    let below = f32::from(target[3]) / 255.0;
    let out = alpha + below * (1.0 - alpha);

    if out <= 0.0 {
        return;
    }

    for channel in 0..3 {
        let value = (f32::from(color[channel]) * alpha + f32::from(target[channel]) * below * (1.0 - alpha)) / out;
        target[channel] = value.round().clamp(0.0, 255.0) as u8;
    }

    target[3] = (out * 255.0).round() as u8;
}

/// Whether a pixel of `owner` paints over the pixel of `below` at screen `x`,
/// as `raster` decides it.
fn paints_over(below: i64, owner: i64, water: bool, x: i32, floating: &[(&Draw, Vec<i32>)], ground: Ground) -> bool {
    let column = |f: i64| {
        let (draw, line) = &floating[(-2 - f) as usize];

        (draw.rect.y + line[(x - draw.rect.x) as usize], draw.floating)
    };

    if below < OPEN && (water || owner >= 0) {
        let (row, altitude) = column(below);

        return !water && ground.hides(owner, x, row, altitude);
    }

    if owner < OPEN && below >= 0 {
        let (row, altitude) = column(owner);

        return !ground.hides(below, x, row, altitude);
    }

    true
}
