import type { McpToolDefinition, ScratchpadNote, TaskChecklistItem } from '../src/types.ts';
import { evaluateSafeMath } from '../src/utils/safeMath.ts';

export const BUILTIN_SERVER_ID = 'roai_workspace';
export const BUILTIN_SERVER_NAME = 'Workspace';

export const BUILTIN_TOOLS: McpToolDefinition[] = [
  {
    name: 'workspace__calculate_expression',
    originalName: 'calculate_expression',
    serverId: BUILTIN_SERVER_ID,
    serverName: BUILTIN_SERVER_NAME,
    description:
      'Safely evaluate an arithmetic expression supporting +, -, *, /, %, ^, and parentheses.',
    parameters: {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description: 'Arithmetic expression to evaluate, e.g. "(1440 * 900) / (390 * 844)".',
        },
      },
      required: ['expression'],
    },
    source: 'builtin',
  },
  {
    name: 'workspace__scratchpad_save',
    originalName: 'scratchpad_save',
    serverId: BUILTIN_SERVER_ID,
    serverName: BUILTIN_SERVER_NAME,
    description:
      'Save or overwrite a note inside the user workspace scratchpad so information persists across agent steps.',
    parameters: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description: 'Short identifier for the note (e.g. "mcp-summary" or "launch-notes").',
        },
        content: {
          type: 'string',
          description: 'Markdown or plain-text content to store under this key.',
        },
      },
      required: ['key', 'content'],
    },
    source: 'builtin',
  },
  {
    name: 'workspace__scratchpad_read',
    originalName: 'scratchpad_read',
    serverId: BUILTIN_SERVER_ID,
    serverName: BUILTIN_SERVER_NAME,
    description: 'Read a previously saved note from the workspace scratchpad by key.',
    parameters: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description: 'Key of the note to retrieve.',
        },
      },
      required: ['key'],
    },
    source: 'builtin',
  },
  {
    name: 'workspace__scratchpad_list',
    originalName: 'scratchpad_list',
    serverId: BUILTIN_SERVER_ID,
    serverName: BUILTIN_SERVER_NAME,
    description: 'List all note keys currently stored in the workspace scratchpad.',
    parameters: {
      type: 'object',
      properties: {},
    },
    source: 'builtin',
  },
  {
    name: 'workspace__task_checklist_update',
    originalName: 'task_checklist_update',
    serverId: BUILTIN_SERVER_ID,
    serverName: BUILTIN_SERVER_NAME,
    description:
      'Replace or update the active task checklist so the user can track autonomous progress step-by-step.',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description: 'Ordered checklist items.',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', description: 'Short task description.' },
              done: { type: 'boolean', description: 'Whether the task is finished.' },
            },
            required: ['text', 'done'],
          },
        },
      },
      required: ['items'],
    },
    source: 'builtin',
  },
  {
    name: 'workspace__current_datetime',
    originalName: 'current_datetime',
    serverId: BUILTIN_SERVER_ID,
    serverName: BUILTIN_SERVER_NAME,
    description: 'Return the current ISO timestamp, UTC date, and host platform metadata.',
    parameters: {
      type: 'object',
      properties: {},
    },
    source: 'builtin',
  },
];

export interface WorkspaceMemory {
  notes: Map<string, ScratchpadNote>;
  checklist: TaskChecklistItem[];
}

export function createWorkspaceMemory(
  initialNotes?: ScratchpadNote[],
  initialChecklist?: TaskChecklistItem[]
): WorkspaceMemory {
  const notes = new Map<string, ScratchpadNote>();
  if (Array.isArray(initialNotes)) {
    for (const note of initialNotes.slice(0, 50)) {
      if (note && typeof note.key === 'string' && typeof note.content === 'string') {
        notes.set(note.key.slice(0, 80), {
          key: note.key.slice(0, 80),
          content: note.content.slice(0, 20000),
          updatedAt: typeof note.updatedAt === 'string' ? note.updatedAt : new Date().toISOString(),
        });
      }
    }
  }

  const checklist: TaskChecklistItem[] = [];
  if (Array.isArray(initialChecklist)) {
    for (let i = 0; i < Math.min(initialChecklist.length, 40); i++) {
      const item = initialChecklist[i];
      if (item && typeof item.text === 'string') {
        checklist.push({
          id: typeof item.id === 'string' ? item.id.slice(0, 40) : `task-${i + 1}`,
          text: item.text.slice(0, 240),
          done: Boolean(item.done),
        });
      }
    }
  }

  return { notes, checklist };
}

export function executeBuiltinTool(
  toolName: string,
  args: Record<string, unknown>,
  memory: WorkspaceMemory
): { ok: true; output: unknown; stateChanged?: boolean } | { ok: false; error: string } {
  switch (toolName) {
    case 'workspace__calculate_expression':
    case 'calculate_expression': {
      const expr = typeof args.expression === 'string' ? args.expression : '';
      try {
        const result = evaluateSafeMath(expr);
        return {
          ok: true,
          output: { expression: expr, result, rounded: Number(result.toFixed(6)) },
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to evaluate expression.',
        };
      }
    }

    case 'workspace__scratchpad_save':
    case 'scratchpad_save': {
      const key = typeof args.key === 'string' ? args.key.trim().slice(0, 80) : '';
      const content = typeof args.content === 'string' ? args.content.slice(0, 20000) : '';
      if (!key) return { ok: false, error: 'Note key is required.' };
      const note: ScratchpadNote = {
        key,
        content,
        updatedAt: new Date().toISOString(),
      };
      memory.notes.set(key, note);
      return {
        ok: true,
        output: { saved: true, key, length: content.length, updatedAt: note.updatedAt },
        stateChanged: true,
      };
    }

    case 'workspace__scratchpad_read':
    case 'scratchpad_read': {
      const key = typeof args.key === 'string' ? args.key.trim() : '';
      const found = memory.notes.get(key);
      if (!found) {
        return { ok: false, error: `No note found for key "${key}".` };
      }
      return { ok: true, output: found };
    }

    case 'workspace__scratchpad_list':
    case 'scratchpad_list': {
      const entries = Array.from(memory.notes.values()).map((n) => ({
        key: n.key,
        preview: n.content.slice(0, 100),
        updatedAt: n.updatedAt,
      }));
      return { ok: true, output: { count: entries.length, notes: entries } };
    }

    case 'workspace__task_checklist_update':
    case 'task_checklist_update': {
      const rawItems = Array.isArray(args.items) ? args.items : [];
      const next: TaskChecklistItem[] = [];
      for (let i = 0; i < Math.min(rawItems.length, 40); i++) {
        const item = rawItems[i] as Record<string, unknown>;
        if (item && typeof item.text === 'string' && item.text.trim()) {
          next.push({
            id: `task-${i + 1}`,
            text: item.text.trim().slice(0, 240),
            done: Boolean(item.done),
          });
        }
      }
      memory.checklist = next;
      return {
        ok: true,
        output: { updated: true, total: next.length, completed: next.filter((t) => t.done).length },
        stateChanged: true,
      };
    }

    case 'workspace__current_datetime':
    case 'current_datetime': {
      const now = new Date();
      return {
        ok: true,
        output: {
          iso: now.toISOString(),
          utcDate: now.toUTCString(),
          platform: process.platform,
          desktopMode: process.env.ROAI_DESKTOP_MODE === '1',
        },
      };
    }

    default:
      return { ok: false, error: `Unknown built-in tool "${toolName}".` };
  }
}
