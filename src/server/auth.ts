import { brandStyles } from '../brand';
import { accountPage } from './account-page';
import { accountName, passwordLogin, register } from './accounts';
import { initialState } from '../game/engine';
import type { Player } from '../game/protocol';
import { bodyJson, hash, HttpError, isLocal, json, randomToken, type Env } from './types';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const cookieValue = (request: Request, key: string) => request.headers.get('Cookie')?.split(';').map(x => x.trim()).find(x => x.startsWith(`${key}=`))?.slice(key.length + 1);
const cookie = (request: Request, name: string, value: string, maxAge: number) => `${name}=${value}; HttpOnly; SameSite=${name === 'redleaf_session' && !isLocal(request) ? 'None' : 'Lax'}; Path=/auth; Max-Age=${maxAge}${isLocal(request) ? '' : '; Secure'}`;

interface Identity { id: number; login: string }

export async function authenticate(request: Request, env: Env): Promise<Player> {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token) throw new HttpError(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  return lookupSession(token, env);
}

async function lookupSession(token: string, env: Env): Promise<Player> {
  const row = await env.DB.prepare('SELECT p.id, p.name, p.github_id FROM auth_sessions a JOIN players p ON p.id = a.player_id WHERE a.token_hash = ? AND a.expires_at > ? AND p.disabled_at IS NULL').bind(await hash(token), Date.now()).first<{ id: string; name: string; github_id: string }>();
  if (!row) throw new HttpError(401, 'Your sign-in expired. Sign in again to recover your settlement.', 'UNAUTHENTICATED');
  return { id: row.id, name: row.name, admin: row.github_id === env.ADMIN_GITHUB_ID };
}

async function authorizeIdentity(identity: Identity, env: Env): Promise<Player> {
  if (!Number.isSafeInteger(identity.id) || identity.id < 1 || !/^[a-zA-Z0-9-]{1,39}$/.test(identity.login)) throw new HttpError(502, 'GitHub returned an invalid identity.');
  const githubId = String(identity.id);
  const existing = await env.DB.prepare('SELECT id, name, disabled_at FROM players WHERE github_id = ?').bind(githubId).first<{ id: string; name: string; disabled_at: number | null }>();
  if (existing?.disabled_at) throw new HttpError(403, 'This account has been suspended. Contact the administrator.');
  if (existing) return { id: existing.id, name: existing.name, admin: githubId === env.ADMIN_GITHUB_ID };
  const invitation = await env.DB.prepare('SELECT github_login, claimed_by FROM invitations WHERE github_login = ?').bind(identity.login.toLowerCase()).first<{ claimed_by: string | null }>();
  if (githubId !== env.ADMIN_GITHUB_ID && (!invitation || invitation.claimed_by)) throw new HttpError(403, 'Redleaf is invitation-only. Ask the administrator to invite your GitHub username.', 'NOT_INVITED');
  const id = crypto.randomUUID();
  const now = Date.now();
  const insertPlayer = githubId === env.ADMIN_GITHUB_ID
    ? env.DB.prepare('INSERT OR IGNORE INTO players (id, github_id, name, name_key, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, githubId, identity.login, accountName(identity.login).key, now)
    : env.DB.prepare('INSERT OR IGNORE INTO players (id, github_id, name, name_key, created_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM invitations WHERE github_login = ? AND claimed_by IS NULL)').bind(id, githubId, identity.login, accountName(identity.login).key, now, identity.login.toLowerCase());
  const statements = [
    insertPlayer,
    env.DB.prepare('INSERT OR IGNORE INTO saves (player_id, state, last_at, gather_at, updated_at) SELECT id, ?, ?, ?, ? FROM players WHERE github_id = ?').bind(JSON.stringify(initialState()), now, now, now, githubId),
  ];
  statements.push(env.DB.prepare('INSERT OR IGNORE INTO members(player_id) SELECT id FROM players WHERE github_id = ?').bind(githubId));
  if (githubId !== env.ADMIN_GITHUB_ID) statements.push(env.DB.prepare('UPDATE invitations SET claimed_by = (SELECT id FROM players WHERE github_id = ?) WHERE github_login = ? AND claimed_by IS NULL').bind(githubId, identity.login.toLowerCase()));
  await env.DB.batch(statements);
  const player = await env.DB.prepare('SELECT id, name FROM players WHERE github_id = ?').bind(githubId).first<{ id: string; name: string }>();
  if (!player) throw new HttpError(403, 'This invitation is no longer available. Ask the administrator for help.', 'NOT_INVITED');
  return { ...player, admin: githubId === env.ADMIN_GITHUB_ID };
}

async function createSession(player: Player, env: Env, credentialSalt: string | null = null): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  const results = await env.DB.batch([
    env.DB.prepare('DELETE FROM auth_sessions WHERE player_id = ? AND expires_at <= ?').bind(player.id, now),
    env.DB.prepare('INSERT INTO auth_sessions (token_hash, player_id, expires_at) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM players WHERE id = ? AND disabled_at IS NULL) AND (? IS NULL OR EXISTS (SELECT 1 FROM credentials WHERE player_id = ? AND salt = ?))').bind(await hash(token), player.id, now + SESSION_MS, player.id, credentialSalt, player.id, credentialSalt),
  ]);
  if (results[1].meta.changes !== 1) throw new HttpError(401, 'Account details changed. Please sign in again.');
  return token;
}

