import { readFile, readdir } from 'node:fs/promises';
import { convertV4MiniflareOptions, Miniflare, Response as MiniflareResponse } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Snapshot, SyncResponse } from '../src/game/protocol';

const ORIGIN = 'http://127.0.0.1:5173';
let mf: Miniflare;
let db: D1Database;
let token = '';
let oauthIdentity = { id: 987654, login: 'uninvited-settler' };
let oauthTokenResponse: Record<string, string> = { access_token: 'fixture-access-token' };
async function request(path: string, body?: unknown, auth = token, origin = ORIGIN): Promise<Response> {
  return mf.dispatchFetch(`http://localhost${path}`, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual', headers: { 'X-Redleaf-Client':'2', Origin: origin, ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) as unknown as Promise<Response>;
}
async function login(): Promise<string> {
  const res = await request('/auth/development', {}, '');
  expect(res.status).toBe(200);
  return (await res.json() as { token: string }).token;
}
async function state(): Promise<Snapshot> { return await (await request('/api/state')).json() as Snapshot; }
async function acquire(): Promise<Snapshot> {
  const before = await state();
  const res = await request('/api/acquire', { sessionId: crypto.randomUUID(), revision: before.revision, takeover: true });
  expect(res.status).toBe(200); return await res.json() as Snapshot;
}
function input(s: Snapshot, actions: unknown[] = []) { return { sessionId: s.sessionId, revision: s.revision, sequence: s.sequence + 1, actions }; }

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({
    name: 'redleaf', modules: true, scriptPath: '.worker-build/index.js', compatibilityDate: '2026-12-05', d1Databases: ['DB'],
    bindings: { FRONTEND_URL: `${ORIGIN}/redleaf/`, ADMIN_GITHUB_ID: '119876664', DEV_AUTH: 'true', GITHUB_CLIENT_ID: 'fixture-client', GITHUB_CLIENT_SECRET: 'fixture-secret' },
    outboundService: async request => {
      const url = new URL(request.url);
      if (url.href === 'https://github.com/login/oauth/access_token') {
        if (request.headers.get('User-Agent') !== 'Redleaf') return MiniflareResponse.json({ error: 'missing_user_agent' }, { status: 403 });
        return MiniflareResponse.json(oauthTokenResponse);
      }
      if (url.href === 'https://api.github.com/user') return MiniflareResponse.json(oauthIdentity);
      return new MiniflareResponse('Unexpected external request', { status: 502 });
    },
  }));
  db = await mf.getD1Database('DB') as unknown as D1Database;
  for (const file of (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort()) {
    const migration = await readFile(`migrations/${file}`, 'utf8');
    for (const sql of migration.split(';').map(s => s.trim()).filter(Boolean)) await db.prepare(sql).run();
  }
  token = await login();
});
afterAll(async () => { await mf?.dispose(); });

