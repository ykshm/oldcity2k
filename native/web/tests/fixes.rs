//! The repairs of `sc2k_web::FIXES` in the web version. Each one is tested on
//! and off in the simulation. Refer to docs/web-port/fixes-core.md.

use sc2k_sim::sim::bytes::write_u16_be;
use sc2k_sim::sim::city::CHUNK_IDS;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids as tiles;
use sc2k_sim::sim::ids::sc2microsim_layout as facility;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::ids::sc2zone_layout as zone;
use sc2k_sim::sim::tools::commands::building::footprint;
use sc2k_sim::sim::tools::set_corners;
use sc2k_web::events::Kind;
use sc2k_web::files;
use sc2k_web::game::Game;
use sc2k_web::tools::{Reason, Request, State};
use std::path::Path;

const EDGE: i64 = 128;
const PLENTY: i64 = 50_000_000;
const DEMOLISH: i64 = 0;
const TUNNEL: i64 = 74;
const PRISON: i64 = 159;
const CHEETAH: i64 = 4;
/// The notice at the start of a launch.
const LAUNCH_START: i64 = 529;

fn game() -> Game {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    game.set_speed(1).unwrap();
    game.session.city.set_funds(PLENTY);
    game.session.city.set_misc_u32(misc::GRANTED_REWARDS, 0x1ff);

    for invention in 0..17 {
        game.session
            .city
            .set_misc_u32(misc::INVENTION_YEARS + invention * misc::WORD_SIZE, 0);
    }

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

fn places() -> impl Iterator<Item = Vec2i> {
    (0..EDGE * EDGE).map(|at| Vec2i::new(at / EDGE, at % EDGE))
}

fn chunks(game: &Game) -> Vec<Vec<u8>> {
    CHUNK_IDS
        .iter()
        .filter_map(|id| game.session.city.chunk(id))
        .map(|chunk| chunk.data.clone())
        .collect()
}

#[test]
fn a_protest_keeps_its_tree() {
    let mut game = game();
    let trees: Vec<Vec2i> = places()
        .filter(|at| (tiles::TREE_FIRST..=tiles::TREE_LAST).contains(&game.session.city.building_id(at.x, at.y)))
        .take(400)
        .collect();
    let mut protests = 0;

    for at in &trees {
        let request = request(DEMOLISH, *at, *at);
        let (tree, funds) = (game.session.city.building_id(at.x, at.y), game.session.city.funds());
        let plan = game.plan(&request).unwrap();
        // the plan does not tell whether there will be a protest
        assert_eq!((plan.state, plan.cost, plan.tiles[0].value), (State::Ready, 1, tiles::EMPTY));
        let built = game.build(&request).unwrap();
        let after = game.session.city.building_id(at.x, at.y);
        assert_eq!(
            (built.state, built.cost, built.tiles[0].value, funds - game.session.city.funds()),
            (State::Ready, 1, after, 1)
        );

        if built.notice == Reason::Protest {
            protests += 1;
            assert_eq!((after, built.sounds.as_slice()), (tree, &[512][..]));
            // the undo gives the dollar and the draw back
            assert!(game.undo());
            assert_eq!(game.session.city.funds(), funds);
            assert_eq!(game.build(&request).unwrap().notice, Reason::Protest);
        } else {
            assert_eq!(after, tiles::EMPTY);
        }
    }

    println!("{protests} protests of {}", trees.len());
    assert!((5..60).contains(&protests));
}

/// One home counts at 8 tiles from the prison on every side, and not at 9.
#[test]
fn the_plan_and_the_command_count_the_same_homes() {
    let mut game = game();

    for zones in &mut game.session.city.xzon.data {
        *zones &= zone::CORNERS_MASK as u8;
    }

    let at = places()
        .filter(|at| (20..100).contains(&at.x) && (20..100).contains(&at.y))
        .find(|at| game.plan(&request(PRISON, *at, *at)).unwrap().state == State::Ready)
        .unwrap();
    let site = footprint(at, 4);
    let (first, last) = (site.position, site.end() - Vec2i::new(1, 1));
    let request = request(PRISON, at, at);

    for (reach, counted) in [(8, 1), (9, 0)] {
        for home in [
            Vec2i::new(first.x - reach, at.y),
            Vec2i::new(last.x + reach, at.y),
            Vec2i::new(at.x, first.y - reach),
            Vec2i::new(at.x, last.y + reach),
        ] {
            let index = game.session.city.index_of(home.x, home.y) as usize;
            game.session.city.xzon.data[index] |= zone::LIGHT_RESIDENTIAL as u8;
            assert_eq!(game.plan(&request).unwrap().residents, counted, "{at:?} {home:?}");
            // one of 200 draws refuses, if the command counts the home
            let refused = (0..4000).any(|_| {
                let refused = game.build(&request).unwrap().reason == Reason::Residents;
                assert!(refused || game.undo());
                game.session.randoms.lfsr.next_word();
                refused
            });
            assert_eq!(refused, counted == 1, "{at:?} {home:?}");
            game.session.city.xzon.data[index] &= zone::CORNERS_MASK as u8;
        }
    }
}

/// Every underground demolition that costs money changes more than the money.
#[test]
fn an_underground_demolition_that_changes_nothing_is_free() {
    let mut game = game();
    let tunnels = places()
        .step_by(5)
        .filter(|at| game.build(&request(TUNNEL, *at, *at)).unwrap().state == State::Ready)
        .take(5)
        .count();
    assert!(tunnels > 0);
    game.session.city.set_funds(PLENTY);
    let (mut paid, mut free) = (0, 0);

    for at in places() {
        let mut request = request(DEMOLISH, at, at);
        request.underground = true;
        let before = chunks(&game);
        let plan = game.plan(&request).unwrap();
        let built = game.build(&request).unwrap();
        assert_eq!((built.state, built.cost), (plan.state, plan.cost));

        if built.state == State::Ready {
            assert_eq!(PLENTY - game.session.city.funds(), 1);
            game.session.city.set_funds(PLENTY);
            assert!(chunks(&game) != before, "{at:?} cost money and changed nothing");
            paid += 1;
        } else {
            assert!(chunks(&game) == before, "{at:?}");
            free += 1;
        }
    }

    println!("{paid} paid, {free} free");
    assert!(paid > 0 && free > 0);
}

/// 320 launch arcologies leave, of which 140 have a record. The notice tells
/// the whole payment.
#[test]
fn a_launch_pays_each_arcology() {
    const SITES: i64 = 320;
    let mut game = game();
    let city = &mut game.session.city;

    for id in ["XBLD", "XTER", "XZON", "XUND", "XBIT", "XTXT", "XMIC", "XTHG"] {
        city.chunk_mut(id).unwrap().data.fill(0);
    }

    for tile in 0..256 {
        city.set_misc_u32(misc::TILE_COUNTS + tile * misc::WORD_SIZE, 0);
    }

    city.set_misc_u32(misc::TILE_COUNTS, EDGE * EDGE - SITES * 16);
    city.set_misc_u32(misc::TILE_COUNTS + tiles::LAUNCH_ARCOLOGY * misc::WORD_SIZE, SITES * 16);
    let rotation = city.compass_rotation();

    for site in 0..SITES {
        let origin = Vec2i::new(site / 32 * 4, site % 32 * 4);

        for at in places().take(16).map(|at| origin + Vec2i::new(at.y / 4, at.y % 4)) {
            city.xbld.data[(at.x * EDGE + at.y) as usize] = tiles::LAUNCH_ARCOLOGY as u8;
        }

        set_corners(&mut city.xzon.data, origin, 4, rotation, EDGE);
    }

    for record in 10..150 {
        let offset = record * facility::RECORD_SIZE;
        city.xmic.data[offset as usize] = tiles::LAUNCH_ARCOLOGY as u8;
        write_u16_be(&mut city.xmic.data, offset + 2, 65);
        write_u16_be(&mut city.xmic.data, offset + 4, 60000);
    }

    game.allow_disasters(false);
    game.set_budget(None, true).unwrap();
    game.set_speed(CHEETAH).unwrap();
    let mut told = None;
    let mut now = 0.0;

    while told.is_none() {
        now += 200.0;
        assert!(now < 400_000.0, "no launch in {} days", game.session.city.age_in_days());
        game.events.take();
        let funds = game.session.city.funds();
        game.advance(200.0, now).unwrap();
        told = game
            .events
            .iter()
            .find(|event| event.kind == Kind::Notice && event.values[0] == LAUNCH_START)
            .map(|event| (event.values[1], game.session.city.funds() - funds));
    }

    let (amount, gained) = told.unwrap();
    println!("the notice tells {amount}, and the funds changed by {gained}");
    assert_eq!(amount, SITES * 100_000);
    // the budget of the month comes in the same step
    assert!((gained - amount).abs() < 1_000_000);
}

/// A resumed city keeps the repairs, and its file does not hold them.
#[test]
fn a_resumed_city_keeps_the_repairs() {
    let mut first = game();
    let city = first.save().unwrap();
    let state = first.save_state(&city);
    let (resumed, restored) = Game::resume(&city, &state, 1).unwrap();
    assert!(restored);
    assert_eq!(resumed.session.city.fixes, sc2k_web::FIXES);
    assert_eq!(sc2k_web::open_city(&city).unwrap().fixes, Default::default());
}
