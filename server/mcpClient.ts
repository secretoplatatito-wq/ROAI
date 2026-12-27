import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import dns from 'node:dns/promises';
import type { McpServerConfig, McpToolDefinition } from '../src/types.ts';
import { isWindowsPath, sanitizeToolFunctionName } from '../src/utils/mcpParser.ts';

interface JsonRpcResponse {
  jsonrpc: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}

interface RawMcpTool {
  name?: string;
  description?: string;
  inputSchema?: {
    type?: string;
    properties?: Record<string, unknown>;
    required?: string[];
  };
}

export function isDesktopModeEnabled(): boolean {
  return process.env.ROAI_DESKTOP_MODE === '1';
}

function isPrivateOrLocalIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) {
    return true;
  }
  const v4 = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;
  if (net.isIPv4(v4)) {
    const parts = v4.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  return false;
}

export async function validateRemoteMcpUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Invalid MCP endpoint URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// and https:// MCP URLs are supported.' };
  }

  if (!isDesktopModeEnabled()) {
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
      return {
        ok: false,
        error: 'Localhost HTTP MCP servers require running roai on your desktop PC (roai.exe).',
      };
    }
    if (net.isIP(host) && isPrivateOrLocalIp(host)) {
      return {
        ok: false,
        error: 'Private or loopback network MCP endpoints are blocked in cloud preview mode.',
      };
    }
    try {
      const addresses = await dns.lookup(host, { all: true });
      for (const entry of addresses) {
        if (isPrivateOrLocalIp(entry.address)) {
          return {
            ok: false,
            error: 'MCP host resolves to a private network address; run roai.exe locally to connect.',
          };
        }
      }
    } catch {
      return { ok: false, error: `Could not resolve hostname "${host}".` };
    }
  }

  return { ok: true, url: parsed };
}

function normalizeTools(server: McpServerConfig, rawTools: RawMcpTool[]): McpToolDefinition[] {
  const result: McpToolDefinition[] = [];
  for (const t of rawTools) {
    if (!t || typeof t.name !== 'string' || !t.name.trim()) continue;
    const rawProps =
      t.inputSchema && typeof t.inputSchema === 'object' && t.inputSchema.properties && typeof t.inputSchema.properties === 'object'
        ? t.inputSchema.properties
        : {};
    const required =
      t.inputSchema && Array.isArray(t.inputSchema.required)
        ? t.inputSchema.required.filter((r): r is string => typeof r === 'string')
        : undefined;

    result.push({
      name: sanitizeToolFunctionName(server.name, t.name),
      originalName: t.name,
      serverId: server.id,
      serverName: server.name,
      description: typeof t.description === 'string' && t.description.trim()
        ? t.description.trim().slice(0, 600)
        : `Discovered MCP tool "${t.name}" from ${server.name}.`,
      parameters: {
        type: 'object',
        properties: rawProps as McpToolDefinition['parameters']['properties'],
        ...(required && required.length > 0 ? { required } : {}),
      },
      source: 'mcp',
    });
  }
  return result;
}

