import { authorizationServer, authorize } from './sign-in';
import { mcpEndpoint } from './mcp-endpoint';
import { MCP_RESOURCE } from './config';

const RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource';

/**
 * One Worker with two separate roles:
 *  - the MCP server (resource server) under /mcp, which only accepts tokens issued for it
 *  - the sign-in service (authorization server) for everything else
 */
export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    if (pathname === '/mcp' || pathname.startsWith('/mcp/') || pathname.startsWith(RESOURCE_METADATA_PATH)) {
      return mcpEndpoint.fetch(request, env, ctx);
    }
    if (pathname === '/authorize') return authorize(request, env);
    if (pathname === '/') {
      return new Response(`MCP OAuth demo. Connect an MCP client to ${MCP_RESOURCE}\n`);
    }
    return authorizationServer.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
