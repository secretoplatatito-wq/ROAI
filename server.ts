import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import type {
  AgentMessage,
  LocalAiConfig,
  McpServerConfig,
  McpToolDefinition,
  ScratchpadNote,
  SpeedMode,
  TaskChecklistItem,
} from './src/types.ts';
import {
  BUILTIN_TOOLS,
  createWorkspaceMemory,
  executeBuiltinTool,
} from './server/builtinTools.ts';
import {
  callMcpTool,
  discoverMcpTools,
  isDesktopModeEnabled,
} from './server/mcpClient.ts';
import {
  createRoaiGitHubZip,
  getDesktopBundleFiles,
} from './server/desktopBundle.ts';
import {
  listLocalModels,
  runBuiltInLocalAgent,
  runOllamaLocalAgent,
  runOpenAiLocalAgent,
} from './server/localEngine.ts';

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.env.ROAI_ROOT_DIR
  ? path.resolve(process.env.ROAI_ROOT_DIR)
  : path.resolve(process.cwd());

function sanitizeServerConfig(raw: unknown): McpServerConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 64) : '';
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 64) : '';
  if (!id || !name) return null;
  const transport = obj.transport === 'http' ? 'http' : 'stdio';
  const command = typeof obj.command === 'string' ? obj.command.slice(0, 500) : '';
  const args = Array.isArray(obj.args)
    ? obj.args
        .filter((a): a is string => typeof a === 'string')
        .slice(0, 40)
        .map((a) => a.slice(0, 500))
    : [];
  const url = typeof obj.url === 'string' ? obj.url.slice(0, 500) : undefined;
  const discoveredTools = Array.isArray(obj.discoveredTools)
    ? (obj.discoveredTools as McpToolDefinition[]).slice(0, 100)
    : [];

  return {
    id,
    name,
    transport,
    command,
    args,
    url,
    enabled: Boolean(obj.enabled ?? true),
    description: typeof obj.description === 'string' ? obj.description.slice(0, 300) : undefined,
    status:
      obj.status === 'connected' || obj.status === 'awaiting_desktop' || obj.status === 'error'
        ? obj.status
        : 'disconnected',
    discoveredTools,
  };
}

function sanitizeLocalAiConfig(raw: unknown): LocalAiConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const provider =
    obj.provider === 'ollama' || obj.provider === 'openai_local' ? obj.provider : 'builtin';
  const defaultEndpoint =
    provider === 'ollama'
      ? 'http://127.0.0.1:11434'
      : provider === 'openai_local'
      ? 'http://127.0.0.1:1234/v1'
      : '';
  const endpoint =
    typeof obj.endpoint === 'string' ? obj.endpoint.trim().slice(0, 300) : defaultEndpoint;
  const model =
    typeof obj.model === 'string'
      ? obj.model.trim().slice(0, 120)
      : provider === 'ollama'
      ? 'qwen2.5:3b'
      : provider === 'openai_local'
      ? 'local-model'
      : 'roai-local-core';
  const systemPrompt =
    typeof obj.systemPrompt === 'string' ? obj.systemPrompt.slice(0, 2000) : undefined;

  return {
    provider,
    endpoint: endpoint || defaultEndpoint,
    model,
    systemPrompt,
  };
}

