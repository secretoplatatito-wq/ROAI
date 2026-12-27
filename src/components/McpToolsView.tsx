import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  McpConnectionStatus,
  McpServerConfig,
  McpToolDefinition,
  ScratchpadNote,
  TaskChecklistItem,
} from '../types';
import { formatMcpAddCommand, parseMcpAddCommand } from '../utils/mcpParser';

interface McpToolsViewProps {
  servers: McpServerConfig[];
  builtinTools: McpToolDefinition[];
  isDesktopMode: boolean;
  notes: ScratchpadNote[];
  checklist: TaskChecklistItem[];
  onAddServer: (server: McpServerConfig) => void;
  onRemoveServer: (id: string) => void;
  onToggleServer: (id: string) => void;
  onDiscoverServer: (server: McpServerConfig) => Promise<void>;
  onWorkspaceUpdate: (notes: ScratchpadNote[], checklist: TaskChecklistItem[]) => void;
}

const STATUS_LABEL: Record<McpConnectionStatus, string> = {
  connected: 'Connected',
  awaiting_desktop: 'Awaiting Windows app',
  disconnected: 'Not checked',
  error: 'Error',
};

const STATUS_COLOR: Record<McpConnectionStatus, string> = {
  connected: 'text-emerald-400',
  awaiting_desktop: 'text-amber-300',
  disconnected: 'text-[#98A2B3]',
  error: 'text-rose-400',
};

function buildDefaultArgsForTool(tool: McpToolDefinition): string {
  const sample: Record<string, unknown> = {};
  for (const [key, prop] of Object.entries(tool.parameters.properties ?? {})) {
    if (prop.type === 'number' || prop.type === 'integer') sample[key] = 0;
    else if (prop.type === 'boolean') sample[key] = false;
    else if (prop.type === 'array') sample[key] = [];
    else if (prop.type === 'object') sample[key] = {};
    else if (key === 'expression') sample[key] = '(1440 * 900) / (390 * 844)';
    else if (key === 'key') sample[key] = 'demo-note';
    else if (key === 'content') sample[key] = 'Saved from roai tool explorer';
    else sample[key] = '';
  }
  return JSON.stringify(sample, null, 2);
}

