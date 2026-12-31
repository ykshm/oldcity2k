//! What happened in the city since the page last asked, as numbers: notices,
//! news, sounds, and the like. `docs/web-port/stage4.md` explains the numbers,
//! and `web/src/engine.ts` names them.

use sc2k_game::results::TickResult;
use sc2k_game::values::{boolean, field, int, text};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::economy::budget::NOTICE_FISCAL_CRISIS;
use sc2k_sim::sim::effect_packing;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::city_calendar::{DAYS_PER_MONTH, MONTHS_PER_YEAR};
use sc2k_sim::sim::ids::{building_tile_ids as tiles, sc2microsim_layout};
use sc2k_sim::sim::overlay;
use sc2k_sim::sim::tools::rotation::rotate_point;
use sc2k_sim::sim::value::Value;
use sc2k_view::effects;
use std::collections::{HashSet, VecDeque};

/// The most events that wait for the page, of those that only show or sound
/// now, and of the others. The oldest go first.
pub const MOST_WAITING: usize = 256;
/// The arcologies start to leave.
const LAUNCH_START: i32 = 529;
/// The payment for each.
const LAUNCH_PAYMENT: i64 = 100_000;
/// The story of a power plant that is older than this many years. The argument
/// is its tile and a constant.
const OLD_PLANT: i64 = 36;
const PLANT_WARNING_AGE: u8 = 48;
const PLANT_ARGUMENT: i64 = 0x37;

/// The dust and smoke of a demolition, an earthquake, and the fire and the
/// flight of an arcology that leaves.
const EFFECT_TYPES: [&str; 4] = ["", EARTHQUAKE, "launch_fire", "launch_arcology"];
const EARTHQUAKE: &str = "earthquake";
/// A large demolition shows the dust of this many tiles, and at most this many
/// effects wait for the screen.
const MOST_TILES: usize = 512;
const MOST_EFFECTS: usize = 4096;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// The notice and its dollars: the funds after a lack of money, and the
    /// payment for the arcologies that leave.
    Notice = 1,
    /// The story type, its argument, and the tile of an old power plant.
    News = 2,
    /// The sound, its plays, the type of the moving object that makes it, and the tile.
    Sound = 3,
    /// The 14 integers of `effect_packing`. The first is the place in
    /// `EFFECT_TYPES`.
    Effect = 4,
    /// The tile to look at.
    Center = 5,
    /// The paper, or -1 for the saved choice.
    Newspaper = 6,
    /// 1 bankruptcy, 2 a won and 3 a lost scenario; the funds and the sound.
    GameOver = 7,
    /// The speed dropped because a disaster started.
    DisasterSlowed = 8,
    /// The year and the month that started.
    Month = 9,
    /// The question, as in the status.
    Question = 10,
    /// The disaster and its tile.
    DisasterStart = 11,
    /// The disaster.
    DisasterEnd = 12,
    /// The tool that the city now has: a reward or an invention.
    Tool = 13,
    /// After each monthly power scan that leaves buildings without power: the
    /// tiles that the plants cannot supply, those that have no power, and one of these.
    PowerShortage = 14,
}

impl Kind {
    /// Where the values hold the x of a tile, which its y follows.
    fn place(self) -> Option<usize> {
        match self {
            Self::Center => Some(0),
            Self::DisasterStart => Some(1),
            Self::News | Self::PowerShortage => Some(2),
            Self::Sound => Some(3),
            _ => None,
        }
    }

