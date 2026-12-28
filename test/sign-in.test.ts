import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signInAs } from '../scripts/connect';
import { MCP_URL, ORIGIN, REDIRECT_URI, authorizationUrl, callMcp, exchangeCode, getToken, newVerifier, registerClient, s256, startServer } from './server';

let server: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  server = await startServer();
});
afterAll(() => server?.close());

describe('without a sign-in', () => {
  it.each(['GET', 'POST'])('answers %s /mcp with 401 and leads the client to the sign-in service', async (method) => {
    const response = method === 'GET' ? await server.fetch(MCP_URL) : await callMcp(server.fetch);
    expect(response.status).toBe(401);
    const challenge = response.headers.get('www-authenticate')!;
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain('scope="invoices:read"');

    const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)![1]!;
    expect(metadataUrl).toBe(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`);
    const resource = (await (await server.fetch(metadataUrl)).json()) as Record<string, unknown>;
    expect(resource).toMatchObject({ resource: MCP_URL, authorization_servers: [ORIGIN], scopes_supported: ['invoices:read'] });

    const service = (await (await server.fetch(`${ORIGIN}/.well-known/oauth-authorization-server`)).json()) as Record<string, unknown>;
    expect(service).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/authorize`,
      token_endpoint: `${ORIGIN}/oauth/token`,
      code_challenge_methods_supported: ['S256'],
    });
  });
});

describe('PKCE', () => {
  it('sends the client away when it brings no code challenge', async () => {
    const response = await server.fetch(authorizationUrl({ client_id: await registerClient(server.fetch) }), { redirect: 'manual' });
    expect(response.status).toBe(302);
    const target = new URL(response.headers.get('location')!);
    expect(target.searchParams.get('error')).toBe('invalid_request');
    expect(target.searchParams.has('code')).toBe(false);
  });

  it('refuses the unhashed "plain" method', async () => {
    const response = await server.fetch(
      authorizationUrl({ client_id: await registerClient(server.fetch), code_challenge: newVerifier(), code_challenge_method: 'plain' }),
      { redirect: 'manual' },
    );
    expect(new URL(response.headers.get('location')!).searchParams.get('error')).toBe('invalid_request');
  });

  it.each([
    ['a wrong verifier', { code_verifier: newVerifier() }],
    ['no verifier', {}],
  ])('gives no token for a stolen code with %s', async (_, stolen) => {
    const clientId = await registerClient(server.fetch);
    const url = authorizationUrl({ client_id: clientId, code_challenge: await s256(newVerifier()), code_challenge_method: 'S256' });
    const code = (await signInAs('nora', url, server.fetch)).searchParams.get('code')!;
    const response = await exchangeCode(server.fetch, { client_id: clientId, code, ...stolen } as Record<string, string>);
    expect(response.status).toBe(400);
    expect(await response.json()).not.toHaveProperty('access_token');
  });
});

describe('sign-in page', () => {
  const challenge = { code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256' };

  it('shows a client name as text, never as markup', async () => {
    const clientId = await registerClient(server.fetch, '<img src=x onerror=alert(1)>');
    const html = await (await server.fetch(authorizationUrl({ client_id: clientId, ...challenge }))).text();
    expect(html).not.toContain('<img');
    expect(html).toContain('&#60;img');
  });

  it('refuses a form that was not opened in the same browser', async () => {
    const url = authorizationUrl({ client_id: await registerClient(server.fetch), ...challenge });
    const handle = /name="handle" value="([^"]+)"/.exec(await (await server.fetch(url)).text())![1]!;
    const response = await server.fetch(url, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, // no cookie
      body: new URLSearchParams({ handle, user: 'nora', decision: 'allow' }).toString(),
    });
    expect(response.status).toBe(400);
  });

  it('does not redirect to an address the client never registered', async () => {
    const url = authorizationUrl({ client_id: await registerClient(server.fetch), ...challenge, redirect_uri: 'https://evil.example/callback' });
    const response = await server.fetch(url, { redirect: 'manual' });
    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
  });

  it('does not forward a faulty request to a foreign website on its own', async () => {
    const redirect_uri = 'https://app.example/callback';
    const registration = await server.fetch(`${ORIGIN}/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Website', redirect_uris: [redirect_uri], token_endpoint_auth_method: 'none' }),
    });
    const { client_id } = (await registration.json()) as { client_id: string };
    const response = await server.fetch(authorizationUrl({ client_id, redirect_uri }), { redirect: 'manual' }); // no PKCE
    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
  });

  it('returns access_denied when the user presses Deny', async () => {
    const url = authorizationUrl({ client_id: await registerClient(server.fetch), ...challenge });
    const page = await server.fetch(url);
    const cookie = page.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
    const handle = /name="handle" value="([^"]+)"/.exec(await page.text())![1]!;
    const response = await server.fetch(url, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ handle, user: 'nora', decision: 'deny' }).toString(),
    });
    const target = new URL(response.headers.get('location')!);
    expect(target.origin + target.pathname).toBe(REDIRECT_URI);
    expect(target.searchParams.get('error')).toBe('access_denied');
  });
});

describe('access to /mcp', () => {
  it('accepts a valid token', async () => {
    const { access_token } = await getToken(server.fetch);
    expect((await callMcp(server.fetch, access_token)).status).toBe(200);
  });

  it('answers 403 and names the scope when the token lacks it', async () => {
    const { access_token } = await getToken(server.fetch, { scope: 'offline_access' });
    const response = await callMcp(server.fetch, access_token);
    expect(response.status).toBe(403);
    expect(response.headers.get('www-authenticate')).toMatch(/error="insufficient_scope".*scope="invoices:read"/);
  });

  it('never grants a permission this server does not offer', async () => {
    const { scope } = await getToken(server.fetch, { scope: 'invoices:read invoices:write' });
    expect(scope).toBe('invoices:read');
  });

  it('lets a client stay signed in only when the page said so', async () => {
    expect(await getToken(server.fetch)).not.toHaveProperty('refresh_token');
    expect(await getToken(server.fetch, { scope: 'invoices:read offline_access' })).toHaveProperty('refresh_token');
  });

  it('refuses requests from pages on other sites', async () => {
    const { access_token } = await getToken(server.fetch);
    expect((await callMcp(server.fetch, access_token, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await callMcp(server.fetch, access_token, { origin: 'http://localhost:6274' })).status).toBe(200);
  });
});
