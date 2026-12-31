//! The dust, smoke and launches, and what a disaster shows, against the painter
//! of the game. A page that repaints only the named rectangles must have the
//! same pixels.

use sc2k_render::{Builder, Draw, Rect};
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::moving::spawner::spawn_near;
use sc2k_view::art::CityArt;
use sc2k_view::effects::{Effects, Event};
use sc2k_view::geometry::divisor;
use sc2k_view::moving::{marker_cells, moving_draws, things_of};
use sc2k_view::snapshot::painter_city;
use sc2k_web::files;
use sc2k_web::founding::{Draft, Terrain};
use sc2k_web::game::Game;
use sc2k_web::painter::{self, ALL_ALTITUDES, BACKGROUND, Use};
use sc2k_web::screen::Screen;
use sc2k_web::tools::{Request, State};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;

const DEMOLISH: i64 = 0;
const LAUNCH_TOOL: i64 = 68;
const LAUNCH_ARCOLOGY: u8 = 0xfe;
const FUNDS: i64 = 50_000_000;
const EDGE: i32 = 128;
/// Higher than any flight.
const SKY: i32 = 8000;

fn art() -> CityArt {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packs/standalone-graphics/graphics");

    files::masters(&root).unwrap().into_art()
}

fn game() -> Game {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    let city = &mut game.session.city;
    city.set_funds(FUNDS);

    for invention in 0..17 {
        city.set_misc_u32(misc::INVENTION_YEARS + invention * misc::WORD_SIZE, 0);
    }

    game.set_speed(1).unwrap();

    game
}

fn request(tool: i64, start: Vec2i, finish: Vec2i) -> Request {
    Request {
        tool,
        start,
        finish,
        bridge: -1,
        connection: -1,
        underground: false,
        stairs: false,
    }
}

/// The painter of the game, with the same effects.
struct Reference<'a> {
    art: &'a CityArt,
    view: usize,
    effects: Effects,
}

impl Reference<'_> {
    fn pixels(&mut self, game: &Game, phase: i64, now: f64, window: Rect) -> (Vec<u8>, HashMap<usize, Vec<Draw>>) {
        let city = &game.session.city;
        let mut builder: Builder = painter::builder(painter_city(city, ALL_ALTITUDES), self.art, self.view, Use::Screen).unwrap();
        builder.sprite_limit.1 = SKY;
        let mut moving = moving_draws(
            &builder.city,
            &things_of(city),
            &self.art.views[self.view],
            &marker_cells(city),
            self.view,
            phase,
            i64::from(ALL_ALTITUDES),
            true,
        );
        let effects = self.effects.draws(now);

        for (cell, draws) in &effects {
            moving.entry(*cell).or_default().extend(draws.iter().cloned());
        }

        for draws in moving.values_mut() {
            draws.retain(|draw| builder.sprites.get(draw.sprite, draw.flip).is_ok());
        }

        builder.set_moving(moving);

        (builder.raster_artwork(window, BACKGROUND, 1, 0).unwrap().0, effects)
    }
}

/// A part of one graphics size, as a page keeps it.
struct Page<'a> {
    screen: Screen,
    window: Rect,
    kept: Vec<u8>,
    reference: Reference<'a>,
}

impl<'a> Page<'a> {
    /// `size` large pixels around a tile, and `above` it.
    fn new(game: &Game, art: &'a CityArt, view: usize, tile: Vec2i, size: i32, above: i32) -> Self {
        let mut screen = Screen::new(&game.session.city, art, view, false).unwrap();
        let (x, y) = (tile.x as i32, tile.y as i32);
        let (left, top) = (32 + (EDGE + x - y) * 16 - size / 2, 512 + (x + y) * 8 - above);
        let part = divisor(view);
        let window = Rect::new(left / part, top / part, size / part, (above + size / 2) / part);
        let window = window.clip(Rect::new(0, 0, screen.width, screen.height));
        let kept = screen.paint(window, 0).unwrap();

        Self {
            screen,
            window,
            kept,
            reference: Reference {
                art,
                view,
                effects: Effects::default(),
            },
        }
    }

