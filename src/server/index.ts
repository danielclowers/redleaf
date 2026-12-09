import { codeAdministration, configureAccount } from './accounts';
import { administration, contribute, overview, postMessage, presence, visit } from './fellowship';
import { authenticate, authRoute, revokeSession } from './auth';
import { acquire, getSnapshot, sync } from './persistence';
import { bodyJson, HttpError, json, type Env } from './types';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = new URL(env.FRONTEND_URL).origin;
    const requestOrigin = request.headers.get('Origin');
    let response: Response;
    try {
      if (requestOrigin && requestOrigin !== origin && !(requestOrigin === new URL(request.url).origin && ['/auth/login', '/auth/register'].includes(new URL(request.url).pathname))) throw new HttpError(403, 'This origin is not allowed.');
      if (request.method === 'OPTIONS') {
        response = new Response(null, { status: 204, headers: { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Redleaf-Client', 'Access-Control-Max-Age': '600' } });
      } else {
        const path = new URL(request.url).pathname;
        const auth = await authRoute(request, env);
        if (auth) response = auth;
        else if (path === '/health' && request.method === 'GET') {
          await env.DB.prepare('SELECT player_id FROM saves LIMIT 1').first();
          response = json({ ok: true, version: '0.1.0', authenticationConfigured: Boolean(env.AUTH_PEPPER || (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET)), passwordAuthenticationConfigured: Boolean(env.AUTH_PEPPER) });
        } else if (path.startsWith('/api/')) {
          const player = await authenticate(request, env);
          if (request.headers.get('X-Redleaf-Client') !== '2' && path !== '/api/logout') throw new HttpError(426, 'A Redleaf update is ready. Refresh this page to continue; your progress is preserved.', 'CLIENT_UPDATE');
          if (request.method === 'POST' && requestOrigin !== origin) throw new HttpError(403, 'An allowed Origin is required.');
          if (path === '/api/state' && request.method === 'GET') response = json(await getSnapshot(env, player));
          else if (path === '/api/acquire' && request.method === 'POST') response = json(await acquire(env, player, await bodyJson(request)));
          else if (path === '/api/sync' && request.method === 'POST') response = json(await sync(env, player, await bodyJson(request)));
          else if (path === '/api/account' && request.method === 'GET') response = json({ name: player.name, hasPassword: Boolean(await env.DB.prepare('SELECT player_id FROM credentials WHERE player_id = ?').bind(player.id).first()) });
          else if (path === '/api/account' && request.method === 'POST') response = json({ player: await configureAccount(env, player, request, await bodyJson(request)) });
          else if (path === '/api/fellowship/codes' && ['GET', 'POST'].includes(request.method)) response = json(await codeAdministration(env, player, request.method === 'POST' ? await bodyJson(request) : undefined));
          else if (path === '/api/fellowship' && request.method === 'GET') response = json(await overview(env, player));
          else if (path === '/api/fellowship/presence' && request.method === 'POST') response = json(await presence(env, player, await bodyJson(request)));
          else if (path === '/api/fellowship/contribute' && request.method === 'POST') response = json(await contribute(env, player, await bodyJson(request)));
          else if (path === '/api/fellowship/messages' && request.method === 'POST') response = json(await postMessage(env, player, await bodyJson(request)));
          else if (path.startsWith('/api/fellowship/visit/') && request.method === 'GET') response = json(await visit(env, player, path.slice('/api/fellowship/visit/'.length)));
          else if (path === '/api/fellowship/admin' && ['GET', 'POST'].includes(request.method)) response = json(await administration(env, player, request.method === 'POST' ? await bodyJson(request) : undefined));
          else if (path === '/api/logout' && request.method === 'POST') {
            // Pausing is an explicit sequenced request before logout; revocation never fences a different device.
            await revokeSession(request, env);
            response = json({ ok: true });
          } else throw new HttpError(404, 'Not found.');
        } else throw new HttpError(404, 'Not found.');
      }
    } catch (error) {
      response = error instanceof HttpError ? json({ error: error.message, code: error.code, ...error.details }, error.status) : json({ error: 'The server could not complete this request. Your last confirmed save is preserved.', code: 'SERVER_ERROR' }, 500);
    }
    const secured = new Response(response.body, response);
    secured.headers.set('X-Content-Type-Options', 'nosniff');
    secured.headers.set('Referrer-Policy', 'no-referrer');
    secured.headers.set('Cache-Control', 'no-store');
    if (requestOrigin === origin) {
      secured.headers.set('Access-Control-Allow-Origin', origin);
      secured.headers.set('Vary', 'Origin');
      if (['/auth/resume', '/auth/development', '/auth/login', '/auth/register'].includes(new URL(request.url).pathname)) secured.headers.set('Access-Control-Allow-Credentials', 'true');
    }
    return secured;
  },
};
