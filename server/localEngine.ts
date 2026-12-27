import type {
  AgentMessage,
  LocalAiConfig,
  McpServerConfig,
  McpToolDefinition,
  SearchCitation,
  SpeedMode,
} from '../src/types.ts';
import { planLocalTask } from '../src/utils/localPlanner.ts';
import { executeBuiltinTool, type WorkspaceMemory } from './builtinTools.ts';
import { callMcpTool, isDesktopModeEnabled, validateRemoteMcpUrl } from './mcpClient.ts';

export interface LocalEngineSse {
  send: (event: string, data: unknown) => void;
  isAborted: () => boolean;
}

export interface KeylessSearchResult {
  summary: string;
  citations: SearchCitation[];
}

export async function performKeylessWebSearch(query: string): Promise<KeylessSearchResult> {
  const cleaned = query.trim().slice(0, 140);
  if (!cleaned) return { summary: '', citations: [] };

  const citations: SearchCitation[] = [];
  const snippets: string[] = [];

  // 1. DuckDuckGo Instant Answer JSON (keyless, free, no API key)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(cleaned)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'roai-local-agent/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as Record<string, unknown>;
      if (typeof data.AbstractText === 'string' && data.AbstractText.trim()) {
        snippets.push(data.AbstractText.trim());
        if (typeof data.AbstractURL === 'string' && data.AbstractURL.startsWith('https://')) {
          citations.push({
            url: data.AbstractURL,
            title: typeof data.Heading === 'string' ? data.Heading : 'DuckDuckGo Answer',
          });
        }
      }
      if (Array.isArray(data.RelatedTopics)) {
        for (const item of data.RelatedTopics.slice(0, 4)) {
          const entry = item as Record<string, unknown>;
          if (typeof entry.Text === 'string' && typeof entry.FirstURL === 'string') {
            if (entry.FirstURL.startsWith('https://') || entry.FirstURL.startsWith('http://')) {
              if (snippets.length < 3) snippets.push(entry.Text.trim());
              if (!citations.some((c) => c.url === entry.FirstURL)) {
                citations.push({
                  url: entry.FirstURL,
                  title: entry.Text.split(' - ')[0]?.slice(0, 64) || 'Web source',
                });
              }
            }
          }
        }
      }
    }
  } catch {
    // Fall through to Wikipedia keyless lookup
  }

  // 2. Wikipedia OpenSearch + Summary (keyless, free, no API key)
  if (snippets.length < 2) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        cleaned
      )}&format=json&srlimit=3&origin=*`;
      const res = await fetch(searchUrl, {
        headers: { 'User-Agent': 'roai-local-agent/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = (await res.json()) as {
          query?: { search?: Array<{ title?: string; snippet?: string; pageid?: number }> };
        };
        const hits = data.query?.search ?? [];
        for (const hit of hits) {
          if (!hit.title) continue;
          const cleanSnippet = (hit.snippet ?? '').replace(/<[^>]+>/g, '').trim();
          const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/\s+/g, '_'))}`;
          if (cleanSnippet && snippets.length < 4) {
            snippets.push(`**${hit.title}**: ${cleanSnippet}`);
          }
          if (!citations.some((c) => c.url === pageUrl)) {
            citations.push({ url: pageUrl, title: hit.title });
          }
        }
      }
    } catch {
      // Network unavailable (offline desktop mode)
    }
  }

  return {
    summary: snippets.join('\n\n'),
    citations: citations.slice(0, 6),
  };
}

export async function listLocalModels(config: LocalAiConfig): Promise<{
  ok: boolean;
  models: string[];
  message: string;
}> {
  if (config.provider === 'builtin') {
    return {
      ok: true,
      models: ['roai-local-core'],
      message: 'Built-in zero-API engine is active and ready offline.',
    };
  }

  const base = config.endpoint.trim().replace(/\/+$/, '');
  if (!base) {
    return { ok: false, models: [], message: 'Enter a local server URL first.' };
  }

  const check = await validateRemoteMcpUrl(base);
  if (!check.ok) {
    return {
      ok: false,
      models: [],
      message: isDesktopModeEnabled()
        ? check.error
        : 'Localhost Ollama / LM Studio connects directly inside the Windows roai.exe desktop app. Use Built-in Local Engine here in the browser preview.',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = config.provider === 'ollama' ? `${base}/api/tags` : `${base}/models`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return { ok: false, models: [], message: `Local server returned HTTP ${res.status}.` };
    }

    const data = (await res.json()) as Record<string, unknown>;
    let models: string[] = [];
    if (config.provider === 'ollama' && Array.isArray(data.models)) {
      models = data.models
        .map((m) => (m as Record<string, unknown>)?.name)
        .filter((n): n is string => typeof n === 'string');
    } else if (Array.isArray(data.data)) {
      models = data.data
        .map((m) => (m as Record<string, unknown>)?.id)
        .filter((n): n is string => typeof n === 'string');
    }

    return {
      ok: true,
      models,
      message:
        models.length > 0
          ? `Detected ${models.length} local model${models.length === 1 ? '' : 's'}.`
          : 'Connected, but no models are loaded yet.',
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      message:
        err instanceof Error
          ? `Could not reach local model server: ${err.message}`
          : 'Could not reach local model server.',
    };
  }
}

