//! The open city and its clock. The page passes the time of each frame, and
//! every value that it shows is a number.

use crate::events::{self, Events, Kind};
use crate::painter::ALL_ALTITUDES;
use crate::query;
use crate::save;
use crate::tools::{self, Connection, Plan, Request, State};
use sc2k_game::session::Session;
use sc2k_game::speed::{AFRICAN_SWALLOW, PAUSED};
use sc2k_game::values::{ints, items};
use sc2k_sim::sim::economy::budget;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids::DEVELOPED_FIRST;
use sc2k_sim::sim::ids::city_calendar::{DAYS_PER_MONTH, DAYS_PER_YEAR};
use sc2k_sim::sim::ids::sc2misc_layout;
use sc2k_sim::sim::overlay;
use sc2k_sim::sim::value::ToValue;
use sc2k_view::snapshot::painter_city;
use std::path::PathBuf;

/// The edge of the window of `Game::center`, in tiles.
const CENTER_WINDOW: i32 = 15;
/// The facility layer of the mayor's house: its query counts the approval anew.
const MAYOR_HOUSE_FACILITY: i64 = 111;
/// The status messages of the original: 15 needs, one that is not used, and 3 storms.
const FIRST_ADVICE: i64 = 265;
const LAST_ADVICE: i64 = 283;
pub const STATUS_VALUES: usize = 20;

pub struct Game {
    pub session: Session,
    pub events: Events,
    /// The base ticks, days and disaster ticks of the last `advance`.
    steps: [usize; 3],
    last_build: Option<LastBuild>,
}

/// What the undo of the last edit needs besides `Session::undo`.
struct LastBuild {
    connection: Connection,
    /// The stored speed. A new speed changes the city data, but not the edit.
    speed: i64,
}

impl Game {
    /// Open the bytes of a city file. `seed` seeds the simulation random.
    pub fn open(bytes: &[u8], seed: i64) -> Result<Self, String> {
        Ok(Self::new(Session::from_document(save::read(bytes)?, PathBuf::new(), seed)))
    }

    /// A game of a session that just opened.
    pub fn new(mut session: Session) -> Self {
        // the original checks what the city needs when it opens
        session.with_engine(|engine| engine.refresh_city_status());

        Self {
            session,
            events: Events::default(),
            steps: [0; 3],
            last_build: None,
        }
    }

    /// Open a city file with the state that `save_state` made beside it. A state
    /// of another file leaves the city as `open` makes it, and gives false.
    pub fn resume(bytes: &[u8], state: &[u8], seed: i64) -> Result<(Self, bool), String> {
        let mut game = Self::open(bytes, seed)?;
        let restored = save::restore(&mut game.session, bytes, state);

        Ok((game, restored))
    }

    /// Let `delta_msec` pass at the game speed. `now_msec` is any clock that
    /// does not run backward.
    pub fn advance(&mut self, delta_msec: f64, now_msec: f64) -> Result<(), String> {
        let before = self.session.city.age_in_days();
        let result = self.session.advance(delta_msec, now_msec as i64, false);
        self.events.months(before, &self.session.city);
        self.events.record(&result, &self.session.city);
        self.steps = [result.base_ticks as usize, result.day_results.len(), result.disaster_results.len()];

        if self.steps[1..] != [0, 0] {
            self.last_build = None;
        }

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
        match events::question(&self.session.engine.pending_interaction) {
            0 => i64::from(self.session.speed.interaction_blocked) * 4,
            question => question,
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
        self.events.record(&result, &self.session.city);
        self.session.revision += 1;
        self.session.map_revision += 1;
        self.last_build = None;

        checked(matches!(question, 0 | 4) || result.ok, result.error)
    }

    /// The numbers that the page shows. `web/src/engine.ts` names them.
    pub fn status(&self) -> [f64; STATUS_VALUES] {
        let city = &self.session.city;
        let age = city.age_in_days();
        let [ticks, days, disaster_ticks] = self.steps.map(|steps| steps as i64);
        // homes, commerce and industry: three words, as CityState.rci_demand reads them
        let advice = self.session.engine.day.city_status_resource_id;
        let [homes, commerce, industry] = [0, 4, 8].map(|at| city.misc_i32(sc2misc_layout::DEMAND + at));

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
            homes,
            commerce,
            industry,
            if (FIRST_ADVICE..=LAST_ADVICE).contains(&advice) {
                advice - FIRST_ADVICE + 1
            } else {
                0
            },
        ]
        .map(|value| value as f64)
    }