    fn start(&mut self, lists: &[Vec<Event>], now: f64) {
        self.screen.start_effects(lists, self.reference.art, now);

        for list in lists {
            let view = self.reference.view;
            self.reference
                .effects
                .show(list, now, self.screen.surface(), &self.reference.art.views[view], view);
        }
    }

    fn repaint(&mut self, rects: Vec<Rect>) {
        for rect in rects.into_iter().map(|rect| rect.clip(self.window)).filter(|rect| rect.area()) {
            let part = self.screen.paint(rect, 0).unwrap();

            for row in 0..rect.h {
                let at = (((rect.y - self.window.y + row) * self.window.w + rect.x - self.window.x) * 4) as usize;
                let (from, count) = ((row * rect.w * 4) as usize, rect.w as usize * 4);
                self.kept[at..at + count].copy_from_slice(&part[from..from + count]);
            }
        }
    }

    /// Bring the page to `now` and compare it. Gives the effect draws.
    fn compare(&mut self, game: &Game, phase: i64, now: f64, note: &str) -> Vec<Draw> {
        let rects = self.screen.sync(&game.session.city, self.reference.art, phase, true).unwrap();
        self.repaint(rects);
        let rects = self.screen.play_effects(now).unwrap();
        self.repaint(rects);
        let (expected, effects) = self.reference.pixels(game, phase, now, self.window);
        let differing = self
            .kept
            .as_chunks::<4>()
            .0
            .iter()
            .zip(expected.as_chunks::<4>().0)
            .filter(|(a, b)| a != b)
            .count();
        assert_eq!(differing, 0, "{note}, view {}, {now} ms", self.reference.view);

        effects.into_values().flatten().collect()
    }
}

/// The first tile of a building of each width that the bulldozer takes, with trees as width 0.
fn sites(game: &mut Game) -> BTreeMap<usize, Vec2i> {
    let mut found = BTreeMap::new();

    for at in 0..i64::from(EDGE * EDGE) {
        let point = Vec2i::new(at / i64::from(EDGE), at % i64::from(EDGE));
        let width = match game.session.city.xbld.data[at as usize] {
            0x06..=0x0c => 0,
            0x70..=0x7f => 1,
            0x8c..=0x93 => 2,
            0xae..=0xb1 => 3,
            _ => continue,
        };

        if !found.contains_key(&width) && game.plan(&request(DEMOLISH, point, point)).unwrap().state == State::Ready {
            found.insert(width, point);
        }
    }

    found
}

#[test]
fn a_demolition_shows_its_dust_frame_by_frame() {
    let art = art();
    let mut game = game();
    let sites = sites(&mut game);
    assert!(sites.len() >= 3, "{sites:?}");

    for (width, tile) in sites {
        let mut pages: Vec<Page> = (0..3).map(|view| Page::new(&game, &art, view, tile, 400, 260)).collect();
        assert_eq!(game.build(&request(DEMOLISH, tile, tile)).unwrap().state, State::Ready);
        let lists = game.events.take_effects();
        assert_eq!(lists.len(), 1, "width {width}");
        assert!(game.events.take_effects().is_empty());

        for page in &mut pages {
            page.start(&lists, 1000.0);
            let shown: Vec<usize> = (0..12)
                .map(|step| {
                    page.compare(&game, 0, 1000.0 + f64::from(step) * 100.0 + 40.0, &format!("width {width}"))
                        .len()
                })
                .collect();
            println!("width {width}, view {}: {shown:?}", page.reference.view);
            // each tile has as many clouds as the building is wide, and starts up to four frames later
            assert_eq!(shown.iter().sum::<usize>(), width.max(1).pow(3));
            assert!(shown[8..].iter().all(|count| *count == 0));
        }
    }
}

