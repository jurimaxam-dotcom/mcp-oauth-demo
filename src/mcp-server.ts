import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import panelHtml from '../dist/panel/index.html';
import type { InvoiceStore } from './invoice-store';
import { type Invoice, STATUSES } from './invoice-types';

const PANEL_URI = 'ui://invoices/panel.html';
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const usd = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

const invoiceShape = {
  id: z.string(),
  customer: z.string(),
  status: z.enum(STATUSES),
  issued_on: z.string(),
  due_on: z.string(),
  paid_on: z.string().nullable(),
  total_cents: z.number().int().describe('Total in US cents'),
};
const totalsShape = z.array(z.object({ status: z.enum(STATUSES), count: z.number().int(), total_cents: z.number().int() }));

const describe = (invoice: Invoice) =>
  `${invoice.id} | ${invoice.customer} | ${usd(invoice.total_cents)} | ${invoice.status} | ` +
  (invoice.paid_on ? `paid ${invoice.paid_on}` : `due ${invoice.due_on}`);

/** The tools of one signed-in user. No tool takes a user or account as input. */
export function buildMcpServer(store: InvoiceStore): McpServer {
  const server = new McpServer(
    { name: 'mcp-oauth-demo', version: '1.0.0' },
    { instructions: 'Read-only access to the invoices of the signed-in user. Amounts are US dollars. All data is invented.' },
  );

  registerAppTool(
    server,
    'list_invoices',
    {
      title: 'List invoices',
      description:
        "Lists the signed-in user's invoices, latest due date first, and opens them in an interactive panel. " +
        'Use it for questions about several invoices, such as which ones are overdue or what a customer was billed. ' +
        'For line items use get_invoice; for totals alone use get_invoice_totals.',
      inputSchema: z.object({
        status: z
          .enum(STATUSES, { error: `status must be one of: ${STATUSES.join(', ')}. Leave it out for all invoices.` })
          .optional()
          .describe('Only invoices with this status. "open" is unpaid and not yet due, "overdue" is unpaid and past its due date.'),
        customer: z
          .string({ error: 'customer must be text.' })
          .trim()
          .min(1, 'customer must not be empty. Leave it out for all customers.')
          .max(80, 'customer must be at most 80 characters.')
          .optional()
          .describe('Only customers whose name contains this text; upper and lower case do not matter.'),
        limit: z
          .number({ error: 'limit must be a whole number from 1 to 50.' })
          .int('limit must be a whole number from 1 to 50.')
          .min(1, 'limit must be a whole number from 1 to 50.')
          .max(50, 'limit must be a whole number from 1 to 50.')
          .default(20)
          .describe('How many invoices to return, 1 to 50.'),
      }),
      outputSchema: z.object({
        invoices: z.array(z.object(invoiceShape)),
        matches: z.number().int().describe('Invoices that match the filter, including those beyond the limit'),
        totals: totalsShape.describe('Totals over all invoices of the user, regardless of the filter'),
      }),
      annotations: READ_ONLY,
      _meta: { ui: { resourceUri: PANEL_URI } },
    },
    async (filter) => {
      const [{ invoices, matches }, totals] = await Promise.all([store.list(filter), store.totals()]);
      const heading = matches === 0 ? 'No invoices match.' : `${invoices.length} of ${matches} matching invoices:`;
      return {
        content: [{ type: 'text', text: [heading, ...invoices.map(describe)].join('\n') }],
        structuredContent: { invoices, matches, totals },
      };
    },
  );

  server.registerTool(
    'get_invoice',
    {
      title: 'Get invoice',
      description: "Returns one of the signed-in user's invoices with its line items. Get the ID from list_invoices.",
      inputSchema: z.object({
        invoice_id: z
          .string({ error: 'invoice_id is required and looks like INV-1001. list_invoices returns the IDs.' })
          .regex(/^INV-\d{4}$/, 'invoice_id must look like INV-1001. list_invoices returns the IDs.')
          .describe('Invoice ID, for example INV-1001.'),
      }),
      outputSchema: z.object({
        ...invoiceShape,
        lines: z.array(z.object({ description: z.string(), quantity: z.number().int(), unit_cents: z.number().int() })),
      }),
      annotations: READ_ONLY,
    },
    async ({ invoice_id }) => {
      const invoice = await store.get(invoice_id);
      if (!invoice) {
        // Same answer for "does not exist" and "belongs to someone else": the difference would leak which IDs are in use.
        return {
          isError: true,
          content: [{ type: 'text', text: `You have no invoice ${invoice_id}. list_invoices shows the ones you have.` }],
        };
      }
      const lines = invoice.lines.map((line) => `- ${line.quantity} x ${line.description} at ${usd(line.unit_cents)}`);
      return {
        content: [{ type: 'text', text: [describe(invoice), ...lines].join('\n') }],
        structuredContent: { ...invoice },
      };
    },
  );

  server.registerTool(
    'get_invoice_totals',
    {
      title: 'Get invoice totals',
      description: "Returns count and sum of the signed-in user's invoices per status: open, overdue and paid.",
      inputSchema: z.object({}),
      outputSchema: z.object({ totals: totalsShape }),
      annotations: READ_ONLY,
    },
    async () => {
      const totals = await store.totals();
      return {
        content: [{ type: 'text', text: totals.map((t) => `${t.status}: ${usd(t.total_cents)} (${t.count})`).join('\n') }],
        structuredContent: { totals },
      };
    },
  );

  registerAppResource(server, 'Invoice panel', PANEL_URI, { description: 'Interactive invoice list' }, async () => ({
    contents: [{ uri: PANEL_URI, mimeType: RESOURCE_MIME_TYPE, text: panelHtml }],
  }));

  return server;
}
