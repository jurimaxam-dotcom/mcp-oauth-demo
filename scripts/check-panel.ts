import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { startServer, MCP_URL } from '../test/server';
import { connectAs } from './connect';

/**
 * Opens the panel in the installed Chrome, clicks through it against the real server and writes docs/panel.png.
 * The surrounding page is a small test host, not Claude.
 */
const server = await startServer();
const pages = await createServer({ configFile: false, root: 'scripts/panel-host', server: { port: 0 }, logLevel: 'error' });
await pages.listen();
// Without this flag Chrome renders sandboxed frames at half size when the page uses a device scale factor of 2.
const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-features=IsolateSandboxedIframes'] });

try {
  for (const { user, colorScheme, own, foreign } of [
    { user: 'nora', colorScheme: 'light', own: 'INV-1004', foreign: /INV-2\d{3}|Lantern|Pinecrest/ },
    { user: 'sam', colorScheme: 'dark', own: 'INV-2002', foreign: /INV-1\d{3}|Juniper|Oakline/ },
  ] as const) {
    const { client } = await connectAs(user, new URL(MCP_URL), { fetch: server.fetch });
    const { contents } = await client.readResource({ uri: 'ui://invoices/panel.html' });

    const page = await browser.newPage({ viewport: { width: 820, height: 300 }, deviceScaleFactor: 2, colorScheme });
    page.setDefaultTimeout(10_000);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (entry) => entry.type() === 'error' && problems.push(entry.text()));
    await page.exposeFunction('readPanel', () => (contents[0] as { text: string }).text);
    await page.exposeFunction('callTool', (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args }));
    await page.goto(pages.resolvedUrls!.local[0]!);

    const panel = page.frameLocator('#panel');
    await panel.getByRole('button', { name: own }).waitFor();
    assert.doesNotMatch(await panel.locator('body').innerText(), foreign);

    const total = await panel.locator('tr.invoice').count();
    await panel.getByRole('button', { name: /^Overdue/ }).click();
    await panel.locator('#filters [aria-pressed=true]', { hasText: 'Overdue' }).waitFor();
    const statuses = await panel.locator('tr.invoice td:nth-child(3)').allInnerTexts();
    assert.ok(statuses.length > 0 && statuses.every((status) => status === 'overdue'), `unexpected rows: ${statuses}`);

    await panel.getByRole('button', { name: /^All/ }).click();
    await panel.locator('#filters [aria-pressed=true]', { hasText: 'All' }).waitFor();
    assert.equal(await panel.locator('tr.invoice').count(), total);

    await panel.getByRole('button', { name: own }).click();
    await panel.locator('tr.lines table').waitFor();
    assert.deepEqual(problems, []);

    await page.waitForTimeout(200); // let the frame take its final height
    await page.screenshot({ path: user === 'nora' ? 'docs/panel.png' : 'docs/panel-dark.png', fullPage: true });
    console.log(`${user}: list, filter and line items work, nothing of the other account is visible`);
    await page.close();
    await client.close();
  }
} catch (error) {
  for (const page of browser.contexts().flatMap((context) => context.pages())) {
    console.error('Panel at the time of the error:', await page.frameLocator('#panel').locator('body').innerText());
  }
  throw error;
} finally {
  await browser.close();
  await pages.close();
  await server.close();
}
