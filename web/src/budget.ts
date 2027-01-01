// The budget, as a page and as the question of each year. A slider only tries a
// rate: the city gets the rates with the button below.
import { button, element, write } from './dom';
import { BUDGET_ITEMS, HIGHEST_TAX, type Budget, type BudgetItemName } from './engine';
import { icon } from './icons';
import { BUDGET, BUDGET_NAMES, INFO_TITLES, MONTHS_PAGE } from './info-texts';
import type { InfoPage, InfoPlace } from './info';
import { switchRow } from './newcity';
import { signed, sums, table, writeMoney } from './parts';
import { isDesk } from './screen';
import { Heard } from './sound';

const TAXES: BudgetItemName[] = ['homesTax', 'commerceTax', 'industryTax'];
const SERVICES: BudgetItemName[] = ['police', 'fire', 'health', 'schools', 'colleges'];
const NETWORK: BudgetItemName[] = ['roads', 'highways', 'bridges', 'rails', 'subways', 'tunnels'];
/** The buttons beside a slider change a funding by this much, and a tax by 1. */
const STEP = 5;

/** What the player tries. It stays while the player looks at the bonds and comes back. */
interface Draft {
  rates: number[];
  /** Rows without costs show too. */
  whole: boolean;
  automatic: boolean;
}

/** The question of the year: it takes the rates and the automatic budget. */
export type Decide = (rates: number[], automatic: boolean) => void;

/** The year of an estimate: 0 is this year. After December, and until the settlement, it is the next one. */
export function estimateYear(place: InfoPlace, budget: Budget): number {
  const { year, month } = place.status();
  return budget.yearEnd ? (month === 1 ? year : year + 1) : 0;
}

/** The twelve months of one item, with the rates that the player tries. The arrow goes to `back`. */
export function openMonths(place: InfoPlace, name: BudgetItemName, back: () => void, rates?: readonly number[]): void {
  const { engine } = place;
  const body = element('div', 'stack');
  const head = sums(['', '']);
  const list = element('div');
  body.append(head.body, list, element('p', 'note', MONTHS_PAGE.note));
  // the other two items have no number and no rate that the player knows
  const count = TAXES.includes(name) ? MONTHS_PAGE.taxed : SERVICES.includes(name) ? MONTHS_PAGE.facilities : NETWORK.includes(name) ? MONTHS_PAGE.tiles : '';

  const update = (): void => {
    const budget = engine.budget(rates);
    const { yearToDate, estimate } = budget.items[name];
    const year = estimateYear(place, budget);
    write(head.labels[0]!, year ? BUDGET.yearToDateOf(year - 1) : BUDGET.yearToDate);
    write(head.labels[1]!, year ? BUDGET.estimateOf(year) : BUDGET.estimate);
    writeMoney(head.values[0]!, yearToDate, signed(yearToDate));
    writeMoney(head.values[1]!, estimate, signed(estimate));
    let sum = 0;
    const rows = engine.budgetMonths(rates)[name].map(({ base, rate, amount }, at) => {
      sum += amount;
      return [MONTHS_PAGE.month(at + 1), ...(count ? [base.toLocaleString('en-US'), `${rate}%`] : []), signed(amount), signed(sum)];
    });
    list.replaceChildren(table([MONTHS_PAGE.monthHead, ...(count ? [count, MONTHS_PAGE.rate] : []), MONTHS_PAGE.amount, MONTHS_PAGE.sum], rows, budget.months, MONTHS_PAGE.ahead));
  };
  place.show(MONTHS_PAGE.title(BUDGET_NAMES[name]), body, { back, refresh: update });
  update();
}

export const ratesOf = (budget: Budget): number[] => BUDGET_ITEMS.map((name) => budget.items[name].rate);