#[test]
fn a_large_demolition_and_a_turn() {
    let art = art();
    let mut game = game();
    let [x, y] = game.center().map(i64::from);
    let mut page = Page::new(&game, &art, 1, Vec2i::new(x, y), 1200, 700);
    game.build(&request(DEMOLISH, Vec2i::new(x - 12, y - 12), Vec2i::new(x + 12, y + 12)))
        .unwrap();
    let lists = game.events.take_effects();
    assert!(lists[0].len() > 100);
    page.start(&lists, 0.0);
    let most = (0..12)
        .map(|step| page.compare(&game, 0, f64::from(step) * 100.0, "area").len())
        .max()
        .unwrap();
    assert!(most > 50, "{most}");

    // a turn, and the underground view, end all effects
    for turned in [true, false] {
        page.screen.start_effects(&lists, &art, 5000.0);
        assert!(!page.screen.play_effects(5250.0).unwrap().is_empty());

        if turned {
            game.turn(true).unwrap();
            page.screen.turn(&game.session.city, &art).unwrap();
        } else {
            page.screen.show(&game.session.city, &art, true).unwrap();
            page.screen.start_effects(&lists, &art, 5250.0);
            assert!(page.screen.play_effects(5300.0).unwrap().is_empty());
            page.screen.show(&game.session.city, &art, false).unwrap();
        }

        let whole = Rect::new(0, 0, page.screen.width, page.screen.height);
        assert!(page.screen.play_effects(5300.0).unwrap().is_empty());
        let mut fresh = Screen::new(&game.session.city, &art, 1, false).unwrap();
        assert!(page.screen.paint(whole, 0).unwrap() == fresh.paint(whole, 0).unwrap());
    }

    // those that did not start yet go too
    game.build(&request(DEMOLISH, Vec2i::new(20, 20), Vec2i::new(100, 100))).unwrap();
    game.turn(true).unwrap();
    assert!(game.events.take_effects().is_empty());
}

/// A city with a launch arcology.
fn ready_to_leave() -> Game {
    let mut game = game();
    (0..i64::from(EDGE * EDGE))
        .map(|at| Vec2i::new(at / 128, at % 128))
        .find(|tile| game.build(&request(LAUNCH_TOOL, *tile, *tile)).unwrap().state == State::Ready)
        .expect("the launch arcology has a place");
    game.events.take_effects();
    assert!(game.session.city.xbld.data.contains(&LAUNCH_ARCOLOGY));

    game
}

/// Let one launch arcology leave. Gives the effects.
fn leave(game: &mut Game) -> Vec<Vec<Event>> {
    game.set_speed(3).unwrap();
    game.session.engine.arcology_launch_active = true;
    game.advance(60.0, 60.0).unwrap();
    game.set_speed(1).unwrap();

    game.events.take_effects()
}

