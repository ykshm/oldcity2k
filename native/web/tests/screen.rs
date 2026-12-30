//! The painted regions against the whole picture, before and while time passes.

use sc2k_render::Rect;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_view::art::CityArt;
use sc2k_web::files;
use sc2k_web::game::Game;
use sc2k_web::screen::{Screen, regions};
use std::path::Path;

const FIRE: i64 = 1;

fn art() -> CityArt {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packs/standalone-graphics/graphics");

    files::masters(&root).unwrap().into_art()
}

fn game() -> Game {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../game/tests/fixtures/cities/generated-128.SC2");

    Game::open(&files::read(&path).unwrap(), 1).unwrap()
}

/// A picture that a page keeps: whole regions, also past the picture's edges.
struct Page {
    edge: i32,
    columns: i32,
    regions: Vec<Vec<u8>>,
}

impl Page {
    fn new(screen: &mut Screen, edge: i32) -> Self {
        let (columns, rows) = ((screen.width + edge - 1) / edge, (screen.height + edge - 1) / edge);
        let regions = (0..rows * columns)
            .map(|at| {
                screen
                    .paint(Rect::new(at % columns * edge, at / columns * edge, edge, edge), 0)
                    .unwrap()
            })
            .collect();

        Self { edge, columns, regions }
    }

    fn repaint(&mut self, screen: &mut Screen, rects: &[Rect]) -> usize {
        let dirty = regions(rects, self.edge, (screen.width, screen.height));

        for [column, row] in &dirty {
            self.regions[(row * self.columns + column) as usize] = screen
                .paint(Rect::new(column * self.edge, row * self.edge, self.edge, self.edge), 0)
                .unwrap();
        }

        dirty.len()
    }

    /// The regions side by side, cut to the picture, against one paint of it all.
    fn assert_whole(&self, screen: &mut Screen, note: &str) {
        let (width, height, edge) = (screen.width as usize, screen.height as usize, self.edge as usize);
        // more than 64 MiB of pixels do not fit in one paint; these pictures do
        let whole = screen.paint(Rect::new(0, 0, screen.width, screen.height), 0).unwrap();

        for y in 0..height {
            for x in (0..width).step_by(edge) {
                let count = edge.min(width - x) * 4;
                let region = &self.regions[y / edge * self.columns as usize + x / edge];
                let (from, at) = (y % edge * edge * 4, (y * width + x) * 4);
                assert!(region[from..from + count] == whole[at..at + count], "{note}: x {x}, y {y}");
            }
        }
    }
}

fn pass_days(game: &mut Game, days: i64, now: &mut f64) {
    let target = game.session.city.age_in_days() + days;

    while game.session.city.age_in_days() < target {
        *now += 200.0;
        game.advance(200.0, *now).unwrap();

        while game.status()[9] != 0.0 {
            game.answer(false).unwrap();
        }
    }
}

#[test]
fn regions_make_the_whole_picture_while_time_passes() {
    let art = art();

    for (view, underground) in [(0, false), (1, false), (2, false), (1, true), (2, true)] {
        let mut game = game();
        game.set_speed(4).unwrap();
        let mut now = 0.0;
        // switched, as the page does it
        let mut screen = Screen::new(&game.session.city, &art, view, !underground).unwrap();
        screen.show(&game.session.city, &art, underground).unwrap();
        let mut pages = [256, 512].map(|edge| Page::new(&mut screen, edge));

        for page in &pages {
            page.assert_whole(&mut screen, "opened");
        }

        for step in 0..24 {
            if step == 6 {
                let started = game.session.with_engine(|engine| engine.start_disaster(FIRE, Vec2i::new(64, 64)));
                assert!(sc2k_game::values::boolean(&started, "ok"));
                assert_ne!(game.status()[10], 0.0);
            }

            if step < 12 {
                // the fire stops the days, so half a second at a time
                now += 500.0;
                game.advance(500.0, now).unwrap();
            } else {
                pass_days(&mut game, if step < 23 { 25 } else { 300 }, &mut now);
            }

            let rects = screen.sync(&game.session.city, &art, step, true).unwrap();
            let count = pages.each_mut().map(|page| page.repaint(&mut screen, &rects));

            if step % 6 == 5 {
                // a new screen has no caches from before
                let mut fresh = Screen::new(&game.session.city, &art, view, underground).unwrap();
                fresh.sync(&game.session.city, &art, step, true).unwrap();
                let note = format!("view {view}, underground {underground}, step {step}, {count:?} regions");

                for page in &pages {
                    page.assert_whole(&mut fresh, &note);
                }
            }
        }

        assert!(
            screen.sync(&game.session.city, &art, 23, true).unwrap().is_empty(),
            "nothing changed since the last sync"
        );
    }
}

#[test]
fn the_clock_stops_runs_and_changes_speed() {
    let mut game = game();
    let age = |game: &Game| game.session.city.age_in_days();
    let start = age(&game);

    game.set_speed(1).unwrap();
    (0..50).for_each(|tick| game.advance(200.0, f64::from(tick) * 200.0).unwrap());
    assert_eq!(age(&game), start);

    // eight base ticks are 1.6 seconds
    for (speed, days) in [(2, 2), (3, 4), (4, 8)] {
        game.set_speed(speed).unwrap();
        let before = age(&game);
        game.advance(1600.0, 10_000.0).unwrap();
        assert!(
            (age(&game) - before - days).abs() <= 1,
            "speed {speed}: {} days",
            age(&game) - before
        );
        assert_eq!(game.status()[6] as i64, speed);
    }

    assert!(game.set_speed(6).is_err());
    assert!(game.set_speed(0).is_err());
}

#[test]
fn the_annual_budget_stops_the_clock_until_the_answer() {
    let mut game = game();
    game.session.city.set_misc_u32(misc::AUTO_BUDGET, 0);
    game.set_speed(4).unwrap();
    let mut ticks = 0;

    while game.status()[9] == 0.0 {
        game.advance(200.0, f64::from(ticks) * 200.0).unwrap();
        ticks += 1;
        assert!(ticks < 400, "a year has 300 days");
    }

    assert_eq!(game.status()[9], 1.0);
    let age = game.status()[3];
    game.advance(2000.0, 100_000.0).unwrap();
    assert_eq!(game.status()[3], age);
    game.answer(false).unwrap();
    assert_eq!(game.status()[9], 0.0);
    game.advance(2000.0, 102_000.0).unwrap();
    assert!(game.status()[3] > age);
}