async function runStdioJsonRpcSession<T>(
  command: string,
  args: string[],
  timeoutMs: number,
  action: (send: (method: string, params?: Record<string, unknown>) => Promise<JsonRpcResponse>, notify: (method: string, params?: Record<string, unknown>) => void) => Promise<T>
): Promise<T> {
  return await new Promise<T>((resolve, reject) => {
    let settled = false;
    let nextId = 1;
    let buffer = '';
    let stderrBuf = '';
    const pending = new Map<number, { resolve: (v: JsonRpcResponse) => void; reject: (e: Error) => void }>();

    const child = spawn(command, args, {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error(`MCP stdio server timed out after ${timeoutMs}ms.${stderrBuf ? ` ${stderrBuf.slice(0, 200)}` : ''}`));
      }
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      for (const req of pending.values()) {
        req.reject(new Error('MCP process closed before responding.'));
      }
      pending.clear();
      try {
        child.kill();
      } catch {
        // already exited
      }
    };

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (!settled && code !== 0) {
        settled = true;
        cleanup();
        reject(new Error(`MCP server exited with code ${code}.${stderrBuf ? ` ${stderrBuf.slice(0, 240)}` : ''}`));
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 1024) {
        stderrBuf += chunk.toString('utf8');
      }
    });

    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let newlineIdx: number;
      while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line) as JsonRpcResponse;
          if (typeof msg.id === 'number' && pending.has(msg.id)) {
            const handler = pending.get(msg.id);
            pending.delete(msg.id);
            handler?.resolve(msg);
          }
        } catch {
          // Ignore non-JSON log lines on stdout
        }
      }
    });

    const notify = (method: string, params?: Record<string, unknown>) => {
      const payload = JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) });
      child.stdin.write(`${payload}\n`);
    };

    const send = (method: string, params?: Record<string, unknown>): Promise<JsonRpcResponse> => {
      const id = nextId++;
      return new Promise((res, rej) => {
        pending.set(id, { resolve: res, reject: rej });
        const payload = JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
        child.stdin.write(`${payload}\n`, (err) => {
          if (err) {
            pending.delete(id);
            rej(err);
          }
        });
      });
    };

    action(send, notify)
      .then((value) => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(value);
        }
      })
      .catch((err) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
        }
      });
  });
}

async function sendHttpMcpRpc(
  url: string,
  method: string,
  params: Record<string, unknown> | undefined,
  sessionId?: string
): Promise<{ json: JsonRpcResponse; sessionId?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        ...(params ? { params } : {}),
      }),
      signal: controller.signal,
    });

    const nextSessionId = res.headers.get('mcp-session-id') ?? sessionId;
    if (!res.ok) {
      throw new Error(`HTTP MCP server returned ${res.status} ${res.statusText}.`);
    }

    const contentType = res.headers.get('content-type') ?? '';
    const text = await res.text();
    if (contentType.includes('text/event-stream')) {
      const dataLines = text
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .filter(Boolean);
      const lastData = dataLines[dataLines.length - 1];
      if (!lastData) throw new Error('Empty SSE response from MCP server.');
      return { json: JSON.parse(lastData) as JsonRpcResponse, sessionId: nextSessionId };
    }

    return { json: JSON.parse(text) as JsonRpcResponse, sessionId: nextSessionId };
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverMcpTools(server: McpServerConfig): Promise<{
  status: McpServerConfig['status'];
  statusMessage: string;
  tools: McpToolDefinition[];
}> {
  if (server.transport === 'http') {
    if (!server.url) {
      return { status: 'error', statusMessage: 'Missing HTTP MCP endpoint URL.', tools: [] };
    }
    const check = await validateRemoteMcpUrl(server.url);
    if (!check.ok) {
      return { status: 'awaiting_desktop', statusMessage: check.error, tools: [] };
    }
    try {
      const init = await sendHttpMcpRpc(check.url.toString(), 'initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'roai', version: '1.0.0' },
      });
      const list = await sendHttpMcpRpc(check.url.toString(), 'tools/list', {}, init.sessionId);
      if (list.json.error) {
        return {
          status: 'error',
          statusMessage: list.json.error.message || 'MCP tools/list failed.',
          tools: [],
        };
      }
      const rawTools = Array.isArray(list.json.result?.tools)
        ? (list.json.result?.tools as RawMcpTool[])
        : [];
      const tools = normalizeTools(server, rawTools);
      return {
        status: 'connected',
        statusMessage: `Connected and discovered ${tools.length} tool${tools.length === 1 ? '' : 's'}.`,
        tools,
      };
    } catch (err) {
      return {
        status: 'error',
        statusMessage: err instanceof Error ? err.message : 'Failed to connect to HTTP MCP server.',
        tools: [],
      };
    }
  }

  // Stdio transport
  if (!server.command?.trim()) {
    return { status: 'error', statusMessage: 'Missing executable path for stdio MCP server.', tools: [] };
  }

  const commandIsWindows = isWindowsPath(server.command);
  if (process.platform !== 'win32' && commandIsWindows) {
    return {
      status: 'awaiting_desktop',
      statusMessage:
        'Windows executable path detected. Download the roai GitHub .exe repo and run roai.exe on your Windows PC to connect live to this MCP bridge.',
      tools: [],
    };
  }

  if (!isDesktopModeEnabled()) {
    return {
      status: 'awaiting_desktop',
      statusMessage:
        'Local stdio subprocesses are enabled automatically inside the Windows roai.exe desktop app. Download the GitHub repo bundle to run this bridge live.',
      tools: [],
    };
  }

  if (pathLooksAbsolute(server.command) && !fs.existsSync(server.command)) {
    return {
      status: 'error',
      statusMessage: `Executable not found at "${server.command}". Verify Python/script paths on this PC.`,
      tools: [],
    };
  }

  try {
    const rawTools = await runStdioJsonRpcSession<RawMcpTool[]>(
      server.command,
      Array.isArray(server.args) ? server.args.filter((a) => typeof a === 'string') : [],
      12000,
      async (send, notify) => {
        const initRes = await send('initialize', {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'roai', version: '1.0.0' },
        });
        if (initRes.error) {
          throw new Error(initRes.error.message || 'MCP initialize rejected.');
        }
        notify('notifications/initialized');
        const listRes = await send('tools/list', {});
        if (listRes.error) {
          throw new Error(listRes.error.message || 'MCP tools/list failed.');
        }
        return Array.isArray(listRes.result?.tools) ? (listRes.result.tools as RawMcpTool[]) : [];
      }
    );

    const tools = normalizeTools(server, rawTools);
    return {
      status: 'connected',
      statusMessage: `Connected via stdio and discovered ${tools.length} tool${tools.length === 1 ? '' : 's'}.`,
      tools,
    };
  } catch (err) {
    return {
      status: 'error',
      statusMessage: err instanceof Error ? err.message : 'Failed to start stdio MCP server.',
      tools: [],
    };
  }
}

