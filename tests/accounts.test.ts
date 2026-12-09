import { readFile, readdir } from 'node:fs/promises';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '../src/game/protocol';

const ORIGIN = 'http://127.0.0.1:5173';
const password = 'Maple!2026'; // Exactly ten characters exercises the minimum in every account flow.
let mf: Miniflare, db: D1Database, admin = '', adminId = '';
async function req(path: string, body?: unknown, token = '', origin = ORIGIN): Promise<Response> {
  return mf.dispatchFetch(`http://localhost${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-Redleaf-Client':'2', Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) as unknown as Promise<Response>;
}
async function code(target?: string): Promise<string> {
  const result = await req('/api/fellowship/codes', target ? { action: 'recover', playerId: target } : { action: 'generate' }, admin);
  expect(result.status).toBe(200);
  return (await result.json() as { generated: { code: string } }).generated.code;
}
async function signup(name: string, invite?: string) {
  const response = await req('/auth/register', { name, password, code: invite ?? await code() });
  expect(response.status).toBe(200);
  return (await response.json() as { token: string }).token;
}
async function state(token: string): Promise<Snapshot> { return await (await req('/api/state', undefined, token)).json() as Snapshot; }

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ name: 'redleaf-accounts', modules: true, scriptPath: '.worker-build/index.js', compatibilityDate: '2026-12-05', d1Databases: ['DB'], bindings: { FRONTEND_URL: `${ORIGIN}/redleaf/`, ADMIN_GITHUB_ID: '119876664', DEV_AUTH: 'true', AUTH_PEPPER: 'fixture-only-high-entropy-server-pepper-12345678' } }));
  db = await mf.getD1Database('DB') as unknown as D1Database;
  for (const file of (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort()) for (const sql of (await readFile(`migrations/${file}`, 'utf8')).split(';').map(s => s.trim()).filter(Boolean)) await db.prepare(sql).run();
  admin = (await (await req('/auth/development', {})).json() as { token: string }).token;
  adminId = (await state(admin)).player.id;
});
afterAll(async () => { await mf?.dispose(); });
beforeEach(async () => { await db.prepare('DELETE FROM auth_limits').run(); });

describe('invite accounts without GitHub', () => {
  it('serves a Redleaf portal with the correct cookie, origin, and CSP boundaries', async () => {
    const page = await req('/auth/session');
    expect(page.status).toBe(200); expect(await page.text()).toContain('No external account needed.');
    expect(page.headers.get('Content-Security-Policy')).toContain("connect-src 'self'");
    expect((await req('/auth/login', { name: 'someone', password }, '', '')).status).toBe(403);
    expect((await req('/auth/register', {}, '', 'https://untrusted.example')).status).toBe(403);
    // The form is on the Worker origin, so it must be permitted to post locally.
    expect((await req('/auth/login', { name: 'someone', password }, '', 'http://localhost')).status).toBe(401);
    const preflight = await mf.dispatchFetch('http://localhost/auth/login', { method: 'OPTIONS', headers: { 'X-Redleaf-Client':'2', Origin: ORIGIN } });
    expect(preflight.headers.get('Access-Control-Allow-Credentials')).toBe('true');
  });

  it('registers a custom name, logs in case-insensitively, and joins the fellowship', async () => {
    const token = await signup('Maple Wanderer');
    const first = await state(token); expect(first.player).toMatchObject({ name: 'Maple Wanderer', admin: false });
    expect(first.state.population).toBe(2);
    const login = await req('/auth/login', { name: '  MAPLE   WANDERER ', password });
    expect(login.status).toBe(200); expect(login.headers.get('Set-Cookie')).toContain('HttpOnly');
    const next = (await login.json() as { token: string }).token;
    expect((await state(next)).player.id).toBe(first.player.id);
    expect((await req('/api/fellowship', undefined, next)).status).toBe(200);
    const wrong = await req('/auth/login', { name: 'Maple Wanderer', password: 'wrong password' });
    expect(wrong.status).toBe(401); expect(await wrong.json()).toMatchObject({ error: 'Name or password is incorrect.' });
  });

  it('accepts player-chosen Unicode and punctuation names while rejecting invisible controls', async () => {
    const token = await signup('_Cèdar 🌱');
    expect((await state(token)).player.name).toBe('_Cèdar 🌱');
    expect((await req('/auth/login', { name: '_CÈDAR 🌱', password })).status).toBe(200);
    expect((await req('/auth/register', { name: 'Hidden\u202ename', password, code: await code() })).status).toBe(400);
  });

  it('permits exactly one claim of a code when two registrations race', async () => {
    const invite = await code();
    const replies = await Promise.all(['Racing A', 'Racing B'].map(name => req('/auth/register', { name, password, code: invite })));
    expect(replies.map(r => r.status).sort()).toEqual([200, 400]);
    const rows = await db.prepare("SELECT id FROM players WHERE name IN ('Racing A', 'Racing B')").all();
    expect(rows.results).toHaveLength(1);
    const saved = await db.prepare('SELECT player_id FROM saves WHERE player_id = ?').bind(rows.results[0].id).first();
    expect(saved).toBeTruthy();
    expect((await req('/auth/register', { name: 'Racing C', password, code: invite })).status).toBe(400);
  });

  it('reserves names and rolls back rejected registrations without consuming their codes', async () => {
    const a = await code(), b = await code();
    const replies = await Promise.all([a, b].map(invite => req('/auth/register', { name: 'Same Name', password, code: invite })));
    expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
    const loser = replies[0].status === 409 ? a : b;
    const retry = await req('/auth/register', { name: 'Another Name', password, code: loser });
    expect(retry.status).toBe(200);
    const reserved = await req('/auth/register', { name: 'LOCAL-SETTLER', password, code: await code() });
    expect(reserved.status).toBe(409);
  });

  it('requires valid codes, rejects weak passwords, and supports expiry and revocation', async () => {
    expect((await req('/auth/register', { name: 'No Code', password, code: 'bad' })).status).toBe(400);
    const invite = await code();
    expect((await req('/auth/register', { name: 'Short Password', password: '123456789', code: invite })).status).toBe(400);
    const listed = await (await req('/api/fellowship/codes', undefined, admin)).json() as { codes: { id: string }[] };
    await req('/api/fellowship/codes', { action: 'revoke', id: listed.codes[0].id }, admin);
    expect((await req('/auth/register', { name: 'Revoked Name', password, code: invite })).status).toBe(400);
    const expired = await code();
    await db.prepare('UPDATE access_codes SET expires_at = 0 WHERE claimed_by IS NULL').run();
    expect((await req('/auth/register', { name: 'Expired Name', password, code: expired })).status).toBe(400);
  });

  it('stores salted, peppered hashes without leaking credentials or codes', async () => {
    const first = await signup('Hash A'), second = await signup('Hash B');
    const a = (await state(first)).player.id, b = (await state(second)).player.id;
    const rows = await db.prepare('SELECT salt, password_hash FROM credentials WHERE player_id IN (?, ?)').bind(a, b).all<{ salt: string; password_hash: string }>();
    expect(rows.results[0].salt).not.toBe(rows.results[1].salt); expect(rows.results[0].password_hash).not.toBe(rows.results[1].password_hash);
    expect(JSON.stringify(rows.results)).not.toContain(password);
    const overview = await (await req('/api/fellowship', undefined, first)).text();
    expect(overview).not.toMatch(/password_hash|credentialSalt|code_hash|salt/);
    expect((await req('/api/fellowship/codes', { action: 'generate' }, first)).status).toBe(403);
    const codes = await (await req('/api/fellowship/codes', undefined, admin)).text();
    expect(codes).not.toContain('RL-');
  });

  it('adds a password and new name to an existing administrator without resetting progress', async () => {
    const before = await db.prepare('SELECT * FROM saves WHERE player_id = ?').bind(adminId).first();
    const result = await req('/api/account', { name: 'Redleaf Keeper', password }, admin);
    expect(result.status).toBe(200); expect(await result.json()).toMatchObject({ player: { id: adminId, name: 'Redleaf Keeper', admin: true } });
    expect(await db.prepare('SELECT * FROM saves WHERE player_id = ?').bind(adminId).first()).toEqual(before);
    const login = await req('/auth/login', { name: 'Redleaf Keeper', password });
    expect(login.status).toBe(200); const other = (await login.json() as { token: string }).token;
    expect((await state(other)).player.admin).toBe(true);
    expect((await req('/api/account', { name: 'Redleaf Keeper', password: 'replacement strong password', currentPassword: 'incorrect' }, admin)).status).toBe(401);
    expect((await req('/api/account', { name: 'Redleaf Keeper', password: '123456789', currentPassword: password }, admin)).status).toBe(400);
    expect((await req('/api/account', { name: 'Redleaf Keeper', password: 'New!2026ab', currentPassword: password }, admin)).status).toBe(200);
    expect((await req('/auth/login', { name: 'Redleaf Keeper', password: 'New!2026ab' })).status).toBe(200);
    expect((await req('/api/state', undefined, other)).status).toBe(401);
    expect((await req('/api/state', undefined, admin)).status).toBe(200);
  });

  it('uses a recovery code once, preserves the save, and revokes old sign-ins and other reset codes', async () => {
    const token = await signup('Recover Me'), before = await state(token);
    const save = await db.prepare('SELECT * FROM saves WHERE player_id = ?').bind(before.player.id).first();
    const recovery = await code(before.player.id), stale = await code(before.player.id);
    const result = await req('/auth/register', { name: 'Recovered Name', password: 'New!2026ab', code: recovery });
    expect(result.status).toBe(200); const next = (await result.json() as { token: string }).token;
    expect((await state(next)).player.id).toBe(before.player.id);
    expect(await db.prepare('SELECT * FROM saves WHERE player_id = ?').bind(before.player.id).first()).toEqual(save);
    expect((await req('/api/state', undefined, token)).status).toBe(401);
    expect((await req('/auth/register', { name: 'Recovered Name', password, code: recovery })).status).toBe(400);
    expect((await req('/auth/register', { name: 'Recovered Name', password, code: stale })).status).toBe(400);
  });

  it('fences simultaneous recovery claims with a fresh transaction marker', async () => {
    const token = await signup('Recovery Race'), id = (await state(token)).player.id;
    const recovery = await code(id);
    const replies = await Promise.all(['first recovery password', 'second recovery password'].map(password => req('/auth/register', { name: 'Recovery Race', password, code: recovery })));
    expect(replies.filter(r => r.status === 200)).toHaveLength(1);
    expect([400, 409]).toContain(replies.find(r => r.status !== 200)!.status);
    const winnerPassword = replies[0].status === 200 ? 'first recovery password' : 'second recovery password';
    expect((await req('/auth/login', { name: 'Recovery Race', password: winnerPassword })).status).toBe(200);
    const loserPassword = replies[0].status === 200 ? 'second recovery password' : 'first recovery password';
    expect((await req('/auth/login', { name: 'Recovery Race', password: loserPassword })).status).toBe(401);
  });

  it('does not let recovery restore removed membership or suspended access', async () => {
    const token = await signup('Removed Member'), id = (await state(token)).player.id;
    const recovery = await code(id);
    await req('/api/fellowship/admin', { action: 'remove', playerId: id }, admin);
    const restored = await req('/auth/register', { name: 'Removed Member', password, code: recovery });
    expect(restored.status).toBe(200);
    const next = (await restored.json() as { token: string }).token;
    expect((await req('/api/fellowship', undefined, next)).status).toBe(403);
    const suspendedCode = await code(id);
    await req('/api/fellowship/admin', { action: 'suspend', playerId: id }, admin);
    expect((await req('/auth/login', { name: 'Removed Member', password })).status).toBe(401);
    expect((await req('/auth/register', { name: 'Removed Member', password, code: suspendedCode })).status).toBe(409);
    expect((await req('/api/state', undefined, next)).status).toBe(401);
  });

  it('throttles repeated password attempts without retaining IP addresses', async () => {
    for (let i = 0; i < 12; i++) expect((await req('/auth/login', { name: 'Missing Account', password })).status).toBe(401);
    expect((await req('/auth/login', { name: 'Missing Account', password })).status).toBe(429);
    const stored = await db.prepare('SELECT key FROM auth_limits').all<{ key: string }>();
    expect(stored.results.every(r => /^[a-f0-9]{64}$/.test(r.key))).toBe(true);
  });
});
