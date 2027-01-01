// The pages of the ordinances and the bonds.
import { estimateYear, openMonths } from './budget';
import { button, element, money, write } from './dom';
import { BondRefusal } from './engine';
import { helpSign, ordinanceHelp } from './help';
import { icon } from './icons';
import { BONDS_PAGE, BUDGET, INFO_TITLES, MONTHS_PAGE, ORDINANCE_GROUPS, ORDINANCES_PAGE } from './info-texts';
import type { InfoPage, InfoPlace } from './info';
import { switchRow } from './newcity';
import { signed, sums, sureCard, writeMoney } from './parts';

/** The line that opens the months of the ordinances or the bonds. */
function monthsLink(place: InfoPlace, page: InfoPage & { id: 'ordinances' | 'bonds' }): HTMLElement {
  const link = button('choice link', `<b>${MONTHS_PAGE.link}</b>`, '', () => openMonths(place, page.id, () => page.open(place)));
  link.append(element('span', 'go-on', icon('next', 18)));
  return link;
}

export const ordinancesPage: InfoPage & { id: 'ordinances' } = {
  id: 'ordinances',
  title: INFO_TITLES.ordinances,
  icon: 'scroll',
  open: (place) => {
    const { engine } = place;
    const now = engine.ordinances();
    const body = element('div', 'stack');
    const head = sums([ORDINANCES_PAGE.yearly, '']);
    const amounts: HTMLElement[] = [];
    /** Writes the numbers of the board that was opened last. */
    let explained = (): void => {};
    body.append(head.body);

    ORDINANCE_GROUPS.forEach(([title, names], group) => {
      const card = element('div', 'rows');
      names.forEach((name, own) => {
        const ordinance = group * 4 + own;
        const line = switchRow(name, ' ', now.items[ordinance]!.enabled, (on) => {
          engine.setOrdinance(ordinance, on);
          place.changed();
          update();
        });
        line.dataset.ordinance = String(ordinance);
        amounts.push(line.querySelector('small')!);
        const box = element('div', 'sign-row');
        const sign = helpSign(name, () => {
          const help = ordinanceHelp(ordinance);
          explained = () => help.update(engine.ordinances().items[ordinance]!);
          explained();
          place.explain(help.board);
        });
        box.append(line, sign);
        card.append(box);
      });
      body.append(element('h3', '', title), card);
    });

    body.append(monthsLink(place, ordinancesPage));

    const update = (): void => {
      const { yearly, estimate, items } = engine.ordinances();
      const year = estimateYear(place, engine.budget());
      write(head.labels[1]!, year ? BUDGET.estimateOf(year) : BUDGET.estimate);
      writeMoney(head.values[0]!, yearly, signed(yearly));
      writeMoney(head.values[1]!, estimate, signed(estimate));
      items.forEach((item, at) => {
        write(amounts[at]!, ORDINANCES_PAGE.perYear(signed(item.yearly)));
        // the council starts some by itself
        amounts[at]!.closest('button')!.setAttribute('aria-checked', String(item.enabled));
      });
      explained();
    };
    place.show(INFO_TITLES.ordinances, body, { refresh: update });
    update();
  },
};

export const bondsPage: InfoPage & { id: 'bonds' } = {
  id: 'bonds',
  title: INFO_TITLES.bonds,
  icon: 'bond',
  open: (place) => {
    const { engine } = place;
    const body = element('div', 'stack');
    const list = element('dl', 'facts');
    const values = [BUDGET.funds, BONDS_PAGE.count, BONDS_PAGE.owed, BONDS_PAGE.averageRate, BONDS_PAGE.yearlyInterest, BONDS_PAGE.offeredRate].map((label) => {
      const value = element('dd');
      list.append(element('dt', '', label), value);
      return value;
    });
    body.append(list);

    /** A button, then the question in its place. */
    const act = (issue: boolean): { update(): void } => {
      const box = element('div', 'stack');
      const { amount } = engine.bonds();
      const why = element('p', 'note bad');
      const ask = button('ghost', (issue ? BONDS_PAGE.issue : BONDS_PAGE.repay)(money(amount)), '', () => {
        const { offeredRate } = engine.bonds();
        const question = issue ? BONDS_PAGE.issueQuestion(money(amount), offeredRate, money((amount * offeredRate) / 100)) : BONDS_PAGE.repayQuestion(money(amount));
        const sure = sureCard(question, issue ? BONDS_PAGE.issueAnswer : BONDS_PAGE.repayAnswer, run, close);
        box.replaceChildren(sure);
        sure.scrollIntoView({ block: 'nearest' });
      });
      const close = (): void => box.replaceChildren(ask, why);
      const run = (): void => {
        const refused = issue ? engine.issueBond() : engine.repayBond();
        close();
        place.changed();
        update();
        place.say(refused === BondRefusal.none ? (issue ? BONDS_PAGE.issued : BONDS_PAGE.repaid) : (BONDS_PAGE.refused[refused] ?? BONDS_PAGE.otherwise));
      };
      close();
      body.append(box);
      return {
        update: () => {
          const bonds = engine.bonds();
          const refusal = issue ? bonds.issueRefusal : bonds.repayRefusal;
          ask.disabled = refusal !== BondRefusal.none;
          why.hidden = !ask.disabled;
          write(why, BONDS_PAGE.refused[refusal] ?? BONDS_PAGE.otherwise);
        },
      };
    };
    const credit = sums([BONDS_PAGE.credit, BONDS_PAGE.cityValue]);
    body.append(credit.body, element('p', 'note', BONDS_PAGE.creditNote));
    const actions = [act(true), act(false)];
    const each = element('div', 'stack');
    const ratesOfAll = element('ol', 'bond-rates');
    each.append(element('h3', '', BONDS_PAGE.each), ratesOfAll);
    body.append(each, monthsLink(place, bondsPage));

    const update = (): void => {
      const { count, averageRate, yearlyInterest, offeredRate, amount, credit: rating, cityValue, rates } = engine.bonds();
      const { funds } = place.status();
      [money(funds), BONDS_PAGE.counted(count), money(count * amount), `${averageRate}%`, money(yearlyInterest), `${offeredRate}%`].forEach((text, at) => write(values[at]!, text));
      write(credit.values[0]!, BONDS_PAGE.rated(rating + 1));
      // the city keeps its value in thousands
      write(credit.values[1]!, money(cityValue * 1000));
      each.hidden = rates.length === 0;
      ratesOfAll.replaceChildren(...rates.map((rate, at) => element('li', '', `<small>${at + 1}</small><b>${rate}%</b>`)));
      actions.forEach((action) => action.update());
    };
    place.show(INFO_TITLES.bonds, body, { refresh: update });
    update();
  },
};
