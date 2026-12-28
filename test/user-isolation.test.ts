import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectAs } from '../scripts/connect';
import { MCP_URL, startServer } from './server';

const NORA = { ids: ['INV-1001', 'INV-1002', 'INV-1003', 'INV-1004', 'INV-1005', 'INV-1006', 'INV-1007', 'INV-1008', 'INV-1009'], customers: ['Alder', 'Millbrook', 'Oakline', 'Juniper', 'Tidewater'] };
const SAM = { ids: ['INV-2001', 'INV-2002', 'INV-2003', 'INV-2004', 'INV-2005', 'INV-2006'], customers: ['Pinecrest', 'Lantern', 'Copperfield', 'Quayside'] };

let server: Awaited<ReturnType<typeof startServer>>;
const clients: Record<string, Client> = {};
beforeAll(async () => {
  server = await startServer();
  for (const user of ['nora', 'sam']) {
    clients[user] = (await connectAs(user, new URL(MCP_URL), { fetch: server.fetch })).client;
  }
});
afterAll(async () => {
  await Promise.all(Object.values(clients).map((client) => client.close()));
  await server?.close();
});

describe.each([
  { user: 'nora', own: NORA, other: SAM, paid: { count: 3, total_cents: 387_000 } },
  { user: 'sam', own: SAM, other: NORA, paid: { count: 2, total_cents: 77_200 } },
])('$user', ({ user, own, other, paid }) => {
  const call = (name: string, args: Record<string, unknown> = {}) => clients[user]!.callTool({ name, arguments: args });

  it('sees all own invoices and nobody else’s, in text and in the data for the panel', async () => {
    const result = await call('list_invoices', { limit: 50 });
    const { invoices, matches } = result.structuredContent as { invoices: { id: string }[]; matches: number };
    expect(invoices.map(({ id }) => id).sort()).toEqual(own.ids);
    expect(matches).toBe(own.ids.length);
    const everything = JSON.stringify(result);
    for (const text of [...other.ids, ...other.customers]) expect(everything).not.toContain(text);
  });

  it('gets the same answer for a foreign invoice as for one that does not exist', async () => {
    const missing = await call('get_invoice', { invoice_id: 'INV-9999' });
    expect(missing.isError).toBe(true);
    for (const id of other.ids) {
      const foreign = await call('get_invoice', { invoice_id: id });
      expect(JSON.stringify(foreign).replaceAll(id, 'INV-9999')).toBe(JSON.stringify(missing));
    }
  });

  it('finds nothing when searching for a foreign customer', async () => {
    for (const customer of [...other.customers, "' OR 1=1 --"]) {
      const result = await call('list_invoices', { customer });
      expect(result.structuredContent).toMatchObject({ invoices: [], matches: 0 });
    }
  });

  it('gets totals over own invoices only', async () => {
    const { totals } = (await call('get_invoice_totals')).structuredContent as { totals: { status: string; count: number }[] };
    expect(totals.reduce((sum, { count }) => sum + count, 0)).toBe(own.ids.length);
    expect(totals.find(({ status }) => status === 'paid')).toMatchObject(paid);
  });

  it('cannot name another user in the input', async () => {
    const result = await call('list_invoices', { limit: 50, user: 'x', owner_id: user === 'nora' ? 'sam' : 'nora' });
    for (const text of [...other.ids, ...other.customers]) expect(JSON.stringify(result)).not.toContain(text);
  });
});

it('keeps two users apart when their requests overlap', async () => {
  const results = await Promise.all(
    Array.from({ length: 20 }, async (_, i) => {
      const user = i % 2 ? 'nora' : 'sam';
      return { user, text: JSON.stringify(await clients[user]!.callTool({ name: 'list_invoices', arguments: {} })) };
    }),
  );
  for (const { user, text } of results) {
    expect(text).toContain(user === 'nora' ? 'INV-1001' : 'INV-2001');
    expect(text).not.toContain(user === 'nora' ? 'INV-2' : 'INV-1');
  }
});
