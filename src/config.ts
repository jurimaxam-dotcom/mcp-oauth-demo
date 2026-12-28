import { env } from 'cloudflare:workers';

/** Origin of this deployment, without a trailing slash. */
export const ISSUER = new URL(env.PUBLIC_URL).origin;

/** The MCP endpoint. Its URL is also the audience every accepted token must carry. */
export const MCP_RESOURCE = `${ISSUER}/mcp`;

export const OTHER_RESOURCES = env.OTHER_RESOURCES.split(',')
  .map((url) => url.trim())
  .filter(Boolean);

export const ACCESS_TOKEN_SECONDS = Number(env.ACCESS_TOKEN_SECONDS);

export const READ_SCOPE = 'invoices:read';

/** What the sign-in service stores with a grant and the MCP server gets back with a valid token. */
export interface AuthProps {
  userId: string;
}

export function isLoopback(url: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
}