function popup(request: Request, env: Env, token?: string, error?: string): Response {
  const nonce = randomToken();
  const payload = JSON.stringify({ type: 'redleaf-auth', ...(token ? { token } : { error: error ?? 'Sign-in failed.' }) }).replace(/</g, '\\u003c');
  const origin = JSON.stringify(new URL(env.FRONTEND_URL).origin);
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; font-src ${new URL(env.FRONTEND_URL).origin}; frame-ancestors 'none'; base-uri 'none'`,
    'X-Content-Type-Options': 'nosniff',
  });
  if (token) headers.append('Set-Cookie', cookie(request, 'redleaf_session', token, SESSION_MS / 1000));
  headers.append('Set-Cookie', cookie(request, 'redleaf_oauth', '', 0));
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Redleaf · Sign in</title><style nonce="${nonce}">${brandStyles(new URL('fonts/', env.FRONTEND_URL).href)}body{background:var(--bg);color:var(--fg);font:16px var(--font-body);padding:3rem;max-width:36rem;margin:auto;border-top:3px solid var(--brand)}h1{font-family:var(--font-heading);color:var(--accent)}</style><h1>Redleaf</h1><p id="status"></p><script nonce="${nonce}">const message=${payload};document.querySelector('#status').textContent=message.error||'Signed in. You can return to your settlement.';if(window.opener){window.opener.postMessage(message,${origin});if(!message.error)setTimeout(()=>window.close(),250)}</script></html>`, { headers });
}