function writeSse(res: express.Response, event: string, data: unknown) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function createApp(rootDir: string = ROOT_DIR) {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/env', (_req, res) => {
    res.json({
      platform: process.platform,
      isDesktopMode: isDesktopModeEnabled(),
      isWindows: process.platform === 'win32',
      defaultProvider: 'builtin',
      appName: 'roai',
    });
  });

  app.get('/api/tools/builtin', (_req, res) => {
    res.json({ tools: BUILTIN_TOOLS });
  });

  app.post('/api/local-ai/models', async (req, res) => {
    const config = sanitizeLocalAiConfig(req.body?.localAi);
    const result = await listLocalModels(config);
    res.json(result);
  });

  app.post('/api/mcp/discover', async (req, res) => {
    const server = sanitizeServerConfig(req.body?.server);
    if (!server) {
      res.status(400).json({ error: 'Invalid MCP server configuration.' });
      return;
    }

    const result = await discoverMcpTools(server);
    res.json({
      serverId: server.id,
      status: result.status,
      statusMessage: result.statusMessage,
      tools: result.tools,
      lastCheckedAt: new Date().toISOString(),
    });
  });

  app.post('/api/mcp/call', async (req, res) => {
    const toolName = typeof req.body?.toolName === 'string' ? req.body.toolName.trim() : '';
    const args =
      req.body?.args && typeof req.body.args === 'object' && !Array.isArray(req.body.args)
        ? (req.body.args as Record<string, unknown>)
        : {};
    const started = Date.now();

    if (!toolName) {
      res.status(400).json({ error: 'toolName is required.' });
      return;
    }

    if (toolName.startsWith('workspace__') || BUILTIN_TOOLS.some((t) => t.originalName === toolName)) {
      const memory = createWorkspaceMemory(
        req.body?.notes as ScratchpadNote[] | undefined,
        req.body?.checklist as TaskChecklistItem[] | undefined
      );
      const out = executeBuiltinTool(toolName, args, memory);
      res.json({
        ...out,
        elapsedMs: Date.now() - started,
        notes: Array.from(memory.notes.values()),
        checklist: memory.checklist,
      });
      return;
    }

    const server = sanitizeServerConfig(req.body?.server);
    const originalName =
      typeof req.body?.originalName === 'string' ? req.body.originalName.trim() : toolName;
    if (!server) {
      res.status(400).json({ error: 'MCP server config required to invoke external tool.' });
      return;
    }

    const out = await callMcpTool(server, originalName, args);
    res.json({ ...out, elapsedMs: Date.now() - started });
  });

  app.get('/api/export/bundle-files', (_req, res) => {
    res.json({ files: getDesktopBundleFiles() });
  });

  app.get('/api/export/roai-zip', async (_req, res) => {
    try {
      const zipBuffer = await createRoaiGitHubZip(rootDir);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="roai-github-exe.zip"');
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to package roai GitHub zip.',
      });
    }
  });

  app.post('/api/agent/run', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let aborted = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        aborted = true;
      }
    });

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 16000) : '';
    if (!prompt) {
      writeSse(res, 'error', { message: 'Enter a prompt for roai to execute.' });
      res.end();
      return;
    }

    const localAi = sanitizeLocalAiConfig(req.body?.localAi);
    const speedMode: SpeedMode =
      req.body?.speedMode === 'deep' || req.body?.speedMode === 'balanced'
        ? req.body.speedMode
        : 'fast';
    const webSearchEnabled = req.body?.webSearch !== false;
    const autoContinue = req.body?.autoContinue !== false;
    const requestedMaxSteps = Number(req.body?.maxSteps);
    const maxSteps = Number.isFinite(requestedMaxSteps)
      ? Math.max(1, Math.min(requestedMaxSteps, 50))
      : 25;

    const historyMessages = Array.isArray(req.body?.history)
      ? (req.body.history as AgentMessage[]).slice(-16)
      : [];

    const rawServers = Array.isArray(req.body?.mcpServers) ? req.body.mcpServers : [];
    const enabledServers: McpServerConfig[] = [];
    for (const entry of rawServers) {
      const s = sanitizeServerConfig(entry);
      if (s && s.enabled) enabledServers.push(s);
    }

    const memory = createWorkspaceMemory(
      req.body?.notes as ScratchpadNote[] | undefined,
      req.body?.checklist as TaskChecklistItem[] | undefined
    );

    const toolMap = new Map<string, { def: McpToolDefinition; server?: McpServerConfig }>();
    for (const bt of BUILTIN_TOOLS) {
      toolMap.set(bt.name, { def: bt });
    }
    for (const server of enabledServers) {
      for (const tool of server.discoveredTools) {
        if (tool && typeof tool.name === 'string') {
          toolMap.set(tool.name, { def: tool, server });
        }
      }
    }

    const sse = {
      send: (event: string, data: unknown) => writeSse(res, event, data),
      isAborted: () => aborted,
    };

    writeSse(res, 'start', {
      model: localAi.model,
      provider: localAi.provider,
      toolCount: toolMap.size,
      webSearch: webSearchEnabled,
    });

    try {
      if (localAi.provider === 'ollama') {
        await runOllamaLocalAgent({
          config: localAi,
          prompt,
          history: historyMessages,
          autoContinue,
          maxSteps,
          webSearch: webSearchEnabled,
          speedMode,
          toolMap,
          memory,
          sse,
        });
      } else if (localAi.provider === 'openai_local') {
        await runOpenAiLocalAgent({
          config: localAi,
          prompt,
          history: historyMessages,
          autoContinue,
          maxSteps,
          webSearch: webSearchEnabled,
          speedMode,
          toolMap,
          memory,
          sse,
        });
      } else {
        await runBuiltInLocalAgent({
          prompt,
          webSearch: webSearchEnabled,
          autoContinue,
          maxSteps,
          toolMap,
          enabledServers,
          memory,
          sse,
        });
      }
    } catch (err) {
      writeSse(res, 'error', {
        message: err instanceof Error ? err.message : 'Local AI execution failed.',
      });
    } finally {
      res.end();
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(rootDir, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.get(/^(?!\/api).*/, async (req, res, next) => {
      try {
        const indexPath = path.resolve(rootDir, 'index.html');
        let html = fs.readFileSync(indexPath, 'utf8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        html = html.replace(/<script\s+type="module"\s+src="\/@vite\/client"><\/script>\s*/gi, '');
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  }

  return app;
}

export async function startRoaiServer(options?: {
  port?: number;
  host?: string;
  rootDir?: string;
}): Promise<{ port: number; close: () => Promise<void> }> {
  const listenPort = options?.port ?? PORT;
  const listenHost = options?.host ?? (process.env.ROAI_HOST || '0.0.0.0');
  const rootDir = options?.rootDir ? path.resolve(options.rootDir) : ROOT_DIR;
  const app = await createApp(rootDir);

  return await new Promise((resolve, reject) => {
    const server = app.listen(listenPort, listenHost, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;
      console.log(
        `roai (local zero-API mode) listening on http://${listenHost}:${actualPort} (desktopMode=${isDesktopModeEnabled()})`
      );
      resolve({
        port: actualPort,
        close: () =>
          new Promise<void>((resClose) => {
            server.close(() => resClose());
          }),
      });
    });
    server.on('error', reject);
  });
}

if (process.env.ROAI_EMBEDDED !== '1') {
  startRoaiServer().catch((err) => {
    console.error('Failed to start roai server:', err);
    process.exit(1);
  });
}
