import { RULES } from '../game/content';
import { advance, applyAction, readSave, type Action, type GameState } from '../game/engine';
import type { ContributionIntent, ContributionResponse } from '../game/fellowship';
import type { Snapshot, SyncRequest, SyncResponse } from '../game/protocol';
import { TabSession } from './tab-session';

export const API_URL = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://127.0.0.1:8787' : 'https://redleaf-api.guild-api.workers.dev')).replace(/\/$/, '');
export type ConnectionStatus = 'signed-out' | 'connecting' | 'confirmed' | 'saving' | 'reconnecting' | 'paused' | 'elsewhere';
export class ApiError extends Error {
  constructor(message: string, public status: number, public code: string, public snapshot?: Snapshot) { super(message); }
}
interface Flight { body: SyncRequest; startedAt: number; contribution?: ContributionIntent }

export class Connection extends EventTarget {
  token = '';
  snapshot: Snapshot | null = null;
  status: ConnectionStatus = 'signed-out';
  message = '';
  private tab = new TabSession();
  returning = false;
  pending: Action[] = [];
  flight: Flight | null = null;
  private contribution: ContributionIntent | null = null;
  private baseTime = performance.now();
  private lastContact = 0;
  private nextAttempt = 0;
  private running = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private gatherTokens: number = RULES.clickBurst;
  private gatherAt = performance.now();
  private popup: Window | null = null;

  constructor() {
    super();
    try { this.returning = sessionStorage.getItem('redleaf:returning') === 'true'; } catch { /* Optional UI hint. */ }
    setInterval(() => {
      if (this.ownsSession && !this.running && performance.now() >= this.nextAttempt && (this.flight || this.contribution || this.pending.length || this.remaining <= 0 || performance.now() - this.lastContact >= RULES.heartbeatMs)) void this.flush();
      this.emit();
    }, 250);
    window.addEventListener('online', () => { if (this.ownsSession) void this.flush(); });
    window.addEventListener('message', event => {
      if (!API_URL || event.origin !== new URL(API_URL).origin || event.source !== this.popup || event.data?.type !== 'redleaf-auth') return;
      this.popup?.close();
      this.popup = null;
      if (typeof event.data.token === 'string' && /^[a-f0-9]{64}$/.test(event.data.token)) void this.finishSignIn(event.data.token);
      else this.notice(typeof event.data.error === 'string' ? event.data.error : 'Sign-in failed.');
    });
    if (this.returning) void this.resume();
  }

  get sessionId(): string { return this.tab.id; }
  get ownsSession(): boolean { return Boolean(this.token && this.snapshot?.sessionId === this.sessionId); }
  get savingContribution(): boolean { return Boolean(this.contribution || this.flight?.contribution); }
  get canPlay(): boolean { return !this.savingContribution && this.ownsSession && !['elsewhere', 'paused', 'signed-out', 'connecting'].includes(this.status) && this.remaining > 0; }
  get remaining(): number { return this.snapshot ? Math.max(0, this.snapshot.activeUntil - this.snapshot.serverTime - (performance.now() - this.baseTime)) : 0; }
  get state(): GameState | null {
    if (!this.snapshot) return null;
    const state = structuredClone(this.snapshot.state);
    if (this.ownsSession) advance(state, Math.max(0, Math.min(performance.now() - this.baseTime, this.snapshot.activeUntil - this.snapshot.serverTime)) / 1000, this.snapshot.workerBonus ?? 0);
    for (const action of [...(this.flight?.body.actions ?? []), ...this.pending]) {
      try { applyAction(state, action); } catch { /* Server reconciliation explains any rejected intention. */ }
    }
    return state;
  }

  private emit(): void { this.dispatchEvent(new Event('change')); }
  notice(message: string): void { this.message = message; this.emit(); }