#[test]
fn an_arcology_burns_shakes_and_flies_away() {
    let art = art();
    // which one leaves first is random, but the same each time
    let mut first = ready_to_leave();
    let anchor = leave(&mut first)
        .concat()
        .iter()
        .find(|event| event.kind == "launch_arcology")
        .map(|event| Vec2i::new(event.point.0, event.point.1))
        .unwrap();
    let mut game = ready_to_leave();
    let mut pages: Vec<Page> = (0..3).map(|view| Page::new(&game, &art, view, anchor, 500, 2600)).collect();
    let stood: Vec<Rect> = (0..3)
        .map(|view| {
            let mut builder = painter::builder(painter_city(&game.session.city, ALL_ALTITUDES), &art, view, Use::Screen).unwrap();
            let draws = builder.tile_draws(anchor.x as i32, anchor.y as i32).unwrap();

            draws.iter().find(|draw| draw.sprite % 500 == 0xfe).expect("the building").rect
        })
        .collect();

    let lists = leave(&mut game);
    let kinds: BTreeSet<&str> = lists.iter().flatten().map(|event| event.kind.as_str()).collect();
    assert_eq!(kinds, BTreeSet::from(["", "launch_arcology", "launch_fire"]));
    let told: BTreeSet<i64> = game
        .events
        .iter()
        .filter(|event| event.kind == sc2k_web::events::Kind::Effect)
        .map(|event| event.values[0])
        .collect();
    assert_eq!(told, BTreeSet::from([0, 2, 3]));

    for (page, stood) in pages.iter_mut().zip(stood) {
        page.start(&lists, 0.0);
        let mut tops = Vec::new();

        for step in 0..60 {
            let shown = page.compare(&game, 0, f64::from(step) * 100.0 + 20.0, "launch");
            let building = shown.iter().find(|draw| draw.sprite % 500 == 0xfe);

            if step == 0 {
                assert_eq!(building.expect("it burns first").rect, stood, "view {}", page.reference.view);
            }

            tops.push(building.map(|draw| draw.rect.y));
        }

        println!("view {}: {tops:?}", page.reference.view);
        assert!(tops[16..].iter().flatten().is_sorted_by(|a, b| a > b));
        assert!(
            tops[20..]
                .iter()
                .flatten()
                .any(|top| *top < stood.y - 1000 / divisor(page.reference.view))
        );
        assert!(tops[59].is_none());
        assert!(page.screen.play_effects(10_000.0).unwrap().is_empty());
    }
}

/// Each disaster of the menu runs, and every look at it is as the game paints it.
#[test]
fn every_disaster_is_as_the_game_paints_it() {
    let art = art();
    let mut seen = BTreeMap::new();

    for disaster in 1..=18 {
        let mut game = game();
        // without this a plane that crashes just goes
        game.allow_disasters(true);
        let [x, y] = game.center().map(i64::from);

        if !game.start_disaster(disaster, Vec2i::new(x, y)).unwrap() {
            println!("disaster {disaster}: no place");
            continue;
        }

        let focus = game.emergency().unwrap();
        let focus = if focus[1] >= 0.0 {
            Vec2i::new(focus[1] as i64, focus[2] as i64)
        } else {
            Vec2i::new(x, y)
        };
        let mut pages: Vec<Page> = (0..3).map(|view| Page::new(&game, &art, view, focus, 900, 600)).collect();
        game.set_speed(4).unwrap();
        let mut kinds = [BTreeSet::new(), BTreeSet::new(), BTreeSet::new()];
        let (mut markers, mut dust) = (BTreeSet::new(), 0);

        for step in 0..24 {
            let now = f64::from(step) * 200.0;
            let lists = game.events.take_effects();

            for (view, page) in pages.iter_mut().enumerate() {
                page.start(&lists, now);
                dust += page.compare(&game, step.into(), now + 50.0, &format!("disaster {disaster}")).len();
                let draws = moving_draws(
                    page.screen.surface(),
                    &things_of(&game.session.city),
                    &art.views[view],
                    &[],
                    view,
                    step.into(),
                    32,
                    true,
                );
                kinds[view].extend(
                    things_of(&game.session.city)
                        .iter()
                        .filter(|thing| draws.contains_key(&((thing.x * 128 + thing.y) as usize)))
                        .map(|thing| thing.kind),
                );
            }

            markers.extend(marker_cells(&game.session.city).iter().map(|(_, marker)| *marker));
            game.advance(200.0, now + 200.0).unwrap();

            while game.status()[9] != 0.0 {
                game.answer(false).unwrap();
            }
        }

        println!("disaster {disaster}: things by view {kinds:?}, markers {markers:x?}, effect draws {dust}");
        seen.insert(disaster, (kinds, markers));
    }

    let things = |disaster: i64, view: usize| seen[&disaster].0[view].clone();
    assert!(seen[&1].1.contains(&0xff), "fire");
    assert!(seen[&2].1.contains(&0xfc), "flood");
    assert!(seen[&3].1.iter().any(|marker| [0xfd, 0xfe].contains(marker)), "riot");
    assert!((0..3).all(|view| things(7, view).contains(&15)), "tornado");
    assert!((0..3).all(|view| things(8, view).contains(&5)), "monster");
    // the smallest size has no explosions
    assert_eq!([0, 1, 2].map(|view| things(18, view).contains(&6)), [false, true, true], "crash");
}

