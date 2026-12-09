import { advance, applyAction, readSave, type Action, type GameState } from '../game/engine';
import { RULES } from '../game/content';
import type { AcquireRequest, Player, Snapshot, SyncRequest, SyncResponse } from '../game/protocol';
import { hash, HttpError, type Env } from './types';

export interface SaveRow {
  worker_bonus: number;
  player_id: string; state: string; revision: number; session_id: string | null;
  sequence: number; last_at: number; active_until: number;
  gather_tokens: number; gather_at: number; receipt_digest: string | null; receipt: string | null;
}

export async function load(env: Env, player: Player): Promise<SaveRow> {
  const row = await env.DB.prepare('SELECT * FROM saves WHERE player_id = ?').bind(player.id).first<SaveRow>();
  if (!row) throw new HttpError(500, 'Your save is unavailable. Please contact the administrator.');
  return row;
}

export function snapshot(row: SaveRow, player: Player, now: number, state = readSave(row.state)): Snapshot {
  return { state, workerBonus: row.worker_bonus, revision: row.revision, sessionId: row.session_id, sequence: row.sequence, serverTime: now, activeUntil: row.active_until, player };
}

export async function getSnapshot(env: Env, player: Player): Promise<Snapshot> {
  return snapshot(await load(env, player), player, Date.now());
}

export function accrue(row: SaveRow, now: number): GameState {
  const state = readSave(row.state);
  if (row.session_id) advance(state, Math.max(0, Math.min(now, row.active_until) - row.last_at) / 1000, row.worker_bonus);
  return state;
}

export function revisionConflict(row: SaveRow, player: Player, now: number): never {
  throw new HttpError(409, 'The settlement changed. The latest save has been loaded.', 'REVISION_CONFLICT', { snapshot: snapshot(row, player, now) });
}

export async function acquire(env: Env, player: Player, body: Record<string, unknown>): Promise<Snapshot> {
  const input = body as unknown as AcquireRequest;
  if (typeof input.sessionId !== 'string' || !/^[a-f0-9-]{36}$/.test(input.sessionId) || typeof input.takeover !== 'boolean' || !Number.isSafeInteger(input.revision) || input.revision < 0) throw new HttpError(400, 'Invalid session request.');
  const now = Date.now();
  const row = await load(env, player);
  // Replaying acquisition cannot renew the interval or duplicate elapsed time.
  if (row.session_id === input.sessionId) return snapshot(row, player, now, accrue(row, now));
  if (row.revision !== input.revision) revisionConflict(row, player, now);
  if (row.session_id && row.active_until > now && !input.takeover) throw new HttpError(409, 'This settlement is open in another tab or device. Take over to play here.', 'SESSION_ACTIVE', { snapshot: snapshot(row, player, now) });
  const state = accrue(row, now);
  const workerBonus = await currentBonus(env, player);
  state.chapter.bonuses = await currentUtilityBonuses(env, player);
  const updated = await env.DB.prepare('UPDATE saves SET state = ?, worker_bonus = ?, revision = revision + 1, session_id = ?, sequence = 0, last_at = ?, active_until = ?, receipt_digest = NULL, receipt = NULL, updated_at = ? WHERE player_id = ? AND revision = ? RETURNING *')
    .bind(JSON.stringify(state), workerBonus, input.sessionId, now, now + RULES.graceMs, now, player.id, row.revision).first<SaveRow>();
  if (!updated) revisionConflict(await load(env, player), player, now);
  return snapshot(updated, player, now, state);
}

