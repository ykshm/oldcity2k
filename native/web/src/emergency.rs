//! The disasters that the player starts, and the police, fire and military
//! units that the player sends. The rules are in `sc2k_game::engine` and
//! `sc2k_sim::sim::tools::commands::dispatch`; the scripts keep the turn of the
//! units, and here `Units` does.

use crate::events::point_of;
use crate::tools::Reason;
use sc2k_game::results::TickResult;
use sc2k_game::session::Session;
use sc2k_game::values::{boolean, field, int, ints, items, text};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::disasters::{focus, start};
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::things;
use sc2k_sim::sim::tools::commands::dispatch::{self, TYPE_BY_SUBTOOL};
use sc2k_sim::sim::tools::ids::group;
use sc2k_sim::sim::tools::rotation::rotate_point;
use sc2k_sim::sim::tools::sounds;
use sc2k_sim::sim::value::Value;

const DISASTER_MODE: i64 = 2;
/// The units of a city with no station and no base. A base has more than one.
const NATIONAL_GUARD: [i64; 3] = [0, 0, 1];

/// Which unit of each type goes next, and where each one was sent.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Units {
    /// The disaster that the turns belong to.
    pub epoch: i64,
    /// The unit of each type that went last, or 0.
    pub last: [i64; 3],
    /// The number and the tile of the units of each type.
    pub sent: [Vec<(i64, Vec2i)>; 3],
}

impl Units {
    /// Turn the tiles with the map.
    pub fn turn(&mut self, edge: i64, counter_clockwise: bool) {
        for (_, point) in self.sent.iter_mut().flatten() {
            *point = rotate_point(*point, edge, counter_clockwise);
        }
    }
}

/// The running disaster, its counters, and the units: `STATUS_VALUES` numbers,
/// then the type and the tile of each unit on the map.
pub const STATUS_VALUES: usize = 12;

pub fn status(session: &Session) -> Result<Vec<f64>, String> {
    let (city, engine) = (&session.city, &session.engine);
    let disaster = engine.active_disaster_type;
    let place = if disaster == 0 { None } else { focus::find_point(city) }.unwrap_or(Vec2i::NONE);
    let counts = if engine.dispatch_capacity[0] < 0 {
        dispatch::availability(city)?.counts()
    } else {
        engine.dispatch_capacity
    };
    let on_map = units(city);
    let sent = [0, 1, 2].map(|kind| on_map.iter().filter(|unit| unit[0] == kind).count() as i64);
    let mut values = vec![
        disaster,
        place.x,
        place.y,
        i64::from(city.no_disasters_enabled()),
        i64::from(can_send(city)),
        i64::from(counts == NATIONAL_GUARD),
    ];
    values.extend(counts.iter().zip(sent).flat_map(|(count, sent)| [*count, sent]));
    values.extend(on_map.concat());

    Ok(values.into_iter().map(|value| value as f64).collect())
}

fn can_send(city: &City) -> bool {
    city.city_mode() == DISASTER_MODE
}

/// The type, 0 police, 1 fire and 2 military, and the tile of each unit on the map.
fn units(city: &City) -> Vec<[i64; 3]> {
    let data = &city.xthg.data;

    (1..things::count(data))
        .filter_map(|record| {
            let read = |field| things::field(data, record, field);
            let kind = TYPE_BY_SUBTOOL.iter().position(|kind| *kind == read(things::FIELD_TYPE))?;

            Some([kind as i64, read(things::FIELD_X), read(things::FIELD_Y)])
        })
        .collect()
}

/// Start a disaster as the menu of the original does. `center` is the tile in
/// the middle of the page. Gives what happened, or `None` when the city has no
/// place for this disaster.
pub fn begin(session: &mut Session, disaster: i64, center: Vec2i) -> Result<Option<(Vec2i, TickResult)>, String> {
    if !(start::DISASTER_FIRE..=start::DISASTER_PLANE_CRASH).contains(&disaster) {
        return Err("There is no such disaster".into());
    }

    if session.city.index_of(center.x, center.y) < 0 {
        return Err("The tile is outside the map".into());
    }

    let started = session.with_engine(|engine| {
        let point = engine.menu_disaster_point(disaster, center);
        engine.start_disaster(disaster, point)
    });

    if !boolean(&started, "ok") {
        return Err(text(&started, "error"));
    }

    if !boolean(&started, "started") {
        return Ok(None);
    }

    let mut result = TickResult::new();
    result.disaster_slowed = session.with_speed(|speed| speed.slow_for_disaster());
    collect(&mut result, &started);

    if let Some(update) = field(&started, "first_update") {
        collect(&mut result, update);
        result.disaster_results.push(update.clone());
    }

    Ok(Some((point_of(&started, "point"), result)))
}

/// Add the events of a disaster result, as the speed controller does.
fn collect(result: &mut TickResult, phase: &Value) {
    result.news_items.extend(items(phase, "news_items"));
    result.effect_events.extend(items(phase, "effect_events"));
    result.sound_events.extend(items(phase, "sound_events"));
    result.view_center_requests.extend(items(phase, "view_center_requests"));
    result.notice_ids.extend(ints(phase, "notice_ids"));

    if boolean(phase, "newspaper_requested") {
        result.newspaper_requested = true;
        result.newspaper_paper = int(phase, "newspaper_paper", -1);
    }
}

/// Send a unit of `kind` to a tile. When all are on the map, the one that went
/// first moves. Gives the reason of a refusal, or `Reason::None`; the number of
/// the unit; how many units of this type there are; and the sounds.
pub fn send(session: &mut Session, sent: &mut Units, kind: usize, tile: Vec2i) -> Vec<f64> {
    let epoch = session.engine.dispatch_epoch;

    if sent.epoch != epoch {
        sent.epoch = epoch;
        sent.last = [0; 3];
    }

    let outcome = if kind >= TYPE_BY_SUBTOOL.len() || !can_send(&session.city) {
        Err(Reason::Unavailable)
    } else {
        dispatch::apply(
            &mut session.city,
            kind as i64,
            tile,
            sent.last[kind],
            &sent.sent[kind],
            session.engine.dispatch_capacity,
        )
        .map_err(|error| refusal(&error))
    };
    let (reason, unit, count) = match outcome {
        Ok(edit) => {
            sent.last[kind] = edit.slot_index;
            sent.sent[kind].retain(|(unit, _)| *unit != edit.slot_index);
            sent.sent[kind].push((edit.slot_index, tile));

            (Reason::None, edit.slot_index, edit.available)
        }
        Err(reason) => (reason, 0, 0),
    };
    let mut values = vec![reason as i64, unit, count];

    if reason == Reason::None {
        values.extend(sounds::success_events(group::DISPATCH, kind as i64));
    }

    values.into_iter().map(|value| value as f64).collect()
}

/// Take all units off the map.
pub fn recall(session: &mut Session, sent: &mut Units) {
    dispatch::recall_all(&mut session.city);
    sent.last = [0; 3];
}

fn refusal(error: &str) -> Reason {
    match error {
        "dispatch target is outside the city" => Reason::Outside,
        "dispatch target is water" => Reason::Water,
        "dispatch target has a text overlay" => Reason::Occupied,
        "no moving-thing record is available" => Reason::FacilityLimit,
        _ => Reason::Unavailable,
    }
}
