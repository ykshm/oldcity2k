// The pages of the ordinances and the bonds.
import { estimateYear } from './budget';
import { button, element, money, write } from './dom';
import { BondRefusal } from './engine';
import { BONDS_PAGE, BUDGET, INFO_TITLES, ORDINANCE_GROUPS, ORDINANCES_PAGE } from './info-texts';
import type { InfoPage } from './info';
import { switchRow } from './newcity';
import { signed, sums, sureCard, writeMoney } from './parts';

export const ordinancesPage: InfoPage = {
  id: 'ordinances',
  title: INFO_TITLES.ordinances,
  icon: 'scroll',
  open: (place) => {
    const { engine } = place;
    const now = engine.ordinances();
    const body = element('div', 'stack');
    const head = sums([ORDINANCES_PAGE.yearly, '']);
    const amounts: HTMLElement[] = [];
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
        card.append(line);
      });
      body.append(element('h3', '', title), card);
    });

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
    };
    place.show(INFO_TITLES.ordinances, body, { refresh: update });
    update();
  },
};

export const bondsPage: InfoPage = {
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
    const actions = [act(true), act(false)];

    const update = (): void => {
      const { count, averageRate, yearlyInterest, offeredRate, amount } = engine.bonds();
      const { funds } = place.status();
      [money(funds), BONDS_PAGE.counted(count), money(count * amount), `${averageRate}%`, money(yearlyInterest), `${offeredRate}%`].forEach((text, at) => write(values[at]!, text));
      actions.forEach((action) => action.update());
    };
    place.show(INFO_TITLES.bonds, body, { refresh: update });
    update();
  },
};
