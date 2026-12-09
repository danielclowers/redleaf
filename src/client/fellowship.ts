import { SUPPLIES, balance, supplyName, ROUTES, STRUCTURES, type Supply } from '../game/chapter';
import { BUILDINGS, BUILDING_IDS, JOBS, JOB_IDS, MILESTONES, RESOURCES, RESOURCE_IDS, type Resource } from '../game/content';
import type { Fellowship, Project, Visit } from '../game/fellowship';
import { ApiError, type Connection } from './connection';

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]!);
const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export class FellowshipView {
  private data: Fellowship | null = null;
  private fetchedAt = 0;
  private loading = false;
  private nextPoll = 0;
  private active = false;
  private playerId = '';
  private selected: Supply = 'wood';
  private amount: number | 'max' = 10;
  private messageFlight: { commandId: string; text: string } | null = null;
  private sending = false;
  private adminSignature = '';
  private adminLoading = false;
  private visitRequest = 0;
  private projectId = 0;
  private chosenProject = 0;
  private lastAway: boolean | null = null;
  private lastPresence = 0;
  private presenceRunning = false;
  private host: HTMLElement;
  private nav: HTMLButtonElement;

  constructor(private game: Connection) {
    this.nav = document.createElement('button');
    this.nav.className = 'fellowship-nav'; this.nav.hidden = true;
    this.nav.textContent = 'Fellowship';
    this.nav.setAttribute('aria-pressed', 'false');
    document.querySelector('.header-tools')!.insertAdjacentHTML('afterbegin', this.nav.outerHTML);
    this.nav = document.querySelector<HTMLButtonElement>('.fellowship-nav')!;
    this.host = document.createElement('section');
    this.host.id = 'fellowship'; this.host.hidden = true;
    this.host.innerHTML = `<div class="fellowship-heading"><div><p class="eyebrow">A CLEARING BECOMES A COMMUNITY</p><h1>The fellowship</h1><p>Our own settlements. Something greater, together.</p></div><button data-social="back">Back to settlement</button></div>
      <p id="social-status" class="social-status" role="status">Finding the fellowship…</p>
      <div class="fellowship-grid"><section class="panel shared-project"><div class="panel-heading"><h2>Build together</h2><span id="guild-bonus" class="bonus-tag"></span></div><div id="project-overview"></div>
        <div id="contribution-form" hidden><div class="contribution-options"><label>Supplies<select id="donate-resource" aria-label="Contribution resource"></select></label><fieldset><legend>Contribute up to</legend>${[10, 25, 'max'].map(n => `<button data-social="amount" data-amount="${n}" aria-pressed="${n === 10}">${n === 'max' ? 'Max' : n}</button>`).join('')}</fieldset></div><label class="reserve-label"><input id="food-reserve" type="checkbox" checked> Keep 10 food for new settlers</label><p id="donation-preview" class="small"></p><button data-social="contribute" class="primary wide">Contribute</button><p class="small muted">Only the amount still needed is taken. Contributions are final. Your settlement keeps working while you’re here.</p></div><div id="project-history"></div></section>
      <section class="panel fellowship-roster"><div class="panel-heading"><h2>Settlements</h2><span id="roster-count" class="small muted"></span></div><p class="small muted">Visit a settlement to see its people, buildings, and production.</p><div id="roster"></div></section>
      <section class="panel fellowship-chat"><div class="panel-heading"><h2>Around the hearth</h2><span class="small muted">Fellowship messages</span></div><ol id="guild-messages" class="guild-messages" aria-label="Fellowship messages"></ol><form id="message-form"><label for="guild-message">Leave a message</label><textarea id="guild-message" maxlength="300" rows="2" placeholder="What shall we work on next?" required></textarea><div class="message-actions"><span class="small muted">300 characters · Plain text</span><button class="primary" type="submit">Send message</button></div><p id="message-status" class="small" role="status"></p></form></section>
      <section class="panel fellowship-activity"><div class="panel-heading"><h2>Shared history</h2></div><ol id="guild-events" class="guild-events"></ol></section></div>
      <details id="guild-admin" class="panel guild-admin" hidden><summary>Manage invitations and membership</summary><p class="small muted">Remove limits fellowship access. Suspend also blocks sign-in and gameplay. Progress is preserved; Restore reverses either action.</p><div class="invite-controls"><button type="button" data-social="generate-code" class="primary">Generate invite code</button><button type="button" data-social="refresh-codes">Refresh codes</button></div><div id="generated-code" hidden><label for="invite-code-output">Copy this code and send it privately. It is shown only once.</label><input id="invite-code-output" readonly autocomplete="off"><button type="button" data-social="copy-code">Copy code</button><p id="code-expiry" class="small muted"></p></div><p id="code-status" role="status" class="small"></p><div id="invite-codes"></div><div id="admin-members"></div><p id="admin-status" role="status" class="small"></p></details>
      <dialog id="settlement-visit"><div class="dialog-heading"><h2>Settlement visit</h2><button data-social="close-visit">Close</button></div><div id="visit-content"></div></dialog>`;
    document.querySelector('#content')!.insertAdjacentHTML('afterend', this.host.outerHTML);
    this.host = document.querySelector<HTMLElement>('#fellowship')!;
    this.nav.addEventListener('click', () => this.open(!this.active));
    this.host.addEventListener('click', event => this.click(event));
    this.host.querySelector('#donate-resource')!.addEventListener('change', event => { this.selected = (event.target as HTMLSelectElement).value as Supply; this.preview(); });
    this.host.querySelector('#food-reserve')!.addEventListener('change', () => this.preview());
    this.host.querySelector('#message-form')!.addEventListener('submit', event => { event.preventDefault(); void this.sendMessage(); });
    this.host.querySelector('#guild-admin')!.addEventListener('toggle', () => { if (this.host.querySelector<HTMLDetailsElement>('#guild-admin')!.open) { void this.admin(); void this.codes(); } });
    game.addEventListener('change', () => this.tick());
    game.addEventListener('fellowship-change', () => { this.nextPoll = 0; void this.refresh(); });
    document.addEventListener('visibilitychange', () => { this.lastPresence = 0; this.tick(); });
    setInterval(() => this.tick(), 1000);
  }

  private el<T = HTMLElement>(selector: string): T { return this.host.querySelector(selector) as T; }
  private get current(): Project | undefined { return this.data?.projects.find(p => p.id === this.chosenProject && p.completedAt === null) ?? this.data?.projects.find(p => p.completedAt === null); }

  private open(active: boolean): void {
    this.active = active && Boolean(this.game.token);
    this.host.hidden = !this.active;
    document.querySelector<HTMLElement>('#content')!.hidden = this.active;
    this.nav.setAttribute('aria-pressed', String(this.active));
    this.nav.classList.toggle('selected', this.active);
    if (this.active) { this.nextPoll = 0; void this.refresh(); }
  }

  private tick(): void {
    this.nav.hidden = !this.game.token;
    if (!this.game.token) {
      if (this.playerId) {
        for (const selector of ['#project-overview', '#roster', '#guild-messages', '#guild-events', '#project-history', '#admin-members', '#visit-content']) this.el(selector).replaceChildren();
        this.projectId = 0; this.adminSignature = '';
        this.el('#contribution-form').hidden = true;
        this.el('#message-status').textContent = ''; this.el('#admin-status').textContent = '';
        this.el<HTMLInputElement>('#invite-code-output').value = '';
        this.el('#generated-code').hidden = true; this.el('#invite-codes').replaceChildren();
      }
      this.open(false); this.data = null; this.playerId = ''; this.lastAway = null;
      this.el<HTMLDialogElement>('#settlement-visit').close();
      this.messageFlight = null; this.el<HTMLTextAreaElement>('#guild-message').value = '';
      return;
    }
    const id = this.game.snapshot?.player.id;
    if (!id) return;
    if (this.playerId !== id) { this.playerId = id; this.data = null; this.nextPoll = 0; this.lastPresence = 0; this.adminSignature = ''; }
    const stale = performance.now() - this.fetchedAt > 35000;
    const online = this.data?.members.filter(m => m.presence !== 'offline').length;
    this.nav.textContent = `Fellowship${online !== undefined ? ` · ${stale ? '?' : online} online` : ''}`;
    if (stale && this.data) {
      this.el('#social-status').textContent = 'Fellowship updates delayed. Presence is unknown; your settlement saves independently.';
      for (const badge of this.host.querySelectorAll<HTMLElement>('.presence')) { badge.textContent = 'unknown'; badge.dataset.presence = 'unknown'; }
    }
    if (performance.now() >= this.nextPoll && !this.loading) void this.refresh();
    const away = document.hidden;
    const observing = !this.game.ownsSession || this.game.remaining <= 0;
    if (!this.presenceRunning && ((observing && performance.now() - this.lastPresence > 15000) || this.lastAway !== away)) {
      this.presenceRunning = true; this.lastPresence = performance.now(); this.lastAway = away;
      void this.game.socialRequest('/presence', { away }).catch(() => {}).finally(() => { this.presenceRunning = false; });
    }
    this.preview();
    this.el('#guild-admin').hidden = !this.game.snapshot?.player.admin;
  }

  private async refresh(): Promise<void> {
    if (!this.game.token || !this.game.snapshot || this.loading) return;
    this.loading = true;
    const player = this.game.snapshot.player.id;
    const token = this.game.token;
    this.nextPoll = performance.now() + (this.active && !document.hidden ? 8000 : 20000);
    try {
      const data = await this.game.socialRequest<Fellowship>('');
      if (this.game.token !== token || player !== this.game.snapshot?.player.id) return;
      this.data = data; this.fetchedAt = performance.now();
      this.el('#social-status').textContent = 'Shared progress saved to the server · Presence refreshes every few seconds';
      this.render();
    } catch (error) { this.el('#social-status').textContent = `${error instanceof Error ? error.message : 'Fellowship updates unavailable.'} Your settlement saves independently.`; }
    finally { this.loading = false; }
  }

  private render(): void {
    const data = this.data!;
    this.el('#guild-bonus').textContent = `+${Math.round(data.workerBonus * 100)}% worker production`;
    const project = this.current;
    const reward = (id:number) => id<=3?'+5% worker production':id===4?'+5% expedition work':'+5% artisan work';
    this.el('#project-overview').innerHTML = project ? `<p class="eyebrow">PROJECT ${project.id} OF ${data.projects.length}</p><h2 class="project-title">${esc(project.name)}</h2><p>${esc(project.description)}</p><p class="project-reward">On completion: ${reward(project.id)} for every member</p><div class="project-resources">${SUPPLIES.filter(r => project.required[r]).map(r => `<div><div><strong>${supplyName(r)}</strong><span class="mono">${num(project.supplied[r] ?? 0)} / ${num(project.required[r]!)}</span></div><progress max="${project.required[r]}" value="${project.supplied[r] ?? 0}" aria-label="${supplyName(r)} contributed"></progress></div>`).join('')}</div>` : '<h2 class="project-title">Built by all of us.</h2><p>Every fellowship project is complete. Your shared work gives every member’s workers +15% production.</p>';
    const options = data.projects.filter(p=>p.completedAt===null && (p.id>3||p.id===data.projects.find(x=>x.id<=3&&x.completedAt===null)?.id));
    if(options.length>1)this.el('#project-overview').insertAdjacentHTML('afterbegin',`<div class="frontier-projects">${options.map(p=>`<button data-social="project" data-id="${p.id}" aria-pressed="${p.id===project?.id}">${esc(p.name)}</button>`).join('')}</div>`);
    this.el('#contribution-form').hidden = !project;
    if (project) {
      if (!project.required[this.selected]) this.selected = SUPPLIES.find(r => project.required[r])!;
      const select = this.el<HTMLSelectElement>('#donate-resource');
      if (project.id !== this.projectId) {
        select.innerHTML = SUPPLIES.filter(r => project.required[r]).map(r => `<option value="${r}">${supplyName(r)}</option>`).join('');
        this.projectId = project.id;
      }
      select.value = this.selected;
    }
    this.el('#project-history').innerHTML = data.projects.filter(p => p.completedAt).map(p => `<p class="completed-project">✓ ${esc(p.name)} <span>${reward(p.id)}</span></p>`).join('');
    this.el('#roster-count').textContent = `${data.members.length} settlement${data.members.length === 1 ? '' : 's'}`;
    const focusedVisit = (document.activeElement as HTMLElement)?.dataset.visit;
    this.el('#roster').innerHTML = data.members.map(m => `<button class="roster-member" data-social="visit" data-visit="${esc(m.id)}"><span class="settler-avatar" aria-hidden="true">${esc(m.name.slice(0, 1).toUpperCase())}</span><span><strong>${esc(m.name)}${m.id === this.playerId ? ' · You' : ''}</strong><small>${m.population} settlers · ${m.presence === 'offline' ? `Last seen ${this.ago(m.lastSeen)}` : m.task ? RESOURCES[m.task].working : 'At the settlement'}</small></span><span class="presence" data-presence="${m.presence}">${m.presence}</span></button>`).join('');
    if (focusedVisit) [...this.host.querySelectorAll<HTMLButtonElement>('[data-visit]')].find(b => b.dataset.visit === focusedVisit)?.focus({ preventScroll: true });
    const list = this.el('#guild-messages');
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    const markup = data.messages.length ? data.messages.map(m => `<li><div><strong>${esc(m.name)}</strong><time>${time(m.at)}</time></div><p>${esc(m.text)}</p></li>`).join('') : '<li class="muted">The hearth is quiet. Leave the first message.</li>';
    if (list.innerHTML !== markup) { list.innerHTML = markup; if (atBottom) list.scrollTop = list.scrollHeight; }
    this.el('#guild-events').innerHTML = data.events.length ? data.events.map(e => `<li class="${e.kind === 'completion' ? 'event-complete' : ''}"><span>${e.kind === 'completion' ? '✦' : '↗'}</span><div><p><strong>${esc(e.name)}</strong> · ${esc(e.detail)}</p><time>${new Date(e.at).toLocaleDateString()} · ${time(e.at)}</time></div></li>`).join('') : '<li class="muted">Your first contribution starts our shared history.</li>';
    this.preview();
  }

  private ago(at: number): string {
    const minutes = Math.max(0, Math.floor(((this.data?.serverTime ?? Date.now()) - at) / 60000));
    return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes}m ago` : minutes < 1440 ? `${Math.floor(minutes / 60)}h ago` : `${Math.floor(minutes / 1440)}d ago`;
  }

  private preview(): void {
    const project = this.current, state = this.game.state;
    if (!project || !state) return;
    const resource = this.selected;
    const owned = Math.floor(balance(state,resource));
    const reserve = resource === 'food' && this.el<HTMLInputElement>('#food-reserve').checked ? 10 : 0;
    const remaining = Math.max(0, (project.required[resource] ?? 0) - (project.supplied[resource] ?? 0));
    const amount = Math.max(0, Math.min(this.amount === 'max' ? 1000000 : this.amount, owned - reserve, remaining));
    this.el('#donation-preview').textContent = `Contribute up to ${num(amount)} ${resource} · Keep at least ${num(owned - amount)} · Project needs ${num(remaining)} more. Final amount is confirmed by the server.`;
    const button = this.el<HTMLButtonElement>('[data-social="contribute"]');
    button.disabled = !this.game.canPlay || !amount || performance.now() - this.fetchedAt > 35000;
    button.textContent = !this.game.ownsSession ? 'Play in this tab to contribute' : !this.game.canPlay ? 'Waiting for your save…' : `Contribute ${num(amount)} ${resource}`;
  }

  private click(event: MouseEvent): void {
    const b = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-social]');
    if (!b || b.disabled) return;
    switch (b.dataset.social) {
      case 'project': this.chosenProject=Number(b.dataset.id);this.render();break;
      case 'back': this.open(false); break;
      case 'amount': this.amount = b.dataset.amount === 'max' ? 'max' : Number(b.dataset.amount); for (const el of this.host.querySelectorAll('[data-social="amount"]')) el.setAttribute('aria-pressed', String(el === b)); this.preview(); break;
      case 'contribute': if (this.current) this.game.contribute({ projectId: this.current.id, resource: this.selected, upTo: this.amount === 'max' ? 1000000 : this.amount, keepFood: this.el<HTMLInputElement>('#food-reserve').checked }); break;
      case 'visit': void this.visit(b.dataset.visit!); break;
      case 'close-visit': this.visitRequest++; this.el<HTMLDialogElement>('#settlement-visit').close(); break;
      case 'generate-code': void this.codes({ action: 'generate' }); break;
      case 'refresh-codes': void this.codes(); break;
      case 'revoke-code': void this.codes({ action: 'revoke', id: b.dataset.code }); break;
      case 'recover-code': void this.codes({ action: 'recover', playerId: b.dataset.player }); break;
      case 'copy-code': void navigator.clipboard.writeText(this.el<HTMLInputElement>('#invite-code-output').value).then(() => { this.el('#code-status').textContent = 'Code copied. Share it privately with its recipient.'; }).catch(() => { this.el<HTMLInputElement>('#invite-code-output').select(); this.el('#code-status').textContent = 'Select and copy the code above.'; }); break;
      case 'admin': void this.admin({ action: b.dataset.action, playerId: b.dataset.player }); break;
    }
  }

  private async visit(id: string): Promise<void> {
    const serial = ++this.visitRequest;
    this.el('#visit-content').textContent = 'Walking over…';
    const dialog = this.el<HTMLDialogElement>('#settlement-visit');
    if (!dialog.open) dialog.showModal();
    try {
      const v = await this.game.socialRequest<Visit>(`/visit/${encodeURIComponent(id)}`);
      if (serial !== this.visitRequest || !dialog.open || !this.game.token) return;
      this.el('#visit-content').innerHTML = `<p class="eyebrow">SETTLEMENT VISIT · READ ONLY</p><h2 class="project-title">${esc(v.name)}</h2><p>${v.population} settlers · ${v.task ? RESOURCES[v.task].working : 'No personal task'}</p><h3>Buildings</h3><div class="visit-stats">${BUILDING_IDS.filter(b => v.buildings[b]).map(b => `<span>${BUILDINGS[b].name}<strong>${v.buildings[b]}</strong></span>`).join('') || '<p class="muted">A new clearing. The first foundations are still ahead.</p>'}</div><h3>People & production</h3><div class="visit-stats">${JOB_IDS.filter(j => v.workers[j]).map(j => `<span>${JOBS[j].name}<strong>${v.workers[j]}</strong></span>`).join('')}${RESOURCE_IDS.map(r => `<span>${supplyName(r)}<strong>+${num(v.production[r])}/s</strong></span>`).join('')}</div><p class="small muted">Discoveries: ${v.milestones.map(m => MILESTONES.find(x => x.id === m)?.name ?? m).map(esc).join(' · ') || 'A beginning'}.</p><p class="small muted">Last confirmed ${new Date(v.asOf).toLocaleString()}. Visiting does not advance or change this settlement.</p>${v.frontier?`<h3>The River Road · saved progress</h3><p>${v.frontier.artisans} artisans · ${v.frontier.surveyed.length} surveys complete</p><p>${v.frontier.built.map(id=>STRUCTURES[id].name).map(esc).join(' · ')||'The frontier awaits.'}</p><p>${v.frontier.journey?`${esc(ROUTES[v.frontier.journey.route].name)} · ${Math.floor(v.frontier.journey.work/ROUTES[v.frontier.journey.route].work*100)}% recorded · ${v.frontier.journey.crew} reserved crew`:'Crew at home'}. This is a saved snapshot; offline settlements do not advance.</p>`:''}`;
    } catch (error) { if (serial === this.visitRequest) this.el('#visit-content').textContent = error instanceof Error ? error.message : 'This settlement is unavailable.'; }
  }

  private async sendMessage(): Promise<void> {
    if (this.sending) return;
    const input = this.el<HTMLTextAreaElement>('#guild-message');
    const text = input.value.trim();
    if (!text) return;
    if (this.messageFlight && this.messageFlight.text !== text) { this.el('#message-status').textContent = 'Retry the previous message unchanged before sending another one.'; return; }
    this.messageFlight ??= { commandId: crypto.randomUUID(), text };
    this.sending = true;
    const button = this.el<HTMLButtonElement>('#message-form button'); button.disabled = true;
    input.readOnly = true;
    try {
      await this.game.socialRequest('/messages', this.messageFlight);
      this.messageFlight = null; input.value = ''; this.el('#message-status').textContent = 'Message sent.';
      await this.refresh();
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) this.messageFlight = null;
      this.el('#message-status').textContent = `${error instanceof Error ? error.message : 'Message could not be confirmed.'}${this.messageFlight ? ' Retry to confirm the same message safely.' : ''}`;
    } finally { this.sending = false; button.disabled = false; input.readOnly = Boolean(this.messageFlight); button.textContent = this.messageFlight ? 'Retry message' : 'Send message'; }
  }

  private async admin(body?: Record<string, unknown>): Promise<void> {
    if (this.adminLoading) return;
    this.adminLoading = true;
    const token = this.game.token;
    try {
      const data = await this.game.socialRequest<{ members: { id: string; name: string; active: number; disabledAt: number | null }[] }>('/admin', body);
      if (!token || this.game.token !== token) return;
      const markup = data.members.filter(m => m.id !== this.playerId).map(m => `<div class="admin-member"><span>${esc(m.name)} · ${m.disabledAt ? 'suspended' : m.active ? 'member' : 'removed'}</span><div>${(m.active ? ['remove', 'suspend'] : ['restore']).map(action => `<button data-social="admin" data-action="${action}" data-player="${esc(m.id)}">${action.slice(0, 1).toUpperCase() + action.slice(1)}</button>`).join('')}${!m.disabledAt ? `<button data-social="recover-code" data-player="${esc(m.id)}">Recovery code</button>` : ''}</div></div>`).join('') || '<p class="muted">Invited settlements will appear here after signing in.</p>';
      if (markup !== this.adminSignature) { this.el('#admin-members').innerHTML = markup; this.adminSignature = markup; }
      if (body) { this.el('#admin-status').textContent = 'Membership updated. Progress is preserved.'; await this.refresh(); }
    } catch (error) { this.el('#admin-status').textContent = error instanceof Error ? error.message : 'Could not update membership.'; }
    finally { this.adminLoading = false; }
  }

  private codesLoading = false;
  private async codes(body?: Record<string, unknown>): Promise<void> {
    if (this.codesLoading) return;
    this.codesLoading = true;
    const token = this.game.token;
    const buttons = this.host.querySelectorAll<HTMLButtonElement>('[data-social="generate-code"], [data-social="recover-code"]');
    buttons.forEach(b => b.disabled = true);
    try {
      const data = await this.game.socialRequest<{ generated?: { code: string; expiresAt: number }; codes: { id: string; targetName: string | null; createdAt: number; expiresAt: number; claimedBy: string | null; revokedAt: number | null }[] }>('/codes', body);
      if (!token || this.game.token !== token) return;
      if (data.generated) {
        this.el('#generated-code').hidden = false;
        this.el<HTMLInputElement>('#invite-code-output').value = data.generated.code;
        this.el('#code-expiry').textContent = `Expires ${new Date(data.generated.expiresAt).toLocaleString()}. Single use. Send with the game URL: ${location.origin}${location.pathname}`;
        this.el('#code-status').textContent = body?.action === 'recover' ? 'Recovery code ready. It restores this settlement and replaces its password; it does not restore removed membership.' : 'Invite ready. The recipient chooses Use an invite code, then a name and password.';
      } else if (body) this.el('#code-status').textContent = 'Code revoked.';
      this.el('#invite-codes').innerHTML = data.codes.map(c => {
        const status = c.claimedBy ? 'Used' : c.revokedAt ? 'Revoked' : c.expiresAt <= Date.now() ? 'Expired' : 'Available';
        return `<div class="admin-member"><span>${c.targetName ? `Recovery for ${esc(c.targetName)}` : 'Invite'} · ${status}<small> Created ${new Date(c.createdAt).toLocaleString()}</small></span>${status === 'Available' ? `<button data-social="revoke-code" data-code="${esc(c.id)}">Revoke</button>` : ''}</div>`;
      }).join('') || '<p class="muted small">Generate a code to invite your first friend.</p>';
    } catch (error) { this.el('#code-status').textContent = `${error instanceof Error ? error.message : 'Could not update codes.'} If creation was interrupted, refresh the list and revoke an unused code before generating another.`; }
    finally { this.codesLoading = false; buttons.forEach(b => b.disabled = false); }
  }
}
