import React, { useMemo, useState } from 'react';
import { ArrowUpRight, CheckSquare, FileText, Search, Trash2 } from 'lucide-react';
import type { AgentSession, ScratchpadNote, TaskChecklistItem } from '../types';

interface HistoryViewProps {
  sessions: AgentSession[];
  notes: ScratchpadNote[];
  checklist: TaskChecklistItem[];
  onOpenSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onToggleChecklist: (id: string) => void;
  onDeleteNote: (key: string) => void;
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function HistoryView({
  sessions,
  notes,
  checklist,
  onOpenSession,
  onDeleteSession,
  onToggleChecklist,
  onDeleteNote,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  }, [sessions, query]);

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-8 lg:px-8">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F8FAFC]">
            History & Workspace Memory
          </h1>
          <p className="mt-1 text-sm text-[#98A2B3]">
            Saved agent runs, scratchpad notes, and active task checklists stored on this device.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#667085]" />
          <label htmlFor="history-search" className="sr-only">
            Search saved runs
          </label>
          <input
            id="history-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search runs..."
            className="w-full rounded-lg border border-[#232936] bg-[#11141B] py-2 pr-3 pl-9 text-sm text-[#E8ECF4] placeholder-[#667085] focus:border-sky-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Saved Runs Table */}
      <section className="mb-10">
        <div className="mb-3 flex items-center justify-between text-xs text-[#98A2B3]">
          <span className="font-medium text-[#E8ECF4]">Saved Runs</span>
          <span className="font-mono tabular-nums">{filtered.length} total</span>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-[#232936] bg-[#11141B] px-6 py-10 text-center">
            <p className="text-sm text-[#98A2B3]">
              {sessions.length === 0
                ? 'No saved runs yet. Start a task in the Agent tab to build your history.'
                : 'No runs match your search query.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#232936] bg-[#11141B]">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#232936] text-xs font-medium text-[#667085]">
                  <th className="px-4 py-3">Task</th>
                  <th className="px-4 py-3 text-right">Messages</th>
                  <th className="px-4 py-3 text-right">Steps</th>
                  <th className="px-4 py-3 text-right">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2330]">
                {filtered.map((session) => {
                  const totalSteps = session.messages.reduce(
                    (acc, m) => acc + (m.steps?.length ?? 0),
                    0
                  );
                  return (
                    <tr key={session.id} className="transition-colors hover:bg-[#161B25]">
                      <td className="max-w-md truncate px-4 py-3 font-medium text-[#E8ECF4]">
                        {session.title || 'Untitled run'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#98A2B3] tabular-nums">
                        {session.messages.length}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#98A2B3] tabular-nums">
                        {totalSteps}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#667085] tabular-nums">
                        {formatDate(session.updatedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenSession(session.id)}
                            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-sky-400 transition-colors hover:bg-sky-500/10"
                          >
                            <span>Open</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSession(session.id)}
                            className="rounded-md p-1.5 text-[#667085] transition-colors hover:bg-[#232936] hover:text-rose-400"
                            aria-label={`Delete run ${session.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Workspace Memory Split */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <div className="mb-3 flex items-center gap-2 text-xs font-medium text-[#E8ECF4]">
            <CheckSquare className="h-4 w-4 text-sky-400" />
            <span>Task Checklist</span>
            <span className="font-mono text-[#667085] tabular-nums">
              · {checklist.filter((c) => c.done).length}/{checklist.length}
            </span>
          </div>
          <div className="rounded-xl border border-[#232936] bg-[#11141B] p-4">
            {checklist.length === 0 ? (
              <p className="py-4 text-sm text-[#667085]">
                No active checklist items. Ask roai to plan a task checklist and it will populate here automatically.
              </p>
            ) : (
              <ul className="divide-y divide-[#1D2330]">
                {checklist.map((item) => (
                  <li key={item.id} className="flex items-start gap-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => onToggleChecklist(item.id)}
                      id={`chk-${item.id}`}
                      className="mt-1 h-4 w-4 rounded border-[#334155] bg-[#0B0D11] accent-sky-500"
                    />
                    <label
                      htmlFor={`chk-${item.id}`}
                      className={`text-sm leading-relaxed ${
                        item.done ? 'text-[#667085] line-through' : 'text-[#E8ECF4]'
                      }`}
                    >
                      {item.text}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section>
          <div className="mb-3 flex items-center gap-2 text-xs font-medium text-[#E8ECF4]">
            <FileText className="h-4 w-4 text-sky-400" />
            <span>Scratchpad Notes</span>
            <span className="font-mono text-[#667085] tabular-nums">· {notes.length}</span>
          </div>
          <div className="rounded-xl border border-[#232936] bg-[#11141B] p-4">
            {notes.length === 0 ? (
              <p className="py-4 text-sm text-[#667085]">
                No scratchpad notes saved yet. Ask roai to save notes during a multi-step run.
              </p>
            ) : (
              <ul className="divide-y divide-[#1D2330]">
                {notes.map((note) => (
                  <li key={note.key} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-sky-300">{note.key}</span>
                      <button
                        type="button"
                        onClick={() => onDeleteNote(note.key)}
                        className="rounded p-1 text-[#667085] hover:bg-[#232936] hover:text-rose-400"
                        aria-label={`Delete note ${note.key}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#B4BDCB]">
                      {note.content}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
