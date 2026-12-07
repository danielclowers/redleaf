import { RESOURCE_IDS, type Resource } from '../game/content';
import { capacities, type GameState } from '../game/engine';

const amount = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const population = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const resourceAmount = (value: number) => value >= 10000
  ? `${amount.format(Math.floor(value / 10) / 100)}k`
  : amount.format(Math.floor(value * 100) / 100);

/** Paint only live values; controls and expensive building calculations stay in render(). */
export class LiveCounters {
  private resources: { id: Resource; value: HTMLElement; bar: HTMLProgressElement }[] = [];
  private people: HTMLElement | null = null;
  private peopleBar: HTMLProgressElement | null = null;

  bind(host: HTMLElement, state: GameState | null): void {
    const caps = state ? capacities(state) : null;
    this.resources = RESOURCE_IDS.flatMap(id => {
      const value = host.querySelector<HTMLElement>(`[data-amount="${id}"]`);
      const bar = host.querySelector<HTMLProgressElement>(`[data-resource-progress="${id}"]`);
      if (!value || !bar || !caps) return [];
      bar.max = caps[id];
      return [{ id, value, bar }];
    });
    this.people = host.querySelector('#population');
    this.peopleBar = host.querySelector('#population-progress');
  }

  paint(state: GameState): void {
    for (const { id, value, bar } of this.resources) {
      const text = resourceAmount(state.resources[id]);
      if (value.textContent !== text) {
        if (value.textContent?.length !== text.length) {
          const punctuation = text.match(/[,.]/g)?.length ?? 0;
          value.style.setProperty('--counter-width', String((text.length - punctuation) * .62 + punctuation * .3));
        }
        value.textContent = text;
      }
      if (bar.value !== state.resources[id]) bar.value = state.resources[id];
    }
    const text = population.format(Math.floor(state.population * 10) / 10);
    if (this.people && this.people.textContent !== text) this.people.textContent = text;
    if (this.peopleBar && this.peopleBar.value !== state.population) this.peopleBar.value = state.population;
  }
}
