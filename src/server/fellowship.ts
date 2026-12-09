import { SUPPLIES, balance, chapterSpend, type Price } from '../game/chapter';
import { rates, readSave } from '../game/engine';
import { RESOURCE_IDS, RULES, type Amounts } from '../game/content';
import type { ContributionIntent, ContributionRequest, ContributionResponse, Fellowship, Project, Visit } from '../game/fellowship';
import type { Player } from '../game/protocol';
import { accrue, currentBonus, currentUtilityBonuses, load, revisionConflict, snapshot, type SaveRow } from './persistence';
import { hash, HttpError, type Env } from './types';

const uuid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
interface ProjectRow { id: number; name: string; description: string; required: string; supplied: string; revision: number; completed_at: number | null }
const projectDto = (r: ProjectRow): Project => ({ id: r.id, name: r.name, description: r.description, required: JSON.parse(r.required), supplied: JSON.parse(r.supplied), revision: r.revision, completedAt: r.completed_at });

async function member(env: Env, player: Player): Promise<void> {
  const row = await env.DB.prepare('SELECT m.active FROM members m JOIN players p ON p.id = m.player_id WHERE m.player_id = ? AND p.disabled_at IS NULL').bind(player.id).first<{ active: number }>();
  if (row?.active !== 1) throw new HttpError(403, 'Your settlement is not a fellowship member. Ask the administrator to add you.', 'NOT_MEMBER');
}

async function frontierOpen(env: Env): Promise<boolean> {
  await env.DB.prepare("UPDATE fellowship SET frontier_unlocked = 1 WHERE id = 1 AND frontier_unlocked = 0 AND EXISTS (SELECT 1 FROM saves s JOIN members m ON m.player_id = s.player_id AND m.active = 1 JOIN json_each(s.state, '$.chapter.built') b WHERE b.value = 'crossing')").run();
  return Boolean((await env.DB.prepare('SELECT frontier_unlocked FROM fellowship WHERE id = 1').first<{frontier_unlocked:number}>())?.frontier_unlocked);
}

export async function overview(env: Env, player: Player): Promise<Fellowship> {
  await member(env, player);
  const now = Date.now();
  // Explicit projection: session identifiers, balances, and credentials never leave this service.
  const rows = await env.DB.prepare('SELECT p.id, p.name, p.social_seen_at, p.away, s.last_at, s.active_until, s.state FROM members m JOIN players p ON p.id = m.player_id JOIN saves s ON s.player_id = p.id WHERE m.active = 1 AND p.disabled_at IS NULL ORDER BY p.name COLLATE NOCASE').all<{ id: string; name: string; social_seen_at: number; away: number; last_at: number; active_until: number; state: string }>();
  const frontier = await frontierOpen(env);
  const projects = await env.DB.prepare('SELECT * FROM projects WHERE id <= 3 OR ? = 1 ORDER BY id').bind(Number(frontier)).all<ProjectRow>();
  const messages = await env.DB.prepare('SELECT m.id, p.name, m.text, m.created_at AS at FROM messages m JOIN players p ON p.id = m.player_id ORDER BY m.id DESC LIMIT 50').all<Fellowship['messages'][number]>();
  const events = await env.DB.prepare('SELECT e.id, COALESCE(p.name, \'Fellowship\') AS name, e.kind, e.detail, e.created_at AS at FROM fellowship_events e LEFT JOIN players p ON p.id = e.player_id ORDER BY e.id DESC LIMIT 50').all<Fellowship['events'][number]>();
  const contributions = await env.DB.prepare('SELECT p.name, c.project_id AS projectId, c.resource, c.amount, c.created_at AS at FROM contributions c JOIN players p ON p.id = c.player_id ORDER BY c.created_at DESC, c.attempt_id DESC LIMIT 30').all<Fellowship['contributions'][number]>();
  return { serverTime: now, workerBonus: await currentBonus(env, player), projects: projects.results.map(projectDto), messages: messages.results.reverse(), events: events.results, contributions: contributions.results,
    members: rows.results.map(r => {
      const seen = Math.max(r.social_seen_at, r.last_at);
      const state = readSave(r.state);
      const playing = r.active_until > now;
      return { id: r.id, name: r.name, lastSeen: seen, presence: now - seen > 35000 ? 'offline' : r.away ? 'away' : 'online', task: playing ? state.gathering : null, population: Math.floor(state.population) };
    }),
  };
}

