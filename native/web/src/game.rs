//! The open city and its clock. The page passes the time of each frame, and
//! every value that it shows is a number.

use crate::emergency::{self, Units};
use crate::events::{self, Events, Kind};
use crate::finance::{self, Rates};
use crate::names::Names;
use crate::painter::ALL_ALTITUDES;
use crate::query;
use crate::save;
use crate::tools::{self, Connection, Plan, Request, State};
use sc2k_game::results::TickResult;
use sc2k_game::session::Session;
use sc2k_game::speed::{AFRICAN_SWALLOW, PAUSED};
use sc2k_game::values::{ints, items};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::economy::{BANKRUPTCY_LIMIT, budget};
use sc2k_sim::sim::geom::{Rect2i, Vec2i};
use sc2k_sim::sim::ids::building_tile_ids::{DEVELOPED_FIRST, MAYOR_HOUSE};
use sc2k_sim::sim::ids::city_calendar::{DAYS_PER_MONTH, DAYS_PER_YEAR};
use sc2k_sim::sim::ids::sc2misc_layout;
use sc2k_sim::sim::overlay;
use sc2k_sim::sim::reports::news;
use sc2k_sim::sim::tools::query::microsim;
use sc2k_sim::sim::tools::rotation::rotate_point;
use sc2k_sim::sim::value::ToValue;
use sc2k_view::snapshot::painter_city;
use std::path::PathBuf;