export function McpToolsView({
  servers,
  builtinTools,
  isDesktopMode,
  notes,
  checklist,
  onAddServer,
  onRemoveServer,
  onToggleServer,
  onDiscoverServer,
  onWorkspaceUpdate,
}: McpToolsViewProps) {
  const [commandInput, setCommandInput] = useState('');
  const [formError, setFormError] = useState('');
  const [discoveringId, setDiscoveringId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toolSearch, setToolSearch] = useState('');
  const [testingTool, setTestingTool] = useState<McpToolDefinition | null>(null);
  const [testArgsJson, setTestArgsJson] = useState('{}');
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    elapsedMs: number;
    body: unknown;
  } | null>(null);
  const [testRunning, setTestRunning] = useState(false);

  const allTools = useMemo(() => {
    const mcpTools = servers.flatMap((s) => s.discoveredTools);
    return [...mcpTools, ...builtinTools];
  }, [servers, builtinTools]);

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    if (!q) return allTools;
    return allTools.filter(
      (t) =>
        t.originalName.toLowerCase().includes(q) ||
        t.serverName.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
    );
  }, [allTools, toolSearch]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const result = parseMcpAddCommand(commandInput);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }

    const { name, transport, command, args, url } = result.parsed;
    const id = `${name.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}-${Date.now().toString(36)}`;
    const newServer: McpServerConfig = {
      id,
      name,
      transport,
      command,
      args,
      url,
      enabled: true,
      description:
        transport === 'http' ? `HTTP MCP endpoint: ${url}` : `Custom stdio MCP server (${command})`,
      status: transport === 'stdio' && !isDesktopMode ? 'awaiting_desktop' : 'disconnected',
      statusMessage:
        transport === 'stdio' && !isDesktopMode
          ? 'Saved. Connect live inside the Windows roai.exe desktop app.'
          : 'Ready to discover tools.',
      discoveredTools: [],
    };

    onAddServer(newServer);
    setCommandInput('');
  };

  const handleDiscover = async (server: McpServerConfig) => {
    setDiscoveringId(server.id);
    try {
      await onDiscoverServer(server);
    } finally {
      setDiscoveringId(null);
    }
  };

  const handleCopyCommand = async (server: McpServerConfig) => {
    const cmd = formatMcpAddCommand(server.name, server.command, server.args, server.url, server.transport);
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedId(server.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const openToolTester = (tool: McpToolDefinition) => {
    setTestingTool(tool);
    setTestArgsJson(buildDefaultArgsForTool(tool));
    setTestResult(null);
  };

  const runToolTest = async () => {
    if (!testingTool) return;
    let parsedArgs: Record<string, unknown> = {};
    try {
      const candidate = JSON.parse(testArgsJson || '{}');
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsedArgs = candidate as Record<string, unknown>;
      } else {
        throw new Error('Arguments must be a JSON object.');
      }
    } catch (err) {
      setTestResult({
        ok: false,
        elapsedMs: 0,
        body: { error: err instanceof Error ? err.message : 'Invalid JSON arguments.' },
      });
      return;
    }

    setTestRunning(true);
    try {
      const ownerServer = servers.find((s) => s.id === testingTool.serverId);
      const res = await fetch('/api/mcp/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolName: testingTool.name,
          originalName: testingTool.originalName,
          server: ownerServer,
          args: parsedArgs,
          notes,
          checklist,
        }),
      });
      const data = await res.json();
      if (Array.isArray(data.notes) && Array.isArray(data.checklist)) {
        onWorkspaceUpdate(data.notes, data.checklist);
      }
      setTestResult({
        ok: Boolean(data.ok),
        elapsedMs: typeof data.elapsedMs === 'number' ? data.elapsedMs : 0,
        body: data.ok ? data.output : { error: data.error || 'Tool call failed.' },
      });
    } catch (err) {
      setTestResult({
        ok: false,
        elapsedMs: 0,
        body: { error: err instanceof Error ? err.message : 'Network error calling tool.' },
      });
    } finally {
      setTestRunning(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 lg:px-8">
      <div className="mb-7">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F8FAFC]">
          MCP Servers & Discovered Tools
        </h1>
        <p className="mt-1 text-sm text-[#98A2B3]">
          Paste any <span className="font-mono text-xs text-[#E8ECF4]">mcp add</span> command or HTTP MCP endpoint. Discovered tools are exposed to roai automatically.
        </p>
      </div>

      {/* Quick import command bar */}
      <form onSubmit={handleAddSubmit} className="mb-8">
        <label htmlFor="mcp-import-input" className="mb-2 block text-xs font-medium text-[#98A2B3]">
          Add MCP Server (CLI command or URL)
        </label>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            id="mcp-import-input"
            type="text"
            value={commandInput}
            onChange={(e) => {
              setCommandInput(e.target.value);
              if (formError) setFormError('');
            }}
            placeholder='mcp add myserver -- "C:\Path\to\python.exe" "bridge.py" "--mcp"'
            className="min-w-0 flex-1 rounded-lg border border-[#232936] bg-[#11141B] px-3.5 py-2.5 font-mono text-xs text-[#E8ECF4] placeholder-[#667085] focus:border-sky-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-[#061018] transition-colors hover:bg-sky-400 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Server</span>
          </button>
        </div>
        {formError && <p className="mt-2 text-xs text-rose-400">{formError}</p>}
      </form>

      {/* Configured MCP Servers */}
      <section className="mb-10">
        <div className="mb-3 flex items-center justify-between text-xs text-[#98A2B3]">
          <span className="font-medium text-[#E8ECF4]">Configured MCP Servers</span>
          <span className="font-mono tabular-nums">{servers.length} configured</span>
        </div>

        <div className="divide-y divide-[#232936] overflow-hidden rounded-xl border border-[#232936] bg-[#11141B]">
          {servers.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-[#667085]">
              No external MCP servers configured yet. Paste an <span className="font-mono text-[#B4BDCB]">mcp add</span> command above.
            </div>
          ) : (
            servers.map((server) => {
              const isChecking = discoveringId === server.id;
              return (
                <div key={server.id} className="p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-display font-semibold text-[#F8FAFC]">
                          {server.name}
                        </span>
                        <span className="text-[#667085]" aria-hidden="true">·</span>
                        <span className="font-mono text-xs text-[#98A2B3]">
                          {server.transport}
                        </span>
                        <span className="text-[#667085]" aria-hidden="true">·</span>
                        <span className={`text-xs font-medium ${STATUS_COLOR[server.status]}`}>
                          {STATUS_LABEL[server.status]}
                        </span>
                        {server.discoveredTools.length > 0 && (
                          <>
                            <span className="text-[#667085]" aria-hidden="true">·</span>
                            <span className="font-mono text-xs text-[#98A2B3] tabular-nums">
                              {server.discoveredTools.length} tools
                            </span>
                          </>
                        )}
                      </div>

                      <div className="mt-2 overflow-x-auto rounded-lg bg-[#0B0D11] px-3 py-2 font-mono text-[12px] text-[#C8D1DF]">
                        {server.transport === 'http'
                          ? server.url
                          : `"${server.command}" ${server.args.map((a) => `"${a}"`).join(' ')}`}
                      </div>

                      {server.statusMessage && (
                        <p className="mt-2 text-xs leading-relaxed text-[#98A2B3]">
                          {server.statusMessage}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleServer(server.id)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          server.enabled
                            ? 'border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                            : 'border-[#2D3546] bg-[#161A23] text-[#98A2B3] hover:text-[#E8ECF4]'
                        }`}
                      >
                        {server.enabled ? 'Enabled' : 'Paused'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDiscover(server)}
                        disabled={isChecking}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#2D3546] bg-[#161A23] px-3 py-1.5 text-xs font-medium text-[#E8ECF4] transition-colors hover:bg-[#1F2633] disabled:opacity-60 whitespace-nowrap"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`} />
                        <span>{isChecking ? 'Checking...' : 'Discover Tools'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyCommand(server)}
                        className="rounded-lg border border-[#2D3546] bg-[#161A23] p-1.5 text-[#98A2B3] transition-colors hover:bg-[#1F2633] hover:text-[#E8ECF4]"
                        aria-label={`Copy command for ${server.name}`}
                      >
                        {copiedId === server.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveServer(server.id)}
                        className="rounded-lg border border-[#2D3546] bg-[#161A23] p-1.5 text-[#98A2B3] transition-colors hover:bg-[#1F2633] hover:text-rose-400"
                        aria-label={`Remove server ${server.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Discovered Tools Explorer */}
      <section>
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-[#98A2B3]">
            <span className="font-medium text-[#E8ECF4]">Available Tools</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{filteredTools.length} discovered</span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]" />
            <label htmlFor="tool-search" className="sr-only">
              Search tools
            </label>
            <input
              id="tool-search"
              type="search"
              value={toolSearch}
              onChange={(e) => setToolSearch(e.target.value)}
              placeholder="Filter tools..."
              className="w-full rounded-lg border border-[#232936] bg-[#11141B] py-1.5 pr-3 pl-8 text-xs text-[#E8ECF4] placeholder-[#667085] focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#232936] bg-[#11141B]">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#232936] text-xs font-medium text-[#667085]">
                <th className="px-4 py-3">Tool Name</th>
                <th className="px-4 py-3">Server</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D2330]">
              {filteredTools.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm text-[#667085]">
                    No tools match your search.
                  </td>
                </tr>
              ) : (
                filteredTools.map((tool) => (
                  <tr key={tool.name} className="transition-colors hover:bg-[#161B25]">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-sky-300 whitespace-nowrap">
                      {tool.originalName}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#98A2B3] whitespace-nowrap">
                      {tool.serverName}
                    </td>
                    <td className="px-4 py-3 text-xs leading-relaxed text-[#B4BDCB]">
                      {tool.description}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openToolTester(tool)}
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-sky-400 transition-colors hover:bg-sky-500/10"
                      >
                        <Play className="h-3 w-3" />
                        <span>Test</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Inline Tool Tester Drawer / Modal */}
      {testingTool && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Test tool ${testingTool.originalName}`}
            className="w-full max-w-xl overflow-hidden rounded-xl border border-[#2D3546] bg-[#11141B] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#232936] px-5 py-4">
              <div>
                <div className="font-mono text-sm font-semibold text-sky-300">
                  {testingTool.originalName}
                </div>
                <div className="mt-0.5 text-xs text-[#98A2B3]">
                  {testingTool.serverName} · {testingTool.description}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTestingTool(null)}
                className="rounded-md p-1 text-[#98A2B3] hover:bg-[#1E2430] hover:text-[#F8FAFC]"
                aria-label="Close tool tester"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div>
                <label htmlFor="tool-args-json" className="mb-1.5 block text-xs font-medium text-[#98A2B3]">
                  JSON Arguments
                </label>
                <textarea
                  id="tool-args-json"
                  rows={5}
                  value={testArgsJson}
                  onChange={(e) => setTestArgsJson(e.target.value)}
                  className="w-full rounded-lg border border-[#232936] bg-[#0B0D11] p-3 font-mono text-xs text-[#E8ECF4] focus:border-sky-500 focus:outline-none"
                />
              </div>

              {testResult && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className={testResult.ok ? 'font-medium text-emerald-400' : 'font-medium text-rose-400'}>
                      {testResult.ok ? 'Success' : 'Error'}
                    </span>
                    <span className="font-mono text-[#667085] tabular-nums">
                      {testResult.elapsedMs} ms
                    </span>
                  </div>
                  <pre className="max-h-48 overflow-auto rounded-lg border border-[#232936] bg-[#0B0D11] p-3 font-mono text-xs text-[#D8E1EE]">
                    {JSON.stringify(testResult.body, null, 2)}
                  </pre>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTestingTool(null)}
                  className="rounded-lg border border-[#2D3546] px-4 py-2 text-xs font-medium text-[#B4BDCB] hover:bg-[#1A202C]"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={runToolTest}
                  disabled={testRunning}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-[#061018] hover:bg-sky-400 disabled:opacity-60"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{testRunning ? 'Running...' : 'Run Tool'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
