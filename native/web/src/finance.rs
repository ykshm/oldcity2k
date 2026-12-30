//! The budget, the ordinances, the bonds and the taxes of single industries.
//! The rules are in `sc2k_sim::sim::economy`, except the year-end forecast and
//! the industry taxes, which only the scripts have: `budget_report.gd` and
//! `industry_tax_command.gd`. `docs/web-port/stage4.md` lists the values.

use sc2k_sim::sim::city::City;
use sc2k_sim::sim::economy::{bonds, budget, city_value, divide_toward_zero, ordinances, to_i32};
use sc2k_sim::sim::ids::city_calendar::MONTHS_PER_YEAR;
use sc2k_sim::sim::ids::{ordinance_ids, sc2budget_layout as layout, sc2industry_layout as industry, sc2misc_layout as misc};
use sc2k_sim::sim::landmarks;

pub const ITEMS: usize = layout::COUNT as usize;
/// What a year of an item is divided by, as `ANNUAL_DIVISOR_FACTORS` of the budget phase.
const DIVISORS: [i64; ITEMS] = [75, 75, 75, 75, -100, -1, -1, -2, -4, -1, -1000, -500, -400, -250, -250, -250];
pub const HIGHEST_TAX: i32 = 22;
const FULL_FUNDING: i32 = 100;
const HIGHEST_INDUSTRY_TAX: i64 = 20;
/// The credit ratings: 0 the best to 6 the worst.
const WORST_CREDIT: i64 = 6;
/// A rate of 1 percent in the budget record of the bonds.
const BOND_RATE_UNIT: f64 = 10_000.0;

/// The tax or funding rate of each budget item.
pub type Rates = [i32; ITEMS];

/// The rates of the city, with the wanted taxes and fundings in their range.
/// The rates of the ordinances and the bonds are not for the player.
pub fn rates(city: &City, wanted: Option<Rates>) -> Rates {
    let mut rates = [0; ITEMS];
    rates.copy_from_slice(&budget::funding_values(city));

    if let Some(wanted) = wanted {
        for (item, rate) in rates.iter_mut().enumerate() {
            match item as i64 {
                layout::RESIDENTIAL..=layout::INDUSTRIAL => *rate = wanted[item].clamp(0, HIGHEST_TAX),
                layout::ORDINANCES | layout::BONDS => {}
                _ => *rate = wanted[item].clamp(0, FULL_FUNDING),
            }
        }
    }

    rates
}

/// One budget item: the months that passed are in `history`.
struct Item {
    cost: i64,
    rate: i64,
    year_to_date: i64,
    months: i64,
    year_end: bool,
}

impl Item {
    fn new(city: &City, item: usize, rates: &Rates) -> Self {
        let offset = offset(item);
        let (cost, rate) = landmarks::monthly_terms(city, item as i64, city.misc_i32(offset), rates[item].into());
        let year_end = city.misc_u32(misc::YEAR_END) != 0;

        Self {
            cost,
            rate,
            year_to_date: city.misc_i32(offset + layout::YEAR_TO_DATE),
            months: if year_end { MONTHS_PER_YEAR } else { city.current_month() },
            year_end,
        }
    }

    /// The year with the rest of its months as they are now. At the end of a
    /// year it is the next one.
    fn estimate(&self) -> i64 {
        let month = to_i32(self.cost * self.rate);

        if self.year_end {
            to_i32(month * MONTHS_PER_YEAR)
        } else {
            to_i32(self.year_to_date + month * (MONTHS_PER_YEAR - self.months))
        }
    }
}

fn offset(item: usize) -> i64 {
    ordinances::budget_offset(item as i64)
}

/// The budget with `rates`: seven values of the whole city, then for each item
/// its monthly base, its rate, and the dollars of this year until now and of the
/// whole year. Income is positive and spending negative.
pub fn report(city: &City, rates: &Rates) -> Vec<f64> {
    let items: Vec<Item> = (0..ITEMS).map(|item| Item::new(city, item, rates)).collect();
    let (year_end, months) = (items[0].year_end, items[0].months);
    let [year_to_date, estimate] = [|item: &Item| item.year_to_date, Item::estimate].map(|amount| {
        let sum = items
            .iter()
            .zip(DIVISORS)
            .fold(0, |sum, (item, divisor)| to_i32(sum + amount(item) / divisor));
        sum / MONTHS_PER_YEAR
    });
    let settled = to_i32(city.funds() + if year_end { year_to_date } else { estimate });
    let mut values = vec![
        i64::from(city.auto_budget_enabled()),
        i64::from(year_end),
        months,
        city.funds(),
        year_to_date,
        estimate,
        settled,
    ];

    for (item, divisor) in items.iter().zip(DIVISORS) {
        let year = divisor * MONTHS_PER_YEAR;
        values.extend([item.cost, item.rate, item.year_to_date / year, item.estimate() / year]);
    }

    numbers(values)
}