    /// The tile where the city is densest: the middle of the window with the
    /// most developed tiles, or of the map without any.
    pub fn center(&self) -> [i32; 2] {
        let city = &self.session.city;
        let edge = city.map_size as i32;
        let maps = painter_city(city, ALL_ALTITUDES);
        let width = edge as usize + 1;
        // the developed tiles left of and above each corner
        let mut sums = vec![0; width * width];

        for x in 0..edge as usize {
            for y in 0..edge as usize {
                let developed = i32::from(i64::from(maps.buildings[x * edge as usize + y]) >= DEVELOPED_FIRST);
                sums[(x + 1) * width + y + 1] = developed + sums[x * width + y + 1] + sums[(x + 1) * width + y] - sums[x * width + y];
            }
        }

        let mut best = (0, [edge / 2; 2]);

        for x in 0..=edge - CENTER_WINDOW {
            for y in 0..=edge - CENTER_WINDOW {
                let at = |x: i32, y: i32| sums[x as usize * width + y as usize];
                let (right, bottom) = (x + CENTER_WINDOW, y + CENTER_WINDOW);
                let count = at(right, bottom) - at(x, bottom) - at(right, y) + at(x, y);

                if count > best.0 {
                    best = (count, [x + CENTER_WINDOW / 2, y + CENTER_WINDOW / 2]);
                }
            }
        }

        best.1
    }

    /// What an edit would do. The city stays as it is.
    pub fn plan(&mut self, request: &Request) -> Result<Plan, String> {
        tools::plan(&mut self.session, request)
    }

    /// Make an edit. A request whose plan is not ready changes nothing.
    pub fn build(&mut self, request: &Request) -> Result<Plan, String> {
        let (plan, connection) = tools::build(&mut self.session, request)?;

        if plan.state == State::Ready {
            self.last_build = Some(LastBuild {
                connection,
                speed: self.session.city.simulation_speed(),
            });
        }

        Ok(plan)
    }

    /// True until the first day after an edit.
    pub fn can_undo(&self) -> bool {
        self.last_build.is_some() && self.session.undo.is_some()
    }

    /// Take the last edit back. False when the city changed since.
    pub fn undo(&mut self) -> bool {
        let (Some(last), Some(undo)) = (self.last_build.take(), self.session.undo.take()) else {
            return false;
        };
        let speed = self.session.city.simulation_speed();
        self.session.city.set_simulation_speed(last.speed);
        let undone = undo.apply(&mut self.session).is_ok();
        self.session.city.set_simulation_speed(speed);

        if undone && let Some(kind) = last.connection {
            self.session.with_engine(|engine| engine.change_connection_count(kind, -1));
        }

        undone
    }

    /// What a query of a tile shows.
    pub fn query(&mut self, point: Vec2i) -> Result<Vec<f64>, String> {
        let city = &self.session.city;
        let index = city.index_of(point.x, point.y);

        if index >= 0 && overlay::facility_at(&city.xtxt.data, index) == MAYOR_HOUSE_FACILITY {
            let result = self.session.with_engine(|engine| engine.recalculate_mayor_house()).to_value();
            let day = self.session.city.age_in_days();

            for notice in ints(&result, "notice_ids") {
                self.events.push(Kind::Notice, day, vec![i64::from(notice)]);
            }

            for sound in items(&result, "sound_events") {
                self.events.sound(day, &sound);
            }

            self.last_build = None;
        }

        query::inspect(&self.session.city, point)
    }

    /// The bytes of the city as a file.
    pub fn save(&mut self) -> Result<Vec<u8>, String> {
        self.session.sync_document();

        Ok(self.session.document.serialize(false)?.bytes)
    }

    /// What `resume` needs beside `city`, the bytes of the last `save`.
    pub fn save_state(&mut self, city: &[u8]) -> Vec<u8> {
        save::capture(&mut self.session, city)
    }
}

fn checked(ok: bool, error: String) -> Result<(), String> {
    if ok { Ok(()) } else { Err(error) }
}
