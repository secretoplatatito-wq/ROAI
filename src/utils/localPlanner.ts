import type { McpToolDefinition } from '../types';

export interface LocalTaskPlanStep {
  kind: 'calculate' | 'checklist' | 'note_save' | 'note_read' | 'note_list' | 'datetime' | 'web_search' | 'mcp_tool';
  reason: string;
  toolName?: string;
  args: Record<string, unknown>;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'using', 'use',
  'run', 'can', 'you', 'please', 'make', 'give', 'tell', 'show', 'me', 'my',
  'about', 'what', 'when', 'where', 'how', 'who', 'why', 'are', 'was', 'will',
  'then', 'also', 'just', 'like', 'your', 'our', 'tool', 'tools', 'mcp',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_.\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function extractMathExpression(prompt: string): string | null {
  // Match expressions like "(1440 * 900) / (390 * 844)", "12 * 13 + 4", "2^10"
  const candidates = prompt.match(/[\d(][\d\s+\-*/%^().]{2,120}[\d)]/g);
  if (!candidates) return null;

  let best: string | null = null;
  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!/[+\-*/%^]/.test(trimmed)) continue;
    // Skip dates like 2026-12-26
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) continue;
    if (!/\d/.test(trimmed)) continue;
    // Must look balanced
    let depth = 0;
    let balanced = true;
    for (const ch of trimmed) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (depth < 0) balanced = false;
    }
    if (!balanced || depth !== 0) continue;
    if (!best || trimmed.length > best.length) {
      best = trimmed;
    }
  }
  return best;
}

