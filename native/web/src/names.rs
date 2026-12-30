//! The texts that the player writes: signs, the names of facilities, and the
//! teams of stadiums. A city file keeps 23 ASCII characters for each label.
//! `Names` keeps the text of a label with other characters, and the file then
//! has `#`, the label number, and the ASCII characters of the text. A label
//! that the simulation cleared or used again no longer has these bytes, so an
//! old text never comes back.

use crate::tools::Reason;
use sc2k_sim::formats::sc2x::labels;
use sc2k_sim::sim::bytes::{read_u32_be, write_u16_be, write_u32_be};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids::STADIUM;
use sc2k_sim::sim::ids::{sc2label_layout as layout, sc2microsim_layout as facility, sc2misc_layout as misc};
use sc2k_sim::sim::overlay;
use sc2k_sim::sim::random::SimRandom;
use sc2k_sim::sim::tools::commands::building::facilities::{DYNAMIC_FIRST, Provision, provision_microsim};
use sc2k_sim::sim::tools::commands::sign;
use sc2k_sim::sim::tools::query;
use std::collections::BTreeMap;

/// The most characters of a text, in the file and outside.
pub const MOST_LETTERS: usize = layout::MAX_TEXT_BYTES as usize;
const TEAMS: i64 = labels::TEAM_COUNT as i64;
const ALL_TEAMS: i64 = (1 << TEAMS) - 1;

/// The texts that the file cannot hold, by label.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Names(BTreeMap<i64, String>);

impl Names {
    /// The text of a label.
    pub fn text(&self, city: &City, label: i64) -> String {
        let stored = query::label(city, label);

        match self.0.get(&label) {
            Some(text) if stored == in_file(label, text) => text.clone(),
            _ => stored,
        }
    }

    /// Keep the text of a label. Gives what the file gets.
    fn keep(&mut self, label: i64, text: &str) -> String {
        let file = in_file(label, text);

        if file == text {
            self.0.remove(&label);
        } else {
            self.0.insert(label, text.to_string());
        }

        file
    }

    /// The labels and texts that the city still uses.
    pub fn used(&self, city: &City) -> Vec<(i64, String)> {
        self.0
            .iter()
            .filter(|(label, text)| query::label(city, **label) == in_file(**label, text))
            .map(|(label, text)| (*label, text.clone()))
            .collect()
    }

    pub fn restore(kept: impl Iterator<Item = (i64, String)>) -> Self {
        Self(kept.collect())
    }
}

fn in_file(label: i64, text: &str) -> String {
    if text.is_ascii() {
        return text.to_string();
    }

    let ascii: String = text.chars().filter(char::is_ascii).collect();

    format!("#{label} {}", ascii.trim()).trim_end().chars().take(MOST_LETTERS).collect()
}

/// A text as the player writes it, without control characters, line breaks and
/// blanks at its ends.
fn tidy(text: &str) -> String {
    let letters: String = text
        .chars()
        .filter(|letter| !letter.is_control())
        .collect::<String>()
        .trim()
        .chars()
        .take(MOST_LETTERS)
        .collect();

    letters.trim_end().to_string()
}

/// A sign: its label, its tile and its text.
pub struct Sign {
    pub label: i64,
    pub point: Vec2i,
    pub text: String,
}

/// The signs with a text, in painter order.
pub fn signs(city: &City, names: &Names) -> Vec<Sign> {
    let edge = city.map_size;
    let mut signs: Vec<Sign> = overlay::sign_indices(&city.xtxt.data, 0, -1)
        .into_iter()
        .map(|index| {
            let index = i64::from(index);
            let label = overlay::read(&city.xtxt.data, index);

            Sign {
                label,
                point: Vec2i::new(index / edge, index % edge),
                text: names.text(city, label),
            }
        })
        .filter(|sign| !sign.text.is_empty())
        .collect();
    signs.sort_by_key(|sign| (sign.point.x + sign.point.y, sign.point.y));

    signs
}

/// Whether a sign can stand on a tile, and the label of the one that stands there.
pub fn sign_site(city: &City, point: Vec2i) -> (Reason, i64) {
    let index = city.index_of(point.x, point.y);

    if index < 0 {
        return (Reason::Outside, 0);
    }

    match overlay::read(&city.xtxt.data, index) {
        0 if free_labels(city) == 0 => (Reason::FacilityLimit, 0),
        0 => (Reason::None, 0),
        label if overlay::is_sign(label) => (Reason::None, label),
        _ => (Reason::Protected, 0),
    }
}

/// How many signs the city can still take.
fn free_labels(city: &City) -> usize {
    use sc2k_sim::sim::ids::sc2overlay_layout::{ORIGINAL_SIGN_FIRST, ORIGINAL_SIGN_LAST};

    (ORIGINAL_SIGN_FIRST..=ORIGINAL_SIGN_LAST)
        .filter(|label| query::label(city, *label).is_empty())
        .count()
}

/// Place a sign, change its text, or take it away with an empty text.
pub fn set_sign(city: &mut City, names: &mut Names, point: Vec2i, text: &str) -> Result<(Reason, i64), String> {
    let text = tidy(text);
    let (reason, old) = sign_site(city, point);

    if reason != Reason::None {
        return Ok((reason, 0));
    }

    if text.is_empty() {
        if old == 0 {
            return Ok((Reason::NoChange, 0));
        }

        names.0.remove(&old);
        sign::set_sign(city, point, "")?;

        return Ok((Reason::None, old));
    }

    // a new sign gets its label from the command
    let label = if old == 0 {
        sign::set_sign(city, point, "#")?.label_id
    } else {
        old
    };
    let file = names.keep(label, &text);
    sign::set_sign(city, point, &file)?;

    Ok((Reason::None, label))
}

