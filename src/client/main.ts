import './style.css';
import { BUILDINGS, BUILDING_IDS, CHARTER, JOBS, JOB_IDS, MILESTONES, RESOURCES, RESOURCE_IDS, RULES, type Building, type Job, type Quantity, type Resource } from '../game/content';
import { available, buildingUnlocked, canAfford, capacities, charterRequirements, cost, employed, hasMilestone, housing, jobUnlocked, maxAffordable, objective, perWorker, rates, resourceUnlocked, type GameState } from '../game/engine';
import { Connection } from './connection';

const root = document.querySelector<HTMLDivElement>('#app')!;
const game = new Connection();
let quantity: Quantity = 1;
let signature = '';
let theme = 'dark';
try { theme = localStorage.getItem('redleaf:theme') === 'light' ? 'light' : 'dark'; const saved = localStorage.getItem('redleaf:quantity'); if (saved && ['1', '10', '25', 'max'].includes(saved)) quantity = saved === 'max' ? 'max' : Number(saved) as Quantity; } catch { /* Preferences are optional. */ }
document.documentElement.dataset.theme = theme;

const escape = (s: unknown) => String(s).replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]!);
const number = (n: number, digits = 1) => n >= 10000 ? `${(n / 1000).toFixed(1)}k` : n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
const prices = (price: Partial<Record<Resource, number>>, s?: GameState) => RESOURCE_IDS.filter(id => price[id] !== undefined).map(id => `<span class="price ${s && s.resources[id] + 1e-9 < price[id]! ? 'short' : ''}">${number(price[id]!, 0)} ${RESOURCES[id].name.toLowerCase()}</span>`).join(' ');

root.innerHTML = `
  <header class="masthead">
    <a class="brand" href="./" aria-label="Redleaf home"><img src="${new URL('./leaf.svg', import.meta.url).href}" alt="" width="31" height="31"><span>REDLEAF<small>A SETTLEMENT BEGINS</small></span></a>
    <div class="header-tools"><span class="version">EARLY CHAPTER · v0.1</span><button data-command="guide" class="quiet">Field notes</button><button data-command="theme" class="quiet" aria-label="Switch color theme">${theme === 'dark' ? 'Light' : 'Dark'} theme</button><button data-command="logout" class="quiet" hidden>Sign out</button></div>
  </header>
  <div class="statusbar"><span id="chapter">THE REDLEAF CHRONICLE</span><span id="connection" role="status">A clearing. A beginning.</span></div>
  <main id="content"></main>
  <div id="notice" role="status" class="notice" hidden></div>
  <footer><span>Redleaf <span class="muted">/</span> A quiet place to build something.</span><span>Progress while connected · No offline gains</span></footer>
  <dialog id="guide"><div class="dialog-heading"><h2>Field notes</h2><button data-command="close-guide" aria-label="Close field notes">Close</button></div><p>Begin by foraging for food and chopping wood. New buildings and professions appear as your settlement grows.</p><dl><dt>People</dt><dd>Keep at least 10 food stored to welcome settlers. Cottages provide room; only whole settlers can work. There is no food upkeep.</dd><dt>Production</dt><dd>Build a workshop, then assign workers. More workshops improve every worker in that profession. Reassign freely.</dd><dt>Storage</dt><dd>Production stops at the storage cap. Granaries hold food; warehouses hold wood and stone.</dd><dt>Purchases</dt><dd>Choose 1, 10, 25, or Max. Numbered purchases buy the full quantity; Max buys what you can afford. Worker controls use the same quantity, capped to available people.</dd><dt>Connection</dt><dd>Actions are confirmed by the server. A connection grace of up to 20 seconds handles interruptions; longer gaps give no progression. Background tabs progress only while they maintain contact.</dd><dt>Your save</dt><dd>Progress is stored in the database. Refreshing resumes this tab. If your browser asks, choose Resume settlement to continue. Only one tab or device can play at a time.</dd></dl><p class="muted">The first chapter ends with the settlement charter. You may keep building afterward.</p></dialog>`;

