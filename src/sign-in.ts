import { AuthorizationError, CimdFetchError, OAuthAuthorizationServer } from '@cloudflare/workers-oauth-provider';
import { ACCESS_TOKEN_SECONDS, type AuthProps, ISSUER, MCP_RESOURCE, OTHER_RESOURCES, READ_SCOPE, isLoopback } from './config';
import { messagePage, signInPage } from './sign-in-page';

/** Stand-in for a real user directory. Replace the picker with your identity provider before going live. */
export const DEMO_USERS = [
  { id: 'nora', name: 'Nora', company: 'Fernhill Bikes' },
  { id: 'sam', name: 'Sam', company: 'Harbor Street Coffee' },
];

const SCOPES = [READ_SCOPE, 'offline_access'];

/** Issues the tokens. PKCE (S256), code and token storage, rotation and revocation are the library's job. */
export const authorizationServer = new OAuthAuthorizationServer<Env>({
  issuer: ISSUER,
  resources: [MCP_RESOURCE, ...OTHER_RESOURCES],
  defaultResource: MCP_RESOURCE,
  scopesSupported: SCOPES,
  accessTokenTTL: ACCESS_TOKEN_SECONDS,
  refreshTokenTTL: 7 * 24 * 60 * 60,
  // The library always adds a refresh token. Issue one only if the page said "stay signed in".
  tokenExchangeCallback: ({ scope }) => (scope.includes('offline_access') ? undefined : { refreshTokenTTL: 0 }),
  clientIdMetadataDocumentEnabled: true,
  // Local clients have no public https URL for a metadata document, so they register themselves.
  clientRegistrationEndpoint: `${ISSUER}/oauth/register`,
  clientRegistrationTTL: 24 * 60 * 60,
});

/** GET shows the account picker with the consent question, POST handles Allow or Deny. */
export async function authorize(request: Request, env: Env): Promise<Response> {
  if (env.DEMO_LOGIN !== 'enabled' || !isLoopback(ISSUER)) {
    return messagePage(503, 'The demo sign-in has no passwords, so it only runs on localhost. Connect a real identity provider first.');
  }
  const oauth = authorizationServer.getOAuthApi(env);
  try {
    if (request.method === 'GET') {
      const authRequest = await oauth.parseAuthRequest(request);
      // Clients may ask for anything; the page shows and the token gets only what this server offers.
      authRequest.scope = authRequest.scope.filter((scope) => SCOPES.includes(scope));
      const details = await oauth.describeConsent(authRequest);
      const consent = await oauth.beginConsent(authRequest);
      return signInPage(details, DEMO_USERS, consent);
    }
    if (request.method !== 'POST') return messagePage(405, 'Method not allowed.');

    const form = await request.formData();
    const handle = String(form.get('handle'));
    if (form.get('decision') !== 'allow') {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    const user = DEMO_USERS.find(({ id }) => id === form.get('user'));
    if (!user) return messagePage(400, 'Choose one of the demo accounts.');

    const approved = await oauth.approveConsent(request, handle);
    const props: AuthProps = { userId: user.id };
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request, // from storage, not from the form
      userId: user.id,
      metadata: {},
      scope: approved.request.scope,
      props,
    });
    approved.headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (error) {
    // Anyone can register a client, so an error sends nobody to a website on its own (RFC 9700, 4.11.2).
    // Apps on this computer still get the error; redirectTo is only set for a registered address.
    if (error instanceof AuthorizationError && error.redirectTo && isLoopback(error.redirectTo)) {
      return Response.redirect(error.redirectTo, 302);
    }
    if (error instanceof AuthorizationError) return messagePage(400, error.description);
    if (error instanceof CimdFetchError) return messagePage(400, 'This app could not be verified.');
    throw error;
  }
}