#[test]
fn the_ship_is_as_the_game_paints_it() {
    let art = art();
    let terrain = Terrain {
        ocean: true,
        river: true,
        hills: 12,
        water: 5,
        trees: 15,
    };
    let mut game = Draft::new(terrain, 1).unwrap().found(1, 1950, "Test", "Test").unwrap();
    let session = &mut game.session;

    // it comes from one of the four sides, and not each one has the sea
    while !things_of(&session.city).iter().any(|thing| thing.kind == 3) {
        let randoms = &mut session.randoms;
        spawn_near(
            &mut session.city,
            2,
            &[],
            Vec2i::new(64, 64),
            &mut randoms.random,
            &mut randoms.lfsr,
            &mut randoms.game,
        );
    }

    let ship = |game: &Game| things_of(&game.session.city).into_iter().find(|thing| thing.kind == 3);
    let start = ship(&game).unwrap();
    let mut pages: Vec<Page> = (0..3)
        .map(|view| Page::new(&game, &art, view, Vec2i::new(start.x, start.y), 700, 400))
        .collect();
    game.set_speed(4).unwrap();

    for tick in 0..12 {
        for page in &mut pages {
            page.compare(&game, tick, 0.0, "ship");
        }

        game.advance(200.0, tick as f64 * 200.0).unwrap();
    }

    let end = ship(&game).unwrap();
    assert_ne!((start.x, start.y), (end.x, end.y));
    let maps = painter_city(&game.session.city, ALL_ALTITUDES);
    assert!((0..3).all(|view| !moving_draws(&maps, &[end], &art.views[view], &[], view, 0, 32, true).is_empty()));
}

/// The traffic of the test city and what the spawner of the game adds. Each
/// graphics size shows what the original shows there.
#[test]
fn the_traffic_is_as_the_game_paints_it() {
    let art = art();
    let mut game = game();
    let mut found = BTreeMap::new();
    let points: Vec<Vec2i> = (0..i64::from(EDGE * EDGE)).map(|at| Vec2i::new(at / 128, at % 128)).collect();
    // a helicopter, a plane, sailboats and a train
    let session = &mut game.session;
    let added = [0, 1, 3, 4].map(|kind| {
        let randoms = &mut session.randoms;
        spawn_near(
            &mut session.city,
            kind,
            &points,
            Vec2i::new(64, 64),
            &mut randoms.random,
            &mut randoms.lfsr,
            &mut randoms.game,
        )
        .1
    });
    println!("added: {added:?}");
    game.set_speed(4).unwrap();

    for tick in 0..100 {
        for thing in things_of(&game.session.city) {
            if found.contains_key(&thing.kind) {
                continue;
            }

            let shown = [0, 1, 2].map(|view| {
                let mut page = Page::new(&game, &art, view, Vec2i::new(thing.x, thing.y), 400, 300);
                page.compare(&game, 0, 0.0, &format!("thing {}", thing.kind));
                let maps = painter_city(&game.session.city, ALL_ALTITUDES);

                !moving_draws(&maps, &[thing], &art.views[view], &[], view, 0, 32, true).is_empty()
            });
            found.insert(thing.kind, (tick, shown));
        }

        game.advance(200.0, f64::from(tick) * 200.0).unwrap();
    }

    println!("kind: tick, sizes: {found:?}");
    // planes show in each size; helicopters, sailboats and trains only in the largest
    for (kind, sizes) in [
        (1, [true; 3]),
        (2, [false, false, true]),
        (9, [false, false, true]),
        (10, [false, false, true]),
        (11, [false, false, true]),
    ] {
        assert_eq!(found[&kind].1, sizes, "kind {kind}");
    }
}