function landing(): string {
  return `<section class="welcome"><div class="welcome-story"><p class="eyebrow">CHAPTER I · THE CLEARING</p><h1>Every settlement<br>starts somewhere.</h1><p>The road ends beneath a red-leaved oak. Two settlers, an empty storehouse, and a little room to grow.</p><p>Gather what you need. Put idle hands to work.<br>Build a place worth coming back to.</p><div class="welcome-rule"></div><p class="muted small">A text-first incremental game for a small fellowship.</p></div><div class="signin"><span class="section-label">YOUR SETTLEMENT</span><h2>${game.returning ? "Your settlement awaits." : "A new page awaits."}</h2><p>${game.returning ? "Your progress is saved. Resume with your GitHub account to pick up where you left off." : "Sign in with your invited GitHub account to begin, or return to the settlement you left behind."}</p><button data-command="login" class="primary wide">${game.returning ? "Resume settlement" : "Sign in with GitHub"}</button>${import.meta.env.DEV ? '<button data-command="dev-login" class="wide dev-button">Enter local settlement</button>' : ''}<p class="small muted">Invitation-only · Saved to the server<br>Nothing grows while you’re away.</p><button data-command="guide" class="text-button">Read the field notes</button></div></section><section class="opening-notes"><div><span class="section-label">01 / GATHER</span><p>Food for new arrivals.<br>Wood for the first foundations.</p></div><div><span class="section-label">02 / SETTLE</span><p>A few cottages.<br>A few more helping hands.</p></div><div><span class="section-label">03 / FLOURISH</span><p>Turn a clearing into a home.<br>Write the first chapter of Redleaf.</p></div></section>`;
}

function resourceRows(s: GameState): string {
  return RESOURCE_IDS.filter(id => resourceUnlocked(s, id)).map(id => `<section class="resource" style="--resource:${RESOURCES[id].color}"><div class="resource-heading"><h3>${RESOURCES[id].name}</h3><span class="resource-rate" data-rate="${id}"></span></div><div class="resource-numbers"><strong data-amount="${id}"></strong><span class="muted"> / <span data-cap="${id}"></span></span><span class="capped" data-capped="${id}" hidden>FULL</span></div><progress data-resource-progress="${id}" aria-label="${RESOURCES[id].name} storage"></progress><div class="gather-line"><span class="small muted">${RESOURCES[id].description}</span><button data-command="gather" data-id="${id}" data-key="gather-${id}" class="gather">${RESOURCES[id].verb} <span>+${RULES.gatherAmount}</span></button></div></section>`).join('');
}

function buildingRows(s: GameState): string {
  return BUILDING_IDS.filter(id => buildingUnlocked(s, id)).map(id => `<tr><td class="structure-name"><strong>${BUILDINGS[id].name}</strong><span class="small muted">${BUILDINGS[id].category}</span><details class="structure-details"><summary>Details</summary><p>${BUILDINGS[id].description}</p></details></td><td class="owned mono">${s.buildings[id]}</td><td class="benefit">${BUILDINGS[id].description}</td><td class="purchase"><span class="costs" data-cost="${id}"></span><button data-command="buy" data-id="${id}" data-key="buy-${id}">Build</button><span class="sr-only" data-reason="${id}"></span></td></tr>`).join('');
}

function workerRows(s: GameState): string {
  return JOB_IDS.filter(id => jobUnlocked(s, id)).map(id => `<tr><td><strong>${JOBS[id].name}</strong><span class="small muted worker-yield">${number(perWorker(s, id), 2)} ${RESOURCES[JOBS[id].resource].name.toLowerCase()}/s each</span></td><td class="mono assigned">${s.workers[id]}</td><td class="mono worker-total">+${number(s.workers[id] * perWorker(s, id), 2)}/s</td><td class="worker-buttons"><button data-command="release" data-id="${id}" data-key="release-${id}" aria-label="Release ${JOBS[id].name.toLowerCase()}" ${!s.workers[id] ? 'disabled' : ''}>−</button><button data-command="assign" data-id="${id}" data-key="assign-${id}" aria-label="Assign ${JOBS[id].name.toLowerCase()}">+</button></td></tr>`).join('');
}

