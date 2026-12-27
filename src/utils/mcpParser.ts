/**
 * Pure parser and formatter utilities for MCP server CLI definitions.
 * Handles Windows backslashes inside double quotes without treating `\` as an escape.
 */

export interface ParsedMcpCommand {
  name: string;
  transport: 'stdio' | 'http';
  command: string;
  args: string[];
  url?: string;
}

export function tokenizeCommandLine(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hasToken = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      hasToken = true;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
    } else if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
    } else {
      current += ch;
      hasToken = true;
    }
  }

  if (hasToken) {
    tokens.push(current);
  }

  return tokens;
}

export function parseMcpAddCommand(rawInput: string): {
  ok: true;
  parsed: ParsedMcpCommand;
} | {
  ok: false;
  error: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste an MCP command or HTTP endpoint URL.' };
  }

  // Allow direct HTTP/HTTPS MCP server URLs
  if (/^https?:\/\//i.test(trimmed) && !trimmed.includes(' ')) {
    try {
      const parsedUrl = new URL(trimmed);
      const hostnameSlug = parsedUrl.hostname.replace(/[^a-zA-Z0-9_-]/g, '_');
      return {
        ok: true,
        parsed: {
          name: hostnameSlug || 'http_mcp',
          transport: 'http',
          command: '',
          args: [],
          url: parsedUrl.toString(),
        },
      };
    } catch {
      return { ok: false, error: 'Invalid HTTP MCP server URL.' };
    }
  }

  // Fix common paste typos like "mcpmcp add ..."
  const normalized = trimmed.replace(/^(?:mcp)+(?=\s+add\b)/i, 'mcp');

  const tokens = tokenizeCommandLine(normalized);
  if (tokens.length === 0) {
    return { ok: false, error: 'Could not read any command tokens.' };
  }

  let cursor = 0;

  // Strip optional leading CLI tool names: "claude mcp add", "codex mcp add", "mcp add"
  if (
    tokens[cursor]?.toLowerCase() === 'claude' ||
    tokens[cursor]?.toLowerCase() === 'codex' ||
    tokens[cursor]?.toLowerCase() === 'gemini'
  ) {
    cursor++;
  }
  if (tokens[cursor]?.toLowerCase() === 'mcp') {
    cursor++;
  }
  if (tokens[cursor]?.toLowerCase() === 'add') {
    cursor++;
  }

  // Skip optional flags before server name like "--transport stdio" or "-s user"
  let transport: 'stdio' | 'http' = 'stdio';
  while (cursor < tokens.length && tokens[cursor].startsWith('-') && tokens[cursor] !== '--') {
    const flag = tokens[cursor];
    if (flag === '--transport' || flag === '-t') {
      const val = tokens[cursor + 1]?.toLowerCase();
      if (val === 'http' || val === 'sse') {
        transport = 'http';
      }
      cursor += 2;
    } else if (flag === '--scope' || flag === '-s') {
      cursor += 2;
    } else {
      cursor += 1;
    }
  }

  const name = tokens[cursor];
  if (!name || !/^[a-zA-Z0-9._-]+$/.test(name)) {
    return {
      ok: false,
      error: 'Include a valid server name (letters, numbers, hyphens, or underscores).',
    };
  }
  cursor++;

  while (cursor < tokens.length && tokens[cursor].startsWith('-') && tokens[cursor] !== '--') {
    const flag = tokens[cursor];
    if (flag === '--transport' || flag === '-t') {
      const val = tokens[cursor + 1]?.toLowerCase();
      if (val === 'http' || val === 'sse') {
        transport = 'http';
      }
      cursor += 2;
    } else if (flag === '--scope' || flag === '-s') {
      cursor += 2;
    } else {
      cursor += 1;
    }
  }

  if (tokens[cursor] === '--') {
    cursor++;
  }

  const rest = tokens.slice(cursor);
  if (rest.length === 0) {
    return {
      ok: false,
      error: `Missing executable command or URL for server "${name}".`,
    };
  }

  if (rest.length === 1 && /^https?:\/\//i.test(rest[0])) {
    try {
      const parsedUrl = new URL(rest[0]);
      return {
        ok: true,
        parsed: {
          name,
          transport: 'http',
          command: '',
          args: [],
          url: parsedUrl.toString(),
        },
      };
    } catch {
      return { ok: false, error: 'Invalid HTTP MCP server URL.' };
    }
  }

  return {
    ok: true,
    parsed: {
      name,
      transport,
      command: rest[0],
      args: rest.slice(1),
    },
  };
}

export function isWindowsPath(filePath: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(filePath) || filePath.startsWith('\\\\');
}

export function formatMcpAddCommand(
  name: string,
  command: string,
  args: string[],
  url?: string,
  transport?: 'stdio' | 'http'
): string {
  if (transport === 'http' && url) {
    return `mcp add --transport http ${name} ${url}`;
  }
  const quoteArg = (arg: string) => (/\s/.test(arg) || arg.includes('\\') || arg.startsWith('--') ? `"${arg}"` : arg);
  const parts = [command, ...args].filter(Boolean).map(quoteArg);
  return `mcp add ${name} -- ${parts.join(' ')}`;
}

export function sanitizeToolFunctionName(serverName: string, toolName: string): string {
  const cleanServer = serverName.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
  const cleanTool = toolName.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
  const combined = `${cleanServer}__${cleanTool}`;
  return combined.slice(0, 64);
}
