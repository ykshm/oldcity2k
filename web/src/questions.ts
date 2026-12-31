// The questions of the city. The time stands still until the player answers.
import { openBudget } from './budget';
import { button, element, money } from './dom';
import { MilitaryBase, Question, type Engine, type QuestionFacts, type Status } from './engine';
import { QUESTIONS, SHOW_PLACE } from './info-texts';
import type { InfoPlace } from './info';
import { Heard } from './sound';

export interface QuestionActions {
  status(): Status;
  /** The answer is given: read the status again, save, and close the sheet. */
  answered(): void;
  menu(): void;
}

/** Show the question that waits. */
export function openQuestion(engine: Engine, place: InfoPlace, actions: QuestionActions): void {
  const facts = engine.question();
  const answer = (accept: boolean): void => {
    engine.answer(accept);
    actions.answered();
  };
  const ask = (title: string, parts: HTMLElement[], buttons: HTMLElement[]): void => {
    const body = element('div', 'stack');
    const foot = element('div', buttons.length > 1 ? 'pair' : 'pair one');
    foot.append(...buttons);
    body.append(...parts);
    place.show(title, body, { foot });
  };
  const text = (value: string): HTMLElement => element('p', 'question', value);

  if (facts.question === Question.annualBudget) {
    openBudget(place, (rates, automatic) => {
      engine.answerBudget(rates, automatic);
      actions.answered();
    });
  } else if (facts.question === Question.militaryOffer) {
    ask(
      QUESTIONS.offer,
      [text(QUESTIONS.offerText), factList(facts), element('p', 'note', QUESTIONS.stopped)],
      [button('ghost', QUESTIONS.decline, '', () => answer(false)), button('primary', QUESTIONS.accept, '', () => answer(true))],
    );
  } else if (facts.question === Question.militaryNotice) {
    const { base, x, y, width, height } = facts;
    const close = (): void => {
      if (base !== MilitaryBase.noSite) place.play([Heard.zone]);
      answer(true);
    };
    const look = button('ghost', SHOW_PLACE, '', () => {
      close();
      place.look(x + Math.floor(width / 2), y + Math.floor(height / 2));
    });
    ask(
      QUESTIONS.result,
      [text(QUESTIONS.bases[base] ?? QUESTIONS.bases[MilitaryBase.noSite]!), element('p', 'note', QUESTIONS.stoppedNotice)],
      [...(x >= 0 ? [look] : []), button('primary', QUESTIONS.close, '', close)],
    );
  } else if (facts.question === Question.end) {
    ask(
      QUESTIONS.end,
      [text(QUESTIONS.ends[facts.reason] ?? QUESTIONS.ended), factList(facts)],
      [
        button('ghost', QUESTIONS.toMap, '', () => answer(true)),
        button('primary', QUESTIONS.toMenu, '', () => {
          answer(true);
          actions.menu();
        }),
      ],
    );
  }
}

function factList({ population, funds }: QuestionFacts): HTMLElement {
  return element('dl', 'facts', `<dt>${QUESTIONS.population}</dt><dd>${population.toLocaleString('en-US')}</dd><dt>${QUESTIONS.funds}</dt><dd>${money(funds)}</dd>`);
}
