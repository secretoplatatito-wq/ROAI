export type SpeedMode = 'fast' | 'balanced' | 'deep';

export type McpTransport = 'stdio' | 'http';

export type McpConnectionStatus =
  | 'connected'
  | 'awaiting_desktop'
  | 'disconnected'
  | 'error';

export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransport;
  command: string;
  args: string[];
  url?: string;
  enabled: boolean;
  description?: string;
  isDefault?: boolean;
  status: McpConnectionStatus;
  statusMessage?: string;
  lastCheckedAt?: string;
  discoveredTools: McpToolDefinition[];
}

export interface JsonSchemaProperty {
  type: string;
  description?: string;
  enum?: string[];
  items?: JsonSchemaProperty;
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
}

export interface McpToolDefinition {
  name: string;
  originalName: string;
  serverId: string;
  serverName: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, JsonSchemaProperty>;
    required?: string[];
  };
  source: 'builtin' | 'mcp';
}

export interface SearchCitation {
  url: string;
  title?: string;
}

export interface ExecutionStep {
  id: string;
  kind: 'tool_call' | 'search' | 'continuation';
  label: string;
  serverName?: string;
  toolName?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  status: 'running' | 'done' | 'error';
  elapsedMs?: number;
  citations?: SearchCitation[];
  errorMessage?: string;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  steps?: ExecutionStep[];
  citations?: SearchCitation[];
  model?: string;
  speedMode?: SpeedMode;
  totalElapsedMs?: number;
  loopIterations?: number;
  stopped?: boolean;
  error?: string;
}

export interface AgentSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AgentMessage[];
}

export interface ScratchpadNote {
  key: string;
  content: string;
  updatedAt: string;
}

export interface TaskChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface DesktopBundleFile {
  path: string;
  language: string;
  description: string;
  content: string;
}

export type LocalAiProvider = 'builtin' | 'ollama' | 'openai_local';

export interface LocalAiConfig {
  provider: LocalAiProvider;
  endpoint: string;
  model: string;
  systemPrompt?: string;
}

export interface ServerEnvironmentInfo {
  platform: string;
  isDesktopMode: boolean;
  isWindows: boolean;
  defaultProvider: LocalAiProvider;
  appName: string;
}
