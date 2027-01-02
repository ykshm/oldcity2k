//! The painted frames against the painter of the game, and the rectangles that
//! an animation changes.

use sc2k_assets::packs::hd::Image;
use sc2k_render::Rect;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_view::art::CityArt;
use sc2k_view::geometry::view_size;
use sc2k_view::moving::{marker_cells, moving_draws, things_of};
use sc2k_view::snapshot::painter_city;
use sc2k_web::files;
use sc2k_web::game::Game;
use sc2k_web::graphics::{Animations, FRAMES_PER_SECOND, POWER_MARK, POWER_MARK_COLORS};
use sc2k_web::painter::{self, ALL_ALTITUDES, BACKGROUND, UNDERGROUND_BACKGROUND, Use};
use sc2k_web::screen::Screen;
use std::path::{Path, PathBuf};
use std::sync::Arc;

const FLOOD: i64 = 2;
const EDGE: i32 = 256;

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn graphics() -> PathBuf {
    root().join("packs/standalone-graphics/graphics")
}

/// The art as the game has it: the frames of an animation one below the other.
fn animated(art: &CityArt, animations: &Animations) -> CityArt {
    let mut hd = (**art.hd.as_ref().unwrap()).clone();

    for (id, sprite) in &mut hd.sprites {
        if let Some(animation) = animations.get(&(id % 500 + 1000)) {
            let first = &animation.frames[0];
            sprite.frames = animation.frames.len() as i64;
            sprite.fps = FRAMES_PER_SECOND;
            sprite.animation = Some(Arc::new(Image {
                width: first.width,
                height: first.height * animation.frames.len() as u32,
                pixels: animation.frames.iter().flat_map(|frame| frame.pixels.clone()).collect(),
            }));
        }
    }

    let mut art = files::masters(&graphics()).unwrap().into_art();
    art.hd = Some(Arc::new(hd));
    art
}

