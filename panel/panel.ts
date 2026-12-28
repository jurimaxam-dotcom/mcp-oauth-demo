import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import type { Invoice, InvoiceLine, Status, StatusTotal } from '../src/invoice-types';

type ListResult = { invoices: Invoice[]; matches: number; totals: StatusTotal[] };
type ToolResult = Awaited<ReturnType<App['callServerTool']>>;

const FILTERS: { label: string; status?: Status }[] = [
  { label: 'All' },
  { label: 'Open', status: 'open' },
  { label: 'Overdue', status: 'overdue' },
  { label: 'Paid', status: 'paid' },
];

const filters = document.getElementById('filters')!;
const rows = document.getElementById('rows')!;
const message = document.getElementById('message')!;
const app = new App({ name: 'Invoice panel', version: '1.0.0' });

let filter: { status?: Status; customer?: string; limit?: number } = {};
let latestRequest = 0;

const usd = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** Customer names are data: they only ever become text nodes, never markup. */
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

function errorText(result: ToolResult): string {
  const first = result.content.find((item) => item.type === 'text');
  return first?.type === 'text' ? first.text : 'The server returned an error.';
}

function showResult(result: ToolResult) {
  if (result.isError) {
    message.textContent = errorText(result);
    return;
  }
  const { invoices, matches, totals } = result.structuredContent as ListResult;
  renderFilters(totals);
  rows.replaceChildren(...invoices.map(invoiceRow));
  message.textContent =
    matches === 0 ? 'No invoices match.' : matches > invoices.length ? `Showing ${invoices.length} of ${matches} invoices.` : '';
}

function renderFilters(totals: StatusTotal[]) {
  filters.replaceChildren(
    ...FILTERS.map(({ label, status }) => {
      const relevant = totals.filter((total) => !status || total.status === status);
      const count = relevant.reduce((sum, total) => sum + total.count, 0);
      const cents = relevant.reduce((sum, total) => sum + total.total_cents, 0);
      const button = element('button', '', element('span', '', `${label} (${count})`), element('strong', '', usd(cents)));
      button.setAttribute('aria-pressed', String(filter.status === status));
      button.addEventListener('click', () => load({ ...filter, status }));
      return button;
    }),
  );
}

function invoiceRow(invoice: Invoice) {
  const toggle = element('button', '', invoice.id);
  toggle.setAttribute('aria-expanded', 'false');
  const row = element(
    'tr',
    'invoice',
    element('td', '', toggle),
    element('td', '', invoice.customer),
    element('td', invoice.status, invoice.status),
    element('td', 'date', invoice.due_on),
    element('td', 'amount', usd(invoice.total_cents)),
  );
  let details: HTMLTableRowElement | undefined;
  row.addEventListener('click', async () => {
    if (details) {
      details.remove();
      details = undefined;
      toggle.setAttribute('aria-expanded', 'false');
      return;
    }
    const cell = element('td', '', 'Loading line items…');
    cell.colSpan = 5;
    details = element('tr', 'lines', cell);
    row.after(details);
    toggle.setAttribute('aria-expanded', 'true');
    try {
      const result = await app.callServerTool({ name: 'get_invoice', arguments: { invoice_id: invoice.id } });
      if (result.isError) cell.textContent = errorText(result);
      else cell.replaceChildren(lineTable((result.structuredContent as { lines: InvoiceLine[] }).lines));
    } catch {
      cell.textContent = 'The line items could not be loaded. Click the invoice to try again.';
    }
  });
  return row;
}

function lineTable(lines: InvoiceLine[]) {
  return element(
    'table',
    '',
    ...lines.map((line) =>
      element(
        'tr',
        '',
        element('td', '', `${line.quantity} × ${line.description}`),
        element('td', 'amount', usd(line.quantity * line.unit_cents)),
      ),
    ),
  );
}

async function load(next: typeof filter) {
  const request = ++latestRequest;
  message.textContent = 'Loading invoices…';
  try {
    const result = await app.callServerTool({ name: 'list_invoices', arguments: next });
    if (request !== latestRequest) return; // a newer click has overtaken this answer
    if (!result.isError) filter = next;
    showResult(result);
  } catch {
    if (request === latestRequest) message.textContent = 'The invoices could not be loaded. Choose a filter to try again.';
  }
}

function applyHostContext(context: ReturnType<App['getHostContext']>) {
  if (context?.theme) applyDocumentTheme(context.theme);
  if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
  if (context?.styles?.css?.fonts) applyHostFonts(context.styles.css.fonts);
}

// Set before connect(), otherwise the first result could arrive unheard.
app.ontoolinput = ({ arguments: input }) => {
  filter = (input ?? {}) as typeof filter;
};
app.ontoolresult = showResult;
app.ontoolcancelled = () => {
  message.textContent = 'The request was cancelled.';
};
app.onhostcontextchanged = applyHostContext;

await app.connect();
applyHostContext(app.getHostContext());