/// The edge of the window of `Game::center`, in tiles.
const CENTER_WINDOW: i32 = 15;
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
    units: Units,
    pub names: Names,
    /// The tools and whether the city has them, as the page last heard.
    tools: Vec<(i64, bool)>,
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
        session.city.fixes = crate::FIXES;
        // the original checks what the city needs when it opens
        session.with_engine(|engine| engine.refresh_city_status());

        Self {
            tools: tools::available(&session),
            session,
            events: Events::default(),
            steps: [0; 3],
            last_build: None,
            units: Units::default(),
            names: Names::default(),
        }
    }

    /// Open a city file with the state that `save_state` made beside it. A state
    /// of another file leaves the city as `open` makes it, and gives false.
    pub fn resume(bytes: &[u8], state: &[u8], seed: i64) -> Result<(Self, bool), String> {
        let mut game = Self::open(bytes, seed)?;
        let restored = save::restore(&mut game.session, &mut game.units, &mut game.names, bytes, state);
        game.tools = tools::available(&game.session);

        Ok((game, restored))
    }

    /// Let `delta_msec` pass at the game speed. `now_msec` is any clock that
    /// does not run backward.
    pub fn advance(&mut self, delta_msec: f64, now_msec: f64) -> Result<(), String> {
        let before = self.session.city.age_in_days();
        let result = self.session.advance(delta_msec, now_msec as i64, false);
        self.events.months(before, &self.session.city);
        self.report(&result);
        self.steps = [result.base_ticks as usize, result.day_results.len(), result.disaster_results.len()];

        if self.steps[1..] != [0, 0] {
            self.last_build = None;
            self.find_new_tools();
        }

        checked(result.ok, result.error)
    }

    /// Keep the events of a result for the page. The original counts the approval
    /// anew each time a paper opens, before it shows the paper. The page shows no
    /// paper, so the count remains.
    fn report(&mut self, result: &TickResult) {
        self.events.record(result, &self.session.city);

        if result.newspaper_requested && news::available_paper_count(self.session.city.city_status()) > 0 {
            self.count_approval();
        }
    }

    /// Count the approval of the mayor, and tell when it rises to 80 percent.
    fn count_approval(&mut self) {
        let result = self.session.with_engine(|engine| engine.recalculate_mayor_house()).to_value();
        let day = self.session.city.age_in_days();

        for notice in ints(&result, "notice_ids") {
            self.events.push(Kind::Notice, day, vec![i64::from(notice), 0]);
        }

        for sound in items(&result, "sound_events") {
            self.events.sound(day, &sound);
        }

        // the count draws random numbers, and the undo needs the state after the edit
        self.last_build = None;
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

    /// Tell the page of each tool that the city did not have before.
    fn find_new_tools(&mut self) {
        let now = tools::available(&self.session);
        let day = self.session.city.age_in_days();

        for ((tool, has), (_, had)) in now.iter().zip(&self.tools) {
            if *has && !had {
                self.events.push(Kind::Tool, day, vec![*tool]);
            }
        }

        self.tools = now;
    }

    /// The question and what it is about: the reason of an end, as the event
    /// tells it; the type of the military base, 1 when no land fits; its place
    /// and size, when it is on land; the residents and the funds.
    pub fn question_facts(&self) -> [f64; 9] {
        let (question, engine) = (self.question(), &self.session.engine);
        let (population, funds) = (self.session.city.population(), self.session.city.funds());
        let reason = match (question, self.session.speed.terminal_blocked) {
            (4, false) => 2,
            (4, true) if engine.scenario.is_none() || funds < BANKRUPTCY_LIMIT => 1,
            (4, true) => 3,
            _ => 0,
        };
        let site = engine.pending_military_site;
        let on_land = question == 3 && site.has_area();
        let place = if on_land { site.position } else { Vec2i::NONE };
        let size = if on_land { site.size } else { Vec2i::ZERO };
        let base = if question == 3 { engine.pending_military_base_type } else { 0 };

        [question, reason, base, place.x, place.y, size.x, size.y, population, funds].map(|value| value as f64)
    }

    /// Answer the question. `accept` takes the military base; the budget keeps
    /// its rates.
    pub fn answer(&mut self, accept: bool) -> Result<(), String> {
        let rates = finance::rates(&self.session.city, None);

        self.resolve(accept, &rates, self.session.city.auto_budget_enabled())
    }

    /// Answer the annual budget with rates for the new year. `automatic` stops
    /// the question in the next years.
    pub fn answer_budget(&mut self, wanted: Option<Rates>, automatic: bool) -> Result<(), String> {
        checked(self.question() == 1, "The annual budget does not wait for an answer".into())?;
        let rates = finance::rates(&self.session.city, wanted);

        self.resolve(true, &rates, automatic)
    }

    fn resolve(&mut self, accept: bool, funding: &Rates, automatic: bool) -> Result<(), String> {
        let question = self.question();
        let result = self.session.with_speed(|speed| match question {
            1 => speed.resolve_annual_budget(funding, automatic),
            2 => speed.resolve_military_proposal(accept),
            3 => speed.resolve_military_notice(),
            _ => {
                speed.acknowledge_game_over();
                Default::default()
            }
        });
        self.report(&result);
        self.changed();
        self.find_new_tools();

        checked(matches!(question, 0 | 4) || result.ok, result.error)
    }

    /// The city changed outside the days and the edits of tools.
    fn changed(&mut self) {
        self.session.revision += 1;
        self.session.map_revision += 1;
        self.last_build = None;
    }

    /// Turn the map a quarter turn, as the buttons of the original do. Every
    /// tile gets other coordinates, and the city file keeps the turned map.
    pub fn turn(&mut self, counter_clockwise: bool) -> Result<(), String> {
        self.session.rotate(counter_clockwise)?;
        self.last_build = None;
        let edge = self.session.city.map_size;
        self.events.turn(edge, counter_clockwise);
        self.units.turn(edge, counter_clockwise);
        // the engine turns its other tiles itself
        let site = &mut self.session.engine.pending_military_site;

        if site.has_area() {
            let last = site.end() - Vec2i::new(1, 1);
            let [a, b] = [site.position, last].map(|corner| rotate_point(corner, edge, counter_clockwise));
            *site = Rect2i {
                position: Vec2i::new(a.x.min(b.x), a.y.min(b.y)),
                size: Vec2i::new(site.size.y, site.size.x),
            };
        }

        Ok(())
    }

    /// The city and the texts of the player, to change them.
    pub fn edit_names(&mut self) -> (&mut City, &mut Names) {
        self.changed();

        (&mut self.session.city, &mut self.names)
    }

    /// Set the taxes and the fundings, which count from the next month on.
    pub fn set_budget(&mut self, wanted: Option<Rates>, automatic: bool) -> Result<(), String> {
        let rates = finance::rates(&self.session.city, wanted);
        let result = budget::set_funding(&mut self.session.city, &rates, automatic);
        self.changed();

        checked(result.base.ok, result.base.error)
    }

    pub fn set_ordinance(&mut self, ordinance: i64, enabled: bool) -> Result<(), String> {
        let result = finance::set_ordinance(&mut self.session.city, ordinance, enabled);
        self.changed();
        // a plant that comes back with the end of its ban is no news
        self.tools = tools::available(&self.session);

        result
    }

    /// Issue a bond, or repay the oldest. Gives 0, or why the bank refuses.
    pub fn change_bonds(&mut self, issue: bool) -> Result<i64, String> {
        self.changed();

        finance::change_bonds(&mut self.session.city, issue)
    }

    pub fn set_industry_tax(&mut self, industry: i64, rate: i64) -> Result<(), String> {
        self.changed();

        finance::set_industry_tax(&mut self.session.city, industry, rate)
    }

    /// The running disaster and the units.
    pub fn emergency(&self) -> Result<Vec<f64>, String> {
        emergency::status(&self.session)
    }

    /// Start a disaster. False when the city has no place for it.
    pub fn start_disaster(&mut self, disaster: i64, center: Vec2i) -> Result<bool, String> {
        let Some((point, result)) = emergency::begin(&mut self.session, disaster, center)? else {
            return Ok(false);
        };
        let day = self.session.city.age_in_days();
        self.events.push(Kind::DisasterStart, day, vec![disaster, point.x, point.y]);
        self.report(&result);
        self.changed();

        Ok(true)
    }

    /// Whether disasters come by themselves. The player can start one all the same.
    pub fn allow_disasters(&mut self, allow: bool) {
        self.session.city.set_misc_u32(sc2misc_layout::NO_DISASTERS, i64::from(!allow));
        self.changed();
    }

    /// Send a police, fire or military unit, 0 to 2, to a tile.
    pub fn send_unit(&mut self, kind: usize, tile: Vec2i) -> Vec<f64> {
        self.changed();

        emergency::send(&mut self.session, &mut self.units, kind, tile)
    }

    pub fn recall_units(&mut self) {
        emergency::recall(&mut self.session, &mut self.units);
        self.changed();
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
        let (plan, connection, effects) = tools::build(&mut self.session, request)?;
        self.events.show(&effects);

        if plan.state == State::Ready {
            self.last_build = Some(LastBuild {
                connection,
                speed: self.session.city.simulation_speed(),
            });
        }

        Ok(plan)
    }

    /// The terrain editor made an edit, which `undo` can take back.
    pub fn edited(&mut self) {
        self.last_build = Some(LastBuild {
            connection: None,
            speed: self.session.city.simulation_speed(),
        });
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

    /// True when the facility of a tile is a mayor's house. Its record can be
    /// any: the Godot version tests for facility 111, which is record 60 only.
    fn is_mayor_house(&self, point: Vec2i) -> bool {
        let city = &self.session.city;
        let index = city.index_of(point.x, point.y);

        if index < 0 {
            return false;
        }

        let id = overlay::facility_at(&city.xtxt.data, index);

        overlay::is_facility(id) && microsim(city, overlay::facility_record(id)).is_some_and(|facility| facility.tile_id == MAYOR_HOUSE)
    }

    /// What a query of a tile shows. The query of a mayor's house counts the
    /// approval anew.
    pub fn query(&mut self, point: Vec2i) -> Result<Vec<f64>, String> {
        if self.is_mayor_house(point) {
            self.count_approval();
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
        save::capture(&mut self.session, &mut self.units, &mut self.names, city)
    }
}

fn checked(ok: bool, error: String) -> Result<(), String> {
    if ok { Ok(()) } else { Err(error) }
}
