//! What happened in the city since the page last asked, as numbers: notices,
//! news, sounds, and the like. `docs/web-port/stage4.md` explains the numbers,
//! and `web/src/engine.ts` names them.

use sc2k_game::results::TickResult;
use sc2k_game::values::{boolean, field, int, text};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::effect_packing;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::city_calendar::{DAYS_PER_MONTH, MONTHS_PER_YEAR};
use sc2k_sim::sim::value::Value;
use std::collections::VecDeque;

/// The most events that wait for the page, of those that only show or sound
/// now, and of the others. The oldest go first.
pub const MOST_WAITING: usize = 256;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// The notice.
    Notice = 1,
    /// The story type and its argument.
    News = 2,
    /// The sound, its plays, the type of the moving object that makes it, and the tile.
    Sound = 3,
    /// The 14 integers of `effect_packing`. The first is 0 for a demolition
    /// and 1 for an earthquake.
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
}

impl Kind {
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

        if result.disaster_slowed {
            self.push(Kind::DisasterSlowed, day, Vec::new());
        }

        for notice in &result.notice_ids {
            self.push(Kind::Notice, day, vec![i64::from(*notice)]);
        }

        for item in &result.news_items {
            self.push(Kind::News, day, vec![int(item, "type", 0), int(item, "argument", 0)]);
        }

        for sound in &result.sound_events {
            self.sound(day, sound);
        }

        if let Some(effects) = effect_packing::pack(&result.effect_events) {
            for effect in effects.values.chunks_exact(effect_packing::STRIDE) {
                let mut values = effect.to_vec();
                values[0] = i64::from(effects.types[effect[0] as usize] == "earthquake");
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

/// The result of the disaster that started after a day.
fn disaster_start(day: &Value) -> Option<&Value> {
    field(day, "phase_results")
        .and_then(|phases| field(phases, "disaster_start"))
        .filter(|start| boolean(start, "started"))
}

fn point_of(value: &Value, name: &str) -> Vec2i {
    match field(value, name) {
        Some(Value::Vec2i(point)) => *point,
        _ => Vec2i::NONE,
    }
}