export async function sync(env: Env, player: Player, body: Record<string, unknown>): Promise<SyncResponse> {
  const input = body as unknown as SyncRequest;
  if (typeof input.sessionId !== 'string' || !Number.isSafeInteger(input.revision) || input.revision < 0 || !Number.isSafeInteger(input.sequence) || input.sequence < 1 || !Array.isArray(input.actions) || input.actions.length > RULES.batchLimit || (input.pause !== undefined && typeof input.pause !== 'boolean')) throw new HttpError(400, 'Invalid gameplay request.');
  const digest = await hash(JSON.stringify(input));
  const row = await load(env, player);
  const now = Date.now();
  if (row.receipt_digest === digest && row.receipt) return JSON.parse(row.receipt) as SyncResponse;
  if (row.session_id !== input.sessionId) throw new HttpError(409, 'Your settlement was opened elsewhere. Take over to continue here.', 'SESSION_REPLACED', { snapshot: snapshot(row, player, now) });
  if (input.revision !== row.revision) revisionConflict(row, player, now);
  if (input.sequence !== row.sequence + 1) throw new HttpError(409, 'This request is out of order. Reconnect to continue.', 'SEQUENCE_CONFLICT', { snapshot: snapshot(row, player, now) });
  const state = accrue(row, now);
  const tokens = row.gather_tokens;
  const messages: string[] = [];
  for (const action of input.actions) {
    try {
      if (!action || typeof action !== 'object' || !['work', 'gather', 'buy', 'assign', 'charter', 'research', 'establish', 'craft', 'stop-craft', 'artisans', 'reserves', 'journey', 'pause-journey', 'cancel-journey', 'claim-delivery'].includes(action.type)) throw new Error('Unknown action.');
      // Retire instant rewards before opening the shared economy.
      if (action.type === 'gather') throw new Error('Click gathering has retired. Refresh and choose a start/stop task.');
      applyAction(state, action as Action);
    } catch (error) { messages.push(error instanceof Error ? error.message : 'An action could not be completed.'); }
  }
  const workerBonus = await currentBonus(env, player);
  state.chapter.bonuses = await currentUtilityBonuses(env, player);
  const next: SaveRow = { ...row, worker_bonus: workerBonus, state: JSON.stringify(state), revision: row.revision + 1, sequence: input.sequence, last_at: now, active_until: input.pause ? now : now + RULES.graceMs, session_id: input.pause ? null : row.session_id, gather_tokens: tokens, gather_at: now };
  const result: SyncResponse = { snapshot: snapshot(next, player, now, state), messages };
  const committed = await env.DB.prepare('UPDATE saves SET state = ?, worker_bonus = ?, revision = ?, session_id = ?, sequence = ?, last_at = ?, active_until = ?, gather_tokens = ?, gather_at = ?, receipt_digest = ?, receipt = ?, updated_at = ? WHERE player_id = ? AND revision = ? AND session_id = ? AND sequence = ? RETURNING revision')
    .bind(next.state, workerBonus, next.revision, next.session_id, next.sequence, now, next.active_until, tokens, now, digest, JSON.stringify(result), now, player.id, row.revision, input.sessionId, row.sequence).first();
  if (!committed) {
    const latest = await load(env, player);
    if (latest.receipt_digest === digest && latest.receipt) return JSON.parse(latest.receipt) as SyncResponse;
    if (latest.session_id !== input.sessionId) throw new HttpError(409, 'Your settlement was opened elsewhere.', 'SESSION_REPLACED', { snapshot: snapshot(latest, player, now) });
    revisionConflict(latest, player, now);
  }
  return result;
}

/** Frozen on the next accepted interval; never applies a reward retroactively. */
export async function currentBonus(env: Env, player: Player): Promise<number> {
  const row = await env.DB.prepare('SELECT f.worker_bonus FROM fellowship f JOIN members m ON m.player_id = ? AND m.active = 1 WHERE f.id = 1').bind(player.id).first<{ worker_bonus: number }>();
  return row?.worker_bonus ?? 0;
}

export async function currentUtilityBonuses(env: Env, player: Player): Promise<{craft:number;crew:number}> {
  const rows = await env.DB.prepare('SELECT p.id FROM projects p JOIN members m ON m.player_id = ? AND m.active = 1 WHERE p.id IN (4,5) AND p.completed_at IS NOT NULL').bind(player.id).all<{id:number}>();
  return {crew:rows.results.some(r=>r.id===4)?.05:0,craft:rows.results.some(r=>r.id===5)?.05:0};
}
