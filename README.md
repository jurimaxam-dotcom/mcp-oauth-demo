# MCP server with OAuth sign-in and an interactive panel

A remote [MCP](https://modelcontextprotocol.io) server in TypeScript. Users sign in with OAuth, and each one can ask about **their own** invoices only. For chat clients that support MCP Apps, it includes a panel to filter and click through.

**This is a demo, not client work.** The companies, people and amounts are invented.

![Invoice panel with status filters, an invoice list and one invoice opened to show its line items](docs/panel.png)

<sub>The panel in the small test host from this repository, not in Claude.</sub>

## Try it

You need Node.js 22.19 or newer. No account and no API key. After the install, the demo runs entirely on your computer.

```bash
git clone https://github.com/jurimaxam-dotcom/mcp-oauth-demo.git && cd mcp-oauth-demo
npm install
npm start
```

Then, in a second terminal in the same folder:

```bash
npm run demo
```

This connects the official MCP client twice, as Nora and as Sam. Each signs in, reads their invoices and then asks for an invoice of the other:

```text
=== nora ===
  registered as a new OAuth client
  the server asked for a sign-in; signing in as "nora" (PKCE S256)
  received an access token, valid for 900 seconds
  connected
  ...
  get_invoice {"invoice_id":"INV-2001"}  -> refused
    You have no invoice INV-2001. list_invoices shows the ones you have.
```

To use your own MCP client, point it to `http://localhost:8787/mcp`. Use exactly this address: tokens are bound to it, so `127.0.0.1` does not work. Your browser opens this page, where you pick one of the two demo accounts:

<img src="docs/sign-in.png" width="420" alt="Sign-in page that names the requesting app, the permission and two demo accounts">

The page was tested in Chrome. It relies on a `Secure` cookie, which Safari may not store on `http://localhost`.

## What it shows

| Tool | Answers |
| --- | --- |
| `list_invoices` | Which invoices are open, overdue or paid? What was a customer billed? Opens the panel. |
| `get_invoice` | What is on this invoice? |
| `get_invoice_totals` | How much is open, overdue and paid in total? |

All tools are read-only. Inputs have limits, and a wrong input gets an answer the model can act on, such as `status must be one of: open, overdue, paid`.

```mermaid
sequenceDiagram
  participant C as MCP client
  participant M as MCP server (/mcp)
  participant A as Sign-in service
  C->>M: request without a token
  M-->>C: 401 and where to find the sign-in service
  C->>A: open sign-in page (PKCE challenge)
  A-->>C: code, after the user pressed Allow
  C->>A: code and PKCE verifier
  A-->>C: token for this server and this user
  C->>M: request with the token
  M-->>C: this user's invoices
```

Built with the official [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk), [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) and Cloudflare's [workers-oauth-provider](https://github.com/cloudflare/workers-oauth-provider). It runs in Cloudflare's local Workers runtime, with D1 (SQLite) for the invoices and KV for the sign-in data.

| File | Role |
| --- | --- |
| `src/mcp-endpoint.ts` | Checks the token, takes the user from it |
| `src/invoice-store.ts` | All database queries, always limited to that user |
| `src/mcp-server.ts` | The three tools and the panel resource |
| `src/sign-in.ts` | Sign-in and consent |
| `panel/` | The panel |

## Security decisions

- **The user comes from the token only.** No tool has an input for a user or account. The database class receives the user once, when it is created, and every query starts from that user's invoices.
- **Someone else's invoice looks like one that does not exist.** Both get the same answer, so nobody can find out which numbers are in use.
- **Tokens are valid for this server only.** A token that the same sign-in service issued for a different server is refused.
- **PKCE is mandatory for apps without a client secret**, and only with S256. Access tokens last 15 minutes. An app stays signed in, for up to 7 days, only if it asked for that and the sign-in page said so. The library stores tokens only as hashes.
- **The sign-in page names the app, where access goes and what it may do.** App names are shown as plain text because anyone can choose them.
- **Errors do not forward anyone to a website.** Any app can register itself, so a faulty sign-in request ends on an error page. Only apps on the same computer get the error sent back.
- **Client metadata documents are supported.** If an app identifies itself with an https address, the server fetches that address; private network addresses are blocked. The demo does not use this.
- **The demo sign-in has no passwords, so it cannot go online by accident.** It is off unless `npm start` turns it on, and it refuses to work on any address other than localhost.
- **The panel needs no network access.** It is a single HTML file, runs in the client's sandbox and loads data only through the MCP connection.

OAuth itself is not hand-written. The library covers codes, tokens, PKCE and expiry; this repository covers the consent page, the permission check and the separation of users.

## Tests

```bash
npm test                # about one minute: one test waits for a token to expire
npm run typecheck
npm run check:panel     # clicks through the panel; needs Google Chrome, rewrites the panel images
```

The tests run the real server with a real database and check, among other things:

- no token: 401, with metadata that leads to the sign-in service
- PKCE: missing, unhashed or wrong
- tokens: expired, from another sign-in service, for another server, tampered with, without the permission
- two users: neither sees anything of the other in lists, details, searches, totals, errors or overlapping requests

The checks for the missing sign-in, PKCE, tokens and user separation were also seen failing during development, each with the matching protection switched off in a copy.

## What it does not do

- **No real user accounts.** The account picker stands in for your identity provider (Google, Microsoft Entra, Auth0 and so on). `authorize()` in `src/sign-in.ts` is the place to connect one.
- **Not deployed.** The configuration is prepared for Cloudflare Workers and the bundle builds (`npm run build:worker`), but it has not run there.
- **No rate limits.** Anyone who can reach the server can register a client, which local clients need. Add limits before going online.
- **No write access**, no teams or roles, one currency, no paging beyond 50 invoices.
- **Not tested in a chat client.** It was tested with the official SDK client, and the panel in the test host from this repository.

To deploy it (not tried yet):

1. Connect an identity provider and set `PUBLIC_URL` in `wrangler.jsonc` to your https address.
2. Delete `migrations/0002_demo_data.sql`, or the invented invoices end up in your database.
3. Create the database with `npx wrangler d1 create mcp-oauth-demo` and add its `database_id` to `wrangler.jsonc`.
4. Apply the schema with `npx wrangler d1 migrations apply DB --remote`, then run `npm run build` and `npx wrangler deploy`.

## License

[MIT](LICENSE)
