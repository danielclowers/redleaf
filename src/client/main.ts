import { RESEARCH, STRUCTURES, ROUTES } from '../game/chapter';
import { ChapterView } from './chapter';
import './style.css';
import { brandStyles } from '../brand';
import { BUILDINGS, BUILDING_IDS, CHARTER, JOBS, JOB_IDS, MILESTONES, RESOURCES, RESOURCE_IDS, RULES, type Building, type Job, type Quantity, type Resource } from '../game/content';
import { available, buildingUnlocked, canAfford, capacities, charterRequirements, cost, employed, hasMilestone, housing, jobUnlocked, maxAffordable, objective, perWorker, rates, resourceUnlocked, type GameState } from '../game/engine';
import { AccountView } from './account';
import { FellowshipView } from './fellowship';
import { Connection } from './connection';
import { LiveCounters } from './counters';

const brand = document.createElement('style');
brand.textContent = brandStyles(`${import.meta.env.BASE_URL}fonts/`);
document.head.appendChild(brand);

const root = document.querySelector<HTMLDivElement>('#app')!;
const game = new Connection();
const counters = new LiveCounters();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let counterFrame: number | undefined;
let countersMoving = false;

function animateCounters(): void {
  counterFrame = undefined;
  const content = document.querySelector<HTMLElement>('#content');
  if (!countersMoving || document.hidden || content?.hidden || reducedMotion.matches || !game.ownsSession || game.remaining <= 0) return;
  const state = game.state;
  if (!state) return;
  counters.paint(state);
  counterFrame = requestAnimationFrame(animateCounters);
}
let quantity: Quantity = 1;
let signature = '';
let story = 'all';
let theme = 'dark';
try {
  theme = localStorage.getItem('redleaf:theme') === 'light' ? 'light' : 'dark';
  const saved = localStorage.getItem('redleaf:quantity');
  if (saved && ['1', '10', '25', 'max'].includes(saved)) quantity = saved === 'max' ? 'max' : Number(saved) as Quantity;
} catch { /* Preferences are optional. */ }
function applyTheme(): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
}
applyTheme();
const escape = (s: unknown) => String(s).replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]!);
const number = (n: number, digits = 1) => n >= 10000 ? `${(n / 1000).toFixed(1)}k` : n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
const duration = (seconds: number) => seconds < 60 ? `${Math.max(1, Math.ceil(seconds))}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m ${Math.ceil(seconds % 60)}s` : `${Math.floor(seconds / 3600)}h ${Math.ceil(seconds % 3600 / 60)}m`;
const iconPaths: Record<string, string> = {
  food: '<path d="M12 21V5m0 8C5 13 4 9 4 6c5 0 8 2 8 7Zm0-3c0-5 3-7 8-7 0 5-3 7-8 7Z"/>',
  wood: '<path d="m12 2 7 9h-4l5 6H4l5-6H5l7-9Zm0 15v5"/>',
  stone: '<path d="m7 4 10 1 5 11-7 5-12-4L2 10l5-6Zm0 0 3 9 12 3m-12-3 5 8M2 10l8 3 7-8"/>',
  knowledge: '<path d="M12 5C8 2 4 3 2 4v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 1Zm0 0v16"/>',
  cottage: '<path d="m2 11 10-8 10 8M5 9v12h14V9M9 21v-8h6v8"/>',
  farm: '<path d="M3 21h18M6 21V11m12 10V11M3 11l9-8 9 8H3Zm7 10v-6h4v6"/>',
  lumberyard: '<path d="m5 3 14 18M14 2l7 8-8 4-6-7 7-5ZM3 19l5-3m-3 6 5-3"/>',
  granary: '<path d="M5 8h14v13H5V8Zm0 0 7-6 7 6M9 12v5m6-5v5"/>',
  warehouse: '<path d="m3 8 9-5 9 5v13H3V8Zm4 13V11h10v10M7 15h10m-10 3h10"/>',
  quarry: '<path d="m4 3 17 18M2 10C8 2 13 1 21 6M6 20l4-4 4 5H4l2-1Z"/>',
  library: '<path d="M3 21h18M5 18V9m7 9V9m7 9V9M2 7l10-5 10 5H2Z"/>',
  people: '<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-17a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5v2"/>',
  spark: '<path d="m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3 3-7Z"/>',
};
const icon = (id: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[id] ?? iconPaths.spark}</svg>`;
const benefits: Record<Building, string> = { cottage: '+2 settler capacity', farm: 'Unlock farmers · +35% yield', lumberyard: 'Unlock woodcutters · +35% yield', granary: '+150 food storage', warehouse: '+150 wood · +120 stone storage', quarry: 'Unlock stoneworkers · +35% yield', library: 'Unlock scholars · +60 knowledge storage' };
const prices = (price: Partial<Record<Resource, number>>, s?: GameState) => RESOURCE_IDS.filter(id => price[id] !== undefined).map(id => `<span class="price ${s && s.resources[id] + 1e-9 < price[id]! ? 'short' : 'enough'}" style="--resource:var(--${id})">${icon(id)}${number(price[id]!, 0)} <span>${RESOURCES[id].name.toLowerCase()}</span></span>`).join('');

root.innerHTML = `
  <header class="masthead">
    <a class="brand" href="./" aria-label="Redleaf home"><img src="${new URL('./leaf.svg', import.meta.url).href}" alt="" width="29" height="29"><span>REDLEAF<small>A SETTLEMENT BEGINS</small></span></a>
    <div class="header-tools"><span class="version">CHAPTER ONE</span><button data-command="guide" class="quiet">Field notes</button><button data-command="theme" class="quiet" aria-label="Switch color theme">${theme === 'dark' ? 'Light' : 'Dark'} theme</button><button data-command="logout" class="quiet" hidden>Sign out</button></div>
  </header>
  <div class="statusbar"><span id="chapter">THE CLEARING</span><span id="connection" role="status">A clearing. A beginning.</span></div>
  <main id="content"></main>
  <div id="notice" role="status" class="notice" hidden></div>
  <footer><span>Redleaf <span class="muted">/</span> A little clearing. A growing world.</span><span>Progress while connected · No offline gains</span></footer>
  <dialog id="guide"><div class="dialog-heading"><h2>Field notes</h2><button data-command="close-guide" aria-label="Close field notes">Close</button></div><p>Choose a resource to start working. It keeps accumulating without repeated clicks. Click the active task to stop, or another resource to switch.</p><dl><dt>Your work</dt><dd>You produce ${RULES.personalRate} resources per second in one task at a time. Your work is additional to your settlers’ production. Full storage suspends gains until there is room again.</dd><dt>People</dt><dd>Keep at least 10 food stored to welcome settlers. Cottages provide room; only whole settlers can work. There is no food upkeep.</dd><dt>Production</dt><dd>Build a workshop, then assign workers. More workshops improve every worker in that profession. Reassign freely. Workers continue while you switch personal tasks.</dd><dt>Storage</dt><dd>Production stops at the storage cap. Granaries hold food; warehouses hold wood and stone.</dd><dt>Purchases</dt><dd>Choose 1, 10, 25, or Max. Numbered purchases buy the full quantity; Max buys what you can afford. Worker controls use the same quantity, capped to available people. Buildings complete immediately.</dd><dt>Connection</dt><dd>Actions are confirmed by the server. A connection grace of up to 20 seconds handles interruptions; longer gaps give no progression. Background tabs progress only while they maintain contact.</dd><dt>Fellowship</dt><dd>Open Fellowship to see other invited players, visit their settlements, leave messages, and contribute to shared projects. Each completed project adds 5% to workers’ production, up to 15%. Your personal task stays at 2/s. Rewards start with your next confirmed production interval. Contributions are final; keep the food reserve enabled to protect population growth.</dd><dt>Your save</dt><dd>Progress and your selected task are saved to the server. Refreshing resumes this tab. If your browser asks, choose Resume settlement to continue. Only one tab or device can play at a time.</dd></dl><p class="muted">The charter opens The River Road: peaceful surveys, a workshop, restorations, and local deliveries. All activities advance only while connected. Workshops and expeditions share your available settlers; pause a journey to free its crew.</p></dialog>`;

function landing(): string {
  return `<section class="welcome"><div class="welcome-story"><p class="eyebrow">AN INCREMENTAL SETTLEMENT GAME</p><h1>A small beginning.<br><span>A world to grow.</span></h1><p>Two settlers arrive beneath a red-leaved oak.<br>Choose your work. Watch a clearing become a home.</p><div class="welcome-resources"><span>${icon('food')} Food <b>+2/s</b></span><span>${icon('wood')} Wood <b>+2/s</b></span><span>${icon('people')} Settlers <b>2</b></span></div><p class="small muted">Start a task. Let it run. Come back with a plan.</p></div><div class="signin"><span class="section-label">YOUR SETTLEMENT</span><h2>${game.returning ? 'Your settlement awaits.' : 'Make a beginning.'}</h2><p>${game.returning ? 'Your progress is saved. Sign in with your Redleaf name and password to pick up where you left off.' : 'Have an invite code? Choose your own name and start a settlement. No external account needed.'}</p><button data-command="login" class="primary wide">${game.returning ? 'Resume settlement' : 'Sign in to Redleaf'}</button><button data-command="join" class="wide">Use an invite code</button>${import.meta.env.DEV ? '<button data-command="dev-login" class="wide dev-button">Enter local settlement</button>' : ''}<p class="small muted">Invitation-only · Saved to the server<br>No repeated clicking. No offline gains.</p><button data-command="guide" class="text-button">Read the field notes</button></div></section>`;
}

function resourceCards(s: GameState): string {
  return RESOURCE_IDS.filter(id => resourceUnlocked(s, id)).map(id => `<section class="resource" data-resource="${id}" style="--resource:var(--${id})"><div class="resource-heading"><h2>${icon(id)}${RESOURCES[id].name}</h2><span class="capped" data-capped="${id}" hidden>FULL</span><span class="task-badge" data-task="${id}" hidden>YOUR TASK</span></div><div class="resource-numbers"><strong data-amount="${id}"></strong><span>/ <span data-cap="${id}"></span></span></div><progress data-resource-progress="${id}" aria-label="${RESOURCES[id].name} storage"></progress><div class="rate-line"><strong data-rate="${id}"></strong><span data-eta="${id}"></span></div><button data-command="gather" data-id="${id}" data-key="gather-${id}" class="gather" aria-pressed="false"></button><p class="resource-source" data-source="${id}"></p></section>`).join('');
}

function buildingCards(s: GameState): string {
  return BUILDING_IDS.filter(id => buildingUnlocked(s, id)).map(id => `<article class="building-card" data-building="${id}"><div class="building-heading"><span class="building-icon">${icon(id)}</span><div><span class="section-label">${BUILDINGS[id].category}</span><h3>${BUILDINGS[id].name}</h3></div><div class="owned"><b>${s.buildings[id]}</b><span>owned</span></div></div><p class="building-benefit">${benefits[id]}</p><div class="costs" data-cost="${id}"></div><div class="build-action"><button data-command="buy" data-id="${id}" data-key="buy-${id}"></button><span class="build-readiness" data-readiness="${id}"></span></div><progress data-build-progress="${id}" max="1" aria-label="Resources toward ${BUILDINGS[id].name}"></progress><details class="structure-details"><summary data-key="details-${id}">Details</summary><p>${BUILDINGS[id].description}</p></details><span class="sr-only" data-reason="${id}"></span></article>`).join('');
}

function workerRows(s: GameState): string {
  return JOB_IDS.filter(id => jobUnlocked(s, id)).map(id => `<div class="worker-row"><span class="job-icon" style="--resource:var(--${JOBS[id].resource})">${icon(JOBS[id].resource)}</span><div class="worker-profession"><h3>${JOBS[id].name}</h3><span>${number(perWorker(s, id, game.snapshot?.workerBonus ?? 0), 2)}/s each</span></div><strong class="assigned mono">${s.workers[id]}</strong><div class="worker-buttons"><button data-command="release" data-id="${id}" data-key="release-${id}" aria-label="Release ${JOBS[id].name.toLowerCase()}">−</button><button data-command="assign" data-id="${id}" data-key="assign-${id}" aria-label="Assign ${JOBS[id].name.toLowerCase()}">+</button></div></div>`).join('');
}

function settlement(s: GameState): string {
  const discoveries = [...MILESTONES.filter(m => hasMilestone(s, m.id)), ...s.chapter.research.map(id=>({id,name:RESEARCH[id].name,text:'New knowledge recorded for the settlement.'})), ...s.chapter.built.map(id=>({id,name:STRUCTURES[id].name,text:STRUCTURES[id].benefit})), ...s.chapter.surveyed.map(id=>({id,name:ROUTES[id].name,text:'A peaceful survey completed. New possibilities lie ahead.'})), ...s.chapter.deliveries.map(id=>({id,name:ROUTES[id].name,text:'Our first delivery has returned safely.'}))];
  return `<section class="objective"><span class="objective-icon">${icon('spark')}</span><div class="objective-copy"><h1 id="objective-title"></h1><p id="objective-detail"></p>${hasMilestone(s, 'charter') ? '<a class="frontier-shortcut" href="#river-road">Open the frontier & workshop ↓</a>' : ''}</div><div class="objective-meter"><span id="objective-percent" class="mono"></span><progress id="objective-progress" max="1" aria-label="Current objective progress"></progress></div></section>
    <div id="session-warning" class="session-warning" hidden><span id="session-warning-text"></span><button data-command="reconnect">Reconnect</button><button data-command="takeover">Play here instead</button></div>
    <div class="game-grid">
      <section class="supply-panel" aria-label="Resources"><div class="resource-cards">${resourceCards(s)}</div><div class="activity-strip"><span class="activity-indicator" aria-hidden="true"></span><span id="activity-text"></span><button data-command="stop" class="text-button" hidden>Stop working</button></div></section>
      <aside class="chronicle panel"><div class="panel-heading"><h2>${icon('knowledge')} Chronicle</h2><span class="count-badge">${discoveries.length} ${discoveries.length === 1 ? "discovery" : "discoveries"}</span></div><div class="story-filters" role="group" aria-label="Chronicle filter"><button data-command="story" data-id="all" data-key="story-all" aria-pressed="${story === 'all'}">Story</button><button data-command="story" data-id="unlocks" data-key="story-unlocks" aria-pressed="${story === 'unlocks'}">Discoveries</button></div><ol>${[...discoveries].reverse().map(m => `<li class="discovery"><span class="log-icon">${icon('spark')}</span><div><h3>${m.name}</h3><p>${m.text}</p></div></li>`).join('')}${story === 'all' ? `<li><span class="log-icon arrival">${icon('wood')}</span><div><h3>Beneath the red-leaved oak</h3><p>Two settlers. An empty storehouse. Start foraging or chopping, and let your first supplies roll in.</p></div></li>` : !discoveries.length ? '<li><p class="muted">Your discoveries will appear here. Earn 10 food and 10 wood to open your first workshops.</p></li>' : ''}</ol><div class="chronicle-foot"><span>${escape(game.snapshot!.player.name)}</span><span id="active-time" class="mono"></span></div></aside>
      <section class="construction panel"><div class="panel-heading"><h2>${icon('cottage')} Construction</h2><div class="construction-controls"><span class="count-badge" id="build-count"></span><div class="quantities" role="group" aria-label="Purchase and worker quantity">${([1, 10, 25, 'max'] as const).map(q => `<button data-command="quantity" data-id="${q}" data-key="quantity-${q}" aria-pressed="${quantity === q}">${q === 'max' ? 'Max' : q}</button>`).join('')}</div></div></div><div class="building-grid">${buildingCards(s)}</div>
      ${s.buildings.library && !hasMilestone(s, 'charter') ? `<section class="charter"><span class="section-label">A FOUNDING DOCUMENT</span><h2>The settlement charter</h2><p>${CHARTER.description}</p><p id="charter-needs"></p><div id="charter-cost" class="costs"></div><button data-command="charter" data-key="charter" class="primary">Sign the charter</button></section>` : ''}${hasMilestone(s, 'charter') ? '<section class="charter complete"><span class="section-label">CHAPTER COMPLETE</span><h2>Redleaf, established.</h2><p>The charter is signed. Keep building your settlement and refining your workforce.</p></section>' : ''}</section>
      <aside class="workforce panel"><div class="panel-heading"><h2>${icon('people')} Settlers</h2><span class="count-badge" id="growth-rate"></span></div><div class="population"><div class="population-total"><strong id="population" class="mono"></strong><span>/ ${housing(s)} housing</span></div><progress id="population-progress" max="${housing(s)}" aria-label="Settler population"></progress><div class="population-stats"><span><b id="available"></b> available</span><span><b id="working">${employed(s)}</b> working</span></div><p id="population-hint"></p></div><div class="workforce-heading"><h3>Workforce</h3><span>Assign settlers with + / −</span></div>${JOB_IDS.some(id => jobUnlocked(s, id)) ? workerRows(s) : '<div class="empty-workforce"><span class="empty-icon">'+icon('farm')+'</span><h3>A few helping hands</h3><p>Build a farm or lumberyard to give your settlers a profession. They’ll keep producing while you work on something else.</p></div>'}<div class="workforce-note">Your own task adds +${RULES.personalRate}/s. Settlers work independently.</div></aside>
    </div>${hasMilestone(s, 'charter') ? '<div id="river-road"></div>' : ''}`;
}

function render(): void {
  const state = game.token ? game.state : null;
  const nextSignature = state ? JSON.stringify([state.milestones, state.buildings, state.workers, state.chapter?.research, state.chapter?.built, state.chapter?.surveyed, state.chapter?.deliveries, game.snapshot?.workerBonus, quantity, story, game.snapshot?.player.name]) : `landing-${game.returning}`;
  const content = document.querySelector<HTMLElement>('#content')!;
  let focused: string | undefined;
  if (signature !== nextSignature) {
    focused = (document.activeElement as HTMLElement | null)?.dataset.key ?? (document.activeElement as HTMLElement | null)?.dataset.frontierKey ?? (document.activeElement as HTMLElement | null)?.id;
    const openDetails = [...content.querySelectorAll<HTMLDetailsElement>('.structure-details[open]')].map(el => el.closest<HTMLElement>('[data-building]')!.dataset.building);
    signature = nextSignature;
    content.innerHTML = state ? settlement(state) : landing();
    counters.bind(content, state);
    for (const id of openDetails) { const details = content.querySelector<HTMLDetailsElement>(`[data-building="${id}"] details`); if (details) details.open = true; }
  }
  const notice = document.querySelector<HTMLElement>('#notice')!;
  if (notice.textContent !== game.message) notice.textContent = game.message;
  notice.hidden = !game.message;
  root.querySelector<HTMLButtonElement>('[data-command="logout"]')!.hidden = !game.token;
  document.querySelector('#chapter')!.textContent = state ? hasMilestone(state, 'charter') ? 'CHAPTER TWO / THE RIVER ROAD' : 'CHAPTER ONE / THE CLEARING' : 'THE CLEARING';
  document.querySelector('.version')!.textContent = state?.milestones.includes('charter') ? 'CHAPTER TWO' : 'CHAPTER ONE';
  const labels = { 'signed-out': game.returning ? 'Your settlement is saved. Ready to resume.' : 'A clearing. A beginning.', connecting: 'Opening your settlement…', confirmed: game.pending.length ? 'Saving your actions…' : 'Saved to the server', saving: 'Confirming progress…', reconnecting: game.remaining > 0 ? 'Reconnecting · brief grace active' : 'Paused · waiting for connection', paused: 'Progress paused', elsewhere: 'Open in another session' };
  const connection = document.querySelector<HTMLElement>('#connection')!;
  if (connection.textContent !== labels[game.status]) connection.textContent = labels[game.status];
  connection.dataset.status = game.status;
  if (!state) {
    for (const button of content.querySelectorAll<HTMLButtonElement>('[data-command="login"], [data-command="dev-login"]')) button.disabled = game.status === 'connecting';
    return;
  }
  counters.paint(state);
  const caps = capacities(state), production = rates(state, game.snapshot?.workerBonus ?? 0);
  countersMoving = RESOURCE_IDS.some(id => production[id] > 0 && state.resources[id] < caps[id]) || (state.population < housing(state) && state.resources.food >= RULES.growthFoodGate);
  if (counterFrame === undefined) animateCounters();
  for (const id of RESOURCE_IDS.filter(id => resourceUnlocked(state, id))) {
    const active = state.gathering === id, full = state.resources[id] >= caps[id] - 1e-6;
    const card = content.querySelector<HTMLElement>(`[data-resource="${id}"]`)!;
    card.classList.toggle('is-active', active);
    card.classList.toggle('is-producing', production[id] > 0 && game.canPlay && !full);
    content.querySelector(`[data-cap="${id}"]`)!.textContent = number(caps[id], 0);
    content.querySelector(`[data-rate="${id}"]`)!.textContent = `+${number(production[id], 2)}/s`;
    content.querySelector(`[data-eta="${id}"]`)!.textContent = full ? 'Storage full' : production[id] > 0 && game.canPlay ? `Full in ${duration((caps[id] - state.resources[id]) / production[id])}` : 'Waiting for production';
    content.querySelector<HTMLElement>(`[data-capped="${id}"]`)!.hidden = !full;
    content.querySelector<HTMLElement>(`[data-task="${id}"]`)!.hidden = !active || full;
    const button = content.querySelector<HTMLButtonElement>(`[data-key="gather-${id}"]`)!;
    button.textContent = active ? `${RESOURCES[id].working} · Stop` : `${RESOURCES[id].verb} ${RESOURCES[id].name.toLowerCase()}`;
    button.setAttribute('aria-pressed', String(active));
    button.disabled = !game.canPlay || (full && !active);
    button.title = active ? 'Click to stop your task. Your settlers keep working.' : full ? 'Storage is full. Spend supplies or expand storage.' : `Start ${RESOURCES[id].working.toLowerCase()} at ${RULES.personalRate}/s. Continues until stopped or switched.`;
    const workerRate = Math.max(0, production[id] - (active ? RULES.personalRate : 0));
    content.querySelector(`[data-source="${id}"]`)!.textContent = `${active ? `You +${RULES.personalRate}/s` : 'You +0/s'} · Settlers +${number(workerRate, 2)}/s`;
  }
  content.querySelector('#activity-text')!.textContent = game.savingContribution && game.remaining > 0 ? 'Confirming your contribution. Production continues.' : !game.canPlay ? 'Progress paused. Reconnect to continue your task.' : state.gathering ? `${RESOURCES[state.gathering].working} ${RESOURCES[state.gathering].name.toLowerCase()}${state.resources[state.gathering] >= caps[state.gathering] ? ' · Waiting for storage' : ` · You contribute +${RULES.personalRate}/s`}` : 'Choose a resource to start working. One click keeps it running.';
  content.querySelector('.activity-strip')!.classList.toggle('working', Boolean(state.gathering && game.canPlay));
  content.querySelector<HTMLButtonElement>('[data-command="stop"]')!.hidden = !state.gathering;
  content.querySelector<HTMLButtonElement>('[data-command="stop"]')!.disabled = !game.canPlay;
  content.querySelector('#available')!.textContent = String(available(state));
  content.querySelector('#working')!.textContent = String(employed(state)+state.chapter.artisans+(state.chapter.journey?.crew??0));
  const growing = state.population < housing(state) && state.resources.food >= RULES.growthFoodGate;
  content.querySelector('#growth-rate')!.textContent = state.population >= housing(state) ? 'Housing full' : growing ? '+0.09/s' : 'Needs food';
  content.querySelector('#population-hint')!.textContent = state.population >= housing(state) ? 'Build a cottage to welcome more settlers.' : growing ? `Next settler in ${duration((Math.floor(state.population) + 1 - state.population) / RULES.populationPerSecond)}. Keep 10 food stored.` : 'Keep 10 food stored to welcome new settlers.';
  const goal = objective(state);
  content.querySelector('#objective-title')!.textContent = goal.title;
  content.querySelector('#objective-detail')!.textContent = goal.detail;
  content.querySelector<HTMLProgressElement>('#objective-progress')!.value = goal.progress;
  content.querySelector('#objective-percent')!.textContent = `${Math.floor(goal.progress * 100)}%`;
  content.querySelector('#active-time')!.textContent = `${Math.floor(state.activeSeconds / 60)}m ${Math.floor(state.activeSeconds % 60)}s tending`;
  let ready = 0;
  for (const id of BUILDING_IDS.filter(id => buildingUnlocked(state, id))) {
    const count = quantity === 'max' ? maxAffordable(state, id) : quantity;
    const limit = state.buildings[id] + Math.max(1, count) > RULES.buildingLimit;
    const price = limit ? {} : cost(state, id, Math.max(1, count));
    const affordable = !limit && count > 0 && canAfford(state, price);
    if (affordable) ready++;
    content.querySelector(`[data-cost="${id}"]`)!.innerHTML = prices(price, state);
    content.querySelector<HTMLElement>(`[data-building="${id}"]`)!.dataset.ready = String(affordable);
    const button = content.querySelector<HTMLButtonElement>(`[data-key="buy-${id}"]`)!;
    button.textContent = limit ? 'Limit reached' : `Build ${quantity === 'max' ? `max (${count})` : quantity}`;
    button.disabled = !game.canPlay || !affordable;
    const reason = limit ? 'Building limit reached.' : !game.canPlay ? 'Reconnect to build.' : !affordable ? 'Gather the listed resources to build.' : BUILDINGS[id].description;
    button.title = reason;
    button.setAttribute('aria-describedby', `reason-${id}`);
    const description = content.querySelector<HTMLElement>(`[data-reason="${id}"]`)!;
    description.id = `reason-${id}`; description.textContent = reason;
    const needed = RESOURCE_IDS.filter(r => price[r] !== undefined);
    const completion = needed.length ? needed.reduce((total, r) => total + Math.min(1, state.resources[r] / price[r]!), 0) / needed.length : 0;
    content.querySelector<HTMLProgressElement>(`[data-build-progress="${id}"]`)!.value = completion;
    const wait = Math.max(0, ...needed.map(r => state.resources[r] >= price[r]! ? 0 : price[r]! > caps[r] ? Infinity : production[r] > 0 ? (price[r]! - state.resources[r]) / production[r] : Infinity));
    content.querySelector(`[data-readiness="${id}"]`)!.textContent = limit ? 'Maximum owned' : affordable ? 'Ready to build' : needed.some(r => price[r]! > caps[r]) ? 'Expand storage' : Number.isFinite(wait) && game.canPlay ? `Ready in ${duration(wait)}` : 'Needs supplies';
  }
  content.querySelector('#build-count')!.textContent = ready ? `${ready} ready to build` : 'Gather to build';
  for (const id of JOB_IDS.filter(id => jobUnlocked(state, id))) {
    content.querySelector<HTMLButtonElement>(`[data-key="assign-${id}"]`)!.disabled = !game.canPlay || available(state) < 1;
    content.querySelector<HTMLButtonElement>(`[data-key="release-${id}"]`)!.disabled = !game.canPlay || state.workers[id] < 1;
  }
  if (state.buildings.library && !hasMilestone(state, 'charter')) {
    const needs = charterRequirements(state);
    content.querySelector('#charter-needs')!.textContent = needs.length ? `Still needed: ${needs.join(' · ')}` : 'Your settlement is ready. Gather the supplies to sign.';
    content.querySelector('#charter-cost')!.innerHTML = prices(CHARTER.cost, state);
    content.querySelector<HTMLButtonElement>('[data-command="charter"]')!.disabled = !game.canPlay || Boolean(needs.length) || !canAfford(state, CHARTER.cost);
  }
  const warning = content.querySelector<HTMLElement>('#session-warning')!;
  warning.hidden = game.ownsSession && game.remaining > 0;
  content.querySelector('#session-warning-text')!.textContent = game.status === 'elsewhere' ? 'Your settlement is open in another tab or device.' : 'Your connection is paused. Confirmed progress is safe.';
  content.querySelector<HTMLButtonElement>('[data-command="takeover"]')!.hidden = game.status !== 'elsewhere';
  content.querySelector<HTMLButtonElement>('[data-command="reconnect"]')!.hidden = game.status === 'elsewhere';
  chapterView.render();
  // Restore focus after filling the panels so scroll anchoring sees their final layout.
  if (focused) content.querySelector<HTMLElement>(`[data-key="${focused}"],[data-frontier-key="${focused}"],[id="${focused}"]`)?.focus({ preventScroll: true });
}

root.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-command]');
  if (!button || (button as HTMLButtonElement).disabled) return;
  const id = button.dataset.id;
  switch (button.dataset.command) {
    case 'login': game.signIn(); break;
    case 'join': game.signIn(true); break;
    case 'dev-login': void game.developmentSignIn(); break;
    case 'logout': void game.signOut(); break;
    case 'takeover': void game.acquire(true); break;
    case 'reconnect': if (game.ownsSession) void game.flush(); else void game.acquire(false); break;
    case 'gather': game.enqueue({ type: 'work', resource: game.state?.gathering === id ? null : id as Resource }); break;
    case 'stop': game.enqueue({ type: 'work', resource: null }); break;
    case 'buy': game.enqueue({ type: 'buy', building: id as Building, quantity }); break;
    case 'assign': case 'release': game.enqueue({ type: 'assign', job: id as Job, quantity, direction: button.dataset.command === 'assign' ? 1 : -1 }); break;
    case 'charter': game.enqueue({ type: 'charter' }); break;
    case 'quantity': quantity = id === 'max' ? 'max' : Number(id) as Quantity; try { localStorage.setItem('redleaf:quantity', String(quantity)); } catch {} render(); break;
    case 'story': story = id === 'unlocks' ? 'unlocks' : 'all'; render(); break;
    case 'theme': theme = theme === 'dark' ? 'light' : 'dark'; applyTheme(); button.textContent = `${theme === 'dark' ? 'Light' : 'Dark'} theme`; try { localStorage.setItem('redleaf:theme', theme); } catch {} break;
    case 'guide': document.querySelector<HTMLDialogElement>('#guide')!.showModal(); break;
    case 'close-guide': document.querySelector<HTMLDialogElement>('#guide')!.close(); break;
  }
});
new AccountView(game);
new FellowshipView(game);
game.addEventListener('change', render);
const chapterView = new ChapterView(game);
render();
