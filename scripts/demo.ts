import { connectAs, textOf } from './connect';

const serverUrl = new URL(process.argv[2] ?? 'http://localhost:8787/mcp');
const indent = (text: string) => text.replace(/^/gm, '    ');

try {
  for (const [user, foreignInvoice] of [
    ['nora', 'INV-2001'],
    ['sam', 'INV-1001'],
  ] as const) {
    console.log(`\n=== ${user} ===`);
    const { client } = await connectAs(user, serverUrl, { log: (line) => console.log(`  ${line}`) });
    const { tools } = await client.listTools();
    console.log(`  tools: ${tools.map((tool) => tool.name).join(', ')}`);

    for (const [name, args] of [
      ['get_invoice_totals', {}],
      ['list_invoices', { status: 'overdue' }],
      ['get_invoice', { invoice_id: foreignInvoice }], // belongs to the other account
    ] as const) {
      const result = await client.callTool({ name, arguments: args });
      console.log(`\n  ${name} ${JSON.stringify(args)}${result.isError ? '  -> refused' : ''}`);
      console.log(indent(textOf(result)));
    }
    await client.close();
  }
} catch (error) {
  const unreachable = error instanceof TypeError && error.message === 'fetch failed';
  console.error(unreachable ? `No server at ${serverUrl}. Run "npm start" in another terminal first.` : error);
  process.exitCode = 1;
}