/// The label and the record of the facility on a tile.
fn facility_at(city: &City, point: Vec2i) -> Option<(i64, usize)> {
    let index = city.index_of(point.x, point.y);
    let label = if index < 0 {
        0
    } else {
        overlay::facility_at(&city.xtxt.data, index)
    };

    if !overlay::is_facility(label) {
        return None;
    }

    let record = overlay::facility_record(label);
    query::microsim(city, record).filter(|record| record.tile_id != 0)?;

    Some((label, (record * facility::RECORD_SIZE) as usize))
}

/// The label of the facility on a tile, whether the player named it, and its name.
pub fn facility_name(city: &City, names: &Names, point: Vec2i) -> Option<(i64, bool, String)> {
    let (label, record) = facility_at(city, point)?;
    let text = names.text(city, label);
    let named = !text.is_empty() && text != default_name(city, i64::from(city.xmic.data[record]));

    Some((label, named, text))
}

/// Name the facility on a tile. An empty text gives it its first name again.
/// False without a facility.
pub fn name_facility(city: &mut City, names: &mut Names, point: Vec2i, text: &str) -> Result<bool, String> {
    let Some((label, record)) = facility_at(city, point) else {
        return Ok(false);
    };
    let mut text = tidy(text);

    if text.is_empty() {
        text = default_name(city, i64::from(city.xmic.data[record]));
    }

    let file = names.keep(label, &text);
    write_label(city, label, &file)?;

    Ok(true)
}

/// The name that a new facility of this building gets, from the command that builds it.
fn default_name(city: &City, building: i64) -> String {
    let records = city.xmic.data.len() as i64 / facility::RECORD_SIZE;
    let mut table = vec![0; layout::ORIGINAL_SIZE as usize];
    let request = Provision {
        tile: building,
        current_year: 0,
        misc: &city.misc.data,
        australian_locale: false,
        scurk_place_mode: false,
        record_budget: -1,
        first_free: DYNAMIC_FIRST,
    };
    let label = provision_microsim(
        &mut vec![0; (records * facility::RECORD_SIZE) as usize],
        &mut table,
        &mut vec![0; city.xtxt.data.len()],
        &request,
        &mut SimRandom::new(1),
    );

    labels::read(&table, label as usize, false).unwrap_or_default()
}

/// Change a label as the label editor of the original does: the bytes after
/// the terminator stay.
fn write_label(city: &mut City, label: i64, text: &str) -> Result<(), String> {
    let start = (label * layout::RECORD_SIZE) as usize;
    let mut table = city.xlab.data.clone();
    let record = table
        .get_mut(start..start + layout::RECORD_SIZE as usize)
        .ok_or("The label data has the wrong size")?;
    let bytes = &text.as_bytes()[..text.len().min(MOST_LETTERS)];
    record[0] = bytes.len() as u8;
    record[1..=bytes.len()].copy_from_slice(bytes);
    record[1 + bytes.len()] = 0;
    city.xlab.replace(table);

    Ok(())
}

/// A stadium on a tile: whether it still has no team, then for each game
/// whether a team of it is free, and the saved name of the team.
pub fn stadium(city: &City, names: &Names, point: Vec2i) -> Option<(bool, Vec<(bool, String)>)> {
    let record = stadium_at(city, point)?;
    let used = read_u32_be(&city.misc.data, misc::STADIUM_TEAMS) & ALL_TEAMS;
    let teams = (0..TEAMS)
        .map(|team| {
            let free = used == ALL_TEAMS || used & (1 << team) == 0;

            (free, names.text(city, labels::TEAM_LABEL_FIRST as i64 + team))
        })
        .collect();
    let label = record + facility::STAT_3 as usize;

    Some((city.xmic.data[label..label + 2] == [0, 0], teams))
}

fn stadium_at(city: &City, point: Vec2i) -> Option<usize> {
    facility_at(city, point)
        .map(|(_, record)| record)
        .filter(|record| i64::from(city.xmic.data[*record]) == STADIUM)
}

/// Give the stadium on a tile its team, as BuildingFacilities.assign_stadium_team.
/// False without a stadium that waits for a team, and for a game whose team is taken.
pub fn set_team(city: &mut City, names: &mut Names, point: Vec2i, team: i64, name: &str) -> Result<bool, String> {
    let free = match stadium(city, names, point) {
        Some((true, teams)) => usize::try_from(team)
            .ok()
            .and_then(|team| teams.get(team))
            .is_some_and(|team| team.0),
        _ => false,
    };
    let Some(record) = stadium_at(city, point).filter(|_| free) else {
        return Ok(false);
    };
    let label = labels::TEAM_LABEL_FIRST as i64 + team;
    let file = names.keep(label, &tidy(name));
    let mut records = city.xmic.data.clone();
    write_u16_be(&mut records, record as i64 + facility::STAT_2, team);
    write_u16_be(&mut records, record as i64 + facility::STAT_3, label);
    city.xmic.replace(records);
    write_label(city, label, &file)?;
    let mut data = city.misc.data.clone();
    let used = read_u32_be(&data, misc::STADIUM_TEAMS);
    write_u32_be(&mut data, misc::STADIUM_TEAMS, used | (1 << team));
    city.misc.replace(data);

    Ok(true)
}

/// The numbers of a text: the count of its characters, and their codes.
pub fn codes(text: &str) -> impl Iterator<Item = f64> {
    std::iter::once(text.chars().count() as f64).chain(text.chars().map(|letter| f64::from(letter as u32)))
}
