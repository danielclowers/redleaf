import { initialState } from '../game/engine';
import type { Player } from '../game/protocol';
import { hash, HttpError, randomToken, type Env } from './types';

// Workers' deployed PBKDF2 limit is 100k. A separate server-only HMAC pepper
// protects database-only compromise; never silently fall back to an unpeppered hash.
const ITERATIONS = 100000;
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const bytes = (value: string) => Uint8Array.from(value.match(/../g) ?? [], s => parseInt(s, 16));
async function accountBatch(env: Env, statements: D1PreparedStatement[]) {
  try { return await env.DB.batch(statements); }
  catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed: players.name_key/.test(error.message)) throw new HttpError(409, 'That name is already taken. Choose another.');
    throw error;
  }
}
async function pepper(env: Env): Promise<CryptoKey> {
  if (!env.AUTH_PEPPER || env.AUTH_PEPPER.length < 32) throw new HttpError(503, 'Account sign-in is temporarily unavailable. Please try again later.');
  return crypto.subtle.importKey('raw', encoder.encode(env.AUTH_PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function derive(password: string, salt: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: ITERATIONS }, key, 256);
}
async function passwordHash(env: Env, password: string, salt: string): Promise<string> {
  return hex(await crypto.subtle.sign('HMAC', await pepper(env), await derive(password, salt)));
}
interface Credential { salt: string; password_hash: string }
async function verify(env: Env, password: string, credential: Credential | null): Promise<boolean> {
  const derived = await derive(password, credential?.salt ?? '0'.repeat(32));
  const valid = await crypto.subtle.verify('HMAC', await pepper(env), bytes(credential?.password_hash ?? '0'.repeat(64)), derived);
  return Boolean(credential && valid);
}
export function accountName(value: unknown): { name: string; key: string } {
  if (typeof value !== 'string') throw new HttpError(400, 'Choose a name.');
  const name = value.normalize('NFKC').trim().replace(/ +/g, ' ');
  if (!name || name.length > 32 || /[\p{C}\p{Zl}\p{Zp}]/u.test(name)) throw new HttpError(400, 'Use a name of 1–32 visible characters. Control and invisible formatting characters are not allowed.');
  return { name, key: name.toLowerCase() };
}
function passwordInput(value: unknown, creating = true): string {
  if (typeof value !== 'string' || value.length < (creating ? 10 : 1) || value.length > 128) throw new HttpError(400, creating ? 'Use a password of 10–128 characters. A few unrelated words work well.' : 'Name or password is incorrect.');
  return value;
}
const codeValue = (value: unknown) => typeof value === 'string' ? value.replace(/[\s-]/g, '').toLowerCase().replace(/^rl/, '') : '';
interface Code { code_hash: string; target_id: string | null; expires_at: number; claimed_by: string | null; revoked_at: number | null }

export async function limitAuth(request: Request, env: Env, name: string): Promise<void> {
  const now = Date.now(), reset = now + 600000;
  // Cloudflare overwrites CF-Connecting-IP at the edge. Do not trust forwarded IPs.
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const secret = await pepper(env);
  const keys = await Promise.all([`ip:${ip}`, `name:${name}`].map(async s => hex(await crypto.subtle.sign('HMAC', secret, encoder.encode(`auth-rate:${s}`)))));
  const counts = await env.DB.batch<{ attempts: number }>(keys.map(key => env.DB.prepare(`INSERT INTO auth_limits(key, attempts, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts = CASE WHEN reset_at <= ? THEN 1 ELSE MIN(attempts + 1, 1000) END, reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END RETURNING attempts`).bind(key, reset, now, now, reset)));
  if (counts[0].results[0].attempts > 30 || counts[1].results[0].attempts > 12) throw new HttpError(429, 'Too many sign-in attempts. Please wait ten minutes and try again.');
  // Bound expired limiter data without retaining raw IP addresses.
  await env.DB.prepare('DELETE FROM auth_limits WHERE key IN (SELECT key FROM auth_limits WHERE reset_at < ? LIMIT 50)').bind(now - 600000).run();
}

export async function passwordLogin(request: Request, env: Env, body: Record<string, unknown>): Promise<Player & { credentialSalt: string }> {
  const { key } = accountName(body.name);
  const password = passwordInput(body.password, false);
  await limitAuth(request, env, key);
  const row = await env.DB.prepare('SELECT p.id, p.name, p.github_id, p.disabled_at, c.salt, c.password_hash FROM players p JOIN credentials c ON c.player_id = p.id WHERE p.name_key = ?').bind(key).first<Credential & { id: string; name: string; github_id: string; disabled_at: number | null }>();
  const valid = await verify(env, password, row);
  if (!valid || row?.disabled_at !== null || !row) throw new HttpError(401, 'Name or password is incorrect.', 'INVALID_CREDENTIALS');
  return { id: row.id, name: row.name, admin: row.github_id === env.ADMIN_GITHUB_ID, credentialSalt: row.salt };
}

export async function register(request: Request, env: Env, body: Record<string, unknown>): Promise<Player & { credentialSalt: string }> {
  const { name, key } = accountName(body.name);
  const password = passwordInput(body.password);
  await limitAuth(request, env, key);
  const rawCode = codeValue(body.code);
  if (!/^[a-f0-9]{32}$/.test(rawCode)) throw new HttpError(400, 'This invite or recovery code is invalid, expired, or already used.');
  const digest = await hash(rawCode), now = Date.now();
  const code = await env.DB.prepare('SELECT * FROM access_codes WHERE code_hash = ? AND expires_at > ? AND claimed_by IS NULL AND revoked_at IS NULL').bind(digest, now).first<Code>();
  if (!code) throw new HttpError(400, 'This invite or recovery code is invalid, expired, or already used.');
  const salt = randomToken().slice(0, 32), hashed = await passwordHash(env, password, salt);
  if (code.target_id) {
    // Recovery changes credentials only. It never restores a suspended account or
    // removed membership, and never changes any save/session fencing fields.
    const collision = await env.DB.prepare('SELECT id FROM players WHERE name_key = ? AND id != ?').bind(key, code.target_id).first();
    if (collision) throw new HttpError(409, 'That name is already taken. Choose another.');
    await accountBatch(env, [
      env.DB.prepare('UPDATE access_codes SET claimed_by = ?, claim_nonce = ? WHERE code_hash = ? AND claimed_by IS NULL AND revoked_at IS NULL AND expires_at > ? AND EXISTS (SELECT 1 FROM players WHERE id = ? AND disabled_at IS NULL)').bind(code.target_id, salt, digest, Date.now(), code.target_id),
      env.DB.prepare('INSERT INTO credentials(player_id, salt, password_hash, updated_at) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM access_codes WHERE code_hash = ? AND claimed_by = ? AND claim_nonce = ?) ON CONFLICT(player_id) DO UPDATE SET salt = excluded.salt, password_hash = excluded.password_hash, updated_at = excluded.updated_at').bind(code.target_id, salt, hashed, now, digest, code.target_id, salt),
      env.DB.prepare('UPDATE players SET name = ?, name_key = ? WHERE id = ? AND EXISTS (SELECT 1 FROM credentials WHERE player_id = ? AND salt = ?)').bind(name, key, code.target_id, code.target_id, salt),
      env.DB.prepare('UPDATE access_codes SET revoked_at = ? WHERE target_id = ? AND claimed_by IS NULL AND EXISTS (SELECT 1 FROM credentials WHERE player_id = ? AND salt = ?)').bind(now, code.target_id, code.target_id, salt),
      env.DB.prepare('DELETE FROM auth_sessions WHERE player_id = ? AND EXISTS (SELECT 1 FROM credentials WHERE player_id = ? AND salt = ?)').bind(code.target_id, code.target_id, salt),
    ]);
    const recovered = await env.DB.prepare('SELECT p.id, p.name, p.github_id FROM players p JOIN credentials c ON c.player_id = p.id WHERE p.id = ? AND c.salt = ?').bind(code.target_id, salt).first<{ id: string; name: string; github_id: string }>();
    if (!recovered) throw new HttpError(409, 'This recovery code is unavailable. Ask the administrator for a new one.');
    return { id: recovered.id, name: recovered.name, admin: recovered.github_id === env.ADMIN_GITHUB_ID, credentialSalt: salt };
  }
  const id = crypto.randomUUID();
  // The new player ID is the attempt marker. Zero inserted rows gates every
  // subsequent statement, preserving both one-use invites and name uniqueness.
  await accountBatch(env, [
    env.DB.prepare('INSERT OR IGNORE INTO players(id, github_id, name, name_key, created_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM access_codes WHERE code_hash = ? AND target_id IS NULL AND claimed_by IS NULL AND revoked_at IS NULL AND expires_at > ?)').bind(id, `local:${id}`, name, key, now, digest, Date.now()),
    env.DB.prepare('INSERT INTO credentials(player_id, salt, password_hash, updated_at) SELECT id, ?, ?, ? FROM players WHERE id = ?').bind(salt, hashed, now, id),
    env.DB.prepare('INSERT INTO saves(player_id, state, last_at, gather_at, updated_at) SELECT id, ?, ?, ?, ? FROM players WHERE id = ?').bind(JSON.stringify(initialState()), now, now, now, id),
    env.DB.prepare('INSERT INTO members(player_id) SELECT id FROM players WHERE id = ?').bind(id),
    env.DB.prepare('UPDATE access_codes SET claimed_by = ? WHERE code_hash = ? AND EXISTS (SELECT 1 FROM players WHERE id = ?)').bind(id, digest, id),
  ]);
  if (!await env.DB.prepare('SELECT player_id FROM credentials WHERE player_id = ?').bind(id).first()) {
    const taken = await env.DB.prepare('SELECT id FROM players WHERE name_key = ?').bind(key).first();
    throw new HttpError(taken ? 409 : 400, taken ? 'That name is already taken. If your registration just finished, sign in with your password.' : 'This invite code is invalid, expired, or already used.');
  }
  return { id, name, admin: false, credentialSalt: salt };
}

export async function configureAccount(env: Env, player: Player, request: Request, body: Record<string, unknown>): Promise<Player> {
  const { name, key } = accountName(body.name);
  const password = passwordInput(body.password);
  await limitAuth(request, env, `account:${player.id}`);
  const existing = await env.DB.prepare('SELECT salt, password_hash FROM credentials WHERE player_id = ?').bind(player.id).first<Credential>();
  if (existing && !await verify(env, passwordInput(body.currentPassword, false), existing)) throw new HttpError(401, 'The current password is incorrect.');
  if (await env.DB.prepare('SELECT id FROM players WHERE name_key = ? AND id != ?').bind(key, player.id).first()) throw new HttpError(409, 'That name is already taken.');
  const salt = randomToken().slice(0, 32), digest = await passwordHash(env, password, salt);
  const keepToken = await hash(request.headers.get('Authorization')!.slice(7));
  const results = await accountBatch(env, [
    env.DB.prepare('INSERT INTO credentials(player_id, salt, password_hash, updated_at) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM players WHERE id = ? AND disabled_at IS NULL) ON CONFLICT(player_id) DO UPDATE SET salt = excluded.salt, password_hash = excluded.password_hash, updated_at = excluded.updated_at WHERE credentials.salt = ? RETURNING player_id').bind(player.id, salt, digest, Date.now(), player.id, existing?.salt ?? ''),
    env.DB.prepare('UPDATE players SET name = ?, name_key = ? WHERE id = ? AND EXISTS (SELECT 1 FROM credentials WHERE player_id = ? AND salt = ?)').bind(name, key, player.id, player.id, salt),
    env.DB.prepare('UPDATE access_codes SET revoked_at = ? WHERE target_id = ? AND claimed_by IS NULL AND EXISTS (SELECT 1 FROM credentials WHERE player_id = ? AND salt = ?)').bind(Date.now(), player.id, player.id, salt),
    env.DB.prepare('DELETE FROM auth_sessions WHERE player_id = ? AND token_hash != ? AND EXISTS (SELECT 1 FROM credentials WHERE player_id = ? AND salt = ?)').bind(player.id, keepToken, player.id, salt),
  ]);
  if (!results[0].results.length) throw new HttpError(409, 'Account details changed. Please try again.');
  return { ...player, name };
}

export async function createCode(env: Env, player: Player, targetId?: string): Promise<{ code: string; expiresAt: number }> {
  if (!player.admin) throw new HttpError(403, 'Administrator access is required.');
  if (targetId && !await env.DB.prepare('SELECT id FROM players WHERE id = ? AND disabled_at IS NULL').bind(targetId).first()) throw new HttpError(400, 'Restore this account before issuing a recovery code.');
  const raw = randomToken().slice(0, 32), now = Date.now(), expiresAt = now + (targetId ? 86400000 : 7 * 86400000);
  await env.DB.prepare('INSERT INTO access_codes(code_hash, created_by, target_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await hash(raw), player.id, targetId ?? null, now, expiresAt).run();
  return { code: `RL-${raw.match(/.{4}/g)!.join('-').toUpperCase()}`, expiresAt };
}

export async function codeAdministration(env: Env, player: Player, body?: Record<string, unknown>): Promise<unknown> {
  if (!player.admin) throw new HttpError(403, 'Administrator access is required.');
  let generated: { code: string; expiresAt: number } | undefined;
  if (body?.action === 'generate') generated = await createCode(env, player);
  else if (body?.action === 'recover' && typeof body.playerId === 'string') generated = await createCode(env, player, body.playerId);
  else if (body?.action === 'revoke' && typeof body.id === 'string') await env.DB.prepare('UPDATE access_codes SET revoked_at = ? WHERE code_hash = ? AND claimed_by IS NULL').bind(Date.now(), body.id).run();
  else if (body) throw new HttpError(400, 'Invalid invite request.');
  const codes = await env.DB.prepare('SELECT c.code_hash AS id, c.target_id AS targetId, c.created_at AS createdAt, c.expires_at AS expiresAt, c.claimed_by AS claimedBy, c.revoked_at AS revokedAt, p.name AS targetName FROM access_codes c LEFT JOIN players p ON p.id = c.target_id ORDER BY c.created_at DESC LIMIT 50').all();
  return { codes: codes.results, ...(generated ? { generated } : {}) };
}