describe('real Worker and D1', () => {
  it('rejects unauthorized access and disallowed origins', async () => {
    expect((await request('/api/state', undefined, '')).status).toBe(401);
    expect((await request('/api/state', undefined, token, 'https://untrusted.example')).status).toBe(403);
    expect((await request('/api/acquire', {}, token, '')).status).toBe(403);
  });

  it('allows only the exact frontend in CORS preflights', async () => {
    const res = await mf.dispatchFetch('http://localhost/api/sync', { method: 'OPTIONS', headers: { 'X-Redleaf-Client':'2', Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' } });
    expect(res.status).toBe(204); expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  });

  it('does not expose the development login on a public hostname', async () => {
    const res = await mf.dispatchFetch('https://redleaf.example/auth/development', { method: 'POST', headers: { 'X-Redleaf-Client':'2', Origin: ORIGIN } });
    expect(res.status).toBe(404);
  });

  it('resumes a valid HttpOnly session only for the configured frontend', async () => {
    const resume = (cookie: string, origin?: string) => mf.dispatchFetch('http://localhost/auth/resume', {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) }, body: '{}',
    });
    const response = await resume(`redleaf_session=${token}`, ORIGIN);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ token });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect((await resume(`redleaf_session=${token}`)).status).toBe(403);
    const untrusted = await resume(`redleaf_session=${token}`, 'https://untrusted.example');
    expect(untrusted.status).toBe(403);
    expect(untrusted.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(await (await resume('', ORIGIN)).json()).toEqual({ token: null });
    const revoked = await login();
    await request('/api/logout', {}, revoked);
    expect(await (await resume(`redleaf_session=${revoked}`, ORIGIN)).json()).toEqual({ token: null });
  });

  it('permits credentialed resume preflights only for the configured origin', async () => {
    const response = await mf.dispatchFetch('http://localhost/auth/resume', { method: 'OPTIONS', headers: { 'X-Redleaf-Client':'2', Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
  });

  it('owns saves by authenticated player and ignores client balance properties', async () => {
    const s = await acquire();
    const res = await request('/api/sync', { ...input(s), resources: { wood: 9999999 }, playerId: 'someone-else' });
    expect(res.status).toBe(200);
    const data = await res.json() as SyncResponse;
    expect(data.snapshot.state.resources.wood).toBe(s.state.resources.wood);
    expect(data.snapshot.player.id).toBe(s.player.id);
  });

  it('persists a task, retries it exactly, and accrues only the lease before a stop', async () => {
    const s = await acquire();
    const startBody = input(s, [{ type: 'work', resource: 'food' }]);
    const started = await (await request('/api/sync', startBody)).json() as SyncResponse;
    expect(started.snapshot.state.gathering).toBe('food');
    expect(started.snapshot.state.resources.food).toBe(s.state.resources.food);
    expect(await (await request('/api/sync', startBody)).json()).toEqual(started);
    expect((await state()).state.gathering).toBe('food');
    const now = Date.now();
    await db.prepare('UPDATE saves SET last_at = ?, active_until = ? WHERE player_id = ?').bind(now - 3600000, now - 3580000, s.player.id).run();
    const stopped = await (await request('/api/sync', input(started.snapshot, [{ type: 'work', resource: null }]))).json() as SyncResponse;
    expect(stopped.snapshot.state.resources.food).toBeCloseTo(s.state.resources.food + 40);
    expect(stopped.snapshot.state.gathering).toBeNull();
    expect(stopped.snapshot.state.activeSeconds - started.snapshot.state.activeSeconds).toBeCloseTo(20, 5);
    const after = await (await request('/api/sync', input(stopped.snapshot))).json() as SyncResponse;
    expect(after.snapshot.state.resources.food).toBe(stopped.snapshot.state.resources.food);
  });

  it('rejects locked tasks without changing the current activity', async () => {
    const s = await acquire();
    const result = await (await request('/api/sync', input(s, [{ type: 'work', resource: 'stone' }, { type: 'work', resource: 'fake' }, { type: 'work' }]))).json() as SyncResponse;
    expect(result.messages).toHaveLength(3);
    expect(result.snapshot.state.gathering).toBeNull();
  });

  it('rejects retired click rewards and returns an identical receipt for an exact retry', async () => {
    const s = await acquire();
    const body = input(s, [{ type: 'gather', resource: 'wood', count: 1 }]);
    const first = await (await request('/api/sync', body)).json() as SyncResponse;
    const retry = await (await request('/api/sync', body)).json() as SyncResponse;
    expect(retry).toEqual(first);
    expect((await state()).state.resources.wood).toBe(s.state.resources.wood);
  });

  it('commits a simultaneous duplicate only once', async () => {
    const s = await acquire();
    const body = input(s, [{ type: 'gather', resource: 'food', count: 1 }]);
    const replies = await Promise.all([request('/api/sync', body), request('/api/sync', body)]);
    expect(replies.map(r => r.status)).toEqual([200, 200]);
    const [a, b] = await Promise.all(replies.map(r => r.json())); expect(a).toEqual(b);
    expect((await state()).state.resources.food).toBe(s.state.resources.food);
  });

  it('allows only one of two conflicting mutations to commit', async () => {
    const s = await acquire();
    const replies = await Promise.all([
      request('/api/sync', input(s, [{ type: 'gather', resource: 'food', count: 1 }])),
      request('/api/sync', input(s, [{ type: 'gather', resource: 'wood', count: 1 }])),
    ]);
    expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
    const current = await state();
    expect(current.revision).toBe(s.revision + 1);
    expect(current.state.resources.food + current.state.resources.wood).toBe(s.state.resources.food + s.state.resources.wood);
  });

  it('rejects changed requests that reuse an accepted sequence', async () => {
    const s = await acquire(); const body = input(s);
    expect((await request('/api/sync', body)).status).toBe(200);
    const res = await request('/api/sync', { ...body, actions: [{ type: 'gather', resource: 'food', count: 1 }] });
    expect(res.status).toBe(409);
  });

  it('requires explicit takeover and rejects the old session afterward', async () => {
    const old = await acquire();
    const body = { sessionId: crypto.randomUUID(), revision: old.revision, takeover: false };
    const blocked = await request('/api/acquire', body);
    expect(blocked.status).toBe(409);
    expect((await blocked.json() as { code: string }).code).toBe('SESSION_ACTIVE');
    const next = await request('/api/acquire', { ...body, takeover: true }); expect(next.status).toBe(200);
    const rejected = await request('/api/sync', input(old));
    expect(rejected.status).toBe(409);
    expect((await rejected.json() as { code: string }).code).toBe('SESSION_REPLACED');
  });

  it('acquisition retries do not renew time or reset sequence', async () => {
    const s = await acquire();
    const duplicate = await (await request('/api/acquire', { sessionId: s.sessionId, revision: s.revision - 1, takeover: false })).json() as Snapshot;
    expect(duplicate.revision).toBe(s.revision); expect(duplicate.activeUntil).toBe(s.activeUntil);
  });

  it('refreshes the same tab with current production without renewing or double-counting its lease', async () => {
    const s = await acquire();
    const seeded = structuredClone(s.state);
    seeded.buildings.farm = 1; seeded.workers.farmer = 1; seeded.resources.food = 0;
    const now = Date.now();
    const lastAt = now - 30000, activeUntil = now - 10000;
    await db.prepare('UPDATE saves SET state = ?, last_at = ?, active_until = ? WHERE player_id = ?').bind(JSON.stringify(seeded), lastAt, activeUntil, s.player.id).run();
    const resumed = await (await request('/api/acquire', { sessionId: s.sessionId, revision: s.revision, takeover: false })).json() as Snapshot;
    expect(resumed.activeUntil).toBe(activeUntil);
    expect(resumed.revision).toBe(s.revision);
    expect(resumed.sequence).toBe(s.sequence);
    expect(resumed.state.resources.food).toBeCloseTo(0.65 * 1.35 * 20, 5);
    const row = await db.prepare('SELECT state, last_at FROM saves WHERE player_id = ?').bind(s.player.id).first<{ state: string; last_at: number }>();
    expect(JSON.parse(row!.state)).toEqual(seeded);
    expect(row!.last_at).toBe(lastAt);
    const synced = await (await request('/api/sync', input(resumed))).json() as SyncResponse;
    expect(synced.snapshot.state.resources.food).toBeCloseTo(resumed.state.resources.food, 5);
    expect(synced.snapshot.state.activeSeconds).toBeCloseTo(resumed.state.activeSeconds, 5);
    await db.prepare('UPDATE saves SET state = ? WHERE player_id = ?').bind(JSON.stringify(s.state), s.player.id).run();
  });

  it('retires click rewards across batches and session takeovers', async () => {
    const s = await acquire();
    await db.prepare('UPDATE saves SET gather_tokens = 0, gather_at = ? WHERE player_id = ?').bind(Date.now(), s.player.id).run();
    const result = await (await request('/api/sync', input(s, [{ type: 'gather', resource: 'wood', count: 10 }]))).json() as SyncResponse;
    expect(result.messages.join(' ')).toMatch(/retired/);
    expect(result.snapshot.state.resources.wood).toBe(s.state.resources.wood);
    const next = await acquire();
    const again = await (await request('/api/sync', input(next, [{ type: 'gather', resource: 'wood', count: 10 }]))).json() as SyncResponse;
    expect(again.messages.join(' ')).toMatch(/retired/);
  });

  it('rejects malformed, locked, and unaffordable actions without corrupting the save', async () => {
    const s = await acquire();
    const result = await (await request('/api/sync', input(s, [null, { type: 'buy', building: 'library', quantity: 1 }, { type: 'gather', resource: 'food', count: -1 }, { type: 'assign', job: 'scholar', quantity: 1, direction: 1 }]))).json() as SyncResponse;
    expect(result.messages).toHaveLength(4);
    expect(result.snapshot.state.buildings.library).toBe(0);
    expect(result.snapshot.state.workers.scholar).toBe(0);
  });

  it('caps expired-session accrual to its prior lease and never awards the offline gap', async () => {
    const s = await acquire();
    const seeded = structuredClone(s.state); seeded.buildings.farm = 1; seeded.workers.farmer = 1; seeded.resources.food = 0;
    const now = Date.now();
    await db.prepare('UPDATE saves SET state = ?, last_at = ?, active_until = ? WHERE player_id = ?').bind(JSON.stringify(seeded), now - 3600000, now - 3580000, s.player.id).run();
    const result = await (await request('/api/sync', input(s))).json() as SyncResponse;
    expect(result.snapshot.state.resources.food).toBeCloseTo(0.65 * 1.35 * 20, 5);
    expect(result.snapshot.state.activeSeconds - seeded.activeSeconds).toBeCloseTo(20, 5);
  });

  it('persists progress across authentication sessions and logout revokes the old token', async () => {
    const before = await state(); const secondToken = await login();
    const recovered = await (await request('/api/state', undefined, secondToken)).json() as Snapshot;
    expect(recovered.player.id).toBe(before.player.id); expect(recovered.state).toEqual(before.state);
    expect((await request('/api/logout', {}, secondToken)).status).toBe(200);
    expect((await request('/api/state', undefined, secondToken)).status).toBe(401);
  });

  it('pause is atomic and does not accrue any time after signing out', async () => {
    const s = await acquire();
    const res = await request('/api/sync', { ...input(s), pause: true });
    const paused = await res.json() as SyncResponse;
    expect(paused.snapshot.sessionId).toBeNull();
    await db.prepare('UPDATE saves SET last_at = ?, active_until = ? WHERE player_id = ?').bind(Date.now() - 3600000, Date.now() - 3580000, s.player.id).run();
    const resumed = await acquire();
    expect(resumed.state.activeSeconds).toBe(paused.snapshot.state.activeSeconds);
  });

  it('rejects corrupt or future saves without resetting their database contents', async () => {
    const s = await state(); const unsupported = JSON.stringify({ ...s.state, schemaVersion: 999 });
    await db.prepare('UPDATE saves SET state = ? WHERE player_id = ?').bind(unsupported, s.player.id).run();
    expect((await request('/api/state')).status).toBe(500);
    const row = await db.prepare('SELECT state FROM saves WHERE player_id = ?').bind(s.player.id).first<{ state: string }>();
    expect(row!.state).toBe(unsupported);
    await db.prepare('UPDATE saves SET state = ? WHERE player_id = ?').bind(JSON.stringify(s.state), s.player.id).run();
  });
});

describe('GitHub identity and invitations', () => {
  async function start() {
    const response = await request('/auth/github');
    expect(response.status).toBe(302);
    const target = new URL(response.headers.get('Location')!);
    expect(target.origin).toBe('https://github.com');
    expect(target.searchParams.get('scope')).toBe('');
    expect(target.searchParams.get('code_challenge_method')).toBe('S256');
    expect(target.searchParams.get('code_challenge')).toHaveLength(43);
    return { state: target.searchParams.get('state')!, cookie: response.headers.get('Set-Cookie')!.split(';')[0] };
  }
  async function callback(flow: { state: string; cookie: string }) {
    return mf.dispatchFetch(`http://localhost/auth/callback?state=${flow.state}&code=fixture-code`, { headers: { Cookie: flow.cookie }, redirect: 'manual' });
  }

  it('requires matching state and browser cookie', async () => {
    const flow = await start();
    const response = await callback({ ...flow, cookie: 'redleaf_oauth=wrong' });
    expect(await response.text()).toContain('could not be verified');
  });

  it('reports safe provider diagnostics without exposing response details', async () => {
    oauthTokenResponse = { error: 'incorrect_client_credentials', error_description: 'private-provider-response-must-not-appear' };
    try {
      const html = await (await callback(await start())).text();
      expect(html).toContain('incorrect_client_credentials');
      expect(html).not.toContain('private-provider-response-must-not-appear');
      expect(html).not.toMatch(/"token":"[a-f0-9]{64}"/);
    } finally { oauthTokenResponse = { access_token: 'fixture-access-token' }; }
  });

  it('rejects uninvited GitHub identities without creating their player or save', async () => {
    oauthIdentity = { id: 987654, login: 'uninvited-settler' };
    const response = await callback(await start());
    const html = await response.text();
    expect(html).toContain('invitation-only'); expect(html).not.toMatch(/"token":"[a-f0-9]{64}"/);
    expect(await db.prepare('SELECT id FROM players WHERE github_id = ?').bind('987654').first()).toBeNull();
  });

  it('claims an invitation, isolates the new player save, and prevents callback replay', async () => {
    await db.prepare('INSERT INTO invitations (github_login, created_at) VALUES (?, ?)').bind('invited-settler', Date.now()).run();
    oauthIdentity = { id: 765432, login: 'invited-settler' };
    const flow = await start();
    const response = await callback(flow);
    const html = await response.text();
    const invitedToken = html.match(/"token":"([a-f0-9]{64})"/)?.[1];
    expect(invitedToken).toBeTruthy();
    expect(response.headers.get('Set-Cookie')).toContain('HttpOnly');
    expect(response.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(html).toContain(`\"${ORIGIN}\"`);
    const other = await (await request('/api/state', undefined, invitedToken!)).json() as Snapshot;
    const administrator = await state();
    expect(other.player.id).not.toBe(administrator.player.id);
    expect(other.player.admin).toBe(false); expect(other.state.activeSeconds).toBe(0);
    expect((await db.prepare('SELECT claimed_by FROM invitations WHERE github_login = ?').bind('invited-settler').first<{ claimed_by: string }>())!.claimed_by).toBe(other.player.id);
    expect(await (await callback(flow)).text()).toContain('expired');
  });

  it('sets a secure HttpOnly production session cookie usable for optional cross-site resume', async () => {
    oauthIdentity = { id: 119876664, login: 'administrator' };
    const flow = await start();
    const response = await mf.dispatchFetch(`https://redleaf.example/auth/callback?state=${flow.state}&code=fixture-code`, { headers: { Cookie: flow.cookie }, redirect: 'manual' });
    const sessionCookie = response.headers.get('Set-Cookie')!;
    expect(sessionCookie).toMatch(/redleaf_session=[a-f0-9]{64}; HttpOnly; SameSite=None; Path=\/auth; Max-Age=2592000; Secure/);
    expect(await response.text()).toContain('"token":');
  });
});
