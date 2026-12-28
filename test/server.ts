import { createTestHarness } from 'wrangler';
import { type Fetch, signInAs } from '../scripts/connect';

export const ORIGIN = 'http://localhost:8787';
export const MCP_URL = `${ORIGIN}/mcp`;
export const REDIRECT_URI = 'http://localhost:9876/callback';

/** Starts the real Worker in workerd with its own empty KV and a freshly seeded D1 database. */
export async function startServer(vars: Record<string, string> = {}) {
  const harness = createTestHarness({
    workers: [{ configPath: './wrangler.jsonc', vars: { DEMO_LOGIN: 'enabled', ...vars } }],
  });
  await harness.listen();
  await harness.getWorker().applyD1Migrations('DB');
  const fetch: Fetch = async (url, init) => (await harness.fetch(String(url), init as never)) as unknown as Response;
  return { fetch, close: () => harness.close() };
}

export const newVerifier = () => crypto.randomUUID() + crypto.randomUUID();

export async function s256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return Buffer.from(digest).toString('base64url');
}

export async function registerClient(fetch: Fetch, name = 'Test client'): Promise<string> {
  const response = await fetch(`${ORIGIN}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: 'none' }),
  });
  return ((await response.json()) as { client_id: string }).client_id;
}

export function authorizationUrl(params: Record<string, string>): URL {
  const url = new URL(`${ORIGIN}/authorize`);
  url.search = new URLSearchParams({
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: 'invoices:read',
    state: 'test-state',
    resource: MCP_URL,
    ...params,
  }).toString();
  return url;
}

export function exchangeCode(fetch: Fetch, params: Record<string, string>): Promise<Response> {
  return fetch(`${ORIGIN}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', redirect_uri: REDIRECT_URI, ...params }).toString(),
  });
}

/** Runs the whole sign-in without the SDK, so tests can bend single parameters. */
export async function getToken(fetch: Fetch, { user = 'nora', scope = 'invoices:read', resource = MCP_URL } = {}) {
  const clientId = await registerClient(fetch);
  const verifier = newVerifier();
  const callback = await signInAs(
    user,
    authorizationUrl({ client_id: clientId, scope, resource, code_challenge: await s256(verifier), code_challenge_method: 'S256' }),
    fetch,
  );
  const response = await exchangeCode(fetch, {
    client_id: clientId,
    code: callback.searchParams.get('code')!,
    code_verifier: verifier,
    resource,
  });
  if (response.status !== 200) throw new Error(`Token endpoint answered ${response.status}: ${await response.text()}`);
  return (await response.json()) as { access_token: string; scope: string; resource: string; expires_in: number };
}

/** Lists the tools with the given token; the smallest request that needs a valid sign-in. */
export function callMcp(fetch: Fetch, token?: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(MCP_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
}