export async function presence(env: Env, player: Player, body: Record<string, unknown>): Promise<{ ok: true }> {
  await member(env, player);
  if (typeof body.away !== 'boolean') throw new HttpError(400, 'Invalid presence.');
  // This heartbeat deliberately does not touch saves or renew gameplay leases.
  await env.DB.prepare('UPDATE players SET social_seen_at = ?, away = ? WHERE id = ? AND (social_seen_at < ? OR away != ?)').bind(Date.now(), Number(body.away), player.id, Date.now() - 10000, Number(body.away)).run();
  return { ok: true };
}

export async function visit(env: Env, player: Player, id: string): Promise<Visit> {
  await member(env, player);
  const row = await env.DB.prepare('SELECT p.name, s.state, s.last_at, s.worker_bonus FROM members m JOIN players p ON p.id = m.player_id JOIN saves s ON s.player_id = p.id WHERE p.id = ? AND m.active = 1 AND p.disabled_at IS NULL').bind(id).first<{ name: string; state: string; last_at: number; worker_bonus: number }>();
  if (!row) throw new HttpError(404, 'That settlement is unavailable.');
  const s = readSave(row.state);
  return { name: row.name, population: Math.floor(s.population), buildings: s.buildings, workers: s.workers, production: rates(s, row.worker_bonus), milestones: s.milestones, task: s.gathering, asOf: row.last_at, frontier: {research:s.chapter.research,built:s.chapter.built,surveyed:s.chapter.surveyed,artisans:s.chapter.artisans,journey:s.chapter.journey} };
}