function settlement(s: GameState): string {
  const workerCount = JOB_IDS.filter(id => jobUnlocked(s, id)).length;
  return `<section class="objective"><div><span class="section-label">NEXT IN YOUR CHRONICLE</span><h1 id="objective-title"></h1><p id="objective-detail"></p></div><div class="objective-meter"><span id="objective-percent" class="mono"></span><progress id="objective-progress" max="1" aria-label="Current objective progress"></progress></div></section>
  <div id="session-warning" class="session-warning" hidden><span id="session-warning-text"></span><button data-command="reconnect">Reconnect</button><button data-command="takeover">Play here instead</button></div>
  <div class="settlement-grid"><aside class="supply-panel"><div class="section-heading"><h2>Supplies</h2><span class="section-label">THE STOCKPILE</span></div>${resourceRows(s)}<section class="population"><div class="resource-heading"><h3>Settlers</h3><span class="small" id="growth-rate"></span></div><div class="resource-numbers"><strong id="population"></strong><span class="muted"> / ${housing(s)}</span></div><progress id="population-progress" max="${housing(s)}" aria-label="Settler population"></progress><div class="population-stats"><span><b id="available"></b> unassigned</span><span>${employed(s)} working</span></div><p class="small muted" id="population-hint"></p></section></aside>
  <div class="work-panel"><div class="section-heading"><h2>Settlement</h2><div class="quantities" role="group" aria-label="Purchase and worker quantity">${([1, 10, 25, 'max'] as const).map(q => `<button data-command="quantity" data-id="${q}" aria-pressed="${quantity === q}" class="${quantity === q ? 'selected' : ''}">${q === 'max' ? 'Max' : q}</button>`).join('')}</div></div><div class="table-scroll"><table class="buildings"><caption class="sr-only">Buildings and purchase costs</caption><thead><tr><th>Structure</th><th class="owned">Owned</th><th>Benefit</th><th class="purchase">Cost / Purchase</th></tr></thead><tbody>${buildingRows(s)}</tbody></table></div>
  ${workerCount ? `<section class="workforce"><div class="section-heading"><h2>Workforce</h2><span class="small muted">Allocate your settlers</span></div><table><caption class="sr-only">Worker allocation</caption><thead><tr><th>Profession</th><th>Assigned</th><th>Production</th><th class="worker-buttons">Reassign</th></tr></thead><tbody>${workerRows(s)}</tbody></table></section>` : '<p class="empty-note">A few helping hands will make all the difference.<br>Discover and build workshops to put settlers to work.</p>'}
  ${s.buildings.library && !hasMilestone(s, 'charter') ? `<section class="charter"><div class="section-heading"><h2>The settlement charter</h2><span class="section-label">A FOUNDING DOCUMENT</span></div><p>${CHARTER.description}</p><p id="charter-needs" class="small"></p><div class="charter-purchase"><span id="charter-cost"></span><button data-command="charter" data-key="charter" class="primary">Sign the charter</button></div></section>` : ''}
  ${hasMilestone(s, 'charter') ? '<section class="charter complete"><span class="section-label">CHAPTER COMPLETE</span><h2>Rooted in something good.</h2><p>Your charter is signed, and Redleaf is established. Keep growing your settlement. There is always room for a better footnote.</p></section>' : ''}</div>
  <aside class="chronicle"><div class="section-heading"><h2>Chronicle</h2><span class="section-label">I</span></div><ol>${MILESTONES.filter(m => hasMilestone(s, m.id)).reverse().map(m => `<li><span class="log-label">${m.id === 'charter' ? 'MILESTONE' : 'DISCOVERY'}</span><h3>${m.name}</h3><p>${m.text}</p></li>`).join('')}<li><span class="log-label">ARRIVAL</span><h3>The clearing</h3><p>Two settlers stop beneath a red-leaved oak. There is work to be done.</p></li></ol><div class="ledger"><span class="section-label">SETTLEMENT LEDGER</span><dl><dt>Settler</dt><dd>${escape(game.snapshot!.player.name)}</dd><dt>Time tending</dt><dd id="active-time" class="mono"></dd><dt>Chapter</dt><dd>${hasMilestone(s, 'charter') ? 'Established' : 'The clearing'}</dd></dl></div></aside></div>`;
}

