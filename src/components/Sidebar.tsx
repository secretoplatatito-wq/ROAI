import React from 'react';
import {
  Bot,
  Cpu,
  Download,
  History,
  Plus,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { AgentSession } from '../types';

export type NavTab = 'agent' | 'mcp' | 'local' | 'desktop' | 'history';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  sessions: AgentSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  mcpCount: number;
  toolCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'agent', label: 'Agent', icon: Bot },
  { id: 'mcp', label: 'MCP Tools', icon: Wrench },
  { id: 'local', label: 'Local AI', icon: Cpu },
  { id: 'desktop', label: 'Desktop App', icon: Download },
  { id: 'history', label: 'History', icon: History },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  mcpCount,
  toolCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const content = (
    <div className="flex h-full flex-col border-r border-[#232936] bg-[#11141B]">
      {/* Brand row */}
      <div className="flex h-14 items-center justify-between px-4">
        <button
          type="button"
          onClick={() => {
            onSelectTab('agent');
            onCloseMobile();
          }}
          className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0"
        >
          roai
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-[#98A2B3] hover:bg-[#1A202C] hover:text-[#F8FAFC] lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary new task action */}
      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewSession();
            onSelectTab('agent');
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#2D3546] bg-[#161A23] px-3 py-2 text-sm font-medium text-[#E8ECF4] transition-colors hover:border-[#3E495F] hover:bg-[#1D2330] whitespace-nowrap"
        >
          <Plus className="h-4 w-4 text-sky-400" />
          <span>New Task</span>
        </button>
      </div>

      {/* Navigation */}
      <nav aria-label="Main navigation" className="space-y-0.5 px-2">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectTab(id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#1A2230] text-[#F8FAFC]'
                  : 'text-[#98A2B3] hover:bg-[#171B24] hover:text-[#E8ECF4]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-sky-400' : 'text-[#667085]'}`} />
                <span>{label}</span>
              </span>
              {id === 'mcp' && (
                <span className="font-mono text-[11px] text-[#667085] tabular-nums">
                  {toolCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Divider */}
      <div className="mx-3 my-4 border-t border-[#1E2430]" />

      {/* Recent sessions */}
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        <div className="px-3 pb-2 text-xs font-medium text-[#667085]">Recent Runs</div>
        {sessions.length === 0 ? (
          <p className="px-3 py-2 text-xs leading-relaxed text-[#667085]">
            Completed runs appear here automatically.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {sessions.slice(0, 14).map((session) => {
              const isCurrent = activeTab === 'agent' && session.id === activeSessionId;
              return (
                <li key={session.id} className="group flex items-center gap-1 rounded-lg pr-1 hover:bg-[#171B24]">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSession(session.id);
                      onSelectTab('agent');
                      onCloseMobile();
                    }}
                    className={`min-w-0 flex-1 truncate rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors ${
                      isCurrent ? 'font-medium text-sky-300' : 'text-[#B4BDCB] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {session.title || 'Untitled run'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSession(session.id)}
                    className="shrink-0 rounded p-1 text-[#667085] opacity-0 transition-opacity hover:bg-[#232936] hover:text-rose-400 focus:opacity-100 group-hover:opacity-100"
                    aria-label={`Delete run ${session.title || 'Untitled run'}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Quiet footer summary */}
      <div className="flex items-center gap-1.5 border-t border-[#1E2430] px-4 py-3 text-xs text-[#667085] whitespace-nowrap">
        <span className="tabular-nums">{mcpCount} MCP</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{toolCount} tools</span>
        <span aria-hidden="true">·</span>
        <span>Windows .exe</span>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden h-full w-[252px] shrink-0 lg:block">{content}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation backdrop"
            className="fixed inset-0 bg-black/60"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-[264px] max-w-[82vw]">{content}</aside>
        </div>
      )}
    </>
  );
}
