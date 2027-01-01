//! Saved cities: which files the web version opens, what a list of saves shows
//! about one, and the state beside the file that goes on exactly where the city
//! stopped. The original file has no place for a running disaster, a waiting
//! question, the random states, and the time of the day.

use crate::emergency::Units;
use crate::names::{MOST_LETTERS, Names};
use sc2k_game::clock::DaySchedule;
use sc2k_game::session::{Session, city_from_document};
use sc2k_game::speed::SpeedState;
use sc2k_game::state::EngineState;
use sc2k_sim::formats::document::Document;
use sc2k_sim::formats::sc2::{ORIGINAL_EDGE, ORIGINAL_LARGE_VERSION};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::civic::scenario::Scenario;
use sc2k_sim::sim::engine::day::EngineState as DayState;
use sc2k_sim::sim::geom::{Rect2i, Vec2i};

/// The FORM type of the original cities, at byte 8.
const CITY_FORM: &[u8] = b"SCDH";
/// The chunks that the simulation reads without a check. Every original city has them.
const NEEDED_CHUNKS: [&str; 20] = [
    "MISC", "ALTM", "XTER", "XBLD", "XZON", "XUND", "XTXT", "XLAB", "XMIC", "XTHG", "XBIT", "XTRF", "XPLT", "XVAL", "XCRM", "XPLC", "XFIR",
    "XPOP", "XROG", "XGRP",
];
/// Chunks of rules that only the format of Reticulating Splines may turn on.
const FOREIGN_CHUNKS: [&str; 2] = ["XEXP", "XUPG"];
const DISASTER_MODE: i64 = 2;
pub const SUMMARY_VALUES: usize = 7;

const STATE_MAGIC: u64 = u64::from_le_bytes(*b"RSSTATE1");
/// The magic, the hash of the city file, and the hash of all bytes before it.
const STATE_WORDS: usize = 3;
/// More than one station on each tile of the map.
const MOST_UNITS: i64 = ORIGINAL_EDGE as i64 * ORIGINAL_EDGE as i64;
const MOST_LABELS: i64 = 256;
const QUESTIONS: [&str; 4] = ["", "annual_budget", "military_proposal", "military_notice"];

/// The document of a city file of the original game, or of this one. An error
/// for any other bytes.
pub fn read(bytes: &[u8]) -> Result<Document, String> {
    if bytes.get(8..12) != Some(CITY_FORM) {
        return Err("This is not a city file of the original format".into());
    }

    let document = Document::parse(bytes)?;

    if (document.map_size, document.large_version) != (ORIGINAL_EDGE, ORIGINAL_LARGE_VERSION) {
        return Err("Only cities of the original size can be opened".into());
    }

    if let Some(id) = NEEDED_CHUNKS.iter().find(|id| document.find(id).is_none()) {
        return Err(format!("The city file has no {id} chunk"));
    }

    if let Some(id) = FOREIGN_CHUNKS.iter().find(|id| document.find(id).is_some()) {
        return Err(format!("The city file has a {id} chunk, which its format does not allow"));
    }

    Ok(document)
}

/// What a list of saves shows about a city file: `SUMMARY_VALUES` numbers, then
/// the codes of the characters of the name.
pub fn summary(bytes: &[u8]) -> Result<Vec<f64>, String> {
    let document = read(bytes)?;
    let city = city_from_document(&document);
    let values = [
        city.current_year(),
        city.current_month(),
        city.population(),
        city.funds(),
        city.difficulty(),
        i64::from(city.city_mode() == DISASTER_MODE),
        i64::from(document.find("SCEN").is_some()),
    ];
    let name = document.city_name();
    let codes = name
        .trim()
        .chars()
        .filter(|letter| !letter.is_control())
        .map(|letter| f64::from(letter as u32));

    Ok(values.into_iter().map(|value| value as f64).chain(codes).collect())
}