function render(): void {
  const state = game.token ? game.state : null;
  const nextSignature = state ? JSON.stringify([state.milestones, state.buildings, state.workers, quantity, Math.floor(state.population), game.snapshot?.player.name]) : `landing-${game.returning}`;
  const content = document.querySelector<HTMLElement>('#content')!;
  if (signature !== nextSignature) {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    signature = nextSignature;
    content.innerHTML = state ? settlement(state) : landing();
    if (focused) content.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus({ preventScroll: true });
  }
  const notice = document.querySelector<HTMLElement>('#notice')!;
  if (notice.textContent !== game.message) notice.textContent = game.message;
  notice.hidden = !game.message;
  root.querySelector<HTMLButtonElement>('[data-command="logout"]')!.hidden = !game.token;
  document.querySelector('#chapter')!.textContent = state ? `CHAPTER I / ${hasMilestone(state, 'charter') ? 'REDLEAF, ESTABLISHED' : 'THE CLEARING'}` : 'THE REDLEAF CHRONICLE';
  const labels = { 'signed-out': game.returning ? 'Your settlement is saved. Ready to resume.' : 'A clearing. A beginning.', connecting: 'Opening your settlement…', confirmed: game.pending.length ? 'Saving your actions…' : 'Saved to the server', saving: 'Confirming progress…', reconnecting: game.remaining > 0 ? 'Reconnecting · brief grace active' : 'Paused · waiting for connection', paused: 'Progress paused', elsewhere: 'Open in another session' };
  const connection = document.querySelector('#connection')!;
  if (connection.textContent !== labels[game.status]) connection.textContent = labels[game.status];
  document.querySelector<HTMLElement>('#connection')!.dataset.status = game.status;
  if (!state) {
    for (const button of content.querySelectorAll<HTMLButtonElement>('[data-command="login"], [data-command="dev-login"]')) button.disabled = game.status === 'connecting';
    return;
  }
  const caps = capacities(state);
  const production = rates(state);
  for (const id of RESOURCE_IDS.filter(id => resourceUnlocked(state, id))) {
    content.querySelector(`[data-amount="${id}"]`)!.textContent = number(Math.floor(state.resources[id] * 10) / 10);
    content.querySelector(`[data-cap="${id}"]`)!.textContent = number(caps[id], 0);
    content.querySelector(`[data-rate="${id}"]`)!.textContent = `+${number(production[id], 2)}/s`;
    const bar = content.querySelector<HTMLProgressElement>(`[data-resource-progress="${id}"]`)!;
    bar.max = caps[id]; bar.value = state.resources[id];
    content.querySelector<HTMLElement>(`[data-capped="${id}"]`)!.hidden = state.resources[id] < caps[id] - 1e-6;
    const button = content.querySelector<HTMLButtonElement>(`[data-key="gather-${id}"]`)!;
    button.disabled = !game.canPlay || state.resources[id] >= caps[id];
    button.title = state.resources[id] >= caps[id] ? 'Storage is full. Spend supplies or expand storage.' : `Gather ${RULES.gatherAmount} ${RESOURCES[id].name.toLowerCase()}.`;
  }
  content.querySelector('#population')!.textContent = number(Math.floor(state.population * 10) / 10);
  content.querySelector<HTMLProgressElement>('#population-progress')!.value = state.population;
  content.querySelector('#available')!.textContent = String(available(state));
  const growing = state.population < housing(state) && state.resources.food >= RULES.growthFoodGate;
  content.querySelector('#growth-rate')!.textContent = growing ? '+0.09/s' : '—';
  content.querySelector('#population-hint')!.textContent = state.population >= housing(state) ? 'Housing is full. Build a cottage to welcome more settlers.' : growing ? 'New settlers are finding their way here.' : 'Keep 10 food stored to welcome new settlers.';
  const goal = objective(state);
  content.querySelector('#objective-title')!.textContent = goal.title;
  content.querySelector('#objective-detail')!.textContent = goal.detail;
  content.querySelector<HTMLProgressElement>('#objective-progress')!.value = goal.progress;
  content.querySelector('#objective-percent')!.textContent = `${Math.floor(goal.progress * 100)}%`;
  content.querySelector('#active-time')!.textContent = `${Math.floor(state.activeSeconds / 60)}m ${Math.floor(state.activeSeconds % 60)}s`;
  for (const id of BUILDING_IDS.filter(id => buildingUnlocked(state, id))) {
    const count = quantity === 'max' ? maxAffordable(state, id) : quantity;
    const limit = state.buildings[id] + Math.max(1, count) > RULES.buildingLimit;
    const price = limit ? {} : cost(state, id, Math.max(1, count));
    content.querySelector(`[data-cost="${id}"]`)!.innerHTML = prices(price, state);
    const button = content.querySelector<HTMLButtonElement>(`[data-key="buy-${id}"]`)!;
    button.textContent = limit ? 'Limit' : `Build ${quantity === 'max' ? `max (${count})` : quantity}`;
    button.disabled = !game.canPlay || limit || count === 0 || !canAfford(state, price);
    const reason = limit ? 'Building limit reached.' : !game.canPlay ? 'Reconnect to build.' : count === 0 || !canAfford(state, price) ? 'Gather the listed resources to build.' : BUILDINGS[id].description;
    button.title = reason;
    button.setAttribute('aria-describedby', `reason-${id}`);
    const description = content.querySelector<HTMLElement>(`[data-reason="${id}"]`)!;
    description.id = `reason-${id}`; description.textContent = reason;
  }
  for (const id of JOB_IDS.filter(id => jobUnlocked(state, id))) {
    content.querySelector<HTMLButtonElement>(`[data-key="assign-${id}"]`)!.disabled = !game.canPlay || available(state) < 1;
    content.querySelector<HTMLButtonElement>(`[data-key="release-${id}"]`)!.disabled = !game.canPlay || state.workers[id] < 1;
  }
  if (state.buildings.library && !hasMilestone(state, 'charter')) {
    const needs = charterRequirements(state);
    content.querySelector('#charter-needs')!.textContent = needs.length ? `Still needed: ${needs.join(' · ')}` : 'The settlement is ready. Gather the supplies to sign.';
    content.querySelector('#charter-cost')!.innerHTML = prices(CHARTER.cost, state);
    content.querySelector<HTMLButtonElement>('[data-command="charter"]')!.disabled = !game.canPlay || Boolean(needs.length) || !canAfford(state, CHARTER.cost);
  }
  const warning = content.querySelector<HTMLElement>('#session-warning')!;
  warning.hidden = game.ownsSession && game.remaining > 0;
  content.querySelector('#session-warning-text')!.textContent = game.status === 'elsewhere' ? 'Your settlement is open in another tab or device.' : 'Your connection is paused. Confirmed progress is safe.';
  content.querySelector<HTMLButtonElement>('[data-command="takeover"]')!.hidden = game.status !== 'elsewhere';
  content.querySelector<HTMLButtonElement>('[data-command="reconnect"]')!.hidden = game.status === 'elsewhere';
}