/// The test city after a year of traffic, ships and planes, in a flood.
fn city() -> Game {
    let path = root().join("game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    game.set_speed(5).unwrap();
    let pass = |game: &mut Game, ticks: std::ops::Range<i32>| {
        for tick in ticks {
            game.advance(200.0, f64::from(tick) * 200.0).unwrap();

            while game.status()[9] != 0.0 {
                game.answer(false).unwrap();
            }
        }
    };
    pass(&mut game, 0..200);
    game.start_disaster(FLOOD, Vec2i::new(64, 64)).unwrap();
    pass(&mut game, 200..215);
    assert!(!things_of(&game.session.city).is_empty());

    game
}

#[test]
fn the_first_frame_is_the_still_picture() {
    let masters = files::masters(&graphics()).unwrap();
    let animations = files::animations(&graphics()).unwrap();
    assert_eq!(animations.len(), 118);

    for (id, animation) in &animations {
        let master = masters.masters.iter().find(|master| master.id == *id).unwrap();
        assert_eq!(animation.frames.len(), 8);
        assert!(animation.frames[0].pixels == master.image.pixels, "sprite {id}");
    }
}

/// The pictures against the files of the pack: the 23 pixels of the bolt have
/// their new color, and no other pixel of any animation differs.
#[test]
fn only_the_bolt_of_the_power_mark_has_other_colors() {
    let masters = files::masters(&graphics()).unwrap();
    let animations = files::animations(&graphics()).unwrap();
    let pack = |name: String| {
        let bytes = files::read(&graphics().join(name)).unwrap();
        sc2k_formats::png::decode_rgba(&bytes).unwrap().pixels
    };
    let compare = |id: i64, half: usize, name: String, loaded: &Image| {
        let original = pack(name.clone());
        assert_eq!(original.len(), loaded.pixels.len(), "{name}");

        if id != POWER_MARK {
            assert!(original == loaded.pixels, "{name}");
            return;
        }

        let changes: Vec<_> = original
            .chunks_exact(4)
            .zip(loaded.pixels.chunks_exact(4))
            .filter(|(old, new)| old != new)
            .collect();
        let (from, to) = POWER_MARK_COLORS[half];
        assert_eq!(changes.len(), 23, "{name}");
        assert!(changes.iter().all(|(old, new)| *old == from && *new == to), "{name}");
    };

    for master in &masters.masters {
        compare(master.id, 0, format!("masters/{}.png", master.id), &master.image);
    }

    for (id, animation) in &animations {
        for (frame, image) in animation.frames.iter().enumerate() {
            compare(*id, frame / 4, format!("animation/{id}/{frame}.png"), image);
        }
    }

    // every graphics size shares the picture of the large one
    let art = files::masters(&graphics()).unwrap().into_art();
    let sprites = &art.hd.as_ref().unwrap().sprites;
    let yellow = [386, 886, 1386].map(|id| {
        sprites[&id]
            .image
            .pixels
            .chunks_exact(4)
            .filter(|pixel| **pixel == POWER_MARK_COLORS[0].1)
            .count()
    });
    assert_eq!(yellow, [23; 3]);
}

#[test]
fn each_frame_is_as_the_game_paints_it() {
    let art = files::masters(&graphics()).unwrap().into_art();
    let animations = Arc::new(files::animations(&graphics()).unwrap());
    let reference = animated(&art, &animations);
    let mut game = city();

    for turn in 0..2 {
        for (view, underground) in [(0, false), (1, false), (2, false), (1, true), (2, true)] {
            let city = &game.session.city;
            let mut screen = Screen::new(city, &art, view, underground).unwrap();
            let (width, height) = view_size(view, 128);
            let whole = Rect::new(0, 0, width, height);
            let still = screen.paint(whole, 0).unwrap();
            screen.animate(animations.clone());
            assert!(screen.paint(whole, 0).unwrap() == still, "view {view}: frame 0");

            let mut builder = painter::builder(painter_city(city, ALL_ALTITUDES), &reference, view, Use::Screen).unwrap();
            builder.config.underground = underground;

            if !underground {
                let things = things_of(city);
                let markers = marker_cells(city);
                let mut moving = moving_draws(
                    &builder.city,
                    &things,
                    &reference.views[view],
                    &markers,
                    view,
                    0,
                    i64::from(ALL_ALTITUDES),
                    true,
                );
                assert!(!moving.is_empty());

                for draws in moving.values_mut() {
                    draws.retain(|draw| builder.sprites.get(draw.sprite, draw.flip).is_ok());
                }

                builder.update_moving(moving);
            }

            let background = if underground { UNDERGROUND_BACKGROUND } else { BACKGROUND };
            let rects = screen.animated(whole, EDGE);
            println!("view {view}, underground {underground}: {} rectangles", rects.len());
            assert!(underground || !rects.is_empty());

            for frame in [0, 3, 7, 12] {
                let painted = screen.paint(whole, frame).unwrap();
                let (expected, _) = builder.raster_artwork(whole, background, 1, frame).unwrap();
                let note = format!("turn {turn}, view {view}, underground {underground}, frame {frame}");
                assert!(painted == expected, "{note}");
                let mut covered = still.clone();

                for rect in &rects {
                    assert!((rect.x / EDGE, rect.y / EDGE) == ((rect.x + rect.w - 1) / EDGE, (rect.y + rect.h - 1) / EDGE));
                    let part = screen.paint(*rect, frame).unwrap();

                    for row in 0..rect.h {
                        let at = (((rect.y + row) * width + rect.x) * 4) as usize;
                        let from = (row * rect.w * 4) as usize;
                        let count = rect.w as usize * 4;
                        covered[at..at + count].copy_from_slice(&part[from..from + count]);
                    }
                }

                assert!(covered == expected, "{note}: outside the rectangles");
                assert!(rects.is_empty() || frame == 0 || expected != still, "{note}: nothing moves");
            }
        }

        game.turn(true).unwrap();
    }
}