/// The state of `session` beside the bytes of its city file.
pub fn capture(session: &mut Session, units: &mut Units, names: &mut Names, city: &[u8]) -> Vec<u8> {
    let mut words = Words::default();
    exchange(session, units, names, &mut words);
    let mut bytes: Vec<u8> = [STATE_MAGIC, hash(city)]
        .into_iter()
        .chain(words.values.into_iter().map(|value| value as u64))
        .flat_map(u64::to_le_bytes)
        .collect();
    bytes.extend(hash(&bytes).to_le_bytes());

    bytes
}

/// Give `session`, which just opened `city`, the state that `capture` made
/// beside it. False, and no change, for a state of another file or version.
pub fn restore(session: &mut Session, units: &mut Units, names: &mut Names, city: &[u8], state: &[u8]) -> bool {
    let words: Vec<u64> = state
        .chunks_exact(8)
        .map(|word| u64::from_le_bytes(word.try_into().expect("eight bytes")))
        .collect();

    if !state.len().is_multiple_of(8) || words.len() < STATE_WORDS {
        return false;
    }

    let (body, end) = words.split_at(words.len() - 1);

    if body[..2] != [STATE_MAGIC, hash(city)] || end[0] != hash(&state[..state.len() - 8]) {
        return false;
    }

    // opening a file scans the power and the water of the city; the saved city had its own
    let fixes = session.city.fixes;
    session.city = city_from_document(&session.document);
    session.city.fixes = fixes;
    let mut words = Words {
        values: body[2..].iter().map(|word| *word as i64).collect(),
        reads: true,
        at: 0,
    };
    exchange(session, units, names, &mut words);

    true
}

/// FNV-1a over 64 bits.
fn hash(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3)
    })
}

/// The words of a state. Each call writes the next one, or reads it.
#[derive(Default)]
struct Words {
    values: Vec<i64>,
    reads: bool,
    at: usize,
}

impl Words {
    fn int(&mut self, value: &mut i64) {
        if self.reads {
            *value = self.values.get(self.at).copied().unwrap_or_default();
            self.at += 1;
        } else {
            self.values.push(*value);
        }
    }

    fn flag(&mut self, value: &mut bool) {
        let mut number = i64::from(*value);
        self.int(&mut number);
        *value = number != 0;
    }

    fn real(&mut self, value: &mut f64) {
        let mut number = value.to_bits() as i64;
        self.int(&mut number);
        *value = f64::from_bits(number as u64);
    }

    fn point(&mut self, value: &mut Vec2i) {
        self.int(&mut value.x);
        self.int(&mut value.y);
    }
}