export function openBudget(place: InfoPlace, decide?: Decide, kept?: Draft): void {
  const { engine } = place;
  const now = engine.budget();
  const draft = kept ?? { rates: ratesOf(now), whole: false, automatic: now.automatic === 1 };
  const again = (): void => openBudget(place, decide, draft);
  const updates: ((budget: Budget, year: number) => void)[] = [];

  const body = element('div', 'stack budget');
  const head = sums([BUDGET.funds, '', '', '']);
  if (decide) body.append(element('p', 'note', BUDGET.asked));
  body.append(head.body, element('p', 'note', MONTHS_PAGE.hint));
  /** Back to this page, where the player left it. */
  const back = (): (() => void) => {
    const holder = body.parentElement!;
    const { scrollTop } = holder;
    return () => {
      again();
      holder.scrollTop = scrollTop;
    };
  };

  const row = (name: BudgetItemName): HTMLElement => {
    const at = BUDGET_ITEMS.indexOf(name);
    const label = BUDGET_NAMES[name];
    const highest = TAXES.includes(name) ? HIGHEST_TAX : 100;
    const made = element('div', 'rate');
    made.dataset.item = name;
    const top = button('rate-head', `<b>${label}</b>`, '', () => openMonths(place, name, back(), draft.rates));
    const [count, amount] = [element('small'), element('span', 'amount')];
    top.append(count, amount, element('span', 'go-on', icon('next', 18)));
    const line = element('div', 'slider');
    const input = element('input');
    const shown = element('output');
    Object.assign(input, { type: 'range', min: '0', max: String(highest), step: '1', value: String(draft.rates[at]) });
    input.setAttribute('aria-label', label);
    const take = (value: number): void => {
      const before = draft.rates[at]!;
      const rate = (draft.rates[at] = Math.min(highest, Math.max(0, value)));
      if (TAXES.includes(name) && rate !== before) place.play([rate > before ? Heard.taxUp : Heard.taxDown]);
      update();
    };
    const step = highest === HIGHEST_TAX ? 1 : STEP;
    input.addEventListener('input', () => take(Number(input.value)));
    line.append(
      button('', icon('minus', 20), `${label}${BUDGET.less}`, () => take(draft.rates[at]! - step)),
      input,
      button('', icon('plus', 20), `${label}${BUDGET.more}`, () => take(draft.rates[at]! + step)),
      shown,
    );
    made.append(top, line);
    updates.push((budget, year) => {
      const { base, estimate } = budget.items[name];
      const rate = draft.rates[at]!;
      if (Number(input.value) !== rate) input.value = String(rate);
      input.style.setProperty('--p', String(rate / highest));
      write(shown, `${rate}%`);
      write(count, SERVICES.includes(name) ? `${base}か所` : NETWORK.includes(name) ? `${base.toLocaleString('en-US')}マス分` : '');
      write(amount, BUDGET.inYear(signed(estimate), year));
    });
    return made;
  };

  const group = (title: string, names: BudgetItemName[]): void => {
    if (names.length === 0) return;
    const card = element('div', 'rates');
    card.append(...names.map(row));
    body.append(element('h3', '', title), card);
  };
  const used = (name: BudgetItemName): boolean => draft.whole || now.items[name].base !== 0;
  group(BUDGET.taxes, TAXES);
  group(BUDGET.services, SERVICES.filter(used));
  group(BUDGET.network, NETWORK.filter(used));
  const unused = [...SERVICES, ...NETWORK].filter((name) => now.items[name].base === 0);
  if (unused.length > 0) {
    const names = `<span><b>${BUDGET.empty(unused.length)}</b><small>${unused.map((name) => BUDGET_NAMES[name]).join('、')}</small></span>`;
    const more = button('fold', `${names}${icon(draft.whole ? 'minus' : 'plus', 18)}`, '', () => {
      draft.whole = !draft.whole;
      back()();
    });
    more.setAttribute('aria-expanded', String(draft.whole));
    body.append(more);
  }

  body.append(element('h3', '', BUDGET.others));
  for (const [name, page] of [['ordinances', 'ordinances'], ['bonds', 'bonds']] as const) {
    const amount = element('span', 'amount');
    const entry = button('choice link', `<b>${BUDGET_NAMES[name]}</b>`, '', () => place.go(page, again));
    entry.append(amount, element('span', 'go-on', icon('next', 18)));
    body.append(entry);
    updates.push((budget, year) => write(amount, BUDGET.inYear(signed(budget.items[name].estimate), year)));
  }
  body.append(
    switchRow(BUDGET.automatic, BUDGET.automaticNote, draft.automatic, (on) => {
      draft.automatic = on;
      if (decide) return;
      // the rates of the city, not those that the player tries
      engine.setBudget(ratesOf(engine.budget()), on);
      place.changed();
    }),
    element('p', 'note', BUDGET.settlement),
  );

  const foot = element('div', 'pair');
  const revert = button('ghost', BUDGET.revert, '', () => {
    draft.rates = ratesOf(engine.budget());
    update();
  });
  const apply = button('primary', decide ? BUDGET.goOn : BUDGET.apply, '', () => {
    if (decide) return decide(draft.rates, draft.automatic);
    engine.setBudget(draft.rates, draft.automatic);
    place.changed();
    draft.rates = ratesOf(engine.budget());
    update();
    place.say(BUDGET.applied);
  });
  foot.append(revert, apply);

  /** Show the budget as it would be with the rates of the draft. */
  function update(): void {
    const budget = engine.budget(draft.rates);
    // the player builds while the window is open: an item gets its first costs, or loses them
    if (isDesk() && !decide && body.parentElement && [...SERVICES, ...NETWORK].some((name) => (budget.items[name].base === 0) !== unused.includes(name))) return back()();
    const changed = ratesOf(engine.budget()).some((rate, at) => rate !== draft.rates[at]);
    const year = estimateYear(place, budget);
    [BUDGET.funds, ...(year ? [BUDGET.settledYearEnd, BUDGET.yearToDateOf(year - 1), BUDGET.estimateOf(year)] : [BUDGET.settled, BUDGET.yearToDate, BUDGET.estimate])].forEach((label, at) => write(head.labels[at]!, label));
    writeMoney(head.values[0]!, budget.funds);
    writeMoney(head.values[1]!, budget.settledFunds);
    writeMoney(head.values[2]!, budget.yearToDate, signed(budget.yearToDate));
    writeMoney(head.values[3]!, budget.estimate, signed(budget.estimate));
    updates.forEach((run) => run(budget, year));
    revert.hidden = !changed;
    foot.classList.toggle('one', !changed);
    foot.parentElement?.toggleAttribute('hidden', !changed && !decide);
  }
  const title = decide ? BUDGET.title(estimateYear(place, now) || place.status().year) : INFO_TITLES.budget;
  place.show(title, body, { foot, refresh: update });
  update();
}

export const budgetPage: InfoPage = { id: 'budget', title: INFO_TITLES.budget, icon: 'coin', open: (place) => openBudget(place) };