export async function postMessage(env: Env, player: Player, body: Record<string, unknown>): Promise<{ ok: true }> {
  await member(env, player);
  if (!uuid(body.commandId) || typeof body.text !== 'string') throw new HttpError(400, 'Invalid message.');
  const text = body.text.trim();
  if (!text.length || text.length > 300 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new HttpError(400, 'Write a message of 1–300 characters.');
  const now = Date.now();
  await env.DB.prepare('INSERT OR IGNORE INTO messages(player_id, command_id, text, created_at) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM members m JOIN players p ON p.id = m.player_id WHERE p.id = ? AND m.active = 1 AND p.disabled_at IS NULL) AND NOT EXISTS (SELECT 1 FROM messages WHERE player_id = ? AND created_at > ?)').bind(player.id, body.commandId, text, now, player.id, player.id, now - 3000).run();
  const saved = await env.DB.prepare('SELECT text FROM messages WHERE player_id = ? AND command_id = ?').bind(player.id, body.commandId).first<{ text: string }>();
  if (!saved) throw new HttpError(429, 'Wait three seconds between messages.');
  if (saved.text !== text) throw new HttpError(409, 'This message identifier was already used.');
  return { ok: true };
}

export async function contribute(env: Env, player: Player, body: Record<string, unknown>): Promise<ContributionResponse> {
  await member(env, player);
  const input = body as unknown as ContributionRequest;
  if (!uuid(input.commandId) || !uuid(input.sessionId) || !Number.isSafeInteger(input.projectId) || !SUPPLIES.includes(input.resource) || !Number.isSafeInteger(input.upTo) || input.upTo < 1 || input.upTo > 1000000 || typeof input.keepFood !== 'boolean' || !Number.isSafeInteger(input.revision) || input.revision < 0 || !Number.isSafeInteger(input.sequence) || input.sequence < 1) throw new HttpError(400, 'Invalid contribution.');
  const intent: ContributionIntent = { commandId: input.commandId, projectId: input.projectId, resource: input.resource, upTo: input.upTo, keepFood: input.keepFood };
  const digest = await hash(JSON.stringify(intent));
  const receipt = async () => {
    const prior = await env.DB.prepare('SELECT intent_hash, receipt FROM contributions WHERE player_id = ? AND command_id = ?').bind(player.id, input.commandId).first<{ intent_hash: string; receipt: string }>();
    if (prior && prior.intent_hash !== digest) throw new HttpError(409, 'This contribution identifier was already used for a different request.', 'COMMAND_REUSED');
    return prior ? JSON.parse(prior.receipt) as ContributionResponse : null;
  };
  const prior = await receipt();
  if (prior) return prior;
  // Retry only project contention, retaining the original requested spending cap.
  for (let retry = 0; retry < 3; retry++) {
    const row = await load(env, player);
    const now = Date.now();
    if (row.session_id !== input.sessionId) throw new HttpError(409, 'Take over your settlement before contributing.', 'SESSION_REPLACED', { snapshot: snapshot(row, player, now) });
    if (row.revision !== input.revision) revisionConflict(row, player, now);
    if (row.sequence + 1 !== input.sequence) throw new HttpError(409, 'Reconnect before contributing.', 'SEQUENCE_CONFLICT', { snapshot: snapshot(row, player, now) });
    if (row.active_until <= now) throw new HttpError(409, 'Reconnect before contributing.', 'CONTRIBUTION_CHANGED', { snapshot: snapshot(row, player, now) });
    const unlocked = input.projectId <= 3 || await frontierOpen(env);
    const project = unlocked ? await env.DB.prepare('SELECT * FROM projects WHERE id = ? AND completed_at IS NULL AND (id > 3 OR id = (SELECT MIN(id) FROM projects WHERE id <= 3 AND completed_at IS NULL))').bind(input.projectId).first<ProjectRow>() : null;
    if (!project || project.id !== input.projectId) throw new HttpError(409, 'This project has finished. Check the next project.', 'CONTRIBUTION_CHANGED');
    const required = JSON.parse(project.required) as Price;
    const supplied = JSON.parse(project.supplied) as Price;
    const state = accrue(row, now);
    const reserve = input.resource === 'food' && input.keepFood ? RULES.growthFoodGate : 0;
    const accepted = Math.min(input.upTo, Math.max(0, Math.floor(balance(state, input.resource) - reserve)), Math.max(0, (required[input.resource] ?? 0) - (supplied[input.resource] ?? 0)));
    if (accepted < 1) throw new HttpError(409, 'No supplies can be contributed. Check your balance, reserve, and the project remainder.', 'CONTRIBUTION_CHANGED');
    chapterSpend(state, {[input.resource]:accepted});
    supplied[input.resource] = (supplied[input.resource] ?? 0) + accepted;
    const completed = SUPPLIES.every(r => (supplied[r] ?? 0) >= (required[r] ?? 0));
    const workerBonus = Math.min(0.15, await currentBonus(env, player) + (completed && project.id <= 3 ? 0.05 : 0));
    state.chapter.bonuses = await currentUtilityBonuses(env, player);
    if (completed && project.id === 4) state.chapter.bonuses.crew = .05;
    if (completed && project.id === 5) state.chapter.bonuses.craft = .05;
    const reward = project.id <= 3 ? '+5% worker production' : project.id === 4 ? '+5% expedition work' : '+5% artisan work';
    const next: SaveRow = { ...row, state: JSON.stringify(state), revision: row.revision + 1, sequence: input.sequence, last_at: now, active_until: now + RULES.graceMs, worker_bonus: workerBonus };
    const result: ContributionResponse = { snapshot: snapshot(next, player, now, state), messages: [`Contributed ${accepted} ${input.resource}.${completed ? ` Project complete! ${reward}.` : ''}`], accepted, completed };
    const attempt = crypto.randomUUID();
    const guard = 'EXISTS (SELECT 1 FROM contributions WHERE attempt_id = ?)';
    await env.DB.batch([
      // A zero-row CAS does not abort a D1 batch. Every subsequent write uses this
      // fresh execution marker, never the durable command ID of a previous retry.
      env.DB.prepare(`INSERT OR IGNORE INTO contributions(player_id, command_id, attempt_id, intent_hash, project_id, resource, amount, receipt, created_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE
        EXISTS (SELECT 1 FROM saves WHERE player_id = ? AND revision = ? AND session_id = ? AND sequence = ?) AND
        EXISTS (SELECT 1 FROM projects WHERE id = ? AND revision = ? AND completed_at IS NULL AND  (id > 3 OR id = (SELECT MIN(id) FROM projects WHERE id <= 3 AND completed_at IS NULL))) AND
        EXISTS (SELECT 1 FROM members m JOIN players p ON p.id = m.player_id WHERE p.id = ? AND m.active = 1 AND p.disabled_at IS NULL)`)
        .bind(player.id, input.commandId, attempt, digest, project.id, input.resource, accepted, JSON.stringify(result), now, player.id, row.revision, input.sessionId, row.sequence, project.id, project.revision, player.id),
      env.DB.prepare(`UPDATE saves SET state = ?, worker_bonus = ?, revision = ?, sequence = ?, last_at = ?, active_until = ?, updated_at = ?, receipt = NULL, receipt_digest = NULL WHERE player_id = ? AND ${guard}`)
        .bind(next.state, workerBonus, next.revision, next.sequence, now, next.active_until, now, player.id, attempt),
      env.DB.prepare(`UPDATE projects SET supplied = ?, revision = revision + 1, completed_at = ? WHERE id = ? AND ${guard}`)
        .bind(JSON.stringify(supplied), completed ? now : null, project.id, attempt),
      env.DB.prepare(`UPDATE fellowship SET worker_bonus = MIN(0.15, worker_bonus + ?) WHERE id = 1 AND ? = 1 AND ${guard}`).bind(completed && project.id <= 3 ? 0.05 : 0, Number(completed), attempt),
      env.DB.prepare(`INSERT INTO fellowship_events(player_id, project_id, kind, detail, created_at) SELECT ?, ?, 'contribution', ?, ? WHERE ${guard}`)
        .bind(player.id, project.id, `${accepted} ${input.resource} → ${project.name}`, now, attempt),
      env.DB.prepare(`INSERT INTO fellowship_events(player_id, project_id, kind, detail, created_at, completion_key) SELECT ?, ?, 'completion', ?, ?, ? WHERE ? = 1 AND ${guard}`)
        .bind(player.id, project.id, `${project.name} completed · ${reward} for members`, now, project.id, Number(completed), attempt),
    ]);
    const saved = await receipt();
    if (saved) return saved;
    await member(env, player);
    // A competing gameplay write must be reconciled by the common client queue.
    const latest = await load(env, player);
    if (latest.revision !== input.revision || latest.session_id !== input.sessionId) revisionConflict(latest, player, Date.now());
  }
  throw new HttpError(409, 'Other settlers are contributing. Review the updated project and try again.', 'CONTRIBUTION_CHANGED');
}

export async function administration(env: Env, player: Player, body?: Record<string, unknown>): Promise<unknown> {
  if (!player.admin) throw new HttpError(403, 'Administrator access is required.');
  if (body) {
    if (body.action === 'invite') {
      if (typeof body.name !== 'string' || !/^[a-zA-Z0-9-]{1,39}$/.test(body.name)) throw new HttpError(400, 'Enter a GitHub username.');
      await env.DB.prepare('INSERT OR IGNORE INTO invitations(github_login, created_at) VALUES (?, ?)').bind(body.name.toLowerCase(), Date.now()).run();
    } else {
      if (typeof body.playerId !== 'string' || body.playerId === player.id || !['remove', 'restore', 'suspend'].includes(String(body.action))) throw new HttpError(400, 'Choose another settlement and a valid action.');
      const target = await env.DB.prepare('SELECT id, name FROM players WHERE id = ?').bind(body.playerId).first<{ id: string; name: string }>();
      if (!target) throw new HttpError(404, 'Settlement not found.');
      await env.DB.batch([
        env.DB.prepare('UPDATE members SET active = ? WHERE player_id = ?').bind(body.action === 'restore' ? 1 : 0, body.playerId),
        env.DB.prepare('UPDATE players SET disabled_at = ? WHERE id = ?').bind(body.action === 'suspend' ? Date.now() : null, body.playerId),
        env.DB.prepare("INSERT INTO fellowship_events(player_id, kind, detail, created_at) VALUES (?, 'membership', ?, ?)").bind(player.id, `${body.action} membership for ${target.name}`, Date.now()),
      ]);
    }
  }
  const members = await env.DB.prepare('SELECT p.id, p.name, m.active, p.disabled_at AS disabledAt FROM players p JOIN members m ON m.player_id = p.id ORDER BY p.name COLLATE NOCASE').all();
  return { members: members.results };
}
