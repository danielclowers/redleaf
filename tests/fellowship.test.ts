import { readFile, readdir } from 'node:fs/promises';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initialState, type GameState } from '../src/game/engine';
import type { ContributionResponse, Fellowship, Visit } from '../src/game/fellowship';
import type { Snapshot, SyncResponse } from '../src/game/protocol';

const ORIGIN = 'http://127.0.0.1:5173';
let mf: Miniflare, db: D1Database;
let tokens: string[] = [], players: string[] = [];
async function req(path: string, body?: unknown, who = 0): Promise<Response> {
  return mf.dispatchFetch(`http://localhost${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-Redleaf-Client':'2', Origin: ORIGIN, ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) as unknown as Promise<Response>;
}
const get = async (who = 0) => await (await req('/api/state', undefined, who)).json() as Snapshot;
const social = async () => await (await req('/api/fellowship')).json() as Fellowship;
const input = (s: Snapshot) => ({ sessionId: s.sessionId, revision: s.revision, sequence: s.sequence + 1, actions: [] });
async function own(who = 0): Promise<Snapshot> {
  const s = await get(who);
  const r = await req('/api/acquire', { sessionId: crypto.randomUUID(), revision: s.revision, takeover: true }, who);
  expect(r.status).toBe(200); return await r.json() as Snapshot;
}
function donation(s: Snapshot, resource = 'wood', upTo = 10) { return { ...input(s), commandId: crypto.randomUUID(), projectId: 1, resource, upTo, keepFood: true }; }
async function seed(who = 0, edit?: (s: GameState) => void) {
  const s = initialState();
  s.resources.food = s.earned.food = 100; s.resources.wood = s.earned.wood = 100;
  edit?.(s);
  await db.prepare('UPDATE saves SET state = ?, worker_bonus = 0, session_id = NULL, sequence = 0, revision = revision + 1, receipt = NULL, receipt_digest = NULL WHERE player_id = ?').bind(JSON.stringify(s), players[who]).run();
}

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ name: 'redleaf-fellowship', modules: true, scriptPath: '.worker-build/index.js', compatibilityDate: '2026-12-05', d1Databases: ['DB', 'LEGACY_DB'], bindings: { FRONTEND_URL: `${ORIGIN}/redleaf/`, ADMIN_GITHUB_ID: '119876664', DEV_AUTH: 'true' } }));
  db = await mf.getD1Database('DB') as unknown as D1Database;
  for (const file of (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort()) for (const sql of (await readFile(`migrations/${file}`, 'utf8')).split(';').map(s => s.trim()).filter(Boolean)) await db.prepare(sql).run();
  for (const fixture of ['owner', 'friend']) {
    const res = await req('/auth/development', { fixture });
    expect(res.status).toBe(200);
    tokens.push((await res.json() as { token: string }).token);
    players.push((await get(players.length)).player.id);
  }
});
afterAll(async () => { await mf?.dispose(); });
beforeEach(async () => {
  await db.batch([
    db.prepare('DELETE FROM contributions'), db.prepare('DELETE FROM fellowship_events'), db.prepare('DELETE FROM messages'),
    db.prepare('UPDATE members SET active = 1'), db.prepare('UPDATE players SET disabled_at = NULL, social_seen_at = 0, away = 0'),
    db.prepare('UPDATE fellowship SET worker_bonus = 0, frontier_unlocked = 0'),
    db.prepare('UPDATE projects SET required = ?, supplied = ?, completed_at = NULL WHERE id = 4').bind('{"wood":300,"stone":120,"planks":20}', '{"wood":0,"stone":0,"planks":0}'),
    db.prepare('UPDATE projects SET required = ?, supplied = ?, completed_at = NULL WHERE id = 5').bind('{"wood":600,"stone":400,"planks":60,"provisions":30}', '{"wood":0,"stone":0,"planks":0,"provisions":0}'),
    db.prepare('UPDATE projects SET supplied = ?, revision = revision + 1, completed_at = NULL WHERE id = 1').bind('{"food":0,"wood":0}'),
    db.prepare('UPDATE projects SET required = ? WHERE id = 1').bind('{"food":10,"wood":20}'),
    db.prepare('UPDATE projects SET required = ?, supplied = ?, completed_at = NULL, revision = revision + 1 WHERE id = 2').bind('{"food":400,"wood":300,"stone":150}', '{"food":0,"wood":0,"stone":0}'),
    db.prepare('UPDATE projects SET required = ?, supplied = ?, completed_at = NULL, revision = revision + 1 WHERE id = 3').bind('{"wood":600,"stone":400,"knowledge":200}', '{"wood":0,"stone":0,"knowledge":0}'),
  ]);
  await seed(0); await seed(1);
});

describe('fellowship authority, atomic contributions, and privacy', () => {
  it('migrates existing saves without changing balances and enrolls approved players', async () => {
    const legacy = await mf.getD1Database('LEGACY_DB') as unknown as D1Database;
    for (const sql of (await readFile('migrations/0001_initial.sql', 'utf8')).split(';').map(s => s.trim()).filter(Boolean)) await legacy.prepare(sql).run();
    const save = { ...initialState(), resources: { food: 17, wood: 29, stone: 0, knowledge: 0 }, earned: { food: 17, wood: 29, stone: 0, knowledge: 0 } };
    const raw = JSON.stringify(save);
    await legacy.batch([
      legacy.prepare('INSERT INTO players(id, github_id, name, created_at) VALUES (?, ?, ?, ?)').bind('existing', '123', 'existing-settler', 1),
      legacy.prepare('INSERT INTO saves(player_id, state, last_at, gather_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind('existing', raw, 1, 1, 1),
    ]);
    for (const sql of (await readFile('migrations/0002_fellowship.sql', 'utf8')).split(';').map(s => s.trim()).filter(Boolean)) await legacy.prepare(sql).run();
    expect(await legacy.prepare('SELECT state, worker_bonus FROM saves').first()).toEqual({ state: raw, worker_bonus: 0 });
    expect(await legacy.prepare('SELECT * FROM members').first()).toEqual({ player_id: 'existing', active: 1 });
  });

  it('serializes different contributions from one settlement against the same revision', async () => {
    const s = await own();
    const replies = await Promise.all([req('/api/fellowship/contribute', donation(s, 'food')), req('/api/fellowship/contribute', donation(s, 'wood'))]);
    expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
    const current = await get();
    expect(current.state.resources.food + current.state.resources.wood).toBe(190);
    expect((await social()).contributions).toHaveLength(1);
  });

  it('opens projects in order and caps the shared reward at fifteen percent', async () => {
    await db.prepare('UPDATE projects SET required = ?, supplied = ?').bind('{"food":1}', '{"food":0}').run();
    let s = await own();
    for (const projectId of [1, 2, 3]) {
      const reply = await req('/api/fellowship/contribute', { ...donation(s, 'food'), projectId });
      expect(reply.status).toBe(200);
      const result = await reply.json() as ContributionResponse;
      expect(result.completed).toBe(true); expect(result.accepted).toBe(1);
      s = result.snapshot;
    }
    const guild = await social();
    expect(guild.projects.every(p => p.completedAt !== null)).toBe(true);
    expect(guild.workerBonus).toBeCloseTo(.15); expect(guild.events.filter(e => e.kind === 'completion')).toHaveLength(3);
    expect((await req('/api/fellowship/contribute', { ...donation(s), projectId: 3 })).status).toBe(409);
  });

  it('shows both players and exposes only a read-only settlement projection', async () => {
    await own(1);
    const before = await db.prepare('SELECT * FROM saves WHERE player_id = ?').bind(players[1]).first();
    const guild = await social(); expect(guild.members).toHaveLength(2);
    const visit = await (await req(`/api/fellowship/visit/${players[1]}`)).json() as Visit;
    expect(Object.keys(visit).sort()).toEqual(['asOf', 'buildings', 'frontier', 'milestones', 'name', 'population', 'production', 'task', 'workers']);
    expect(JSON.stringify(guild)).not.toMatch(/sessionId|session_id|token_hash|receipt_digest/);
    expect(await db.prepare('SELECT * FROM saves WHERE player_id = ?').bind(players[1]).first()).toEqual(before);
    expect((await req(`/api/fellowship/visit/${players[1]}`, {})).status).toBe(404);
  });

  it('tracks presence and away hints without renewing or changing a save', async () => {
    await own();
    const before = await db.prepare('SELECT * FROM saves WHERE player_id = ?').bind(players[0]).first();
    expect((await req('/api/fellowship/presence', { away: true })).status).toBe(200);
    expect((await social()).members.find(m => m.id === players[0])!.presence).toBe('away');
    expect(await db.prepare('SELECT * FROM saves WHERE player_id = ?').bind(players[0]).first()).toEqual(before);
    await db.prepare('UPDATE players SET social_seen_at = ? WHERE id = ?').bind(Date.now() - 40000, players[0]).run();
    await db.prepare('UPDATE saves SET last_at = ?, active_until = 0 WHERE player_id = ?').bind(Date.now() - 40000, players[0]).run();
    expect((await social()).members.find(m => m.id === players[0])!.presence).toBe('offline');
  });

  it('debits and credits once through ten concurrent retries, even after later gameplay', async () => {
    const s = await own(); const body = donation(s);
    const replies = await Promise.all(Array.from({ length: 10 }, () => req('/api/fellowship/contribute', body)));
    expect(replies.map(r => r.status)).toEqual(Array(10).fill(200));
    const results = await Promise.all(replies.map(r => r.json()));
    for (const result of results) expect(result).toEqual(results[0]);
    const accepted = results[0] as ContributionResponse;
    expect(accepted.accepted).toBe(10); expect((await get()).state.resources.wood).toBe(90);
    await req('/api/sync', input(accepted.snapshot));
    const current = await get();
    expect(await (await req('/api/fellowship/contribute', body)).json()).toEqual(accepted);
    expect(await get()).toEqual(expect.objectContaining({ revision: current.revision, sequence: current.sequence, state: current.state }));
    const guild = await social(); expect(guild.projects[0].supplied.wood).toBe(10); expect(guild.contributions).toHaveLength(1); expect(guild.events).toHaveLength(1);
    expect((await req('/api/fellowship/contribute', { ...body, upTo: 25 })).status).toBe(409);
  });

  it('keeps the food reserve and clamps contributions to whole available supplies', async () => {
    await seed(0, s => { s.resources.food = 15.8; });
    const s = await own();
    const result = await (await req('/api/fellowship/contribute', donation(s, 'food', 25))).json() as ContributionResponse;
    expect(result.accepted).toBe(5); expect(result.snapshot.state.resources.food).toBeCloseTo(10.8);
    const next = await (await req('/api/fellowship/contribute', { ...donation(result.snapshot, 'food', 25), keepFood: false })).json() as ContributionResponse;
    expect(next.accepted).toBe(5); expect(next.snapshot.state.resources.food).toBeCloseTo(5.8);
    expect((await social()).projects[0].supplied.food).toBe(10);
  });

  it('completes the final unit once when two settlements race, with one permanent reward', async () => {
    await db.prepare('UPDATE projects SET supplied = ? WHERE id = 1').bind('{"food":10,"wood":19}').run();
    const a = await own(), b = await own(1);
    const replies = await Promise.all([req('/api/fellowship/contribute', donation(a, 'wood', 25)), req('/api/fellowship/contribute', donation(b, 'wood', 25), 1)]);
    expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
    const winner = replies.find(r => r.status === 200)!;
    expect((await winner.json() as ContributionResponse).accepted).toBe(1);
    const guild = await social(); expect(guild.workerBonus).toBeCloseTo(.05); expect(guild.projects[0].supplied.wood).toBe(20);
    expect(guild.events.filter(e => e.kind === 'completion')).toHaveLength(1);
    expect((await get()).state.resources.wood + (await get(1)).state.resources.wood).toBe(199);
  });

  it('fences competing gameplay and a contribution with the same save revision', async () => {
    const s = await own();
    const replies = await Promise.all([req('/api/sync', { ...input(s), actions: [{ type: 'buy', building: 'cottage', quantity: 1 }] }), req('/api/fellowship/contribute', donation(s))]);
    expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
    const saved = await get(), guild = await social();
    expect(saved.revision).toBe(s.revision + 1);
    expect(saved.state.resources.wood).toBe(100 - (saved.state.buildings.cottage ? 12 : 10));
    expect(guild.projects[0].supplied.wood).toBe(saved.state.buildings.cottage ? 0 : 10);
  });

  it('rolls back the debit, ledger, project, and reward if a later statement fails', async () => {
    const s = await own();
    await db.prepare("CREATE TRIGGER fail_event BEFORE INSERT ON fellowship_events BEGIN SELECT RAISE(ABORT, 'fixture failure'); END").run();
    try {
      expect((await req('/api/fellowship/contribute', donation(s))).status).toBe(500);
      expect((await get()).state.resources.wood).toBe(100);
      const guild = await social(); expect(guild.projects[0].supplied.wood).toBe(0); expect(guild.contributions).toHaveLength(0); expect(guild.workerBonus).toBe(0);
    } finally { await db.prepare('DROP TRIGGER fail_event').run(); }
  });

  it('does not grant a project bonus retroactively or generate personal offline gains', async () => {
    await seed(0, s => { s.buildings.farm = 1; s.buildings.granary = 2; s.workers.farmer = 1; s.resources.food = 0; });
    const a = await own(), b = await own(1);
    const now = Date.now();
    await db.prepare('UPDATE saves SET last_at = ?, active_until = ? WHERE player_id = ?').bind(now - 3600000, now - 3580000, players[0]).run();
    await db.prepare('UPDATE projects SET supplied = ? WHERE id = 1').bind('{"food":10,"wood":19}').run();
    expect((await req('/api/fellowship/contribute', donation(b), 1)).status).toBe(200);
    expect(await get()).toEqual(expect.objectContaining({ workerBonus: 0, revision: a.revision }));
    const result = await (await req('/api/sync', input(a))).json() as SyncResponse;
    expect(result.snapshot.state.resources.food).toBeCloseTo(.65 * 1.35 * 20, 5);
    expect(result.snapshot.workerBonus).toBeCloseTo(.05);
    const nextNow = Date.now();
    await db.prepare('UPDATE saves SET last_at = ?, active_until = ? WHERE player_id = ?').bind(nextNow - 3600000, nextNow - 3580000, players[0]).run();
    const next = await (await req('/api/sync', input(result.snapshot))).json() as SyncResponse;
    expect(next.snapshot.state.resources.food - result.snapshot.state.resources.food).toBeCloseTo(.65 * 1.35 * 1.05 * 20, 5);
  });

  it('allows social browsing elsewhere, but fences contributions from another gameplay session', async () => {
    const a = await own(); const b = await own();
    expect((await req('/api/fellowship')).status).toBe(200);
    expect((await req('/api/fellowship/contribute', donation(a))).status).toBe(409);
    expect((await get()).revision).toBe(b.revision);
    expect((await social()).contributions).toHaveLength(0);
  });

  it('stores plain messages idempotently with length, rate, and identity checks', async () => {
    const body = { commandId: crypto.randomUUID(), text: '<script>alert(1)</script> Let’s build!' };
    const replies = await Promise.all([req('/api/fellowship/messages', body), req('/api/fellowship/messages', body)]);
    expect(replies.map(r => r.status)).toEqual([200, 200]);
    expect((await social()).messages).toHaveLength(1);
    expect((await req('/api/fellowship/messages', { ...body, text: 'changed' })).status).toBe(409);
    expect((await req('/api/fellowship/messages', { ...body, commandId: crypto.randomUUID() })).status).toBe(429);
    expect((await req('/api/fellowship/messages', { ...body, text: 'x'.repeat(301) })).status).toBe(400);
    expect((await req('/api/fellowship/admin', { action: 'remove', playerId: players[0] }, 1)).status).toBe(403);
  });

  it('removes fellowship access without deleting progress and suspends existing sessions and login', async () => {
    const s = await own(1);
    expect((await req('/api/fellowship/admin', { action: 'remove', playerId: players[1] })).status).toBe(200);
    expect((await req('/api/fellowship', undefined, 1)).status).toBe(403);
    expect((await req('/api/fellowship/contribute', donation(s), 1)).status).toBe(403);
    expect((await req('/api/sync', input(s), 1)).status).toBe(200);
    await req('/auth/development', { fixture: 'friend' });
    expect((await req('/api/fellowship', undefined, 1)).status).toBe(403);
    expect((await req('/api/fellowship/admin', { action: 'suspend', playerId: players[1] })).status).toBe(200);
    expect((await req('/api/state', undefined, 1)).status).toBe(401);
    expect((await req('/auth/development', { fixture: 'friend' })).status).toBe(403);
    await req('/api/fellowship/admin', { action: 'restore', playerId: players[1] });
    expect((await get(1)).state.resources.wood).toBe(100);
    expect((await req('/api/fellowship', undefined, 1)).status).toBe(200);
  });

  it('retires instant click rewards while allowing sustained personal work', async () => {
    const s = await own();
    const result = await (await req('/api/sync', { ...input(s), actions: [{ type: 'gather', resource: 'wood', count: 10 }, { type: 'work', resource: 'wood' }] })).json() as SyncResponse;
    expect(result.snapshot.state.resources.wood).toBe(100); expect(result.messages.join(' ')).toMatch(/retired/); expect(result.snapshot.state.gathering).toBe('wood');
  });
});


describe('River Road persistence and shared facilities', () => {
  async function frontierSeed(who = 0) {
    await seed(who, s=>{
      s.population=12;Object.assign(s.buildings,{cottage:4,farm:3,lumberyard:3,quarry:2,library:1,warehouse:1,granary:1});
      s.milestones=['supplies','homestead','stone','learning','charter'];
      s.chapter.research=['surveying','carpentry'];s.chapter.built=['camp','workshop','crossing'];s.chapter.surveyed=['road'];s.chapter.goods.planks=30;s.chapter.goods.provisions=10;
    });
  }
  it('fences old clients explicitly while preserving the save', async()=>{
    const before=await get();
    const response=await mf.dispatchFetch('http://localhost/api/state',{headers:{Origin:ORIGIN,Authorization:`Bearer ${tokens[0]}`}});
    expect(response.status).toBe(426);expect((await get()).state).toEqual(before.state);
  });
  it('opens both communal facilities independently of original projects and credits goods exactly once',async()=>{
    expect((await social()).projects).toHaveLength(3);await frontierSeed();expect((await social()).projects).toHaveLength(5);
    await db.prepare('UPDATE projects SET supplied = ? WHERE id = 4').bind('{"wood":300,"stone":120,"planks":19}').run();
    const s=await own(),body={...donation(s,'planks',1),projectId:4};
    const replies=await Promise.all([req('/api/fellowship/contribute',body),req('/api/fellowship/contribute',body)]);
    expect(replies.map(r=>r.status)).toEqual([200,200]);
    const a=await replies[0].json() as ContributionResponse,b=await replies[1].json();expect(a).toEqual(b);
    expect(a.snapshot.state.chapter.goods.planks).toBe(29);expect(a.snapshot.workerBonus).toBe(0);expect(a.snapshot.state.chapter.bonuses.crew).toBe(.05);
    expect((await social()).projects.find(p=>p.id===1)?.completedAt).toBeNull();
    expect((await social()).projects.find(p=>p.id===4)?.completedAt).not.toBeNull();
  });
  it('finishes parallel facilities without multiplying ordinary worker rewards',async()=>{
    await frontierSeed(0);await frontierSeed(1);
    await db.prepare('UPDATE projects SET supplied = ? WHERE id = 4').bind('{"wood":300,"stone":120,"planks":19}').run();
    await db.prepare('UPDATE projects SET supplied = ? WHERE id = 5').bind('{"wood":600,"stone":400,"planks":60,"provisions":29}').run();
    const a=await own(0),b=await own(1);
    const replies=await Promise.all([req('/api/fellowship/contribute',{...donation(a,'planks',1),projectId:4},0),req('/api/fellowship/contribute',{...donation(b,'provisions',1),projectId:5},1)]);
    expect(replies.map(r=>r.status)).toEqual([200,200]);
    const saved=await get(0);const next=await (await req('/api/sync',input(saved),0)).json() as SyncResponse;
    expect(next.snapshot.workerBonus).toBe(0);expect(next.snapshot.state.chapter.bonuses).toEqual({craft:.05,crew:.05});
  });
  it('persists crafting actions through retries and bounds all chapter work to the old lease',async()=>{
    await frontierSeed();let s=await own();const body={...input(s),actions:[{type:'artisans',count:1},{type:'craft',good:'provisions',mode:'count',amount:2}]};
    const response=await req('/api/sync',body);expect(response.status).toBe(200);const first=await response.json() as SyncResponse;
    expect(await (await req('/api/sync',body)).json()).toEqual(first);
    await db.prepare('UPDATE saves SET last_at = ?, active_until = ? WHERE player_id = ?').bind(Date.now()-86400000,Date.now()-86400000+1000,players[0]).run();
    s=await get();const resumed=await (await req('/api/sync',input(s))).json() as SyncResponse;
    expect(resumed.snapshot.state.chapter.goods.provisions).toBe(10);expect(resumed.snapshot.state.chapter.partial.provisions).toBeCloseTo(1,1);
    const visit=await (await req(`/api/fellowship/visit/${players[0]}`,undefined,1)).json()as Visit;
    expect(visit.frontier?.artisans).toBe(1);expect(visit).not.toHaveProperty('goods');
  });
});