export async function runBuiltInLocalAgent(params: {
  prompt: string;
  webSearch: boolean;
  autoContinue: boolean;
  maxSteps: number;
  toolMap: Map<string, { def: McpToolDefinition; server?: McpServerConfig }>;
  enabledServers: McpServerConfig[];
  memory: WorkspaceMemory;
  sse: LocalEngineSse;
}) {
  const { prompt, webSearch, autoContinue, maxSteps, toolMap, enabledServers, memory, sse } = params;
  const startedAt = Date.now();
  const availableTools = Array.from(toolMap.values()).map((e) => e.def);

  const plan = planLocalTask(prompt, { webSearch, availableTools });
  const stepsToRun = autoContinue ? plan.slice(0, maxSteps) : plan.slice(0, 1);

  const allCitations: SearchCitation[] = [];
  const findings: string[] = [];
  let latestCalc: { expression: string; rounded: number } | null = null;
  let latestChecklist: string[] = [];
  let latestSearchSummary = '';
  let loopIterations = 0;

  for (let i = 0; i < stepsToRun.length; i++) {
    if (sse.isAborted()) break;
    const step = stepsToRun[i];
    loopIterations++;

    if (loopIterations > 1) {
      sse.send('step', {
        id: `cont-${loopIterations}`,
        kind: 'continuation',
        label: `Step ${loopIterations} — continuing automatically`,
        status: 'done',
      });
    }

    if (step.kind === 'web_search') {
      const query = String(step.args.query ?? prompt);
      const stepId = `search-${loopIterations}`;
      const t0 = Date.now();
      sse.send('step', {
        id: stepId,
        kind: 'search',
        label: `Searching public web · "${query}"`,
        status: 'running',
      });

      const res = await performKeylessWebSearch(query);
      const elapsedMs = Date.now() - t0;
      for (const c of res.citations) {
        if (!allCitations.some((x) => x.url === c.url)) allCitations.push(c);
      }

      if (res.summary) {
        latestSearchSummary = res.summary;
        findings.push(`### Web Findings for "${query}"\n\n${res.summary}`);
        sse.send('step', {
          id: stepId,
          kind: 'search',
          label: `Searched web (${res.citations.length} source${res.citations.length === 1 ? '' : 's'})`,
          status: 'done',
          elapsedMs,
          citations: res.citations,
        });
      } else {
        findings.push(
          `No live web summary returned for \`${query}\` (offline or no instant-answer match). Try a shorter keyword or connect a local Ollama model inside \`roai.exe\`.`
        );
        sse.send('step', {
          id: stepId,
          kind: 'search',
          label: `Web lookup complete (0 matches)`,
          status: 'done',
          elapsedMs,
        });
      }
      continue;
    }

    // Tool call step
    const toolName = step.toolName ?? '';
    const entry = toolMap.get(toolName);
    const displayServer = entry?.def.serverName ?? 'Workspace';
    const displayTool = entry?.def.originalName ?? toolName;
    const stepId = `tool-${loopIterations}-${displayTool}`;
    const t0 = Date.now();

    // Enrich scratchpad save content with results gathered from earlier steps
    const args = { ...step.args };
    if (step.kind === 'note_save') {
      const lines: string[] = [];
      if (latestCalc) {
        lines.push(`${latestCalc.expression} = ${latestCalc.rounded}`);
      }
      if (latestChecklist.length > 0) {
        lines.push(`Checklist (${latestChecklist.length} items): ${latestChecklist.join('; ')}`);
      }
      if (latestSearchSummary) {
        lines.push(latestSearchSummary.replace(/\*\*/g, '').slice(0, 400));
      }
      if (lines.length > 0) {
        args.content = lines.join('\n');
      }
    }

    sse.send('step', {
      id: stepId,
      kind: 'tool_call',
      label: `${displayServer} · ${displayTool}`,
      serverName: displayServer,
      toolName: displayTool,
      args,
      status: 'running',
    });

    let execResult: { ok: true; output: unknown; stateChanged?: boolean } | { ok: false; error: string };
    if (!entry) {
      execResult = { ok: false, error: `Tool "${toolName}" is not available.` };
    } else if (entry.def.source === 'builtin') {
      execResult = executeBuiltinTool(toolName, args, memory);
    } else if (entry.server) {
      execResult = await callMcpTool(entry.server, entry.def.originalName, args);
    } else {
      execResult = { ok: false, error: `Server for "${toolName}" is not connected.` };
    }

    const elapsedMs = Date.now() - t0;
    sse.send('step', {
      id: stepId,
      kind: 'tool_call',
      label: `${displayServer} · ${displayTool}`,
      serverName: displayServer,
      toolName: displayTool,
      args,
      result: execResult.ok ? execResult.output : undefined,
      errorMessage: execResult.ok ? undefined : execResult.error,
      status: execResult.ok ? 'done' : 'error',
      elapsedMs,
    });

    if (execResult.ok && execResult.stateChanged) {
      sse.send('workspace', {
        notes: Array.from(memory.notes.values()),
        checklist: memory.checklist,
      });
    }

    if (execResult.ok) {
      const out = execResult.output as Record<string, unknown>;
      if (step.kind === 'calculate') {
        latestCalc = {
          expression: String(out.expression ?? args.expression),
          rounded: Number(out.rounded ?? out.result),
        };
        findings.push(
          `**Calculation:** \`${latestCalc.expression}\` = **${latestCalc.rounded}**`
        );
      } else if (step.kind === 'checklist') {
        const items = Array.isArray(args.items) ? (args.items as Array<{ text: string }>) : [];
        latestChecklist = items.map((x) => x.text);
        findings.push(
          `**Saved ${latestChecklist.length}-step checklist:**\n${latestChecklist
            .map((item, idx) => `${idx + 1}. ${item}`)
            .join('\n')}`
        );
      } else if (step.kind === 'note_save') {
        findings.push(`**Saved note** under key \`${String(args.key)}\` in your scratchpad.`);
      } else if (step.kind === 'note_read') {
        findings.push(
          `**Note \`${String(out.key)}\`:**\n${String(out.content ?? '')}`
        );
      } else if (step.kind === 'note_list') {
        const list = Array.isArray(out.notes) ? (out.notes as Array<{ key: string; preview: string }>) : [];
        findings.push(
          list.length > 0
            ? `**Scratchpad notes (${list.length}):**\n${list.map((n) => `- \`${n.key}\`: ${n.preview}`).join('\n')}`
            : 'Your scratchpad is empty right now.'
        );
      } else if (step.kind === 'datetime') {
        findings.push(
          `**Current time:** \`${String(out.iso)}\` (${String(out.platform)}, desktopMode=${String(out.desktopMode)})`
        );
      } else if (step.kind === 'mcp_tool') {
        findings.push(
          `**MCP tool \`${displayServer} · ${displayTool}\` returned:**\n\`\`\`json\n${JSON.stringify(out, null, 2).slice(0, 1200)}\n\`\`\``
        );
      }
    } else {
      findings.push(`**Tool error (\`${displayTool}\`):** ${execResult.error}`);
    }
  }

  // Helpful conversational fallback when no specific tool matched
  if (findings.length === 0) {
    const lower = prompt.toLowerCase();
    const talktoai = enabledServers.find((s) => s.name.toLowerCase() === 'talktoai');
    const mcpLines =
      enabledServers.length > 0
        ? enabledServers
            .map(
              (s) =>
                `- **${s.name}** (${s.transport}, status: \`${s.status}\`, ${s.discoveredTools.length} discovered tools)`
            )
            .join('\n')
        : '- No external MCP servers enabled yet.';

    if (/\b(hi|hello|hey|who are you|what can you do)\b/i.test(lower)) {
      findings.push(
        `I'm **roai**, running locally with **zero external APIs or API keys**.\n\n**What I can run right now:**\n- Multi-step math calculations (e.g. \`Calculate (1440 * 900) / (390 * 844)\`)\n- Task checklists & scratchpad notes (e.g. \`Plan a launch checklist for roai.exe and save a note\`)\n- Keyless public web lookups (DuckDuckGo & Wikipedia — toggle **Web Search**)\n- Automatic execution of any discovered MCP tools on **talktoai** or custom servers\n\nFor full open-ended local chat reasoning, switch to **Ollama** or **LM Studio** inside the **Local AI** tab when running \`roai.exe\` on your computer.`
      );
    } else if (lower.includes('mcp') || lower.includes('talktoai')) {
      findings.push(
        `**Configured MCP servers:**\n${mcpLines}\n\n${
          talktoai && talktoai.status !== 'connected'
            ? 'To connect live to `talktoai_bridge.py --mcp --share`, download **roai-github-exe.zip** in the **Desktop App** tab, push to GitHub to build `roai.exe`, and launch it on Windows. Once running locally, roai automatically discovers and executes its tools.'
            : 'Click **Discover Tools** in **MCP Tools** to inspect available tool schemas.'
        }`
      );
    } else {
      findings.push(
        `Executed locally with **Built-in Local Engine (no API)**.\n\nTry a direct action like:\n- \`Calculate (1440 * 900) / (390 * 844) and save the takeaway\`\n- \`Create a checklist for building roai.exe on GitHub\`\n- \`Research Model Context Protocol\`\n- Or connect a local LLM (**Ollama** / **LM Studio**) in **Local AI** for full free-form local reasoning.`
      );
    }
  }

  const finalText = findings.join('\n\n');
  // Stream smoothly in short chunks so UI responds instantaneously
  const words = finalText.split(/(\s+)/);
  for (let i = 0; i < words.length; i += 4) {
    if (sse.isAborted()) break;
    sse.send('text', { delta: words.slice(i, i + 4).join('') });
  }

  sse.send('done', {
    totalElapsedMs: Date.now() - startedAt,
    loopIterations: Math.max(loopIterations, 1),
    stopped: sse.isAborted(),
    citations: allCitations,
    notes: Array.from(memory.notes.values()),
    checklist: memory.checklist,
  });
}

