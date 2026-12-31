//! Events, saved cities and new cities: what stage 4 of `docs/web-port` adds.

use sc2k_render::Rect;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::value::Value;
use sc2k_web::events::{Event, Kind, MOST_WAITING};
use sc2k_web::files;
use sc2k_web::founding::{Draft, Terrain};
use sc2k_web::game::Game;
use sc2k_web::save;
use sc2k_web::screen::Screen;
use sc2k_web::tools::{Reason, Request, State};
use std::collections::BTreeMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;

const TICK: f64 = 200.0;
const CHEETAH: i64 = 4;
const SMALL: usize = 0;
const SWALLOW: i64 = 5;
const DAYS_PER_YEAR: i64 = 300;
const TERRAIN: Terrain = Terrain {
    ocean: false,
    river: true,
    hills: 12,
    water: 5,
    trees: 15,
};
const ARMY: i64 = 2;
const AGE: usize = 3;
const QUESTION: usize = 9;
const DISASTER: usize = 10;

fn fixture() -> Vec<u8> {
    files::read(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../../game/tests/fixtures/cities/generated-128.SC2")).unwrap()
}

fn city() -> Game {
    let mut game = Game::open(&fixture(), 1).unwrap();
    game.set_speed(CHEETAH).unwrap();

    game
}

fn number(game: &Game, at: usize) -> i64 {
    game.status()[at] as i64
}

/// A city with a clock, which answers each question.
struct Run {
    game: Game,
    now: f64,
}

impl Run {
    fn tick(&mut self) {
        self.now += TICK;
        self.game.advance(TICK, self.now).unwrap();
    }

    fn answer(&mut self) {
        while number(&self.game, QUESTION) != 0 {
            self.game.answer(false).unwrap();
        }
    }

    fn days(&mut self, days: i64) -> Vec<Event> {
        let last = number(&self.game, AGE) + days;
        let mut events = Vec::new();

        while number(&self.game, AGE) < last {
            self.tick();
            self.answer();
            events.extend(take(&mut self.game).1);
        }

        events
    }
}

/// The dropped count and the events, read back from the numbers as the page reads them.
fn take(game: &mut Game) -> (i64, Vec<Event>) {
    let numbers: Vec<i64> = game.events.take().into_iter().map(|value| value as i64).collect();
    let kinds = [
        Kind::Notice,
        Kind::News,
        Kind::Sound,
        Kind::Effect,
        Kind::Center,
        Kind::Newspaper,
        Kind::GameOver,
        Kind::DisasterSlowed,
        Kind::Month,
        Kind::Question,
        Kind::DisasterStart,
        Kind::DisasterEnd,
        Kind::Tool,
        Kind::PowerShortage,
    ];
    let mut events = Vec::new();
    let mut rest = &numbers[1..];

    while let [kind, day, count, tail @ ..] = rest {
        let (values, after) = tail.split_at(*count as usize);
        events.push(Event {
            kind: kinds[*kind as usize - 1],
            day: *day,
            values: values.to_vec(),
        });
        rest = after;
    }

    assert!(rest.is_empty());

    (numbers[0], events)
}

fn of(events: &[Event], kind: Kind) -> Vec<Vec<i64>> {
    events
        .iter()
        .filter(|event| event.kind == kind)
        .map(|event| event.values.clone())
        .collect()
}

#[test]
fn the_events_follow_the_days() {
    let mut game = city();
    game.session.city.set_misc_u32(misc::AUTO_BUDGET, 0);
    let (first_year, first_month) = (game.session.city.current_year(), game.session.city.current_month());
    let mut run = Run { game, now: 0.0 };
    let events = run.days(2 * DAYS_PER_YEAR);

    let months = of(&events, Kind::Month);
    assert_eq!(months.len(), 24);
    for (step, month) in months.iter().enumerate() {
        let month_number = first_month + step as i64;
        assert_eq!(*month, [first_year + month_number / 12, month_number % 12 + 1]);
    }

    assert_eq!(of(&events, Kind::Question), [[1], [1]], "the annual budget");
    // the original writes at least one story each month
    assert!(of(&events, Kind::News).len() >= 24);
    assert!(!of(&events, Kind::Sound).is_empty());
    assert!(events.is_sorted_by_key(|event| event.day));
    assert_eq!(take(&mut run.game), (0, Vec::new()), "a second look finds nothing");
}

#[test]
fn a_late_page_loses_the_oldest_events() {
    let mut game = city();
    game.session.city.set_misc_u32(misc::NO_DISASTERS, 1);
    let mut now = 0.0;

    while number(&game, AGE) < 20 * DAYS_PER_YEAR {
        now += TICK;
        game.advance(TICK, now).unwrap();
        game.answer(false).ok();
    }

    let (dropped, events) = take(&mut game);
    assert!(dropped > 0);
    assert!(events.len() <= 2 * MOST_WAITING);
    let last = events.iter().rfind(|event| event.kind == Kind::Month).unwrap();
    assert_eq!(last.values, [game.session.city.current_year(), game.session.city.current_month()]);
}

#[test]
fn a_disaster_starts_and_ends() {
    let mut game = city();
    game.set_speed(SWALLOW).unwrap();
    game.session.city.set_misc_u32(misc::NO_DISASTERS, 0);
    game.session.engine.day.pending_disaster_type = 1;
    game.session.engine.day.pending_disaster_point = Vec2i::new(64, 64);
    let mut run = Run { game, now: 0.0 };
    let events = run.days(200);

    assert_eq!(of(&events, Kind::DisasterStart)[0][0], 1);
    assert_eq!(of(&events, Kind::DisasterSlowed).len(), 1);
    assert_eq!(of(&events, Kind::DisasterEnd)[0], [1]);
    assert_eq!(of(&events, Kind::Newspaper)[0], [0]);
    assert!(
        of(&events, Kind::Sound).iter().any(|sound| sound[..2] == [507, -1]),
        "the fire loops"
    );
    assert!(of(&events, Kind::Sound).iter().any(|sound| sound[0] == 0), "the loop stops");
}

#[test]
fn a_poor_city_ends() {
    let mut game = city();
    game.session.city.set_funds(-200_000);
    let mut run = Run { game, now: 0.0 };
    let mut events = Vec::new();

    while number(&run.game, QUESTION) != 4 {
        run.tick();
        events.extend(take(&mut run.game).1);
    }

    let ends = of(&events, Kind::GameOver);
    assert!(ends.len() == 1 && ends[0][0] == 1 && ends[0][1] < -100_000 && ends[0][2] == 512);

    // the end stays an end
    let bytes = run.game.save().unwrap();
    let state = run.game.save_state(&bytes);
    let (again, restored) = Game::resume(&bytes, &state, 1).unwrap();
    assert!(restored);
    assert_eq!(again.status()[..13], run.game.status()[..13]);
}

/// Save `run`, open the save, and play both on. They must stay equal.
fn play_on(run: &mut Run, ticks: usize, name: &str) {
    let bytes = run.game.save().unwrap();
    let state = run.game.save_state(&bytes);
    let (game, restored) = Game::resume(&bytes, &state, 99).unwrap();
    assert!(restored, "{name}");
    let mut other = Run { game, now: 0.0 };
    // a page that starts again also starts its clock again
    run.game.session.engine.day.traffic_news_deadline_msec = 0;
    run.game.events.take();
    assert_eq!(run.game.session.engine, other.game.session.engine, "{name}");
    assert_eq!(run.game.session.speed, other.game.session.speed, "{name}");
    let saved = other.game.save().unwrap();
    assert!(saved == bytes, "{name}: the same file again");
    assert!(other.game.save_state(&saved) == state, "{name}: the same state again");

    for tick in 0..ticks {
        run.tick();
        other.tick();
        assert_eq!(run.game.status()[..13], other.game.status()[..13], "{name}, tick {tick}");
        run.answer();
        other.answer();
        assert_eq!(take(&mut run.game), take(&mut other.game), "{name}, tick {tick}");
    }

    let bytes = run.game.save().unwrap();
    assert!(bytes == other.game.save().unwrap(), "{name}: the same city later");
    assert!(
        run.game.save_state(&bytes) == other.game.save_state(&bytes),
        "{name}: the same state later"
    );
}

#[test]
fn a_resumed_city_goes_on_the_same() {
    let mut run = Run { game: city(), now: 0.0 };

    for steps in [1, 13, 40] {
        run.days(steps);
        play_on(&mut run, 60, "days");
    }
}

#[test]
fn a_resumed_disaster_goes_on_the_same() {
    let mut running = 0;

    for disaster in 1..=18 {
        let mut game = city();
        let point = game
            .session
            .with_engine(|engine| engine.menu_disaster_point(disaster, Vec2i::new(64, 64)));
        let started = game.session.with_engine(|engine| engine.start_disaster(disaster, point));
        let Value::Object(_, fields) = &started else { panic!() };
        assert!(fields.contains(&("ok", Value::Bool(true))), "{disaster}");
        let mut run = Run { game, now: 0.0 };
        run.tick();
        // some are over at once
        running += i64::from(number(&run.game, DISASTER) == disaster);
        play_on(&mut run, 150, &format!("disaster {disaster}"));
    }

    assert!(running >= 12, "{running}");
}

#[test]
fn a_resumed_question_waits_for_its_answer() {
    let mut game = city();
    game.session.city.set_misc_u32(misc::AUTO_BUDGET, 0);
    // the next milestone brings the offer of a military base
    game.session.city.set_misc_u32(misc::PROGRESSION, 3);
    game.session.engine.forced_military_base_type = ARMY;
    let mut run = Run { game, now: 0.0 };
    let mut asked = [0; 4];

    while asked[1] == 0 || asked[3] == 0 {
        // the milestones read this once in a month
        run.game.session.city.set_misc_u32(misc::NORMAL_POPULATION, 70_000);
        run.tick();
        assert!(run.now < 400.0 * TICK, "asked: {asked:?}");

        loop {
            let question = number(&run.game, QUESTION) as usize;

            if question == 0 {
                break;
            }

            asked[question] += 1;
            play_on(
                &mut Run {
                    game: copy(&mut run.game),
                    now: run.now,
                },
                30,
                &format!("question {question}"),
            );
            run.game.answer(true).unwrap();
        }
    }
}

fn copy(game: &mut Game) -> Game {
    let bytes = game.save().unwrap();
    let state = game.save_state(&bytes);

    Game::resume(&bytes, &state, 1).unwrap().0
}

#[test]
fn a_state_of_another_file_changes_nothing() {
    let mut run = Run { game: city(), now: 0.0 };
    run.days(30);
    let bytes = run.game.save().unwrap();
    let state = run.game.save_state(&bytes);
    let mut broken = state.clone();
    broken[40] ^= 1;
    let fixture = fixture();

    for (city, state) in [
        (&bytes, &broken[..]),
        (&bytes, &state[..state.len() - 8]),
        (&bytes, &state[..5]),
        (&bytes, &[]),
        (&fixture, &state[..]),
    ] {
        let (mut resumed, restored) = Game::resume(city, state, 7).unwrap();
        assert!(!restored);
        let mut opened = Game::open(city, 7).unwrap();
        assert!(resumed.save().unwrap() == opened.save().unwrap());
        assert_eq!(resumed.session.engine, opened.session.engine);
    }
}

#[test]
fn a_saved_file_opens_as_the_same_file() {
    let mut run = Run { game: city(), now: 0.0 };

    for _ in 0..30 {
        run.days(7);
        let first = run.game.save().unwrap();
        let second = Game::open(&first, 5).unwrap().save().unwrap();
        let third = Game::open(&second, 5).unwrap().save().unwrap();
        assert!(second == third);
        // opening a file scans the power and the water again, which are flags of the tiles
        let changed = changed_chunks(&first, &second);
        assert!(
            changed.iter().all(|(id, _)| id == "XBIT"),
            "day {}: {changed:?}",
            number(&run.game, AGE)
        );
    }
}

/// The chunks that differ, with the count of bytes.
fn changed_chunks(first: &[u8], second: &[u8]) -> Vec<(String, usize)> {
    let [first, second] = [first, second].map(|bytes| save::read(bytes).unwrap());

    first
        .chunks
        .iter()
        .zip(&second.chunks)
        .map(|(a, b)| (a.id.clone(), a.decoded.iter().zip(&b.decoded).filter(|(a, b)| a != b).count()))
        .filter(|(_, count)| *count > 0)
        .collect()
}

#[test]
fn a_summary_reads_the_file_only() {
    let mut run = Run { game: city(), now: 0.0 };
    run.days(40);
    let bytes = run.game.save().unwrap();
    let summary = save::summary(&bytes).unwrap();
    let status = run.game.status();
    assert_eq!(summary[..4], [status[0], status[1], status[5], status[4]]);
    let name: String = summary[save::SUMMARY_VALUES..].iter().map(|code| *code as u8 as char).collect();
    assert_eq!(name, run.game.session.city_name());
}

/// Small deterministic draws for broken files.
struct Draws(u64);

impl Draws {
    fn next(&mut self, limit: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);

        ((self.0 >> 33) % limit as u64) as usize
    }
}