export function extractChecklistItems(prompt: string): string[] {
  const lower = prompt.toLowerCase();
  // Check if user provided explicit bullet or numbered list
  const explicitLines = prompt
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^([-*•]|\d+[.)])\s+/.test(l))
    .map((l) => l.replace(/^([-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

  if (explicitLines.length > 0) {
    return explicitLines.slice(0, 12);
  }

  // Otherwise check for comma-separated list after colon
  const colonIdx = prompt.indexOf(':');
  if (colonIdx !== -1 && colonIdx < prompt.length - 4) {
    const tail = prompt.slice(colonIdx + 1).trim();
    const parts = tail
      .split(/,\s*|\s+and\s+/i)
      .map((p) => p.replace(/\.$/, '').trim())
      .filter((p) => p.length > 2 && p.length < 120);
    if (parts.length >= 2) return parts.slice(0, 12);
  }

  // Domain-specific smart checklist for roai / exe / github packaging
  if (lower.includes('roai') || lower.includes('.exe') || lower.includes('github')) {
    return [
      'Download roai-github-exe.zip from the Desktop App tab',
      'Push the extracted repository files to a new GitHub repo',
      'Run the Build roai.exe GitHub Actions workflow on windows-latest',
      'Launch roai.exe on Windows to connect talktoai_bridge.py live',
    ];
  }

  if (lower.includes('mcp') || lower.includes('talktoai')) {
    return [
      'Verify Python 3.12 and talktoai_bridge.py paths on Windows',
      'Launch roai.exe with ROAI_DESKTOP_MODE=1 enabled',
      'Click Discover Tools on talktoai to load all MCP schemas',
      'Run a multi-step test command against the discovered tools',
    ];
  }

  return [
    `Define the goal: ${prompt.slice(0, 72)}`,
    'Inspect discovered MCP and Workspace tools',
    'Execute the required actions step-by-step',
    'Review results and save summary notes',
  ];
}

export function extractNoteKey(prompt: string): string {
  const quoted = prompt.match(/(?:key|named|called|as)\s+["']([a-zA-Z0-9._-]{2,48})["']/i);
  if (quoted) return quoted[1].toLowerCase();

  const lower = prompt.toLowerCase();
  if (lower.includes('pixel') || lower.includes('viewport')) return 'viewport-ratio';
  if (lower.includes('checklist') || lower.includes('launch')) return 'launch-plan';
  if (lower.includes('mcp')) return 'mcp-notes';
  if (lower.includes('calc') || lower.includes('math') || extractMathExpression(prompt)) {
    return 'calc-takeaway';
  }
  return `note-${Date.now().toString(36).slice(-4)}`;
}

export function matchDiscoveredMcpTool(
  prompt: string,
  mcpTools: McpToolDefinition[]
): { tool: McpToolDefinition; score: number; args: Record<string, unknown> } | null {
  if (mcpTools.length === 0) return null;
  const tokens = tokenize(prompt);
  if (tokens.length === 0) return null;

  let best: { tool: McpToolDefinition; score: number; args: Record<string, unknown> } | null = null;

  for (const tool of mcpTools) {
    if (tool.source !== 'mcp') continue;
    const haystack = `${tool.originalName} ${tool.serverName} ${tool.description}`.toLowerCase();
    const toolTokens = new Set(tokenize(haystack.replace(/[_.-]/g, ' ')));
    let score = 0;

    for (const tok of tokens) {
      if (tool.originalName.toLowerCase().includes(tok)) score += 3;
      else if (toolTokens.has(tok)) score += 1.5;
    }

    if (score >= 2) {
      const args: Record<string, unknown> = {};
      const props = tool.parameters?.properties ?? {};
      const keys = Object.keys(props);
      for (const k of keys) {
        const prop = props[k];
        if (prop.type === 'string') {
          args[k] = prompt;
        } else if (prop.type === 'boolean') {
          args[k] = true;
        } else if (prop.type === 'number' || prop.type === 'integer') {
          const numMatch = prompt.match(/-?\d+(\.\d+)?/);
          args[k] = numMatch ? Number(numMatch[0]) : 1;
        }
      }
      if (!best || score > best.score) {
        best = { tool, score, args };
      }
    }
  }

  return best;
}

export function extractSearchQuery(prompt: string): string {
  return prompt
    .replace(
      /^(?:please\s+)?(?:search(?:\s+the\s+web|\s+online|\s+internet)?(?:\s+for)?|look\s+up|find(?:\s+out)?(?:\s+about)?|research|what\s+is|what\s+are|who\s+is|tell\s+me\s+about)\s+/i,
      ''
    )
    .replace(/\s+(?:and\s+summarize|with\s+sources|clearly|online|on\s+the\s+internet).*$/i, '')
    .trim()
    .slice(0, 120);
}

export function planLocalTask(
  prompt: string,
  options: {
    webSearch: boolean;
    availableTools: McpToolDefinition[];
  }
): LocalTaskPlanStep[] {
  const lower = prompt.toLowerCase();
  const steps: LocalTaskPlanStep[] = [];

  // 1. Check for discovered external MCP tool matches first!
  const mcpMatch = matchDiscoveredMcpTool(prompt, options.availableTools);
  if (mcpMatch) {
    steps.push({
      kind: 'mcp_tool',
      reason: `Matched discovered MCP tool "${mcpMatch.tool.originalName}" on ${mcpMatch.tool.serverName}`,
      toolName: mcpMatch.tool.name,
      args: mcpMatch.args,
    });
  }

  // 2. Date/time query
  if (/\b(time|date|today|day is it|timestamp|clock|utc)\b/i.test(lower)) {
    steps.push({
      kind: 'datetime',
      reason: 'Read current system date and timestamp',
      toolName: 'workspace__current_datetime',
      args: {},
    });
  }

  // 3. Math calculation
  const expr = extractMathExpression(prompt);
  if (expr) {
    steps.push({
      kind: 'calculate',
      reason: `Evaluate arithmetic expression "${expr}"`,
      toolName: 'workspace__calculate_expression',
      args: { expression: expr },
    });
  }

  // 4. Scratchpad list / read
  if (/\b(list|show|view)\b.*\b(notes?|scratchpad)\b/i.test(lower)) {
    steps.push({
      kind: 'note_list',
      reason: 'List saved workspace scratchpad notes',
      toolName: 'workspace__scratchpad_list',
      args: {},
    });
  } else if (/\b(read|open|get|recall|check)\b.*\b(note|scratchpad)\b/i.test(lower)) {
    steps.push({
      kind: 'note_read',
      reason: 'Read saved note from workspace scratchpad',
      toolName: 'workspace__scratchpad_read',
      args: { key: extractNoteKey(prompt) },
    });
  }

  // 5. Checklist creation
  if (/\b(checklist|todo|to-do|plan|steps for|launch steps)\b/i.test(lower)) {
    const items = extractChecklistItems(prompt).map((text) => ({ text, done: false }));
    steps.push({
      kind: 'checklist',
      reason: `Save ${items.length}-item task checklist`,
      toolName: 'workspace__task_checklist_update',
      args: { items },
    });
  }

  // 6. Web search (keyless!)
  const explicitSearch = /\b(search|look\s?up|research|latest|news|update|updates|documentation|spec|what\s+is|who\s+is|find\s+info)\b/i.test(
    lower
  );
  const wantsSearch =
    options.webSearch &&
    (explicitSearch || (steps.length === 0 && lower.length > 5 && !/\b(hi|hello|hey|thanks|thank you|who are you)\b/i.test(lower.trim())));

  if (wantsSearch) {
    const query = extractSearchQuery(prompt);
    if (query) {
      steps.push({
        kind: 'web_search',
        reason: `Search public web sources for "${query}"`,
        args: { query },
      });
    }
  }

  // 7. Save note / takeaway (runs after calculation/checklist/search so content reflects results!)
  if (/\b(save|store|remember|write|record|note|takeaway|scratchpad)\b/i.test(lower)) {
    steps.push({
      kind: 'note_save',
      reason: 'Save summary takeaway to workspace scratchpad',
      toolName: 'workspace__scratchpad_save',
      args: { key: extractNoteKey(prompt), content: prompt },
    });
  }

  return steps;
}