/// Write or read everything that a session keeps outside its file, except what
/// a new page starts anew: the undo, the revisions, and the time of the traffic
/// report, which counts on the clock of the old page. The patterns name every
/// field, so a field that upstream adds stops the build here.
fn exchange(session: &mut Session, units: &mut Units, names: &mut Names, words: &mut Words) {
    let randoms = &mut session.randoms;
    words.int(&mut randoms.random.state);
    words.int(&mut randoms.lfsr.state);
    words.int(&mut randoms.game.state);
    words.int(&mut session.city.disaster_damage_class);

    let SpeedState {
        speed,
        accumulator_msec,
        skip_next_disaster_tick,
        launch_elapsed_msec,
        subtick_counter,
        simulation_ready,
        interaction_blocked,
        terminal_blocked,
        pause_at_day,
    } = &mut session.speed;
    words.int(speed);
    words.real(accumulator_msec);
    words.flag(skip_next_disaster_tick);
    words.real(launch_elapsed_msec);
    words.int(subtick_counter);
    words.flag(simulation_ready);
    words.flag(interaction_blocked);
    words.flag(terminal_blocked);
    words.int(pause_at_day);

    let EngineState {
        day,
        city_days,
        pending_interaction,
        pending_day_schedule,
        pending_military_site,
        pending_military_base_type,
        forced_military_base_type,
        scenario,
        active_disaster_type,
        unsupported_disaster_type,
        disaster_map_counter,
        disaster_hurricane_counter,
        dispatch_capacity,
        dispatch_epoch,
        vehicle_crashes_enabled,
        arcology_launch_active,
        arcology_launch_sites,
        arcology_launch_wait,
    } = &mut session.engine;
    let DayState {
        developed_tiles,
        power_usage_percent,
        water_usage_percent,
        bus_passengers,
        rail_passengers,
        subway_passengers,
        ship_home,
        city_status_resource_id,
        commerce_connections,
        industry_connections,
        mayor_approval,
        midi_playback_active,
        pending_disaster_type,
        pending_disaster_point,
        terminal_state,
        traffic_news_deadline_msec: _,
        stage_arcology_launch,
    } = day;
    words.int(developed_tiles);
    words.int(power_usage_percent);
    words.int(water_usage_percent);
    words.int(bus_passengers);
    words.int(rail_passengers);
    words.int(subway_passengers);
    words.point(ship_home);
    words.int(city_status_resource_id);
    words.int(commerce_connections);
    words.int(industry_connections);
    words.int(mayor_approval);
    words.flag(midi_playback_active);
    words.int(pending_disaster_type);
    words.point(pending_disaster_point);
    words.flag(terminal_state);
    words.flag(stage_arcology_launch);

    words.int(city_days);
    let mut question = QUESTIONS.iter().position(|name| name == pending_interaction).unwrap_or(0) as i64;
    words.int(&mut question);
    let Rect2i { position, size } = pending_military_site;
    words.point(position);
    words.point(size);
    words.int(pending_military_base_type);
    words.int(forced_military_base_type);
    let mut plays_scenario = scenario.is_some();
    words.flag(&mut plays_scenario);
    words.int(active_disaster_type);
    words.int(unsupported_disaster_type);
    words.int(disaster_map_counter);
    words.int(disaster_hurricane_counter);
    dispatch_capacity.iter_mut().for_each(|count| words.int(count));
    words.int(dispatch_epoch);
    words.flag(vehicle_crashes_enabled);
    words.flag(arcology_launch_active);
    words.int(arcology_launch_wait);
    let mut sites = arcology_launch_sites.len() as i64;
    words.int(&mut sites);

    if words.reads {
        let name = usize::try_from(question)
            .ok()
            .and_then(|at| QUESTIONS.get(at))
            .copied()
            .unwrap_or_default();
        *pending_interaction = name.into();
        // a question always stops the day of the city age
        *pending_day_schedule = (!name.is_empty()).then(|| DaySchedule::for_day(*city_days));
        *scenario = plays_scenario.then(|| Scenario::from_city(&session.city).ok()).flatten();
        *arcology_launch_sites = vec![Vec2i::ZERO; sites.clamp(0, City::tile_count(&session.city)) as usize];
    }

    arcology_launch_sites.iter_mut().for_each(|site| words.point(site));

    // a state from before the units has no words here, which reads as zeros
    let Units { epoch, last, sent } = units;
    words.int(epoch);
    last.iter_mut().for_each(|unit| words.int(unit));

    for sent in sent {
        let mut count = sent.len() as i64;
        words.int(&mut count);

        if words.reads {
            *sent = vec![(0, Vec2i::ZERO); count.clamp(0, MOST_UNITS) as usize];
        }

        for (unit, point) in sent {
            words.int(unit);
            words.point(point);
        }
    }
    exchange_names(session, names, words);
}

/// The texts that the city file cannot hold. A state without any has no words
/// for them, as before they existed.
fn exchange_names(session: &Session, names: &mut Names, words: &mut Words) {
    let mut kept = if words.reads { Vec::new() } else { names.used(&session.city) };
    let mut count = kept.len() as i64;

    if !words.reads && kept.is_empty() {
        return;
    }

    words.int(&mut count);
    kept.resize_with(count.clamp(0, MOST_LABELS) as usize, Default::default);

    for (label, text) in &mut kept {
        words.int(label);
        let mut letters: Vec<i64> = text.chars().map(|letter| i64::from(u32::from(letter))).collect();
        let mut count = letters.len() as i64;
        words.int(&mut count);
        letters.resize(count.clamp(0, MOST_LETTERS as i64) as usize, 0);
        letters.iter_mut().for_each(|letter| words.int(letter));
        *text = letters
            .iter()
            .filter_map(|letter| char::from_u32(u32::try_from(*letter).ok()?))
            .collect();
    }

    *names = Names::restore(kept.into_iter());
}