#[test]
fn broken_files_give_an_error() {
    let good = fixture();
    let mut draws = Draws(1);

    for bytes in [
        &b""[..],
        b"FORM",
        b"not a city",
        b"PK\x03\x04",
        &[0; 100_000],
        &good[1..],
        &good[..good.len() - 1],
    ] {
        assert!(Game::open(bytes, 1).is_err());
        assert!(save::summary(bytes).is_err());
    }

    for _ in 0..200 {
        let end = draws.next(good.len());
        assert!(Game::open(&good[..end], 1).is_err(), "cut at {end}");
    }

    // each chunk that the city needs, taken out
    let document = save::read(&good).unwrap();
    for missing in &document.chunks {
        let mut copy = document.clone();
        copy.chunks.retain(|chunk| chunk.id != missing.id);
        let bytes = copy.serialize(true).unwrap().bytes;
        let needed = !["CNAM", "TEXT"].contains(&missing.id.as_str());
        assert_eq!(Game::open(&bytes, 1).is_err(), needed, "{}", missing.id);
    }
}

/// Files of the right shape with wrong contents: they may open, but never panic.
#[test]
#[ignore = "takes minutes; docs/web-port/stage4/run_checks.sh runs it"]
fn damaged_contents_do_not_panic() {
    let document = save::read(&fixture()).unwrap();
    let pack = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packs/standalone-graphics/graphics");
    let art = files::masters(&pack).unwrap().into_art();
    let mut draws = Draws(2);
    let mut opened = 0;
    let mut panics: BTreeMap<String, usize> = BTreeMap::new();

    for round in 0..300 {
        let mut copy = document.clone();
        let at = draws.next(copy.chunks.len());
        let chunk = &mut copy.chunks[at];
        let id = chunk.id.clone();
        let mut data = chunk.decoded.clone();
        let count = [1, 10, 1000, data.len()][round % 4];

        for _ in 0..count {
            let place = draws.next(data.len());
            data[place] = [draws.next(256) as u8, 0xff, 0][round % 3];
        }

        chunk.set_decoded(data);
        let bytes = copy.serialize(true).unwrap().bytes;
        let outcome = catch_unwind(AssertUnwindSafe(|| {
            save::summary(&bytes).ok();

            if let Ok(mut game) = Game::open(&bytes, 1) {
                opened += 1;
                let edge = Rect::new(0, 0, 1040, 736);
                // a wrong tile may have no picture: that is an error, not a panic
                let mut screen = Screen::new(&game.session.city, &art, SMALL, round % 2 == 1).ok();

                if let Some(screen) = &mut screen {
                    screen.paint(edge, 0).ok();
                }

                game.set_speed(CHEETAH).unwrap();

                for tick in 1..60 {
                    if game.advance(TICK, f64::from(tick) * TICK).is_err() {
                        break;
                    }

                    game.answer(false).ok();
                }

                if let Some(screen) = &mut screen {
                    screen.sync(&game.session.city, &art, 1, true).ok();
                    screen.paint(edge, 0).ok();
                }
            }
        }));

        if outcome.is_err() {
            *panics.entry(format!("{id} {count}")).or_default() += 1;
        }
    }

    assert!(panics.is_empty() && opened > 200, "{opened}, {panics:?}");
}

