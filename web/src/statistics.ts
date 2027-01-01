// The pages of the population, the industries and the neighbors.
import { button, element, write } from './dom';
import { helpSign, industryHelp, shareText } from './help';
import { icon } from './icons';
import { INDUSTRY_PAGE, INFO_TITLES, NEIGHBOR_PAGE, POPULATION_PAGE, UNITS_OF_VALUES } from './info-texts';
import type { InfoPage } from './info';
import { neighborName } from './neighbor-names';
import { chips } from './parts';

const YEARS_IN_COHORT = 5;
const HIGHEST_INDUSTRY_TAX = 20;
/** The order of the neighbors on the page: from the right top around the map. */
const SIDES = [3, 0, 1, 2];
/** The edge of the diamond at each side. */
const EDGES = ['M41 13L22 23', 'M22 23L3 13', 'M3 13L22 3', 'M22 3L41 13'];

const number = (value: number): string => value.toLocaleString('en-US');
const people = (value: number): string => UNITS_OF_VALUES.people(number(value));
type OfAge = 'residents' | 'lifeExpectancy' | 'education';
/** The values of each age, as the bars show them. */
const OF_AGES: Record<OfAge, (value: number) => string> = {
  residents: number,
  lifeExpectancy: (value) => UNITS_OF_VALUES.years(String(value)),
  education: String,
};

/** A list of names with values. It gives the places of the values. */
function facts(names: string[]): { list: HTMLElement; values: HTMLElement[] } {
  const list = element('dl', 'facts');
  const values = names.map((name) => {
    const value = element('dd');
    list.append(element('dt', '', name), value);
    return value;
  });
  return { list, values };
}

const bar = (): { track: HTMLElement; fill: HTMLElement } => {
  const [track, fill] = [element('span', 'amount-bar'), element('i')];
  track.append(fill);
  return { track, fill };
};

export const populationPage: InfoPage = {
  id: 'population',
  title: INFO_TITLES.population,
  icon: 'people',
  open: (place) => {
    const { engine } = place;
    const body = element('div', 'stack');
    const { list, values } = facts([POPULATION_PAGE.total, POPULATION_PAGE.zones, POPULATION_PAGE.arcologies, POPULATION_PAGE.workforce, POPULATION_PAGE.life, POPULATION_PAGE.education]);
    const ages = element('div', 'ages');
    const rows = engine.population().cohorts.map((_, at) => {
      const row = element('div', 'age', `<span>${POPULATION_PAGE.age(at * YEARS_IN_COHORT)}</span>`);
      const { track, fill } = bar();
      const count = element('b');
      track.append(count);
      row.append(track);
      ages.append(row);
      return { fill, count };
    });
    let shown: OfAge = 'residents';
    const kinds = chips<OfAge>(POPULATION_PAGE.kind, [POPULATION_PAGE.kinds], shown, (kind) => {
      shown = kind;
      update();
    });
    body.append(list, element('h3', '', POPULATION_PAGE.ages), kinds, ages);

    const update = (): void => {
      const { zones, arcologies, workforcePercent, workforceLifeExpectancy, workforceEducation, cohorts } = engine.population();
      [people(place.status().population), people(zones), people(arcologies), UNITS_OF_VALUES.percent(String(workforcePercent)), UNITS_OF_VALUES.years(String(workforceLifeExpectancy)), String(workforceEducation)].forEach((text, at) => write(values[at]!, text));
      const most = Math.max(1, ...cohorts.map((cohort) => cohort[shown]));
      cohorts.forEach((cohort, at) => {
        rows[at]!.fill.style.setProperty('--v', String(cohort[shown] / most));
        // an age without residents has no other values
        write(rows[at]!.count, shown === 'residents' || cohort.residents > 0 ? OF_AGES[shown](cohort[shown]) : POPULATION_PAGE.none);
      });
    };
    place.show(INFO_TITLES.population, body, { refresh: update });
    update();
  },
};