export async function runOllamaLocalAgent(params: {
  config: LocalAiConfig;
  prompt: string;
  history: AgentMessage[];
  autoContinue: boolean;
  maxSteps: number;
  webSearch: boolean;
  speedMode?: SpeedMode;
  toolMap: Map<string, { def: McpToolDefinition; server?: McpServerConfig }>;
  memory: WorkspaceMemory;
  sse: LocalEngineSse;
}) {
  const { config, prompt, history, autoContinue, maxSteps, webSearch, speedMode = 'fast', toolMap, memory, sse } = params;
  const numCtx = speedMode === 'deep' ? 8192 : speedMode === 'balanced' ? 4096 : 2048;
  const startedAt = Date.now();
  const base = config.endpoint.trim().replace(/\/+$/, '');
  const check = await validateRemoteMcpUrl(base);
  if (!check.ok) {
    sse.send('error', {
      message: isDesktopModeEnabled()
        ? check.error
        : 'Ollama runs on your local PC (http://127.0.0.1:11434). Download roai.exe from the Desktop App tab to connect live, or switch to Built-in Local Engine in the Local AI tab.',
    });
    return;
  }

  const model = config.model.trim() || 'qwen2.5:3b';
  const ollamaTools = Array.from(toolMap.values()).map(({ def }) => ({
    type: 'function',
    function: {
      name: def.name,
      description: def.description,
      parameters: def.parameters,
    },
  }));

  const messages: Array<Record<string, unknown>> = [
    {
      role: 'system',
      content:
        config.systemPrompt ||
        'You are roai, a fast local autonomous AI agent running without any cloud API. Use discovered MCP and Workspace tools step-by-step until the user goal is complete.',
    },
    ...history.slice(-12).map((m) => ({ role: m.role, content: m.text })),
    { role: 'user', content: prompt },
  ];

  const allCitations: SearchCitation[] = [];
  if (webSearch && /\b(search|research|latest|look up|what is|who is)\b/i.test(prompt)) {
    const searchRes = await performKeylessWebSearch(prompt);
    for (const c of searchRes.citations) allCitations.push(c);
    if (searchRes.summary) {
      sse.send('step', {
        id: 'search-pre',
        kind: 'search',
        label: `Searched public web (${searchRes.citations.length} sources)`,
        status: 'done',
        citations: searchRes.citations,
      });
      messages.push({
        role: 'system',
        content: `Public web context gathered locally:\n${searchRes.summary}`,
      });
    }
  }

  let loopCount = 0;
  while (!sse.isAborted() && loopCount < maxSteps) {
    loopCount++;
    if (loopCount > 1) {
      sse.send('step', {
        id: `cont-${loopCount}`,
        kind: 'continuation',
        label: `Step ${loopCount} — continuing automatically`,
        status: 'done',
      });
    }

    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        tools: ollamaTools,
        stream: false,
        options: {
          num_ctx: numCtx,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Ollama returned HTTP ${res.status}: ${errText.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      message?: {
        role?: string;
        content?: string;
        tool_calls?: Array<{ function?: { name?: string; arguments?: Record<string, unknown> } }>;
      };
    };
    const msg = data.message;
    if (!msg) break;

    messages.push(msg as Record<string, unknown>);
    if (msg.content) {
      sse.send('text', { delta: msg.content });
    }

    const calls = msg.tool_calls ?? [];
    if (calls.length === 0) break;

    for (let i = 0; i < calls.length; i++) {
      const call = calls[i];
      const toolName = call.function?.name ?? '';
      const args = call.function?.arguments ?? {};
      const entry = toolMap.get(toolName);
      const stepId = `ollama-tool-${loopCount}-${i}`;
      const t0 = Date.now();

      sse.send('step', {
        id: stepId,
        kind: 'tool_call',
        label: `${entry?.def.serverName ?? 'Tool'} · ${entry?.def.originalName ?? toolName}`,
        serverName: entry?.def.serverName ?? 'Tool',
        toolName: entry?.def.originalName ?? toolName,
        args,
        status: 'running',
      });

      const out = !entry
        ? { ok: false as const, error: `Unknown tool "${toolName}".` }
        : entry.def.source === 'builtin'
        ? executeBuiltinTool(toolName, args, memory)
        : entry.server
        ? await callMcpTool(entry.server, entry.def.originalName, args)
        : { ok: false as const, error: 'MCP server disconnected.' };

      sse.send('step', {
        id: stepId,
        kind: 'tool_call',
        label: `${entry?.def.serverName ?? 'Tool'} · ${entry?.def.originalName ?? toolName}`,
        serverName: entry?.def.serverName ?? 'Tool',
        toolName: entry?.def.originalName ?? toolName,
        args,
        result: out.ok ? out.output : undefined,
        errorMessage: out.ok ? undefined : out.error,
        status: out.ok ? 'done' : 'error',
        elapsedMs: Date.now() - t0,
      });

      if (out.ok && 'stateChanged' in out && out.stateChanged) {
        sse.send('workspace', {
          notes: Array.from(memory.notes.values()),
          checklist: memory.checklist,
        });
      }

      messages.push({
        role: 'tool',
        content: JSON.stringify(out.ok ? out.output : { error: out.error }),
      });
    }

    if (!autoContinue && loopCount >= 2) break;
  }

  sse.send('done', {
    totalElapsedMs: Date.now() - startedAt,
    loopIterations: loopCount,
    stopped: sse.isAborted(),
    citations: allCitations,
    notes: Array.from(memory.notes.values()),
    checklist: memory.checklist,
  });
}

export async function runOpenAiLocalAgent(params: {
  config: LocalAiConfig;
  prompt: string;
  history: AgentMessage[];
  autoContinue: boolean;
  maxSteps: number;
  webSearch: boolean;
  speedMode?: SpeedMode;
  toolMap: Map<string, { def: McpToolDefinition; server?: McpServerConfig }>;
  memory: WorkspaceMemory;
  sse: LocalEngineSse;
}) {
  const { config, prompt, history, autoContinue, maxSteps, webSearch, speedMode = 'fast', toolMap, memory, sse } = params;
  const maxTokens = speedMode === 'deep' ? 4096 : speedMode === 'balanced' ? 2048 : 1024;
  const startedAt = Date.now();
  const base = config.endpoint.trim().replace(/\/+$/, '');
  const check = await validateRemoteMcpUrl(base);
  if (!check.ok) {
    sse.send('error', {
      message: isDesktopModeEnabled()
        ? check.error
        : 'LM Studio / llama.cpp runs on your local PC (http://127.0.0.1:1234/v1). Download roai.exe from the Desktop App tab to connect live, or switch to Built-in Local Engine in the Local AI tab.',
    });
    return;
  }

  const model = config.model.trim() || 'local-model';
  const oaiTools = Array.from(toolMap.values()).map(({ def }) => ({
    type: 'function',
    function: {
      name: def.name,
      description: def.description,
      parameters: def.parameters,
    },
  }));

  const messages: Array<Record<string, unknown>> = [
    {
      role: 'system',
      content:
        config.systemPrompt ||
        'You are roai, a fast local autonomous AI agent running without any cloud API. Use discovered MCP and Workspace tools step-by-step until finished.',
    },
    ...history.slice(-12).map((m) => ({ role: m.role, content: m.text })),
    { role: 'user', content: prompt },
  ];

  const allCitations: SearchCitation[] = [];
  if (webSearch && /\b(search|research|latest|look up|what is|who is)\b/i.test(prompt)) {
    const searchRes = await performKeylessWebSearch(prompt);
    for (const c of searchRes.citations) allCitations.push(c);
    if (searchRes.summary) {
      sse.send('step', {
        id: 'search-pre',
        kind: 'search',
        label: `Searched public web (${searchRes.citations.length} sources)`,
        status: 'done',
        citations: searchRes.citations,
      });
      messages.push({
        role: 'system',
        content: `Public web context gathered locally:\n${searchRes.summary}`,
      });
    }
  }

  let loopCount = 0;
  while (!sse.isAborted() && loopCount < maxSteps) {
    loopCount++;
    if (loopCount > 1) {
      sse.send('step', {
        id: `cont-${loopCount}`,
        kind: 'continuation',
        label: `Step ${loopCount} — continuing automatically`,
        status: 'done',
      });
    }

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        tools: oaiTools,
        max_tokens: maxTokens,
        stream: false,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Local model server returned HTTP ${res.status}: ${errText.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          role?: string;
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    const msg = data.choices?.[0]?.message;
    if (!msg) break;

    messages.push(msg as Record<string, unknown>);
    if (typeof msg.content === 'string' && msg.content) {
      sse.send('text', { delta: msg.content });
    }

    const calls = msg.tool_calls ?? [];
    if (calls.length === 0) break;

    for (let i = 0; i < calls.length; i++) {
      const call = calls[i];
      const toolName = call.function?.name ?? '';
      let args: Record<string, unknown> = {};
      try {
        args = call.function?.arguments ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {};
      } catch {
        args = {};
      }
      const entry = toolMap.get(toolName);
      const stepId = `local-tool-${loopCount}-${i}`;
      const t0 = Date.now();

      sse.send('step', {
        id: stepId,
        kind: 'tool_call',
        label: `${entry?.def.serverName ?? 'Tool'} · ${entry?.def.originalName ?? toolName}`,
        serverName: entry?.def.serverName ?? 'Tool',
        toolName: entry?.def.originalName ?? toolName,
        args,
        status: 'running',
      });

      const out = !entry
        ? { ok: false as const, error: `Unknown tool "${toolName}".` }
        : entry.def.source === 'builtin'
        ? executeBuiltinTool(toolName, args, memory)
        : entry.server
        ? await callMcpTool(entry.server, entry.def.originalName, args)
        : { ok: false as const, error: 'MCP server disconnected.' };

      sse.send('step', {
        id: stepId,
        kind: 'tool_call',
        label: `${entry?.def.serverName ?? 'Tool'} · ${entry?.def.originalName ?? toolName}`,
        serverName: entry?.def.serverName ?? 'Tool',
        toolName: entry?.def.originalName ?? toolName,
        args,
        result: out.ok ? out.output : undefined,
        errorMessage: out.ok ? undefined : out.error,
        status: out.ok ? 'done' : 'error',
        elapsedMs: Date.now() - t0,
      });

      if (out.ok && 'stateChanged' in out && out.stateChanged) {
        sse.send('workspace', {
          notes: Array.from(memory.notes.values()),
          checklist: memory.checklist,
        });
      }

      messages.push({
        role: 'tool',
        tool_call_id: call.id ?? `call-${i}`,
        content: JSON.stringify(out.ok ? out.output : { error: out.error }),
      });
    }

    if (!autoContinue && loopCount >= 2) break;
  }

  sse.send('done', {
    totalElapsedMs: Date.now() - startedAt,
    loopIterations: loopCount,
    stopped: sse.isAborted(),
    citations: allCitations,
    notes: Array.from(memory.notes.values()),
    checklist: memory.checklist,
  });
}