#[test]
fn the_same_settings_make_the_same_city() {
    let found = |terrain, seed| {
        let mut game = Draft::new(terrain, seed).unwrap().found(1, 1900, "Port", "").unwrap();
        let bytes = game.save().unwrap();
        let state = game.save_state(&bytes);

        (bytes, state)
    };
    let first = found(TERRAIN, 5);
    assert!(first == found(TERRAIN, 5));

    let changes: [Terrain; 5] = [
        Terrain { ocean: true, ..TERRAIN },
        Terrain { river: false, ..TERRAIN },
        Terrain { hills: 40, ..TERRAIN },
        Terrain { water: 40, ..TERRAIN },
        Terrain { trees: 40, ..TERRAIN },
    ];
    let ground = |bytes: &[u8]| {
        let document = save::read(bytes).unwrap();
        ["ALTM", "XTER", "XBLD", "XBIT"].map(|id| document.payload(id).to_vec())
    };
    let first = ground(&first.0);

    for terrain in changes {
        assert!(first != ground(&found(terrain, 5).0), "{terrain:?}");
    }

    for seed in [0, 4, 6, u64::from(u32::MAX), 1 << 52] {
        assert!(first != ground(&found(TERRAIN, seed).0), "{seed}");
    }

    assert!(Draft::new(Terrain { hills: 48, ..TERRAIN }, 1).is_err());
    assert!(Draft::new(Terrain { trees: -1, ..TERRAIN }, 1).is_err());
}