export const industriesPage: InfoPage = {
  id: 'industries',
  title: INFO_TITLES.industries,
  icon: 'factory',
  open: (place) => {
    const { engine } = place;
    const body = element('div', 'stack');
    const card = element('div', 'rates');
    const { list, values } = facts([INDUSTRY_PAGE.whole]);
    const empty = element('p', 'note', INDUSTRY_PAGE.empty);
    /** Writes the numbers of the board that was opened last. */
    let explained = (): void => {};
    const sign = (name: string, industry: number | null): HTMLElement =>
      helpSign(name, () => {
        const help = industryHelp(industry);
        explained = () => help.update(engine.industries());
        explained();
        place.explain(help.board);
      });
    const rows = INDUSTRY_PAGE.names.map((name, industry) => {
      const row = element('div', 'rate industry');
      row.dataset.industry = String(industry);
      const head = element('div', 'rate-head', `<b>${name}</b>`);
      const share = element('span', 'amount');
      head.append(sign(name, industry), share);
      const { track, fill } = bar();
      const line = element('div', 'industry-tax');
      const demand = element('span', 'demand');
      const tax = element('output');
      const change = (by: number): void => {
        engine.setIndustryTax(industry, engine.industries().items[industry]!.tax + by);
        place.changed();
        update();
      };
      const less = button('', icon('minus', 20), `${name}の税を下げる`, () => change(-1));
      const more = button('', icon('plus', 20), `${name}の税を上げる`, () => change(1));
      line.append(demand, element('span', '', INDUSTRY_PAGE.tax), less, tax, more);
      row.append(head, track, line);
      card.append(row);
      return { share, fill, demand, tax, less, more };
    });
    const note = element('div', 'sign-note');
    note.append(element('p', 'note', INDUSTRY_PAGE.note), sign(INDUSTRY_PAGE.taxes, null));
    body.append(list, empty, card, note);

    const update = (): void => {
      const { taxRate, items } = engine.industries();
      const whole = items.reduce((sum, { share }) => sum + share, 0);
      write(values[0]!, UNITS_OF_VALUES.percent(String(taxRate)));
      empty.hidden = whole > 0;
      items.forEach(({ share, tax, demand }, at) => {
        const row = rows[at]!;
        row.fill.style.setProperty('--v', String(whole ? share / whole : 0));
        write(row.share, shareText(share, whole));
        write(row.demand, `${INDUSTRY_PAGE.demand} ${demand}`);
        write(row.tax, UNITS_OF_VALUES.percent(String(tax)));
        row.less.disabled = tax <= 0;
        row.more.disabled = tax >= HIGHEST_INDUSTRY_TAX;
      });
      explained();
    };
    place.show(INFO_TITLES.industries, body, { refresh: update });
    update();
  },
};

export const neighborsPage: InfoPage = {
  id: 'neighbors',
  title: INFO_TITLES.neighbors,
  icon: 'globe',
  open: (place) => {
    const { engine } = place;
    const body = element('div', 'stack');
    const { list, values } = facts([NEIGHBOR_PAGE.nation]);
    const card = element('div', 'rows');
    const counts = SIDES.map((side) => {
      const row = element(
        'div',
        'neighbor',
        `<svg width="44" height="26" viewBox="0 0 44 26" aria-hidden="true"><path class="land" d="M22 3L41 13L22 23L3 13z"/><path class="side" d="${EDGES[side]}"/></svg><span class="neighbor-name"><span></span><b>${NEIGHBOR_PAGE.sides[side]}</b></span>`,
      );
      row.dataset.side = String(side);
      const [both, count, value] = [element('span', 'neighbor-values'), element('span', 'amount'), element('small')];
      both.append(count, value);
      row.append(both);
      card.append(row);
      return { name: row.querySelector<HTMLElement>('.neighbor-name span')!, count, value };
    });
    body.append(list, element('h3', '', NEIGHBOR_PAGE.title), card);

    const update = (): void => {
      const { nationalPopulation, cities } = engine.neighbors();
      write(values[0]!, people(nationalPopulation * 1000));
      SIDES.forEach((side, at) => {
        const city = cities.find((known) => known.side === side)!;
        write(counts[at]!.name, city.name ? neighborName(city.name) : '');
        write(counts[at]!.count, city.name ? people(city.population) : NEIGHBOR_PAGE.ocean);
        write(counts[at]!.value, city.name ? NEIGHBOR_PAGE.value(number(city.value)) : '');
      });
    };
    place.show(INFO_TITLES.neighbors, body, { refresh: update });
    update();
  },
};