root.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-command]');
  if (!button || (button as HTMLButtonElement).disabled) return;
  const id = button.dataset.id;
  switch (button.dataset.command) {
    case 'login': game.signIn(); break;
    case 'dev-login': void game.developmentSignIn(); break;
    case 'logout': void game.signOut(); break;
    case 'takeover': void game.acquire(true); break;
    case 'reconnect': if (game.ownsSession) void game.flush(); else void game.acquire(false); break;
    case 'gather': game.enqueue({ type: 'gather', resource: id as Resource, count: 1 }); break;
    case 'buy': game.enqueue({ type: 'buy', building: id as Building, quantity }); break;
    case 'assign': case 'release': game.enqueue({ type: 'assign', job: id as Job, quantity, direction: button.dataset.command === 'assign' ? 1 : -1 }); break;
    case 'charter': game.enqueue({ type: 'charter' }); break;
    case 'quantity': quantity = id === 'max' ? 'max' : Number(id) as Quantity; try { localStorage.setItem('redleaf:quantity', String(quantity)); } catch {} render(); break;
    case 'theme': theme = theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = theme; button.textContent = `${theme === 'dark' ? 'Light' : 'Dark'} theme`; try { localStorage.setItem('redleaf:theme', theme); } catch {} break;
    case 'guide': document.querySelector<HTMLDialogElement>('#guide')!.showModal(); break;
    case 'close-guide': document.querySelector<HTMLDialogElement>('#guide')!.close(); break;
  }
});
game.addEventListener('change', render);
render();