/// The twelve months of each item: the monthly base, the rate and the dollars.
/// The months that did not pass are as they would be with `rates`.
pub fn months(city: &City, rates: &Rates) -> Vec<f64> {
    let mut values = Vec::with_capacity(ITEMS * MONTHS_PER_YEAR as usize * 3);

    for (item, divisor) in DIVISORS.iter().enumerate() {
        let now = Item::new(city, item, rates);
        let (mut sum, mut before) = (0, 0);

        for month in 0..MONTHS_PER_YEAR {
            let record = offset(item) + layout::MONTHS + month * layout::MONTH_RECORD_SIZE;
            let (cost, rate) = if month < now.months {
                (city.misc_i32(record), city.misc_i32(record + layout::MONTH_FUNDING))
            } else {
                (now.cost, now.rate)
            };
            sum = to_i32(sum + to_i32(cost * rate));
            // the parts add up to the year without a rounding error
            let after = sum / (divisor * MONTHS_PER_YEAR);
            values.extend([cost, rate, after - before]);
            before = after;
        }
    }

    numbers(values)
}

/// The dollars of the ordinances in a year at the present rate, until now, and
/// in this year; then for each ordinance 1 when it is on, and its dollars in a
/// year, on or off.
pub fn ordinance_list(city: &City) -> Result<Vec<f64>, String> {
    let now = ordinances::snapshot(&city.misc.data);

    if !now.ok {
        return Err(now.error);
    }

    let yearly = |raw: i64| divide_toward_zero(raw, ordinances::DISPLAY_CURRENT_DIVISOR);
    let mut values = vec![yearly(now.current_raw), now.year_to_date_amount, now.estimated_amount];

    for (ordinance, raw) in now.raw_costs.0.iter().enumerate() {
        values.extend([now.flags >> ordinance & 1, yearly(i64::from(*raw))]);
    }

    Ok(numbers(values))
}

/// Turn an ordinance on or off.
pub fn set_ordinance(city: &mut City, ordinance: i64, enabled: bool) -> Result<(), String> {
    if !(0..ordinance_ids::COUNT).contains(&ordinance) {
        return Err("There is no such ordinance".into());
    }

    let (result, changed) = ordinances::set_enabled(&city.misc.data, ordinance, enabled);

    if let Some(changed) = changed {
        city.misc.replace(changed);
    }

    if result.ok { Ok(()) } else { Err(result.error) }
}

/// Why the bank refuses a bond or a repayment.
fn refusal(status: &str) -> i64 {
    match status {
        "issued" | "repaid" | "confirmation_required" => 0,
        "credit_denied" => 1,
        "maximum_bonds" => 2,
        "no_bonds" => 3,
        "insufficient_funds" => 4,
        _ => 5,
    }
}

/// Nine values of the bonds, then the rate of each one in percent, the oldest first.
pub fn bond_list(city: &City) -> Result<Vec<f64>, String> {
    let value = city_value(city)?;
    let issue = bonds::issue(&city.misc.data, value, bonds::CONFIRMATION_UNSELECTED).result;
    let repay = bonds::repay(&city.misc.data, bonds::CONFIRMATION_UNSELECTED).result;

    for result in [&issue, &repay] {
        if !result.ok {
            return Err(result.error.clone());
        }
    }

    let rates: Vec<i64> = (0..issue.bond_count)
        .map(|bond| city.misc_u32(misc::BOND_RATES + bond * misc::WORD_SIZE) & 0xffff)
        .collect();
    let average = city.misc_i32(offset(layout::BONDS as usize) + layout::FUNDING) as f64 / BOND_RATE_UNIT;
    let federal = i64::from(city.misc_u32(misc::NATIONAL_FEDERAL_RATE) as i16);
    let mut values = numbers(vec![
        issue.bond_count,
        rates.iter().sum::<i64>() * bonds::BOND_VALUE / 100,
        federal + 1,
        issue.credit_value.clamp(0, WORST_CREDIT),
        value,
        refusal(&issue.status),
        refusal(&repay.status),
        bonds::BOND_VALUE,
    ]);
    values.insert(1, average);
    values.extend(numbers(rates));

    Ok(values)
}

/// Issue a bond, or repay the oldest. Gives 0, or why the bank refuses.
pub fn change_bonds(city: &mut City, issue: bool) -> Result<i64, String> {
    let outcome = if issue {
        let value = city_value(city)?;
        bonds::issue(&city.misc.data, value, bonds::CONFIRMATION_CONFIRMED)
    } else {
        bonds::repay(&city.misc.data, bonds::CONFIRMATION_CONFIRMED)
    };

    if !outcome.result.ok {
        return Err(outcome.result.error);
    }

    if let Some(changed) = outcome.misc.filter(|_| outcome.result.changed) {
        city.misc.replace(changed);
    }

    Ok(refusal(&outcome.result.status))
}

fn city_value(city: &City) -> Result<i64, String> {
    let value = city_value::calculate(city);

    if value.base.ok {
        Ok(value.city_value)
    } else {
        Err(value.base.error)
    }
}

/// Set the extra tax of one industry, or of all with -1. As the scripts do,
/// this keeps it in 0 through 20.
pub fn set_industry_tax(city: &mut City, wanted: i64, rate: i64) -> Result<(), String> {
    if !(-1..industry::COUNT).contains(&wanted) {
        return Err("There is no such industry".into());
    }

    for index in (0..industry::COUNT).filter(|index| wanted < 0 || wanted == *index) {
        let at = misc::INDUSTRIES + index * industry::RECORD_SIZE + industry::TAX_RATE;
        city.set_misc_i32(at, rate.clamp(0, HIGHEST_INDUSTRY_TAX));
    }

    Ok(())
}

fn numbers(values: Vec<i64>) -> Vec<f64> {
    values.into_iter().map(|value| value as f64).collect()
}
