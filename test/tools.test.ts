import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connectAs, textOf } from '../scripts/connect';
import { MCP_URL, ORIGIN, startServer } from './server';

let server: Awaited<ReturnType<typeof startServer>>;
let client: Client;
beforeAll(async () => {
  server = await startServer();
  ({ client } = await connectAs('nora', new URL(MCP_URL), { fetch: server.fetch }));
});
afterAll(async () => {
  await client?.close();
  await server?.close();
});

it('offers only read-only tools, each with a description for every input', async () => {
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name)).toEqual(['list_invoices', 'get_invoice', 'get_invoice_totals']);
  for (const tool of tools) {
    expect(tool.annotations?.readOnlyHint).toBe(true);
    for (const input of Object.values(tool.inputSchema.properties ?? {})) expect(input).toHaveProperty('description');
  }
});

it('ships the panel as one self-contained HTML file', async () => {
  const { tools } = await client.listTools();
  const uri = (tools[0]!._meta as { ui: { resourceUri: string } }).ui.resourceUri;
  const { contents } = await client.readResource({ uri });
  expect(contents[0]).toMatchObject({ uri, mimeType: 'text/html;profile=mcp-app' });
  const html = (contents[0] as { text: string }).text;
  expect(html).toContain('id="rows"');
  expect(html).not.toMatch(/<(script|link)[^>]+(src|href)=/);
});

it('filters by status and customer and respects the limit', async () => {
  const list = async (args: Record<string, unknown>) =>
    (await client.callTool({ name: 'list_invoices', arguments: args })).structuredContent as { invoices: { id: string; status: string }[]; matches: number };
  expect((await list({ status: 'overdue' })).invoices.map(({ id }) => id)).toEqual(['INV-1004', 'INV-1003']);
  expect((await list({ customer: 'juniper' })).invoices.map(({ id }) => id)).toEqual(['INV-1009', 'INV-1004']);
  const limited = await list({ limit: 2 });
  expect(limited.invoices).toHaveLength(2);
  expect(limited.matches).toBe(9);
});

it('returns the line items of an own invoice', async () => {
  const result = await client.callTool({ name: 'get_invoice', arguments: { invoice_id: 'INV-1001' } });
  expect(result.structuredContent).toMatchObject({
    total_cents: 187_000,
    lines: [
      { description: 'Touring bike, 54 cm', quantity: 2, unit_cents: 89_000 },
      { description: 'Assembly', quantity: 2, unit_cents: 4_500 },
    ],
  });
});

it.each([
  ['list_invoices', { status: 'late' }, 'status must be one of: open, overdue, paid'],
  ['list_invoices', { limit: 500 }, 'limit must be a whole number from 1 to 50'],
  ['list_invoices', { limit: 'many' }, 'limit must be a whole number from 1 to 50'],
  ['list_invoices', { customer: 'x'.repeat(81) }, 'customer must be at most 80 characters'],
  ['get_invoice', {}, 'invoice_id is required and looks like INV-1001'],
  ['get_invoice', { invoice_id: '1 OR 1=1' }, 'invoice_id must look like INV-1001'],
])('%s %j explains what is wrong', async (name, args, expected) => {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).toBe(true);
  expect(textOf(result as never)).toContain(expected);
});

it('refuses oversized requests', async () => {
  const { accessToken } = await connectAs('nora', new URL(MCP_URL), { fetch: server.fetch });
  const response = await server.fetch(MCP_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'x'.repeat(70_000) } }),
  });
  expect(response.status).toBe(413);
});

it('keeps the password-free sign-in closed unless it is switched on, and always closed off localhost', async () => {
  const [byDefault, deployed] = await Promise.all([
    startServer({ DEMO_LOGIN: 'disabled' }),
    startServer({ PUBLIC_URL: 'https://invoices.example.com' }),
  ]);
  try {
    expect((await byDefault.fetch(`${ORIGIN}/authorize`)).status).toBe(503);
    expect((await deployed.fetch('https://invoices.example.com/authorize')).status).toBe(503);
  } finally {
    await Promise.all([byDefault.close(), deployed.close()]);
  }
});