export async function callMcpTool(
  server: McpServerConfig,
  originalToolName: string,
  args: Record<string, unknown>
): Promise<{ ok: true; output: unknown } | { ok: false; error: string }> {
  if (server.transport === 'http') {
    if (!server.url) return { ok: false, error: 'Missing HTTP MCP endpoint URL.' };
    const check = await validateRemoteMcpUrl(server.url);
    if (!check.ok) return { ok: false, error: check.error };
    try {
      const init = await sendHttpMcpRpc(check.url.toString(), 'initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'roai', version: '1.0.0' },
      });
      const callRes = await sendHttpMcpRpc(
        check.url.toString(),
        'tools/call',
        { name: originalToolName, arguments: args },
        init.sessionId
      );
      if (callRes.json.error) {
        return { ok: false, error: callRes.json.error.message || 'MCP tool call failed.' };
      }
      return { ok: true, output: callRes.json.result ?? {} };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'MCP HTTP call error.' };
    }
  }

  if (!isDesktopModeEnabled()) {
    return {
      ok: false,
      error:
        'Stdio MCP execution requires running roai.exe on your Windows desktop PC (set ROAI_DESKTOP_MODE=1 automatically by Electron).',
    };
  }

  try {
    const result = await runStdioJsonRpcSession<unknown>(
      server.command,
      Array.isArray(server.args) ? server.args.filter((a) => typeof a === 'string') : [],
      30000,
      async (send, notify) => {
        await send('initialize', {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'roai', version: '1.0.0' },
        });
        notify('notifications/initialized');
        const callRes = await send('tools/call', {
          name: originalToolName,
          arguments: args,
        });
        if (callRes.error) {
          throw new Error(callRes.error.message || 'MCP tool execution error.');
        }
        return callRes.result ?? {};
      }
    );
    return { ok: true, output: result };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to call stdio MCP tool.' };
  }
}

function pathLooksAbsolute(p: string): boolean {
  return p.startsWith('/') || isWindowsPath(p);
}
