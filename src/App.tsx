import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Menu, Trash2 } from 'lucide-react';
import type {
  AgentMessage,
  AgentSession,
  ExecutionStep,
  LocalAiConfig,
  McpServerConfig,
  McpToolDefinition,
  ScratchpadNote,
  SearchCitation,
  ServerEnvironmentInfo,
  SpeedMode,
  TaskChecklistItem,
} from './types';
import { DEFAULT_MCP_SERVERS } from './utils/defaultConfig';
import { Sidebar, type NavTab } from './components/Sidebar';
import { AgentView } from './components/AgentView';
import { McpToolsView } from './components/McpToolsView';
import { LocalAiView } from './components/LocalAiView';
import { DesktopExeView } from './components/DesktopExeView';
import { HistoryView } from './components/HistoryView';

const STORAGE_SERVERS = 'roai_mcp_servers_v1';
const STORAGE_SESSIONS = 'roai_sessions_v1';
const STORAGE_NOTES = 'roai_notes_v1';
const STORAGE_CHECKLIST = 'roai_checklist_v1';
const STORAGE_PREFS = 'roai_prefs_v1';
const STORAGE_LOCAL_AI = 'roai_local_ai_v1';

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function makeSession(): AgentSession {
  const now = new Date().toISOString();
  return {
    id: `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: '',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

const TAB_TITLES: Record<NavTab, string> = {
  agent: 'Agent',
  mcp: 'MCP Tools',
  local: 'Local AI',
  desktop: 'Desktop App',
  history: 'History',
};

const DEFAULT_LOCAL_AI: LocalAiConfig = {
  provider: 'builtin',
  endpoint: '',
  model: 'roai-local-core',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('agent');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [envInfo, setEnvInfo] = useState<ServerEnvironmentInfo>({
    platform: 'linux',
    isDesktopMode: false,
    isWindows: false,
    defaultProvider: 'builtin',
    appName: 'roai',
  });

  const [localAi, setLocalAi] = useState<LocalAiConfig>(() => {
    const saved = readStorage<LocalAiConfig | null>(STORAGE_LOCAL_AI, null);
    return saved && saved.provider ? saved : DEFAULT_LOCAL_AI;
  });

  const [servers, setServers] = useState<McpServerConfig[]>(() => {
    const saved = readStorage<McpServerConfig[]>(STORAGE_SERVERS, []);
    return saved.length > 0 ? saved : DEFAULT_MCP_SERVERS;
  });

  const [builtinTools, setBuiltinTools] = useState<McpToolDefinition[]>([]);
  const [sessions, setSessions] = useState<AgentSession[]>(() =>
    readStorage<AgentSession[]>(STORAGE_SESSIONS, [])
  );
  const [currentSessionId, setCurrentSessionId] = useState<string>(() => {
    const saved = readStorage<AgentSession[]>(STORAGE_SESSIONS, []);
    return saved[0]?.id ?? makeSession().id;
  });
  const [activeDraft, setActiveDraft] = useState<AgentSession | null>(() => {
    const saved = readStorage<AgentSession[]>(STORAGE_SESSIONS, []);
    return saved[0] ? null : makeSession();
  });

  const [notes, setNotes] = useState<ScratchpadNote[]>(() =>
    readStorage<ScratchpadNote[]>(STORAGE_NOTES, [])
  );
  const [checklist, setChecklist] = useState<TaskChecklistItem[]>(() =>
    readStorage<TaskChecklistItem[]>(STORAGE_CHECKLIST, [])
  );

  const initialPrefs = readStorage<{
    speedMode?: SpeedMode;
    webSearch?: boolean;
    autoContinue?: boolean;
    maxSteps?: number;
  }>(STORAGE_PREFS, {});

  const [speedMode, setSpeedMode] = useState<SpeedMode>(initialPrefs.speedMode ?? 'fast');
  const [webSearch, setWebSearch] = useState<boolean>(initialPrefs.webSearch ?? true);
  const [autoContinue, setAutoContinue] = useState<boolean>(initialPrefs.autoContinue ?? true);
  const [maxSteps, setMaxSteps] = useState<number>(initialPrefs.maxSteps ?? 25);

  const [isRunning, setIsRunning] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Persist changes to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SERVERS, JSON.stringify(servers));
    } catch {
      // ignore quota errors
    }
  }, [servers]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SESSIONS, JSON.stringify(sessions.slice(0, 40)));
    } catch {
      // ignore quota errors
    }
  }, [sessions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_NOTES, JSON.stringify(notes));
    } catch {
      // ignore
    }
  }, [notes]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CHECKLIST, JSON.stringify(checklist));
    } catch {
      // ignore
    }
  }, [checklist]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_PREFS,
        JSON.stringify({ speedMode, webSearch, autoContinue, maxSteps })
      );
    } catch {
      // ignore
    }
  }, [speedMode, webSearch, autoContinue, maxSteps]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LOCAL_AI, JSON.stringify(localAi));
    } catch {
      // ignore
    }
  }, [localAi]);

  // Fetch environment metadata and built-in tools
  useEffect(() => {
    fetch('/api/env')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setEnvInfo(data as ServerEnvironmentInfo);
      })
      .catch(() => {});

    fetch('/api/tools/builtin')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.tools && Array.isArray(data.tools)) {
          setBuiltinTools(data.tools as McpToolDefinition[]);
        }
      })
      .catch(() => {});
  }, []);

  const currentSession = useMemo(() => {
    return (
      sessions.find((s) => s.id === currentSessionId) ??
      (activeDraft?.id === currentSessionId ? activeDraft : null) ??
      makeSession()
    );
  }, [sessions, currentSessionId, activeDraft]);

  const totalToolCount = useMemo(() => {
    return builtinTools.length + servers.reduce((acc, s) => acc + s.discoveredTools.length, 0);
  }, [builtinTools, servers]);

  const talktoaiStatus = useMemo(() => {
    const found = servers.find((s) => s.name.toLowerCase() === 'talktoai');
    if (!found) return 'ready';
    if (found.status === 'connected') return `${found.discoveredTools.length} tools`;
    if (found.status === 'awaiting_desktop') return 'Windows app required';
    if (found.status === 'error') return 'error';
    return 'not checked';
  }, [servers]);

  const localEngineLabel = useMemo(() => {
    if (localAi.provider === 'ollama') return `Ollama · ${localAi.model || 'qwen2.5:3b'}`;
    if (localAi.provider === 'openai_local') return `Local LLM · ${localAi.model || 'local-model'}`;
    return 'Built-in Local AI';
  }, [localAi]);

  const upsertSession = useCallback((updated: AgentSession) => {
    setSessions((prev) => {
      const idx = prev.findIndex((s) => s.id === updated.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = updated;
        return next;
      }
      return [updated, ...prev];
    });
    setActiveDraft((prev) => (prev?.id === updated.id ? null : prev));
  }, []);

  const handleNewSession = useCallback(() => {
    if (isRunning) {
      abortControllerRef.current?.abort();
      setIsRunning(false);
    }
    const fresh = makeSession();
    setActiveDraft(fresh);
    setCurrentSessionId(fresh.id);
  }, [isRunning]);

  const handleDeleteSession = useCallback(
    (id: string) => {
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (currentSessionId === id) {
        const fresh = makeSession();
        setActiveDraft(fresh);
        setCurrentSessionId(fresh.id);
      }
    },
    [currentSessionId]
  );

  const handleClearCurrentThread = useCallback(() => {
    handleNewSession();
  }, [handleNewSession]);

  const handleAddServer = useCallback((server: McpServerConfig) => {
    setServers((prev) => [server, ...prev]);
  }, []);

  const handleRemoveServer = useCallback((id: string) => {
    setServers((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleToggleServer = useCallback((id: string) => {
    setServers((prev) =>
      prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s))
    );
  }, []);

  const handleDiscoverServer = useCallback(async (server: McpServerConfig) => {
    try {
      const res = await fetch('/api/mcp/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ server }),
      });
      const data = await res.json();
      setServers((prev) =>
        prev.map((s) =>
          s.id === server.id
            ? {
                ...s,
                status: data.status ?? 'error',
                statusMessage: data.statusMessage ?? data.error ?? 'Connection check completed.',
                discoveredTools: Array.isArray(data.tools) ? data.tools : [],
                lastCheckedAt: data.lastCheckedAt ?? new Date().toISOString(),
              }
            : s
        )
      );
    } catch (err) {
      setServers((prev) =>
        prev.map((s) =>
          s.id === server.id
            ? {
                ...s,
                status: 'error',
                statusMessage:
                  err instanceof Error ? err.message : 'Network error checking MCP server.',
              }
            : s
        )
      );
    }
  }, []);

  const handleToggleChecklist = useCallback((id: string) => {
    setChecklist((prev) =>
      prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item))
    );
  }, []);

  const handleDeleteNote = useCallback((key: string) => {
    setNotes((prev) => prev.filter((n) => n.key !== key));
  }, []);

  const handleStop = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsRunning(false);
  }, []);

  const handleSend = useCallback(
    async (prompt: string) => {
      if (isRunning) return;

      const userMsg: AgentMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: prompt,
        createdAt: new Date().toISOString(),
      };
      const assistantMsgId = `a-${Date.now() + 1}`;
      const assistantMsg: AgentMessage = {
        id: assistantMsgId,
        role: 'assistant',
        text: '',
        createdAt: new Date().toISOString(),
        steps: [],
        citations: [],
        speedMode,
      };

      const historyPrior = currentSession.messages;
      const baseSession: AgentSession = {
        ...currentSession,
        title: currentSession.title || prompt.slice(0, 64),
        updatedAt: new Date().toISOString(),
        messages: [...historyPrior, userMsg, assistantMsg],
      };

      setCurrentSessionId(baseSession.id);
      upsertSession(baseSession);
      setIsRunning(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const workingSteps: ExecutionStep[] = [];
      let workingText = '';
      let workingCitations: SearchCitation[] = [];

      const pushAssistantPatch = (patch: Partial<AgentMessage>) => {
        setSessions((prev) => {
          const idx = prev.findIndex((s) => s.id === baseSession.id);
          if (idx === -1) return prev;
          const next = [...prev];
          const sess = { ...next[idx], updatedAt: new Date().toISOString() };
          sess.messages = sess.messages.map((m) =>
            m.id === assistantMsgId ? { ...m, ...patch } : m
          );
          next[idx] = sess;
          return next;
        });
      };

      try {
        const res = await fetch('/api/agent/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt,
            history: historyPrior,
            speedMode,
            webSearch,
            autoContinue,
            maxSteps,
            mcpServers: servers,
            localAi,
            notes,
            checklist,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`Server responded with ${res.status}.`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let splitIdx: number;
          while ((splitIdx = buffer.indexOf('\n\n')) !== -1) {
            const rawEvent = buffer.slice(0, splitIdx);
            buffer = buffer.slice(splitIdx + 2);

            let eventName = 'message';
            let dataLine = '';
            for (const line of rawEvent.split('\n')) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
            }
            if (!dataLine) continue;

            let payload: Record<string, unknown> = {};
            try {
              payload = JSON.parse(dataLine) as Record<string, unknown>;
            } catch {
              continue;
            }

            if (eventName === 'text' && typeof payload.delta === 'string') {
              workingText += payload.delta;
              pushAssistantPatch({ text: workingText });
            } else if (eventName === 'step') {
              const incoming = payload as unknown as ExecutionStep;
              const existingIdx = workingSteps.findIndex((s) => s.id === incoming.id);
              if (existingIdx >= 0) {
                workingSteps[existingIdx] = incoming;
              } else {
                workingSteps.push(incoming);
              }
              pushAssistantPatch({ steps: [...workingSteps] });
            } else if (eventName === 'workspace') {
              if (Array.isArray(payload.notes)) setNotes(payload.notes as ScratchpadNote[]);
              if (Array.isArray(payload.checklist)) setChecklist(payload.checklist as TaskChecklistItem[]);
            } else if (eventName === 'error') {
              pushAssistantPatch({
                error: typeof payload.message === 'string' ? payload.message : 'Agent error.',
              });
            } else if (eventName === 'done') {
              if (Array.isArray(payload.citations)) {
                workingCitations = payload.citations as SearchCitation[];
              }
              if (Array.isArray(payload.notes)) setNotes(payload.notes as ScratchpadNote[]);
              if (Array.isArray(payload.checklist)) setChecklist(payload.checklist as TaskChecklistItem[]);
              pushAssistantPatch({
                text: workingText,
                steps: [...workingSteps],
                citations: workingCitations,
                totalElapsedMs:
                  typeof payload.totalElapsedMs === 'number' ? payload.totalElapsedMs : undefined,
                loopIterations:
                  typeof payload.loopIterations === 'number' ? payload.loopIterations : undefined,
                stopped: Boolean(payload.stopped),
              });
            }
          }
        }
      } catch (err) {
        if (controller.signal.aborted) {
          pushAssistantPatch({ stopped: true });
        } else {
          pushAssistantPatch({
            error: err instanceof Error ? err.message : 'Failed to connect to roai server.',
          });
        }
      } finally {
        setIsRunning(false);
        abortControllerRef.current = null;
      }
    },
    [
      isRunning,
      speedMode,
      webSearch,
      autoContinue,
      maxSteps,
      currentSession,
      servers,
      localAi,
      notes,
      checklist,
      upsertSession,
    ]
  );

  return (
    <div className="flex h-full overflow-hidden bg-[#0B0D11] text-[#E8ECF4]">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        sessions={sessions}
        activeSessionId={currentSession.id}
        onSelectSession={(id) => {
          setCurrentSessionId(id);
          setActiveDraft(null);
        }}
        onNewSession={handleNewSession}
        onDeleteSession={handleDeleteSession}
        mcpCount={servers.length}
        toolCount={totalToolCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean single-row top header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#1C222E] bg-[#0B0D11] px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-[#98A2B3] hover:bg-[#171B24] hover:text-[#F8FAFC] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm whitespace-nowrap">
              <span className="font-display font-semibold text-[#F8FAFC] lg:hidden">roai</span>
              <span className="text-[#667085] lg:hidden" aria-hidden="true">/</span>
              <span className="truncate font-medium text-[#E8ECF4]">
                {TAB_TITLES[activeTab]}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {activeTab === 'agent' && currentSession.messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearCurrentThread}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#232936] bg-[#11141B] px-3 py-1.5 text-xs font-medium text-[#B4BDCB] transition-colors hover:bg-[#181D27] hover:text-[#F8FAFC] whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            )}
            {activeTab !== 'desktop' && (
              <button
                type="button"
                onClick={() => setActiveTab('desktop')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#161C27] border border-[#283142] px-3 py-1.5 text-xs font-medium text-[#E8ECF4] transition-colors hover:border-sky-500/50 hover:text-sky-300 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-sky-400" />
                <span>Get .exe</span>
              </button>
            )}
          </div>
        </header>

        {/* Active workspace panel */}
        <main className="min-h-0 flex-1 overflow-y-auto">
          {activeTab === 'agent' && (
            <AgentView
              messages={currentSession.messages}
              isRunning={isRunning}
              speedMode={speedMode}
              webSearch={webSearch}
              autoContinue={autoContinue}
              maxSteps={maxSteps}
              mcpServerCount={servers.length}
              toolCount={totalToolCount}
              talktoaiStatus={talktoaiStatus}
              localEngineLabel={localEngineLabel}
              checklist={checklist}
              onSpeedChange={setSpeedMode}
              onWebSearchChange={setWebSearch}
              onAutoContinueChange={setAutoContinue}
              onMaxStepsChange={setMaxSteps}
              onSend={handleSend}
              onStop={handleStop}
              onOpenMcpTab={() => setActiveTab('mcp')}
              onOpenLocalTab={() => setActiveTab('local')}
              onToggleChecklist={handleToggleChecklist}
            />
          )}

          {activeTab === 'mcp' && (
            <McpToolsView
              servers={servers}
              builtinTools={builtinTools}
              isDesktopMode={envInfo.isDesktopMode}
              notes={notes}
              checklist={checklist}
              onAddServer={handleAddServer}
              onRemoveServer={handleRemoveServer}
              onToggleServer={handleToggleServer}
              onDiscoverServer={handleDiscoverServer}
              onWorkspaceUpdate={(nextNotes, nextChecklist) => {
                setNotes(nextNotes);
                setChecklist(nextChecklist);
              }}
            />
          )}

          {activeTab === 'local' && (
            <LocalAiView
              config={localAi}
              isDesktopMode={envInfo.isDesktopMode}
              onChange={setLocalAi}
            />
          )}

          {activeTab === 'desktop' && <DesktopExeView />}

          {activeTab === 'history' && (
            <HistoryView
              sessions={sessions}
              notes={notes}
              checklist={checklist}
              onOpenSession={(id) => {
                setCurrentSessionId(id);
                setActiveDraft(null);
                setActiveTab('agent');
              }}
              onDeleteSession={handleDeleteSession}
              onToggleChecklist={handleToggleChecklist}
              onDeleteNote={handleDeleteNote}
            />
          )}
        </main>
      </div>
    </div>
  );
}
