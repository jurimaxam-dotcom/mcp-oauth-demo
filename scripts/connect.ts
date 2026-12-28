import { Client, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client';
import type { OAuthClientProvider, OAuthDiscoveryState, StoredOAuthClientInformation, StoredOAuthTokens } from '@modelcontextprotocol/client';

export type Fetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

const REDIRECT_URI = 'http://localhost:9876/callback';

/** Does what a person does in the browser: open the sign-in page, choose an account, press Allow. Returns the callback URL. */
export async function signInAs(user: string, authorizationUrl: URL, fetch: Fetch): Promise<URL> {
  const page = await fetch(authorizationUrl, { redirect: 'manual' });
  if (page.status !== 200) throw new Error(`Sign-in page answered ${page.status}`);
  const cookie = page.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
  const handle = /name="handle" value="([^"]+)"/.exec(await page.text())![1]!;
  const response = await fetch(authorizationUrl, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ handle, user, decision: 'allow' }).toString(),
  });
  const location = response.headers.get('location');
  if (response.status !== 302 || !location) throw new Error(`Sign-in answered ${response.status}`);
  return new URL(location);
}

/** Connects the official MCP SDK client. Discovery, registration, PKCE and the code exchange are the SDK's work. */
export async function connectAs(user: string, serverUrl: URL, options: { fetch?: Fetch; log?: (line: string) => void } = {}) {
  const fetch: Fetch = options.fetch ?? globalThis.fetch;
  const log = options.log ?? (() => {});
  let registration: StoredOAuthClientInformation | undefined;
  let tokens: StoredOAuthTokens | undefined;
  let discovery: OAuthDiscoveryState | undefined;
  let verifier = '';
  let callback: URL | undefined;

  const authProvider: OAuthClientProvider = {
    redirectUrl: REDIRECT_URI,
    clientMetadata: {
      client_name: 'Demo client',
      redirect_uris: [REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    clientInformation: () => registration,
    saveClientInformation: (information) => {
      registration = information;
      log('registered as a new OAuth client');
    },
    tokens: () => tokens,
    saveTokens: (next) => {
      tokens = next;
      log(`received an access token, valid for ${next.expires_in} seconds`);
    },
    saveDiscoveryState: (state) => {
      discovery = state;
    },
    discoveryState: () => discovery,
    saveCodeVerifier: (value) => {
      verifier = value;
    },
    codeVerifier: () => verifier,
    redirectToAuthorization: async (url) => {
      log(`the server asked for a sign-in; signing in as "${user}" (PKCE ${url.searchParams.get('code_challenge_method')})`);
      callback = await signInAs(user, url, fetch);
    },
  };

  const newTransport = () => new StreamableHTTPClientTransport(serverUrl, { authProvider, fetch });
  const newClient = () => new Client({ name: 'demo-client', version: '1.0.0' });

  const first = newTransport();
  try {
    await newClient().connect(first);
    throw new Error('The server accepted a client without a token');
  } catch (error) {
    if (!(error instanceof UnauthorizedError) || !callback) throw error;
  }
  await first.finishAuth(callback.searchParams);

  const client = newClient();
  await client.connect(newTransport());
  log('connected');
  return { client, accessToken: tokens!.access_token };
}

export function textOf(result: { content: { type: string; text?: string }[] }): string {
  return result.content.map((item) => item.text ?? '').join('\n');
}
