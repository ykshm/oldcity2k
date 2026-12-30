//! The open city and its clock. The page passes the time of each frame, and
//! every value that it shows is a number.

use sc2k_game::session::Session;
use sc2k_game::speed::{AFRICAN_SWALLOW, PAUSED};
use sc2k_sim::formats::document::Document;
use sc2k_sim::sim::economy::budget;
use sc2k_sim::sim::ids::city_calendar::{DAYS_PER_MONTH, DAYS_PER_YEAR};
use std::path::PathBuf;

pub const STATUS_VALUES: usize = 16;

pub struct Game {
    pub session: Session,
    /// The base ticks, days and disaster ticks of the last `advance`.
    steps: [usize; 3],
}

impl Game {
    /// Open the bytes of a city file. `seed` seeds the simulation random.
    pub fn open(bytes: &[u8], seed: i64) -> Result<Self, String> {
        let document = Document::parse(bytes)?;

        Ok(Self {
            session: Session::from_document(document, PathBuf::new(), seed),
            steps: [0; 3],
        })
    }

    /// Let `delta_msec` pass at the game speed. `now_msec` is any clock that
    /// does not run backward.
    pub fn advance(&mut self, delta_msec: f64, now_msec: f64) -> Result<(), String> {
        let result = self.session.advance(delta_msec, now_msec as i64, false);
        self.steps = [result.base_ticks as usize, result.day_results.len(), result.disaster_results.len()];

        checked(result.ok, result.error)
    }

    /// Pause, Turtle, Llama, Cheetah or African Swallow: 1 to 5. The faster
    /// speed that Reticulating Splines adds is not offered.
    pub fn set_speed(&mut self, speed: i64) -> Result<(), String> {
        let known = (PAUSED..=AFRICAN_SWALLOW).contains(&speed) && self.session.set_speed(speed);

        checked(known, "The speed must be 1 to 5".into())
    }

    /// The question that stops the clock: 0 none, 1 the annual budget, 2 the
    /// offer of a military base, 3 the notice after it, 4 the end of the game or
    /// of a scenario.
    fn question(&self) -> i64 {
        match self.session.engine.pending_interaction.as_str() {
            "annual_budget" => 1,
            "military_proposal" => 2,
            "military_notice" => 3,
            _ => i64::from(self.session.speed.interaction_blocked) * 4,
        }
    }

    /// Answer the question. `accept` takes the military base; the budget keeps
    /// its rates.
    pub fn answer(&mut self, accept: bool) -> Result<(), String> {
        let question = self.question();
        let funding = budget::funding_values(&self.session.city);
        let automatic = self.session.city.auto_budget_enabled();
        let result = self.session.with_speed(|speed| match question {
            1 => speed.resolve_annual_budget(&funding, automatic),
            2 => speed.resolve_military_proposal(accept),
            3 => speed.resolve_military_notice(),
            _ => {
                speed.acknowledge_game_over();
                Default::default()
            }
        });
        self.session.revision += 1;
        self.session.map_revision += 1;

        checked(matches!(question, 0 | 4) || result.ok, result.error)
    }

    /// The numbers that the page shows. `web/src/engine.ts` names them.
    pub fn status(&self) -> [f64; STATUS_VALUES] {
        let city = &self.session.city;
        let age = city.age_in_days();
        let [ticks, days, disaster_ticks] = self.steps.map(|steps| steps as i64);

        [
            city.current_year(),
            city.current_month(),
            age % DAYS_PER_YEAR % DAYS_PER_MONTH + 1,
            age,
            city.funds(),
            city.population(),
            self.session.speed.speed,
            city.map_size,
            city.compass_rotation(),
            self.question(),
            self.session.engine.active_disaster_type,
            i64::from(self.session.speed.terminal_blocked),
            i64::from(city.auto_budget_enabled()),
            ticks,
            days,
            disaster_ticks,
        ]
        .map(|value| value as f64)
    }

    /// The bytes of the city as a file.
    pub fn save(&mut self) -> Result<Vec<u8>, String> {
        self.session.sync_document();

        Ok(self.session.document.serialize(false)?.bytes)
    }
}

fn checked(ok: bool, error: String) -> Result<(), String> {
    if ok { Ok(()) } else { Err(error) }
}
