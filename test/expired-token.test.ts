import { afterAll, beforeAll, expect, it } from 'vitest';
import { callMcp, getToken, startServer } from './server';

// 60 seconds is the shortest lifetime the OAuth library allows, so this test really waits for a minute.
const LIFETIME_SECONDS = 60;
let server: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  server = await startServer({ ACCESS_TOKEN_SECONDS: String(LIFETIME_SECONDS) });
});
afterAll(() => server?.close());

it('refuses a token after it has expired', { timeout: 90_000 }, async () => {
  const { access_token, expires_in } = await getToken(server.fetch);
  expect(expires_in).toBe(LIFETIME_SECONDS);
  expect((await callMcp(server.fetch, access_token)).status).toBe(200);

  await new Promise((resolve) => setTimeout(resolve, (LIFETIME_SECONDS + 2) * 1000));

  const response = await callMcp(server.fetch, access_token);
  expect(response.status).toBe(401);
  expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"');
});
