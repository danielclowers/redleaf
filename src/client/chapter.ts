import {
  GOODS,
  RESEARCH,
  STRUCTURES,
  ROUTES,
  SUPPLIES,
  balance,
  chapterHas,
  goodsCapacity,
  recipe,
  supplyName,
  type ChapterAction,
  type Good,
  type Price,
  type Research,
  type Structure,
  type Route
} from '../game/chapter';
import { available, capacities, type GameState } from '../game/engine';
import type { Connection } from './connection';
const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]!);
const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const names = (price: Price) =>
  SUPPLIES.filter((r) => price[r])
    .map((r) => `${num(price[r]!)} ${r}`)
    .join(' · ');
const time = (seconds: number) => `${Math.floor(seconds / 60)}m ${Math.ceil(seconds % 60)}s`;
export class ChapterView {
  private signature = '';
  private host: HTMLElement | null = null;
  constructor(private game: Connection) {
    game.addEventListener('change', () => this.render());
    document.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-frontier]');
      if (b && !b.disabled) {
        e.preventDefault();
        this.click(b);
      }
    });
    document.addEventListener('submit', (e) => {
      const form = e.target as HTMLFormElement;
      if (form.matches('[data-frontier-form]')) {
        e.preventDefault();
        const b = form.querySelector<HTMLButtonElement>('[data-frontier]');
        if (b && !b.disabled) this.click(b);
      }
    });
  }
  private input(id: string): string {
    return this.host?.querySelector<HTMLInputElement>(`#${id}`)?.value ?? '';
  }
  private click(b: HTMLButtonElement): void {
    let action: ChapterAction;
    const id = b.dataset.id!;
    switch (b.dataset.frontier) {
      case 'research':
        action = { type: 'research', id: id as Research };
        break;
      case 'establish':
        action = { type: 'establish', id: id as Structure };
        break;
      case 'craft':
        action = {
          type: 'craft',
          good: this.input('craft-good') as Good,
          mode: this.input('craft-mode') as 'count' | 'stock',
          amount: Number(this.input('craft-amount'))
        };
        break;
      case 'artisans':
        action = { type: 'artisans', count: Number(this.input('artisan-count')) };
        break;
      case 'reserves':
        action = {
          type: 'reserves',
          food: Number(this.input('reserve-food')),
          wood: Number(this.input('reserve-wood'))
        };
        break;
      case 'journey':
        action = { type: 'journey', route: id as Route, crew: Number(this.input('crew-count')) };
        break;
      case 'cancel-journey':
        if (
          !confirm(
            'Cancel this journey? Its partial progress and spent supplies will be lost. You can pause it instead to keep both.'
          )
        )
          return;
        action = { type: 'cancel-journey' };
        break;
      default:
        action = { type: b.dataset.frontier } as ChapterAction;
    }
    this.game.enqueue(action);
  }
  render(): void {
    const host = document.querySelector<HTMLElement>('#river-road');
    const s = this.game.state;
    if (!host || !s?.chapter) return;
    const c = s.chapter;
    const sig = JSON.stringify([
      c.research,
      c.built,
      c.surveyed,
      c.deliveries,
      c.artisans,
      c.order?.good,
      c.order?.mode,
      Boolean(c.order),
      c.journey?.route,
      c.journey?.crew,
      c.receipt?.route,
      c.reserves
    ]);
    if (this.host !== host || sig !== this.signature) {
      const focused = document.activeElement as HTMLInputElement;
      const focusKey = host.contains(focused) ? focused.id || focused.dataset.frontierKey : undefined;
      const openDetails = [...(this.host ?? host).querySelectorAll<HTMLDetailsElement>('details[open]')].map(
        (el) => el.className || 'reserves'
      );
      const values = Object.fromEntries(
        [...(this.host ?? host).querySelectorAll<HTMLInputElement>('input,select')].map((el) => [el.id, el.value])
      );
      this.host = host;
      this.signature = sig;
      host.innerHTML = this.html(s);
      for (const [id, value] of Object.entries(values)) {
        const el = host.querySelector<HTMLInputElement>(`#${id}`);
        if (el && !['artisan-count', 'reserve-food', 'reserve-wood'].includes(id)) el.value = value;
      }
      for (const details of host.querySelectorAll<HTMLDetailsElement>('details'))
        if (openDetails.includes(details.className || 'reserves')) details.open = true;
      this.paint(s);
      if (focusKey)
        host
          .querySelector<HTMLElement>(`[id="${focusKey}"],[data-frontier-key="${focusKey}"]`)
          ?.focus({ preventScroll: true });
    } else this.paint(s);
  }
  private button(type: string, id: string, label: string, price?: Price): string {
    return `<button type="button" data-frontier="${type}" data-id="${id}" data-frontier-key="${type}-${id}"${price ? ` data-price='${JSON.stringify(price)}'` : ''}>${label}</button>`;
  }
  private html(s: GameState): string {
    const c = s.chapter;
    return `<section class="river-road"><div class="fellowship-heading"><div><p class="eyebrow">CHAPTER TWO · PEACEFUL EXPLORATION</p><h1>The River Road</h1><p>A path beyond the clearing. Discover, craft, and rebuild at your own pace.</p></div><span class="count-badge">Connected progress · Solo accessible</span></div>
  <div class="frontier-grid"><section class="panel frontier-research"><div class="panel-heading"><h2>Research & restoration</h2></div><div class="frontier-cards">${(
    Object.keys(RESEARCH) as Research[]
  )
    .filter((id) => chapterHas(s, RESEARCH[id].needs) && !c.research.includes(id))
    .map((id) => {
      const d = RESEARCH[id];
      return `<article><h3>${c.research.includes(id) ? '✓ ' : ''}${d.name}</h3>${c.research.includes(id) ? '<p class="small muted">Research complete</p>' : `<p class="small">${names(d.cost)}</p>${this.button('research', id, 'Research', d.cost)}`}</article>`;
    })
    .join('')}${(Object.keys(STRUCTURES) as Structure[])
    .filter((id) => chapterHas(s, STRUCTURES[id].needs) && !c.built.includes(id))
    .map((id) => {
      const d = STRUCTURES[id];
      return `<article><h3>${c.built.includes(id) ? '✓ ' : ''}${d.name}</h3><p class="small muted">${d.benefit}</p>${c.built.includes(id) ? '<p class="small">Established</p>' : `<p class="small">${names(d.cost)}</p><p class="small frontier-cap" data-cap-price='${JSON.stringify(d.cost)}'></p>${this.button('establish', id, id === 'camp' || id === 'workshop' ? 'Build' : 'Restore', d.cost)}`}</article>`;
    })
    .join(
      ''
    )}</div><details class="frontier-history"><summary>${c.research.length + c.built.length} completed discoveries & restorations</summary><ul>${c.research.map((id) => `<li>✓ ${RESEARCH[id].name}</li>`).join('')}${c.built.map((id) => `<li>✓ ${STRUCTURES[id].name}<p class="small muted">${STRUCTURES[id].benefit}</p></li>`).join('')}</ul></details></section>
  ${
    chapterHas(s, 'workshop')
      ? `<section class="panel frontier-workshop"><div class="panel-heading"><h2>Workshop</h2><span class="count-badge" id="artisan-summary"></span></div><div class="frontier-body"><div class="goods-stores">${GOODS.map((g) => `<div><h3>${supplyName(g)}</h3><strong data-good="${g}"></strong><progress data-good-bar="${g}" max="${goodsCapacity(s, g)}" aria-label="${supplyName(g)} storage"></progress></div>`).join('')}</div>
  <form data-frontier-form="artisans" class="frontier-form"><label>Artisans (0–4)<input id="artisan-count" type="number" min="0" max="4" value="${c.artisans}" required></label><button data-frontier="artisans">Assign artisans</button></form>
  <form data-frontier-form="craft" class="frontier-form"><label>Recipe<select id="craft-good">${GOODS.filter(
    (g) => g === 'provisions' || chapterHas(s, 'carpentry')
  )
    .map((g) => `<option value="${g}"${c.order?.good === g ? ' selected' : ''}>${supplyName(g)}</option>`)
    .join(
      ''
    )}</select></label><label>Order<select id="craft-mode"><option value="count">Make quantity</option><option value="stock"${c.order?.mode === 'stock' ? ' selected' : ''}>Maintain stock</option></select></label><label>Amount<input id="craft-amount" type="number" min="1" max="120" value="10" required></label><button data-frontier="craft">Start order</button></form><p id="craft-recipe" class="small muted"></p><p id="craft-status" role="status"></p><progress id="craft-work" max="1" aria-label="Current item processing"></progress>${this.button('stop-craft', '', 'Stop crafting & release artisans')}
  <details><summary>Input reserves</summary><form data-frontier-form="reserves" class="frontier-form"><label>Keep food<input id="reserve-food" type="number" min="0" max="1000000" value="${c.reserves.food}" required></label><label>Keep wood<input id="reserve-wood" type="number" min="0" max="1000000" value="${c.reserves.wood}" required></label><button data-frontier="reserves">Save reserves</button></form><p class="small muted">Fixed orders return artisans when complete. Maintain-stock orders keep their assigned artisans ready.</p></details></div></section>`
      : ''
  }
  ${
    chapterHas(s, 'camp')
      ? `<section class="panel frontier-map"><div class="panel-heading"><h2>Beyond the clearing</h2><span id="crew-summary" class="small muted"></span></div><div class="frontier-body"><ol class="route-map" aria-label="River Road discoveries">${[
          ['road', 'Old Road'],
          ['crossing', 'Crossing'],
          ['river', 'Riverbank'],
          ['mill', 'Mill'],
          ['waystation', 'Waystation']
        ]
          .map(
            ([id, name]) =>
              `<li class="${chapterHas(s, id) ? 'discovered' : ''}">${chapterHas(s, id) ? '✓ ' : ''}${name}</li>`
          )
          .join(
            ''
          )}</ol><label class="crew-select">Expedition crew<select id="crew-count">${[1, 2, 3, 4].map((n) => `<option value="${n}"${n === (c.journey?.crew || 2) ? ' selected' : ''}>${n} settler${n === 1 ? '' : 's'}</option>`).join('')}</select></label><p id="journey-status" role="status"></p><progress id="journey-work" max="1" aria-label="Journey progress"></progress>${c.journey ? `${this.button('pause-journey', '', 'Pause & return crew')}${this.button('cancel-journey', '', 'Cancel journey')}` : ''}
  <div class="frontier-cards">${(Object.keys(ROUTES) as Route[])
    .filter((id) => chapterHas(s, ROUTES[id].needs) && !c.surveyed.includes(id))
    .map((id) => {
      const d = ROUTES[id],
        done = c.surveyed.includes(id);
      return `<article><h3>${done ? '✓ ' : ''}${d.name}</h3><p class="small muted">${d.description}</p>${done ? '<p class="small">Survey complete</p>' : `<p class="small">${names('cost' in d ? d.cost : { provisions: d.provisions })} · ${d.work} crew-seconds</p>${'reward' in d ? `<p class="small">Returns ${names(d.reward)}</p>` : ''}${this.button('journey', id, c.journey?.route === id ? 'Resume / change crew' : 'Depart')}`}</article>`;
    })
    .join(
      ''
    )}</div>${c.receipt ? `<div class="delivery-receipt"><h3>Your delivery has returned</h3><p>${names(c.receipt.reward)}</p><p class="small muted">Make space in your stores, then collect the full delivery. Your crew is already available.</p>${this.button('claim-delivery', '', 'Collect delivery')}</div>` : ''}</div></section>`
      : ''
  }</div></section>`;
  }
  private paint(s: GameState): void {
    const h = this.host!,
      c = s.chapter;
    for (const b of h.querySelectorAll<HTMLButtonElement>('[data-frontier]')) {
      b.disabled = !this.game.canPlay;
      if (b.dataset.price) {
        const price = JSON.parse(b.dataset.price) as Price;
        b.disabled ||= SUPPLIES.some((r) => balance(s, r) + 1e-9 < (price[r] ?? 0));
      }
      if (b.dataset.frontier === 'journey') {
        const id = b.dataset.id as Route,
          d = ROUTES[id],
          crew = Number(this.input('crew-count'));
        b.disabled ||=
          Boolean(c.journey && c.journey.route !== id) ||
          crew > available(s) + (c.journey?.crew ?? 0) ||
          ('reward' in d && Boolean(c.receipt));
        const price = 'cost' in d ? d.cost : { provisions: d.provisions };
        if (!c.journey) b.disabled ||= SUPPLIES.some((r) => balance(s, r) + 1e-9 < ((price as Price)[r] ?? 0));
      }
      if (b.dataset.frontier === 'claim-delivery' && c.receipt) {
        const caps = capacities(s);
        b.disabled ||= Object.entries(c.receipt.reward).some(
          ([r, n]) => s.resources[r as keyof typeof caps] + n > caps[r as keyof typeof caps] + 1e-9
        );
      }
    }
    for (const el of h.querySelectorAll<HTMLElement>('[data-cap-price]')) {
      const price = JSON.parse(el.dataset.capPrice!) as Price,
        caps = capacities(s);
      el.textContent = SUPPLIES.filter(
        (r) => (price[r] ?? 0) > (r === 'planks' || r === 'provisions' ? goodsCapacity(s, r) : caps[r])
      )
        .map(
          (r) =>
            `Expand ${r === 'planks' || r === 'provisions' ? 'goods storage with Packing' : r === 'knowledge' ? 'your library' : r === 'food' ? 'your granary' : 'your warehouse'} for ${r}.`
        )
        .join(' ');
    }
    for (const g of GOODS) {
      const el = h.querySelector(`[data-good="${g}"]`);
      if (el) el.textContent = `${c.goods[g]} / ${goodsCapacity(s, g)}`;
      const bar = h.querySelector<HTMLProgressElement>(`[data-good-bar="${g}"]`);
      if (bar) bar.value = c.goods[g];
    }
    const set = (id: string, text: string) => {
      const el = h.querySelector(`#${id}`);
      if (el && el.textContent !== text) el.textContent = text;
    };
    set('artisan-summary', `${c.artisans} assigned · ${available(s)} settlers available`);
    const selected = this.input('craft-good') as Good;
    if (GOODS.includes(selected)) {
      const rec = recipe(s, selected);
      set(
        'craft-recipe',
        `Each ${selected === 'planks' ? 'plank' : 'provision'}: ${rec.input} ${rec.resource} · ${rec.work} artisan-seconds. Work bonus +${Math.round(c.bonuses.craft * 100)}%.`
      );
    }
    let status = 'Choose a recipe and assign artisans.';
    if (c.order) {
      const o = c.order,
        r = recipe(s, o.good);
      status =
        !this.game.ownsSession || this.game.remaining <= 0
          ? 'Crafting paused · reconnect to continue.'
          : !c.artisans
            ? 'Assign artisans to continue this order.'
            : c.goods[o.good] >= goodsCapacity(s, o.good)
              ? 'Goods storage full.'
              : o.mode === 'stock' && c.goods[o.good] >= o.amount
                ? 'Target stock reached · artisans ready.'
                : s.resources[r.resource] + 1e-9 < r.input + c.reserves[r.resource]
                  ? `Waiting for ${r.input + c.reserves[r.resource]} ${r.resource}, including your reserve.`
                  : `Processing ${o.good} · ${o.mode === 'count' ? `${o.amount} remaining` : `maintain ${o.amount}`}`;
    }
    set('craft-status', status);
    const craftBar = h.querySelector<HTMLProgressElement>('#craft-work');
    if (craftBar) craftBar.value = c.order ? c.partial[c.order.good] / recipe(s, c.order.good).work : 0;
    set('crew-summary', `${available(s)} settlers available`);
    const j = c.journey,
      d = j ? ROUTES[j.route] : null;
    set(
      'journey-status',
      j && d
        ? `${d.name} · ${!j.crew ? 'Paused · crew returned' : !this.game.ownsSession || this.game.remaining <= 0 ? 'Paused · reconnect to continue' : `${j.crew} crew · ${time(Math.max(0, d.work - j.work) / (j.crew * (1 + c.bonuses.crew)))} remaining`}`
        : 'Your crew is home. Choose a route when you are ready.'
    );
    const bar = h.querySelector<HTMLProgressElement>('#journey-work');
    if (bar) bar.value = j && d ? j.work / d.work : 0;
  }
}