export async function authRoute(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  if (['/auth/register', '/auth/login'].includes(url.pathname) && request.method === 'POST') {
    if (![new URL(env.FRONTEND_URL).origin, url.origin].includes(request.headers.get('Origin') ?? '')) throw new HttpError(403, 'An allowed Origin is required.');
    const body = await bodyJson(request);
    const player = url.pathname === '/auth/register' ? await register(request, env, body) : await passwordLogin(request, env, body);
    const token = await createSession(player, env, player.credentialSalt);
    return new Response(JSON.stringify({ token }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': cookie(request, 'redleaf_session', token, SESSION_MS / 1000) } });
  }
  if (url.pathname === '/auth/resume' && request.method === 'POST') {
    if (request.headers.get('Origin') !== new URL(env.FRONTEND_URL).origin) throw new HttpError(403, 'An allowed Origin is required.');
    await bodyJson(request);
    const token = cookieValue(request, 'redleaf_session');
    if (token) {
      try { await lookupSession(token, env); return json({ token }); }
      catch (error) { if (!(error instanceof HttpError) || error.status !== 401) throw error; }
    }
    // Browsers blocking third-party cookies use the top-level popup instead.
    return json({ token: null });
  }
  if (url.pathname === '/auth/development' && request.method === 'POST') {
    if (env.DEV_AUTH !== 'true' || !isLocal(request) || !['localhost', '127.0.0.1'].includes(new URL(env.FRONTEND_URL).hostname)) throw new HttpError(404, 'Not found.');
    if (request.headers.get('Origin') !== new URL(env.FRONTEND_URL).origin) throw new HttpError(403, 'An allowed Origin is required.');
    const input = await bodyJson(request);
    const friend = input.fixture === 'friend';
    if (friend) await env.DB.prepare('INSERT OR IGNORE INTO invitations(github_login, created_at) VALUES (?, ?)').bind('local-friend', Date.now()).run();
    const player = await authorizeIdentity({ id: friend ? 987654321 : Number(env.ADMIN_GITHUB_ID), login: friend ? 'local-friend' : 'local-settler' }, env);
    const token = await createSession(player, env);
    return new Response(JSON.stringify({ token }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': cookie(request, 'redleaf_session', token, SESSION_MS / 1000) } });
  }
  if (url.pathname === '/auth/session' && request.method === 'GET') {
    if (url.searchParams.get('mode') !== 'register') {
      const current = cookieValue(request, 'redleaf_session');
      if (current) {
        try { await lookupSession(current, env); return popup(request, env, current); }
        catch (error) { if (!(error instanceof HttpError) || error.status !== 401) throw error; }
      }
    }
    return accountPage(request, env);
  }
  if (url.pathname === '/auth/github' && request.method === 'GET') {
    const current = cookieValue(request, 'redleaf_session');
    if (current) {
      try { await lookupSession(current, env); return popup(request, env, current); } catch (error) { if (!(error instanceof HttpError) || error.status !== 401) throw error; }
    }
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return popup(request, env, undefined, 'GitHub sign-in is awaiting deployment configuration.');
    const state = randomToken();
    const verifier = randomToken();
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM oauth_states WHERE expires_at <= ?').bind(now),
      env.DB.prepare('INSERT INTO oauth_states (state_hash, verifier, expires_at) VALUES (?, ?, ?)').bind(await hash(state), verifier, now + 600000),
    ]);
    const challengeBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const challenge = btoa(String.fromCharCode(...challengeBytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const target = new URL('https://github.com/login/oauth/authorize');
    target.search = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: `${url.origin}/auth/callback`, state, code_challenge: challenge, code_challenge_method: 'S256', scope: '', allow_signup: 'false' }).toString();
    return new Response(null, { status: 302, headers: { Location: target.href, 'Set-Cookie': cookie(request, 'redleaf_oauth', state, 600), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }
  if (url.pathname === '/auth/callback' && request.method === 'GET') {
    try {
      const state = url.searchParams.get('state');
      const code = url.searchParams.get('code');
      if (!state || !code || state !== cookieValue(request, 'redleaf_oauth')) throw new HttpError(400, 'Sign-in could not be verified. Please try again.');
      const saved = await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash = ? AND expires_at > ? RETURNING verifier').bind(await hash(state), Date.now()).first<{ verifier: string }>();
      if (!saved) throw new HttpError(400, 'Sign-in expired. Please try again.');
      const exchange = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'Redleaf' },
        body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: `${url.origin}/auth/callback`, code_verifier: saved.verifier }),
        signal: AbortSignal.timeout(15000),
      });
      const result = await exchange.json() as { access_token?: string; error?: string };
      if (!exchange.ok || !result.access_token) {
        // Return only documented error identifiers, never upstream response bodies or credentials.
        const code = result.error && ['incorrect_client_credentials', 'redirect_uri_mismatch', 'bad_verification_code', 'unverified_user_email'].includes(result.error) ? result.error : `http_${exchange.status}`;
        throw new HttpError(502, `GitHub authorization failed (${code}). Please try again.`);
      }
      const response = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${result.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'Redleaf' }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new HttpError(502, 'Could not verify your GitHub identity.');
      const identity = await response.json() as Identity;
      const player = await authorizeIdentity(identity, env);
      return popup(request, env, await createSession(player, env));
    } catch (error) { return popup(request, env, undefined, error instanceof HttpError ? error.message : 'Sign-in is temporarily unavailable. Please try again.'); }
  }
  return null;
}

export async function revokeSession(request: Request, env: Env): Promise<void> {
  const token = request.headers.get('Authorization')!.slice(7);
  await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').bind(await hash(token)).run();
}
