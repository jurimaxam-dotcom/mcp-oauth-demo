import { OAuthResourceServer, insufficientScope } from '@cloudflare/workers-oauth-provider';
import { createMcpHandler, originValidationResponse } from '@modelcontextprotocol/server';
import { type AuthProps, ISSUER, MCP_RESOURCE, READ_SCOPE } from './config';
import { InvoiceStore } from './invoice-store';
import { buildMcpServer } from './mcp-server';
import { authorizationServer } from './sign-in';

const MAX_REQUEST_BYTES = 64 * 1024;
const ALLOWED_ORIGIN_HOSTS = [new URL(ISSUER).hostname, 'localhost', '127.0.0.1', '[::1]'];

/**
 * Publishes the RFC 9728 metadata, answers requests without a valid token with 401, and calls the
 * handler only for a token that was issued by our sign-in service for exactly this endpoint.
 */
export const mcpEndpoint = new OAuthResourceServer<Env, AuthProps>({
  resourceMetadata: {
    resource: MCP_RESOURCE,
    authorization_servers: [ISSUER],
    resource_name: 'Invoices (demo)',
  },
  requiredScopes: [READ_SCOPE],
  validateToken: (env) => (resource, token) => authorizationServer.validateToken(resource, token, env),
  handler: {
    fetch(request, env, ctx) {
      // Browsers send Origin; a page on another site must not reach this server.
      const rejected = originValidationResponse(request, ALLOWED_ORIGIN_HOSTS);
      if (rejected) return rejected;

      // The library advertises the scope, enforcing it is up to us.
      if (!ctx.auth.scope.includes(READ_SCOPE)) return insufficientScope(ctx.auth, [READ_SCOPE]);

      // The user comes from the verified token and nowhere else. Each request gets its own server
      // and its own store, so there is no shared state in which two users could meet.
      const invoices = new InvoiceStore(env.DB, ctx.props.userId);
      const handler = createMcpHandler(() => buildMcpServer(invoices), { maxRequestBodySize: MAX_REQUEST_BYTES });
      return handler.fetch(request);
    },
  },
});