    /// True for an event that means nothing later.
    fn passes(self) -> bool {
        matches!(self, Self::Sound | Self::Effect | Self::Center)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Event {
    pub kind: Kind,
    /// The city age after the call that made the event.
    pub day: i64,
    pub values: Vec<i64>,
}

#[derive(Default)]
pub struct Events {
    waiting: VecDeque<Event>,
    dropped: i64,
    /// The effects that did not start on the screen yet, one list for each edit
    /// or call. Earthquakes are not among them: they have no picture.
    effects: Vec<Vec<effects::Event>>,
}

impl Events {
    pub fn push(&mut self, kind: Kind, day: i64, values: Vec<i64>) {
        let alike = |event: &Event| event.kind.passes() == kind.passes();

        if self.waiting.iter().filter(|event| alike(event)).count() >= MOST_WAITING
            && let Some(oldest) = self.waiting.iter().position(alike)
        {
            self.waiting.remove(oldest);
            self.dropped += 1;
        }

        self.waiting.push_back(Event { kind, day, values });
    }

    /// Turn the tiles of the waiting events with the map. The effects go: their
    /// pictures stand on the screen as it was.
    pub fn turn(&mut self, edge: i64, counter_clockwise: bool) {
        self.waiting.retain(|event| event.kind != Kind::Effect);
        self.effects.clear();

        for event in &mut self.waiting {
            if let Some(at) = event.kind.place() {
                let point = rotate_point(Vec2i::new(event.values[at], event.values[at + 1]), edge, counter_clockwise);
                (event.values[at], event.values[at + 1]) = (point.x, point.y);
            }
        }
    }

    /// Keep the pictures of an effect list for the screen.
    pub fn show(&mut self, values: &[Value]) {
        let mut list = effects::events_of(values);
        list.retain(|effect| effect.kind != EARTHQUAKE);
        let list = spread(list);

        if !list.is_empty() && self.effects.iter().map(Vec::len).sum::<usize>() < MOST_EFFECTS {
            self.effects.push(list);
        }
    }

    /// Give the effect lists that did not start yet, and forget them.
    pub fn take_effects(&mut self) -> Vec<Vec<effects::Event>> {
        std::mem::take(&mut self.effects)
    }

    pub fn iter(&self) -> impl Iterator<Item = &Event> {
        self.waiting.iter()
    }

    /// The events of one call, after which `city` is as it is now.
    pub fn record(&mut self, result: &TickResult, city: &City) {
        let day = city.age_in_days();

        for start in result.day_results.iter().filter_map(disaster_start) {
            let point = point_of(start, "point");
            self.push(Kind::DisasterStart, day, vec![int(start, "disaster_type", 0), point.x, point.y]);
        }

        for tick in &result.disaster_results {
            let ended = int(tick, "ended_type", 0);

            if ended != 0 {
                self.push(Kind::DisasterEnd, day, vec![ended]);
            }
        }

        if let Some(scan) = result.day_results.iter().rev().find_map(power_scan) {
            self.power_shortage(int(scan, "supplied_consumers", 0), city);
        }

        if result.disaster_slowed {
            self.push(Kind::DisasterSlowed, day, Vec::new());
        }

        for notice in &result.notice_ids {
            self.push(Kind::Notice, day, vec![i64::from(*notice), notice_amount(*notice, result, city)]);
        }

        let news: Vec<[i64; 2]> = result
            .news_items
            .iter()
            .map(|item| [int(item, "type", 0), int(item, "argument", 0)])
            .collect();

        for (at, [story, argument]) in news.iter().enumerate() {
            let point = if *story == OLD_PLANT {
                old_plant(city, &news, at)
            } else {
                Vec2i::NONE
            };
            self.push(Kind::News, day, vec![*story, *argument, point.x, point.y]);
        }

        for sound in &result.sound_events {
            self.sound(day, sound);
        }

        self.show(&result.effect_events);

        if let Some(effects) = effect_packing::pack(&result.effect_events) {
            for effect in effects.values.chunks_exact(effect_packing::STRIDE) {
                let mut values = effect.to_vec();
                let name = &effects.types[effect[0] as usize];
                values[0] = EFFECT_TYPES.iter().position(|known| known == name).unwrap_or(0) as i64;
                self.push(Kind::Effect, day, values);
            }
        }

        for point in &result.view_center_requests {
            if let Value::Vec2i(point) = point {
                self.push(Kind::Center, day, vec![point.x, point.y]);
            }
        }

        if result.newspaper_requested {
            self.push(Kind::Newspaper, day, vec![result.newspaper_paper]);
        }

        for end in &result.game_over_events {
            let reason = match text(end, "type").as_str() {
                "scenario_victory" => 2,
                "scenario_failure" => 3,
                _ => 1,
            };
            self.push(Kind::GameOver, day, vec![reason, int(end, "funds", 0), int(end, "sound_id", 0)]);
        }

        for request in &result.interaction_requests {
            self.push(Kind::Question, day, vec![question(&text(request, "type"))]);
        }
    }

    /// The engine never makes the message of the original, number 280. The trace
    /// of a wide network also misses other tiles in each month, by a limit of the
    /// original, so the tiles without power are more than the plants lack.
    fn power_shortage(&mut self, supplied: i64, city: &City) {
        let consumers: Vec<Vec2i> = (0..city.tile_count())
            .map(|tile| Vec2i::new(tile / city.map_size, tile % city.map_size))
            .filter(|tile| {
                let building = city.building_id(tile.x, tile.y);
                let plant = (tiles::HYDRO_POWER_1..=tiles::COAL_POWER).contains(&building);

                building >= tiles::DEVELOPED_FIRST && !plant && city.is_powerable(tile.x, tile.y)
            })
            .collect();
        let lacking = consumers.len() as i64 - supplied;
        let dark: Vec<&Vec2i> = consumers.iter().filter(|tile| !city.is_powered(tile.x, tile.y)).collect();

        if let Some(place) = dark.get(dark.len() / 2).filter(|_| lacking > 0) {
            let values = vec![lacking, dark.len() as i64, place.x, place.y];
            self.push(Kind::PowerShortage, city.age_in_days(), values);
        }
    }

    pub fn sound(&mut self, day: i64, sound: &Value) {
        let point = point_of(sound, "point");
        let thing = if boolean(sound, "from_thing") {
            int(sound, "thing_type", -1)
        } else {
            -1
        };
        let values = vec![int(sound, "sound_id", 0), int(sound, "loop_plays", 0), thing, point.x, point.y];
        self.push(Kind::Sound, day, values);
    }

    /// Each month that started after `before` days, up to the age of `city`.
    pub fn months(&mut self, before: i64, city: &City) {
        let day = city.age_in_days();

        for month in before / DAYS_PER_MONTH + 1..=day / DAYS_PER_MONTH {
            let year = city.founding_year() + month / MONTHS_PER_YEAR;
            self.push(Kind::Month, day, vec![year, month % MONTHS_PER_YEAR + 1]);
        }
    }

    /// Give the events and forget them: the count of dropped ones, then for each
    /// its kind, its day, the count of its values, and those.
    pub fn take(&mut self) -> Vec<f64> {
        let mut numbers = vec![std::mem::take(&mut self.dropped) as f64];

        for Event { kind, day, values } in self.waiting.drain(..) {
            numbers.extend([kind as i64, day, values.len() as i64].map(|value| value as f64));
            numbers.extend(values.iter().map(|value| *value as f64));
        }

        numbers
    }
}

/// The effects of an even spread of at most `MOST_TILES` tiles, as `sample` of
/// `effect_sampling`. Effects with a type stay.
fn spread(list: Vec<effects::Event>) -> Vec<effects::Event> {
    if list.len() <= MOST_TILES {
        return list;
    }

    let mut seen = HashSet::new();
    let tiles: Vec<(i64, i64)> = list
        .iter()
        .filter(|effect| effect.kind.is_empty() && seen.insert(effect.point))
        .map(|effect| effect.point)
        .collect();
    let stride = tiles.len().div_ceil(MOST_TILES).max(1);
    let kept: HashSet<(i64, i64)> = tiles.into_iter().step_by(stride).collect();

    list.into_iter()
        .filter(|effect| !effect.kind.is_empty() || kept.contains(&effect.point))
        .collect()
}

/// The number of a question that the clock waits for. 4, the end of a game,
/// comes without a request.
pub fn question(name: &str) -> i64 {
    match name {
        "annual_budget" => 1,
        "military_proposal" => 2,
        "military_notice" => 3,
        _ => 0,
    }
}

/// The dollars that a notice tells of, or 0.
fn notice_amount(notice: i32, result: &TickResult, city: &City) -> i64 {
    match notice {
        NOTICE_FISCAL_CRISIS => city.funds(),
        LAUNCH_START => {
            let launched = |day| field(field(day, "phase_results")?, "annual_microsim").map(|year| int(year, "launch_arcology_records", 0));
            LAUNCH_PAYMENT * result.day_results.iter().filter_map(launched).sum::<i64>()
        }
        _ => 0,
    }
}

/// The tile of the old power plant of the story `at`. The stories of one kind
/// of plant come in the order of the facilities. A plant that is gone leaves
/// their number short, and then no story has a tile.
fn old_plant(city: &City, news: &[[i64; 2]], at: usize) -> Vec2i {
    let story = news[at];
    let records = &city.xmic.data;
    let places: Vec<i64> = records
        .chunks_exact(sc2microsim_layout::RECORD_SIZE as usize)
        .enumerate()
        .filter(|(_, facility)| i64::from(facility[0]) + PLANT_ARGUMENT == story[1] && facility[1] > PLANT_WARNING_AGE)
        .map(|(record, _)| overlay::find(&city.xtxt.data, overlay::facility_id(record as i64), 0))
        .collect();

    if places.len() != news.iter().filter(|other| **other == story).count() {
        return Vec2i::NONE;
    }

    match places[news[..at].iter().filter(|other| **other == story).count()] {
        ..0 => Vec2i::NONE,
        place => Vec2i::new(place / city.map_size, place % city.map_size),
    }
}

/// The result of the power scan of a day.
fn power_scan(day: &Value) -> Option<&Value> {
    field(day, "phase_results").and_then(|phases| field(phases, "power"))
}

/// The result of the disaster that started after a day.
fn disaster_start(day: &Value) -> Option<&Value> {
    field(day, "phase_results")
        .and_then(|phases| field(phases, "disaster_start"))
        .filter(|start| boolean(start, "started"))
}

pub fn point_of(value: &Value, name: &str) -> Vec2i {
    match field(value, name) {
        Some(Value::Vec2i(point)) => *point,
        _ => Vec2i::NONE,
    }
}
