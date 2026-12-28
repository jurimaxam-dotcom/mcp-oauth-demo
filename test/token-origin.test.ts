import { afterAll, beforeAll, expect, it } from 'vitest';
import { MCP_URL, ORIGIN, callMcp, getToken, startServer } from './server';

const REPORTS = `${ORIGIN}/reports`;
let server: Awaited<ReturnType<typeof startServer>>;
let otherDeployment: Awaited<ReturnType<typeof startServer>>;

beforeAll(async () => {
  [server, otherDeployment] = await Promise.all([startServer({ OTHER_RESOURCES: REPORTS }), startServer()]);
});
afterAll(() => Promise.all([server?.close(), otherDeployment?.close()]));

it('refuses a token that our own sign-in service issued for a different server', async () => {
  const forReports = await getToken(server.fetch, { resource: REPORTS });
  expect(forReports.resource).toBe(REPORTS);
  const response = await callMcp(server.fetch, forReports.access_token);
  expect(response.status).toBe(401);
  expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"');

  // Same service, same user, right audience: accepted. So it was the audience that made the difference.
  const forMcp = await getToken(server.fetch, { resource: MCP_URL });
  expect((await callMcp(server.fetch, forMcp.access_token)).status).toBe(200);
});

it('refuses a token from a different sign-in service', async () => {
  const { access_token } = await getToken(otherDeployment.fetch);
  expect((await callMcp(otherDeployment.fetch, access_token)).status).toBe(200);
  const response = await callMcp(server.fetch, access_token);
  expect(response.status).toBe(401);
  expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"');
});

it('refuses a token whose secret part was changed', async () => {
  const { access_token } = await getToken(server.fetch);
  const forged = access_token.slice(0, -1) + (access_token.endsWith('A') ? 'B' : 'A');
  expect((await callMcp(server.fetch, forged)).status).toBe(401);
});
