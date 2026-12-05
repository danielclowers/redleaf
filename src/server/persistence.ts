import { advance, applyAction, readSave, type Action, type GameState } from '../game/engine';
import { RULES } from '../game/content';
import type { AcquireRequest, Player, Snapshot, SyncRequest, SyncResponse } from '../game/protocol';
import { hash, HttpError, type Env } from './types';

interface SaveRow {
  player_id: string; state: string; revision: number; session_id: string | null;
  sequence: number; last_at: number; active_until: number;
  gather_tokens: number; gather_at: number; receipt_digest: string | null; receipt: string | null;
}

async function load(env: Env, player: Player): Promise<SaveRow> {
  const row = await env.DB.prepare('SELECT * FROM saves WHERE player_id = ?').bind(player.id).first<SaveRow>();
  if (!row) throw new HttpError(500, 'Your save is unavailable. Please contact the administrator.');
  return row;
}

function snapshot(row: SaveRow, player: Player, now: number, state = readSave(row.state)): Snapshot {
  return { state, revision: row.revision, sessionId: row.session_id, sequence: row.sequence, serverTime: now, activeUntil: row.active_until, player };
}

export async function getSnapshot(env: Env, player: Player): Promise<Snapshot> {
  return snapshot(await load(env, player), player, Date.now());
}

function accrue(row: SaveRow, now: number): GameState {
  const state = readSave(row.state);
  if (row.session_id) advance(state, Math.max(0, Math.min(now, row.active_until) - row.last_at) / 1000);
  return state;
}

function revisionConflict(row: SaveRow, player: Player, now: number): never {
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
  const updated = await env.DB.prepare('UPDATE saves SET state = ?, revision = revision + 1, session_id = ?, sequence = 0, last_at = ?, active_until = ?, receipt_digest = NULL, receipt = NULL, updated_at = ? WHERE player_id = ? AND revision = ? RETURNING *')
    .bind(JSON.stringify(state), input.sessionId, now, now + RULES.graceMs, now, player.id, row.revision).first<SaveRow>();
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
  let tokens = Math.min(RULES.clickBurst, row.gather_tokens + Math.max(0, now - row.gather_at) / 1000 * RULES.clicksPerSecond);
  const messages: string[] = [];
  for (const action of input.actions) {
    try {
      if (!action || typeof action !== 'object' || !['work', 'gather', 'buy', 'assign', 'charter'].includes(action.type)) throw new Error('Unknown action.');
      // Legacy click actions stay bounded for already-open clients; the new UI uses work.
      if (action.type === 'gather') {
        if (!Number.isInteger(action.count) || action.count < 1 || action.count > RULES.clickBurst) throw new Error('Invalid gathering quantity.');
        if (action.count > tokens + 1e-9) throw new Error('Gathering too quickly. Let your workers lend a hand.');
      }
      applyAction(state, action as Action);
      if (action.type === 'gather') tokens -= action.count;
    } catch (error) { messages.push(error instanceof Error ? error.message : 'An action could not be completed.'); }
  }
  const next: SaveRow = { ...row, state: JSON.stringify(state), revision: row.revision + 1, sequence: input.sequence, last_at: now, active_until: input.pause ? now : now + RULES.graceMs, session_id: input.pause ? null : row.session_id, gather_tokens: tokens, gather_at: now };
  const result: SyncResponse = { snapshot: snapshot(next, player, now, state), messages };
  const committed = await env.DB.prepare('UPDATE saves SET state = ?, revision = ?, session_id = ?, sequence = ?, last_at = ?, active_until = ?, gather_tokens = ?, gather_at = ?, receipt_digest = ?, receipt = ?, updated_at = ? WHERE player_id = ? AND revision = ? AND session_id = ? AND sequence = ? RETURNING revision')
    .bind(next.state, next.revision, next.session_id, next.sequence, now, next.active_until, tokens, now, digest, JSON.stringify(result), now, player.id, row.revision, input.sessionId, row.sequence).first();
  if (!committed) {
    const latest = await load(env, player);
    if (latest.receipt_digest === digest && latest.receipt) return JSON.parse(latest.receipt) as SyncResponse;
    if (latest.session_id !== input.sessionId) throw new HttpError(409, 'Your settlement was opened elsewhere.', 'SESSION_REPLACED', { snapshot: snapshot(latest, player, now) });
    revisionConflict(latest, player, now);
  }
  return result;
}