  private async request<T>(path: string, body?: unknown, credentials: RequestCredentials = 'omit'): Promise<T> {
    if (!API_URL) throw new Error('The game API has not been configured for this deployment.');
    const response = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(path.startsWith('/api/') ? {'X-Redleaf-Client':'2'} : {}), ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(12000), credentials, cache: 'no-store',
    });
    const data = await response.json() as { error?: string; code?: string; snapshot?: Snapshot };
    if (!response.ok) throw new ApiError(data.error ?? 'The request could not be completed.', response.status, data.code ?? 'REQUEST_FAILED', data.snapshot);
    return data as T;
  }

  socialRequest<T>(path: string, body?: unknown): Promise<T> { return this.request<T>(`/api/fellowship${path}`, body); }

  contribute(intent: Omit<ContributionIntent, 'commandId'>): void {
    if (!this.canPlay) { this.notice('Reconnect and finish saving before contributing.'); return; }
    this.contribution = { ...intent, commandId: crypto.randomUUID() };
    this.message = 'Saving your settlement before contributing…';
    void this.flush();
    this.emit();
  }

  accountRequest<T>(body?: unknown): Promise<T> { return this.request<T>('/api/account', body); }

  async saveAccount(body: unknown): Promise<void> {
    const token = this.token;
    const result = await this.accountRequest<{ player: Snapshot['player'] }>(body);
    if (!token || this.token !== token) return;
    if (this.snapshot) this.snapshot.player = result.player;
    this.notice('Account saved. You can now sign in with your Redleaf name and password.');
    this.dispatchEvent(new Event('fellowship-change'));
  }

  signIn(register = false): void {
    if (this.status === 'connecting') return;
    if (!API_URL) { this.notice('The game API has not been configured for this deployment.'); return; }
    const params = new URLSearchParams({ theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark' });
    if (register) params.set('mode', 'register');
    this.popup = window.open(`${API_URL}/auth/session?${params}`, 'redleaf-sign-in', 'popup,width=600,height=730');
    if (!this.popup) this.notice('Allow the sign-in popup to continue.');
    else this.notice('Complete sign-in in the Redleaf window.');
  }

  async developmentSignIn(): Promise<void> {
    try {
      const result = await this.request<{ token: string }>('/auth/development', {}, 'include');
      await this.finishSignIn(result.token);
    } catch (error) { this.notice(error instanceof Error ? error.message : 'Local sign-in failed. Start the development API.'); }
  }

  private async resume(): Promise<void> {
    this.status = 'connecting';
    this.emit();
    try {
      const result = await this.request<{ token: string | null }>('/auth/resume', {}, 'include');
      if (result.token && /^[a-f0-9]{64}$/.test(result.token)) { await this.finishSignIn(result.token); return; }
    } catch { /* A blocked/expired cookie falls back to a user-initiated popup. */ }
    this.status = 'signed-out';
    this.emit();
  }

  private accept(snapshot: Snapshot, startedAt = performance.now()): void {
    snapshot.state = readSave(JSON.stringify(snapshot.state));
    this.snapshot = snapshot;
    this.baseTime = startedAt;
    this.lastContact = performance.now();
    this.nextAttempt = 0;
  }

  private async finishSignIn(token: string): Promise<void> {
    this.token = token;
    this.status = 'connecting';
    this.message = '';
    this.emit();
    try {
      await this.tab.distinguish();
      this.returning = true;
      try { sessionStorage.setItem('redleaf:returning', 'true'); } catch { /* Optional UI hint. */ }
      this.accept(await this.request<Snapshot>('/api/state'));
      await this.acquire(false);
    } catch (error) { this.fail(error); }
  }

  async acquire(takeover: boolean): Promise<void> {
    if (!this.snapshot || this.running) return;
    this.running = true;
    let resumed = false;
    try {
      const started = performance.now();
      const existing = this.snapshot.sessionId === this.sessionId;
      const snapshot = await this.request<Snapshot>('/api/acquire', { sessionId: this.sessionId, revision: this.snapshot.revision, takeover });
      this.pending = [];
      this.flight = null;
      this.accept(snapshot, started);
      this.status = 'confirmed';
      this.message = '';
      resumed = existing;
    } catch (error) { this.fail(error); }
    finally { this.running = false; this.emit(); }
    if (resumed && this.ownsSession) await this.flush();
  }

  enqueue(action: Action): void {
    if (!this.canPlay) { this.notice('Reconnect to keep playing. Your confirmed progress is safe.'); return; }
    if (this.pending.length >= RULES.batchLimit) { this.notice('Saving your actions. Please wait a moment.'); return; }
    try {
      const state = this.state!;
      applyAction(state, action);
      if (action.type === 'gather') {
        const now = performance.now();
        this.gatherTokens = Math.min(RULES.clickBurst, this.gatherTokens + (now - this.gatherAt) / 1000 * RULES.clicksPerSecond);
        this.gatherAt = now;
        if (action.count > this.gatherTokens) { this.notice('Take a breath. Your workers can help with gathering.'); return; }
        this.gatherTokens -= action.count;
      }
      const last = this.pending.at(-1);
      if (action.type === 'gather' && last?.type === 'gather' && last.resource === action.resource && last.count + action.count <= RULES.clickBurst) last.count += action.count;
      else this.pending.push(action);
      this.message = '';
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { if (performance.now() >= this.nextAttempt) void this.flush(); }, 250);
      this.emit();
    } catch (error) { this.notice(error instanceof Error ? error.message : 'That action is unavailable.'); }
  }

  async flush(pause = false): Promise<boolean> {
    if (this.running || !this.ownsSession || !this.snapshot) return false;
    this.running = true;
    const wasRetry = Boolean(this.flight);
    if (!this.flight) {
      const contribution = !pause && !this.pending.length ? this.contribution : null;
      if (contribution) this.contribution = null;
      this.flight = { body: { sessionId: this.sessionId, revision: this.snapshot.revision, sequence: this.snapshot.sequence + 1, actions: contribution ? [] : this.pending.splice(0, RULES.batchLimit), ...(pause ? { pause: true } : {}) }, startedAt: performance.now(), ...(contribution ? { contribution } : {}) };
    }
    this.status = 'saving';
    this.emit();
    try {
      const donation = this.flight.contribution;
      const result = await this.request<SyncResponse | ContributionResponse>(donation ? '/api/fellowship/contribute' : '/api/sync', { ...this.flight.body, ...donation });
      const paused = this.flight.body.pause;
      const started = this.flight.startedAt;
      this.flight = null;
      this.accept(result.snapshot, started);
      this.status = paused ? 'paused' : 'confirmed';
      if (result.messages.length) this.message = [...new Set(result.messages)].join(' ');
      else if (wasRetry) this.message = 'Connection restored. Your settlement is up to date.';
      if (donation) this.dispatchEvent(new Event('fellowship-change'));
      return true;
    } catch (error) {
      if (this.flight?.contribution && error instanceof ApiError && error.status >= 400 && error.status < 500 && !['SESSION_REPLACED', 'SEQUENCE_CONFLICT', 'UNAUTHENTICATED'].includes(error.code)) {
        this.flight = null;
        if (error.snapshot) this.accept(error.snapshot);
        this.status = 'confirmed';
        this.notice(error.message);
        this.dispatchEvent(new Event('fellowship-change'));
      } else if (error instanceof ApiError && error.code === 'REVISION_CONFLICT' && error.snapshot?.sessionId === this.sessionId) {
        this.pending = [...(this.flight?.body.actions ?? []), ...this.pending];
        this.flight = null;
        this.accept(error.snapshot);
        this.status = 'confirmed';
      } else this.fail(error);
      return false;
    } finally { this.running = false; this.emit(); }
  }

  private fail(error: unknown): void {
    if (error instanceof ApiError && ['SESSION_ACTIVE', 'SESSION_REPLACED', 'SEQUENCE_CONFLICT'].includes(error.code)) {
      if (error.snapshot) this.accept(error.snapshot);
      this.status = 'elsewhere';
      this.flight = null;
      this.pending = [];
      this.contribution = null;
    } else if (error instanceof ApiError && error.status === 401) {
      this.token = '';
      this.flight = null;
      this.pending = [];
      this.status = 'signed-out';
      this.contribution = null;
    } else { this.status = 'reconnecting'; this.nextAttempt = performance.now() + 3000; }
    this.message = this.status === 'elsewhere' ? '' : error instanceof ApiError ? error.message : 'Connection interrupted. Retrying safely; progression pauses when the connection grace expires.';
  }

  async signOut(): Promise<void> {
    if (this.running) { this.notice('A save is in progress. Please try signing out in a moment.'); return; }
    if (this.ownsSession) {
      while (this.flight || this.pending.length || this.contribution) if (!await this.flush()) return;
      if (!await this.flush(true)) return;
    }
    try {
      await this.request('/api/logout', {});
      this.token = '';
      this.snapshot = null;
      this.contribution = null;
      this.flight = null;
      this.pending = [];
      this.status = 'signed-out';
      this.tab.reset();
      this.returning = false;
      try { sessionStorage.removeItem('redleaf:returning'); } catch { /* Optional UI hint. */ }
      this.message = 'Signed out. Your settlement is saved.';
      this.emit();
    } catch (error) { this.fail(error); }
  }
}