#[test]
fn a_new_city_keeps_its_settings() {
    let draft = Draft::new(TERRAIN, 9).unwrap();

    for (difficulty, funds) in [(1, 20_000), (2, 10_000), (3, 10_000)] {
        for year in [1900, 1950, 2000, 2050] {
            let mut game = draft.found(difficulty, year, "  Port みなと 1 ", "みなと").unwrap();
            let bytes = game.save().unwrap();
            let summary = save::summary(&bytes).unwrap();
            let name: String = summary[save::SUMMARY_VALUES..].iter().map(|code| *code as u8 as char).collect();
            assert_eq!(summary[..5], [year as f64, 1.0, 0.0, f64::from(funds), difficulty as f64]);
            assert_eq!(name, "Port  1");
            assert_eq!(of(&take(&mut game).1, Kind::Newspaper), [[0]]);
        }
    }

    let mut game = draft.found(1, 1900, "みなと市", "").unwrap();
    assert_eq!(
        save::summary(&game.save().unwrap()).unwrap().len(),
        save::SUMMARY_VALUES + "New City".len()
    );
    assert!(draft.found(0, 1900, "", "").is_err());
    assert!(draft.found(1, 1901, "", "").is_err());
}

#[test]
fn a_new_city_grows() {
    let mut game = Draft::new(TERRAIN, 3).unwrap().found(1, 1900, "", "").unwrap();
    let edge = game.session.city.map_size;
    // a coal plant, a road, homes, shops and industry along it, and a power line that crosses it
    let requests = |at: i64| {
        [
            (38, [1, 2, 1, 2]),
            (72, [0, 5, 15, 5]),
            (108, [4, 1, 9, 3]),
            (120, [10, 1, 12, 3]),
            (132, [4, 6, 11, 9]),
            (36, [4, 4, 12, 4]),
            (36, [12, 5, 12, 6]),
        ]
        .map(|(tool, [x0, y0, x1, y1])| Request {
            tool,
            start: Vec2i::new(at % edge + x0, at / edge + y0),
            finish: Vec2i::new(at % edge + x1, at / edge + y1),
            bridge: -1,
            connection: -1,
            underground: false,
            stairs: false,
        })
    };
    let mut fits = |request: &Request| {
        let plan = game.plan(request).unwrap();

        plan.state == State::Ready && plan.tiles.iter().all(|tile| tile.reason == Reason::None)
    };
    let place = (0..edge * edge).find(|at| requests(*at).iter().all(&mut fits)).unwrap();

    for request in requests(place) {
        let before = game.session.city.funds();
        let plan = game.build(&request).unwrap();
        assert!(plan.cost > 0);
        assert_eq!(before - plan.cost, game.session.city.funds());
    }

    let mut run = Run { game, now: 0.0 };
    run.game.set_speed(CHEETAH).unwrap();
    let events = run.days(400);
    assert_eq!(of(&events, Kind::Month).len(), 16);
    assert!(run.game.session.city.population() > 0);
    play_on(&mut run, 50, "a new city");
}
