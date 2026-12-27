import type { McpServerConfig } from '../types';

export const TALKTOAI_COMMAND =
  'C:\\Users\\Roxanne\\AppData\\Local\\Programs\\Python\\Python312\\python.exe';

export const TALKTOAI_ARGS = [
  'C:\\Users\\Roxanne\\Videos\\talktoai_bridge.py',
  '--mcp',
  '--share',
];

export const DEFAULT_MCP_SERVERS: McpServerConfig[] = [
  {
    id: 'talktoai',
    name: 'talktoai',
    transport: 'stdio',
    command: TALKTOAI_COMMAND,
    args: TALKTOAI_ARGS,
    enabled: true,
    description: 'Local Windows Python MCP bridge for talktoai (--mcp --share).',
    isDefault: true,
    status: 'awaiting_desktop',
    statusMessage:
      'Configured for Windows desktop execution. Download the roai .exe repo or run the local bridge on your PC to connect live.',
    discoveredTools: [],
  },
];

export const QUICK_PROMPTS: Array<{
  title: string;
  subtitle: string;
  prompt: string;
}> = [
  {
    title: 'Research MCP updates',
    subtitle: 'Live web search with citations',
    prompt:
      'Search the web for the latest Model Context Protocol (MCP) specification updates and summarize the key changes clearly with sources.',
  },
  {
    title: 'Plan a task checklist',
    subtitle: 'Chains workspace tools automatically',
    prompt:
      'Create a concise 4-step launch checklist for packaging roai.exe via GitHub Actions and save it to the task checklist tool, then save a quick summary note to the scratchpad.',
  },
  {
    title: 'Run a live calculation',
    subtitle: 'Multi-step reasoning + tool call',
    prompt:
      'Calculate (1440 * 900) / (390 * 844) and compare the desktop to mobile viewport pixel area using the calculator tool, then save the takeaway.',
  },
];
