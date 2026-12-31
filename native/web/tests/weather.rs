//! The number of the weather, as the upstream simulation keeps it. The lines
//! that this prints are the reference of `docs/web-port/stage7/check_small.cjs`.

use sc2k_sim::sim::bytes::read_u32_be;
use sc2k_sim::sim::growth::aftermath::WEATHER_NAMES;
use sc2k_web::game::Game;
use sc2k_web::{files, statistics};
use std::path::Path;

const TICK: f64 = 200.0;
const CHEETAH: i64 = 4;
const AGE: usize = 3;
const QUESTION: usize = 9;
const DAYS: i64 = 1500;
const DAYS_PER_MONTH: i64 = 25;
/// `MISC` keeps the weather here.
const WEATHER: i64 = 0x6c;

#[test]
fn the_weather_is_that_of_the_city_data() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    game.set_speed(CHEETAH).unwrap();
    let (mut now, mut before, mut seen) = (0.0, -1.0, 0);
    let first = game.status()[AGE] as i64;

    while (game.status()[AGE] as i64) < first + DAYS {
        while game.status()[QUESTION] != 0.0 {
            game.answer(false).unwrap();
        }

        let city = &game.session.city;
        let weather = statistics::weather(city);
        assert_eq!(weather as i64, read_u32_be(&city.misc.data, WEATHER));
        assert!((weather as usize) < WEATHER_NAMES.len());

        if weather != before {
            let age = city.age_in_days();
            println!("weather {age} {} {weather}", age % DAYS_PER_MONTH);
            (before, seen) = (weather, seen + 1);
        }

        now += TICK;
        game.advance(TICK, now).unwrap();
    }

    assert!(seen > 10, "{seen} changes");
}
