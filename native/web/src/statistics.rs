//! The graphs, the residents, the industries and the neighbors, as numbers.
//! The simulation keeps them in the city data; the windows of the scripts only
//! draw them. `docs/web-port/stage4.md` lists the values.

use sc2k_sim::sim::bytes::read_u32_be;
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::civic::neighbors;
use sc2k_sim::sim::ids::{sc2budget_layout as budget, sc2graph_layout as graph, sc2industry_layout as industry, sc2misc_layout as misc};
use sc2k_sim::sim::tools::query::actions;

const COHORTS: i64 = 20;
const COHORT_SIZE: i64 = 12;

/// The sixteen histories one after the other, each with 12 months, 20 half
/// years and 20 steps of five years, the newest first.
pub fn graphs(city: &City) -> Result<Vec<f64>, String> {
    if city.xgrp.data.len() as i64 != graph::SIZE {
        return Err("The graph data has the wrong size".into());
    }

    Ok((0..graph::SERIES_COUNT * graph::VALUES_PER_SERIES)
        .map(|at| read_u32_be(&city.xgrp.data, at * graph::VALUE_SIZE) as f64)
        .collect())
}

/// The land use that the city hall counts: for each of the eleven categories
/// its tiles and its whole percent of all counted tiles. The order is that of
/// `query::actions`: transportation, power, water, residential, commercial,
/// industrial, ports, education, health and safety, recreation, arcologies.
pub fn land_use(city: &City) -> Result<Vec<f64>, String> {
    let analysis = actions::city_analysis(city)?;

    Ok((1..actions::CATEGORY_COUNT)
        .flat_map(|category| [analysis.counts[category], analysis.percent(category)])
        .map(|value| value as f64)
        .collect())
}

/// The residents in the zones and in the arcologies; the percent, the life
/// expectancy and the education of the work force; then for each five years of
/// age the residents, their life expectancy and their education.
pub fn population(city: &City) -> Vec<f64> {
    let mut values: Vec<i64> = [
        misc::NORMAL_POPULATION,
        misc::ARCOLOGY_POPULATION,
        misc::WORKFORCE_PERCENT,
        misc::WORKFORCE_LIFE_EXPECTANCY,
        misc::WORKFORCE_EDUCATION,
    ]
    .iter()
    .map(|at| city.misc_u32(*at))
    .collect();

    for cohort in 0..COHORTS {
        let [residents, education, life] = [0, 4, 8].map(|at| city.misc_u32(misc::POPULATION_TABLE + cohort * COHORT_SIZE + at));
        let each = |points: i64| points.checked_div(residents).unwrap_or(0);
        values.extend([residents, each(life), each(education)]);
    }

    values.into_iter().map(|value| value as f64).collect()
}

/// The tax rate of all industry, then for each of the eleven industries its
/// share, its extra tax and its demand.
pub fn industries(city: &City) -> Vec<f64> {
    let tax = misc::BUDGETS + budget::INDUSTRIAL * budget::RECORD_SIZE + budget::FUNDING;
    let mut values = vec![city.misc_i32(tax)];

    for index in 0..industry::COUNT {
        let at = misc::INDUSTRIES + index * industry::RECORD_SIZE;
        let word = |field: i64| i64::from(city.misc_u32(at + field) as i16);
        values.extend([
            city.misc_u32(at + industry::RATIO),
            word(industry::TAX_RATE),
            word(industry::DEMAND),
        ]);
    }

    values.into_iter().map(|value| value as f64).collect()
}

/// The weather now: its number, 0 through 11, in the order of
/// `aftermath::WEATHER_NAMES`. The simulation reads the same byte.
pub fn weather(city: &City) -> f64 {
    (city.weather_type() & 0xff) as f64
}

/// The residents of the nation in thousands, then for each neighbor the map
/// side that it borders, its name number, or 0 for the ocean, its residents and
/// its value. The sides are 0 high x, 1 high y, 2 low x and 3 low y.
pub fn neighbor_cities(city: &City) -> Vec<f64> {
    let mut values = vec![city.misc_u32(misc::NATIONAL_POPULATION)];

    for slot in 0..neighbors::COUNT {
        let word = |field: i64| city.misc_u32(misc::NEIGHBORS + slot * neighbors::STRIDE + field);
        let side = neighbors::side_of_slot(slot, city.compass_rotation());
        values.extend([side, word(0) & 0xffff, word(4), word(8)]);
    }

    values.into_iter().map(|value| value as f64).collect()
}
