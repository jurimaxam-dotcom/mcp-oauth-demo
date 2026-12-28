import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

type ToolResult = Parameters<AppBridge['sendToolResult']>[0];

// Provided by check-panel.ts, which holds the signed-in MCP client.
declare const readPanel: () => Promise<string>;
declare const callTool: (name: string, args: Record<string, unknown>) => Promise<ToolResult>;

/** The part of a chat client that shows a panel: a sandboxed iframe and the official bridge between it and the server. */
const frame = document.getElementById('panel') as HTMLIFrameElement;
const theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
const bridge = new AppBridge(null, { name: 'test-host', version: '1.0.0' }, { serverTools: {} }, { hostContext: { theme } });

bridge.oncalltool = ({ name, arguments: args }) => callTool(name, args ?? {});
bridge.onsizechange = ({ height }) => {
  if (height) frame.style.height = `${Math.ceil(height)}px`;
};
bridge.oninitialized = async () => {
  await bridge.sendToolInput({ arguments: {} });
  await bridge.sendToolResult(await callTool('list_invoices', {}));
};

await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!));
frame.srcdoc = await readPanel();
