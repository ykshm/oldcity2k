// The strip above the tool groups: the chosen tool, or the plan with its cost
// and the buttons to confirm it. The buttons stay the same elements while the
// texts change, so that a press is never lost.
import type { Builder } from './builder';
import { cardOf, unitOf } from './catalog';
import { element, find, firmButton, write } from './dom';
import { PlanQuestion } from './engine';
import { UNIT } from './info-texts';
import type { Pictures } from './pictures';
import { CHOICES, firstHint, planText, priceText } from './words';

/** Lower than two lines of the small text. */
const ONE_LINE = 24;

export interface DockActions {
  /** Take or leave the plan. */
  confirm(): void;
  cancel(): void;
  leaveTool(): void;
  choose(): void;
}

export class Dock {
  private readonly root = find('#dock');
  private readonly tool = element('div', 'dock-row');
  private readonly plan = element('div', 'dock-row');
  private readonly title = element('b');
  private readonly note = element('span');
  private readonly rest = element('span');
  private readonly cost = element('output', 'dock-cost');
  private readonly again: HTMLButtonElement;
  private readonly action: HTMLButtonElement;
  private shownTool: number | null = null;
  private chooses = false;
  private fitted = '';

  constructor(
    private readonly builder: Builder,
    private readonly pictures: Pictures,
    actions: DockActions,
  ) {
    this.action = firmButton('primary', '確定', () => (this.chooses ? actions.choose() : actions.confirm()));
    this.action.id = 'confirm';
    this.again = firmButton('again', '選び直す', () => {
      builder.forgetAnswers();
      actions.choose();
    });
    const text = element('div', 'dock-text');
    text.append(this.title, this.note, this.rest);
    this.plan.append(text, this.again, this.cost, firmButton('ghost', '取消', () => actions.cancel()), this.action);
    this.leave = firmButton('ghost', 'やめる', () => actions.leaveTool());
    this.root.append(this.tool, this.plan);
  }

  private readonly leave: HTMLButtonElement;

  /** Runs in each frame. `units` tells how many units there are, while one is chosen. */
  update(funds: number, units: string): void {
    const { tool, plan, answers } = this.builder;
    this.root.hidden = !tool;
    if (!tool) {
      this.shownTool = null;
      return;
    }
    const { name } = cardOf(tool.tool);
    this.root.classList.toggle('planning', plan !== null);
    this.tool.hidden = plan !== null;
    this.plan.hidden = plan === null;

    if (this.shownTool !== tool.tool) {
      this.shownTool = tool.tool;
      this.tool.replaceChildren(this.pictures.art(cardOf(tool.tool), 36), element('div', 'dock-text', `<b>${name}</b><span></span>`), this.leave);
    }
    if (!plan) {
      this.root.classList.remove('tall');
      this.fitted = '';
      const unit = unitOf(tool) !== null;
      write(this.tool.querySelector('.dock-text span')!, unit ? `${UNIT.where}(${units})` : firstHint(tool));
      write(this.tool.querySelector('b')!, unit ? name : `${name} ${priceText(tool)}`);
      return;
    }
    if (unitOf(tool) !== null) {
      this.chooses = false;
      write(this.title, name);
      this.note.hidden = true;
      write(this.rest, units);
      write(this.cost, '');
      write(this.action, UNIT.send);
      this.action.disabled = false;
      this.again.hidden = true;
      return;
    }

    const answered = [
      answers.bridge !== undefined && CHOICES[PlanQuestion.bridge]!.name(answers.bridge),
      answers.connection !== undefined && (answers.connection === 1 ? '隣の街へ' : 'つながない'),
    ].filter(Boolean);
    const text = planText(plan, tool, name, { funds, single: this.builder.single, limited: this.builder.limited, answered: answered.join('、'), underground: this.builder.underground });
    this.chooses = plan.question !== PlanQuestion.none;
    write(this.title, text.count ? `${text.title} ${text.count}` : text.title);
    write(this.note, text.note);
    this.note.hidden = !text.note;
    this.note.classList.toggle('bad', text.bad);
    write(this.rest, text.rest);
    write(this.cost, text.cost);
    write(this.action, text.action);
    this.action.disabled = !text.ready;
    this.again.hidden = answered.length === 0;
    this.fit(Object.values(text).join());
  }

  /** The texts got another size. */
  refit(): void {
    this.fitted = '';
    this.root.classList.remove('tall');
  }

  /** Texts that need more room get a line of their own, until the plan goes. */
  private fit(texts: string): void {
    if (texts === this.fitted || this.root.classList.contains('tall')) return;
    this.fitted = texts;
    const cut = this.title.scrollWidth > this.title.clientWidth;
    const wraps = this.rest.offsetHeight > ONE_LINE;
    this.root.classList.toggle('tall', cut || wraps);
  }
}
