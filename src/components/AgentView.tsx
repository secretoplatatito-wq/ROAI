import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  Loader2,
  Repeat,
  Square,
  Wrench,
} from 'lucide-react';
import type {
  AgentMessage,
  ExecutionStep,
  SearchCitation,
  SpeedMode,
  TaskChecklistItem,
} from '../types';
import { SafeMarkdown } from '../utils/markdown';
import { QUICK_PROMPTS } from '../utils/defaultConfig';

interface AgentViewProps {
  messages: AgentMessage[];
  isRunning: boolean;
  speedMode: SpeedMode;
  webSearch: boolean;
  autoContinue: boolean;
  maxSteps: number;
  mcpServerCount: number;
  toolCount: number;
  talktoaiStatus: string;
  localEngineLabel: string;
  checklist: TaskChecklistItem[];
  onSpeedChange: (mode: SpeedMode) => void;
  onWebSearchChange: (enabled: boolean) => void;
  onAutoContinueChange: (enabled: boolean) => void;
  onMaxStepsChange: (steps: number) => void;
  onSend: (prompt: string) => void;
  onStop: () => void;
  onOpenMcpTab: () => void;
  onOpenLocalTab: () => void;
  onToggleChecklist: (id: string) => void;
}

function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function safeDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function StepRow({ step }: { step: ExecutionStep }) {
  const [expanded, setExpanded] = useState(false);
  const canExpand =
    Boolean(step.args && Object.keys(step.args).length > 0) ||
    step.result !== undefined ||
    Boolean(step.errorMessage) ||
    Boolean(step.citations && step.citations.length > 0);

  return (
    <div className="border-b border-[#1C222E] last:border-b-0">
      <button
        type="button"
        disabled={!canExpand}
        onClick={() => canExpand && setExpanded((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors ${
          canExpand ? 'hover:bg-[#161B25]' : 'cursor-default'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {step.kind === 'search' ? (
            <Globe className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          ) : step.kind === 'continuation' ? (
            <Repeat className="h-3.5 w-3.5 shrink-0 text-[#98A2B3]" />
          ) : (
            <Wrench className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          )}
          <span className="truncate font-mono text-[#D8E1EE]">{step.label}</span>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 text-[11px]">
          {step.elapsedMs !== undefined && step.status !== 'running' && (
            <span className="font-mono text-[#667085] tabular-nums">
              {formatDuration(step.elapsedMs)}
            </span>
          )}
          <span
            className={
              step.status === 'running'
                ? 'inline-flex items-center gap-1 text-sky-400'
                : step.status === 'error'
                ? 'text-rose-400'
                : 'text-emerald-400'
            }
          >
            {step.status === 'running' && <Loader2 className="h-3 w-3 animate-spin" />}
            <span>
              {step.status === 'running'
                ? 'Running'
                : step.status === 'error'
                ? 'Error'
                : 'Done'}
            </span>
          </span>
          {canExpand &&
            (expanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#667085]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#667085]" />
            ))}
        </div>
      </button>

      {expanded && canExpand && (
        <div className="space-y-2.5 bg-[#0B0D11] px-3 py-2.5 text-xs">
          {step.args && Object.keys(step.args).length > 0 && (
            <div>
              <div className="mb-1 text-[11px] font-medium text-[#667085]">Arguments</div>
              <pre className="overflow-x-auto font-mono text-[11.5px] leading-relaxed text-[#C8D1DF]">
                {JSON.stringify(step.args, null, 2)}
              </pre>
            </div>
          )}
          {step.result !== undefined && (
            <div>
              <div className="mb-1 text-[11px] font-medium text-[#667085]">Result</div>
              <pre className="max-h-48 overflow-auto font-mono text-[11.5px] leading-relaxed text-emerald-200/90">
                {JSON.stringify(step.result, null, 2)}
              </pre>
            </div>
          )}
          {step.errorMessage && (
            <div className="text-xs text-rose-300">{step.errorMessage}</div>
          )}
          {step.citations && step.citations.length > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {step.citations.map((c) => (
                <a
                  key={c.url}
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                >
                  <span className="truncate max-w-[240px]">{c.title || safeDomain(c.url)}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CitationList({ citations }: { citations: SearchCitation[] }) {
  if (citations.length === 0) return null;
  return (
    <div className="mt-4 border-t border-[#1C222E] pt-3">
      <div className="mb-1.5 text-xs font-medium text-[#667085]">Sources</div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        {citations.slice(0, 8).map((c) => (
          <a
            key={c.url}
            href={c.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sky-400/90 transition-colors hover:text-sky-300"
          >
            <span className="max-w-[240px] truncate">{c.title || safeDomain(c.url)}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        ))}
      </div>
    </div>
  );
}

export function AgentView({
  messages,
  isRunning,
  speedMode,
  webSearch,
  autoContinue,
  maxSteps,
  mcpServerCount,
  toolCount,
  talktoaiStatus,
  localEngineLabel,
  checklist,
  onSpeedChange,
  onWebSearchChange,
  onAutoContinueChange,
  onMaxStepsChange,
  onSend,
  onStop,
  onOpenMcpTab,
  onOpenLocalTab,
  onToggleChecklist,
}: AgentViewProps) {
  const [input, setInput] = useState('');
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isRunning]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isRunning) return;
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    onSend(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  };

  return (
    <div className="flex h-full flex-col">
      {/* Main scroll area */}
      <div className="flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col justify-center px-5 py-12 lg:px-8">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[#F8FAFC] text-balance sm:text-4xl">
              What should roai execute?
            </h1>
            <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-[#98A2B3]">
              Local-first autonomous agent with zero cloud API keys, instant multi-step tool execution, keyless web lookup, and automatic MCP server discovery.
            </p>

            {/* Unboxed inline status summary */}
            <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#98A2B3]">
              <button
                type="button"
                onClick={onOpenLocalTab}
                className="text-emerald-400 transition-colors hover:text-emerald-300"
              >
                {localEngineLabel}
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenMcpTab}
                className="text-sky-400 transition-colors hover:text-sky-300"
              >
                {mcpServerCount} MCP server{mcpServerCount === 1 ? '' : 's'} ({talktoaiStatus})
              </button>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{toolCount} tools ready</span>
              <span aria-hidden="true">·</span>
              <span>No API key</span>
            </div>

            {/* Quick prompts */}
            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              {QUICK_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => onSend(item.prompt)}
                  className="flex flex-col items-start rounded-xl border border-[#232936] bg-[#11141B] p-4 text-left transition-colors hover:border-[#374151] hover:bg-[#161B25]"
                >
                  <span className="font-display text-sm font-semibold text-[#F1F5F9]">
                    {item.title}
                  </span>
                  <span className="mt-1 text-xs leading-relaxed text-[#98A2B3]">
                    {item.subtitle}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-3xl space-y-8 px-5 py-8 lg:px-8">
            {messages.map((msg) => (
              <article key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : ''}>
                {msg.role === 'user' ? (
                  <div className="max-w-[85%] rounded-2xl border border-[#263042] bg-[#161C27] px-4 py-3 text-[15px] leading-relaxed text-[#F1F5F9]">
                    {msg.text}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Execution steps */}
                    {msg.steps && msg.steps.length > 0 && (
                      <div className="overflow-hidden rounded-xl border border-[#232936] bg-[#11141B]">
                        {msg.steps.map((step) => (
                          <StepRow key={step.id} step={step} />
                        ))}
                      </div>
                    )}

                    {/* Error state */}
                    {msg.error && (
                      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                        {msg.error}
                      </div>
                    )}

                    {/* Streamed response */}
                    {msg.text ? (
                      <div className="text-[15px] text-[#E2E8F0]">
                        <SafeMarkdown content={msg.text} />
                      </div>
                    ) : !msg.error && isRunning ? (
                      <div className="flex items-center gap-2 py-2 text-sm text-[#98A2B3]">
                        <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                        <span>Thinking and selecting tools...</span>
                      </div>
                    ) : null}

                    {/* Citations */}
                    {msg.citations && msg.citations.length > 0 && (
                      <CitationList citations={msg.citations} />
                    )}

                    {/* Quiet run summary metadata */}
                    {(msg.totalElapsedMs || msg.stopped) && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085]">
                        {msg.stopped && <span className="text-amber-300">Stopped by user</span>}
                        {msg.stopped && msg.totalElapsedMs ? <span aria-hidden="true">·</span> : null}
                        {msg.loopIterations && msg.loopIterations > 1 ? (
                          <>
                            <span className="font-mono tabular-nums">
                              {msg.loopIterations} autonomous steps
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        ) : null}
                        {msg.totalElapsedMs ? (
                          <span className="font-mono tabular-nums">
                            {formatDuration(msg.totalElapsedMs)}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))}

            {/* Inline active checklist preview when populated by agent */}
            {checklist.length > 0 && (
              <div className="rounded-xl border border-[#232936] bg-[#11141B] p-4">
                <div className="mb-2 flex items-center justify-between text-xs text-[#98A2B3]">
                  <span className="font-medium text-[#E8ECF4]">Active Checklist</span>
                  <span className="font-mono tabular-nums">
                    {checklist.filter((c) => c.done).length}/{checklist.length} done
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {checklist.map((item) => (
                    <li key={item.id} className="flex items-start gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={item.done}
                        onChange={() => onToggleChecklist(item.id)}
                        id={`inline-chk-${item.id}`}
                        className="mt-1 h-4 w-4 accent-sky-500"
                      />
                      <label
                        htmlFor={`inline-chk-${item.id}`}
                        className={item.done ? 'text-[#667085] line-through' : 'text-[#DCE3EE]'}
                      >
                        {item.text}
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      {/* Bottom composer dock */}
      <div className="border-t border-[#1C222E] bg-[#0B0D11] px-4 py-3 sm:px-6">
        <form onSubmit={handleSubmit} className="mx-auto w-full max-w-3xl">
          <div className="overflow-hidden rounded-xl border border-[#283142] bg-[#11141B] transition-colors focus-within:border-sky-500/70">
            <label htmlFor="agent-prompt-input" className="sr-only">
              Ask roai to execute a task
            </label>
            <textarea
              id="agent-prompt-input"
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={handleTextareaChange}
              onKeyDown={handleKeyDown}
              placeholder="Tell roai what to search, discover, or execute continuously..."
              className="block max-h-[180px] w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] text-[#F1F5F9] placeholder-[#667085] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1C222E] px-3 py-2">
              {/* Controls */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Speed mode segmented buttons */}
                <div className="flex items-center rounded-lg bg-[#0B0D11] p-0.5" role="group" aria-label="Response speed mode">
                  {(['fast', 'balanced', 'deep'] as SpeedMode[]).map((mode) => {
                    const active = speedMode === mode;
                    const label = mode === 'fast' ? 'Fast' : mode === 'balanced' ? 'Balanced' : 'Deep';
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onSpeedChange(mode)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#1D2534] text-[#F8FAFC]'
                            : 'text-[#667085] hover:text-[#B4BDCB]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => onWebSearchChange(!webSearch)}
                  aria-pressed={webSearch}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    webSearch
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'text-[#667085] hover:bg-[#171C26] hover:text-[#B4BDCB]'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>Web Search</span>
                </button>

                <button
                  type="button"
                  onClick={() => onAutoContinueChange(!autoContinue)}
                  aria-pressed={autoContinue}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    autoContinue
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'text-[#667085] hover:bg-[#171C26] hover:text-[#B4BDCB]'
                  }`}
                >
                  <Repeat className="h-3.5 w-3.5" />
                  <span>Auto-Run</span>
                </button>

                <label htmlFor="max-steps-select" className="sr-only">
                  Maximum autonomous steps
                </label>
                <select
                  id="max-steps-select"
                  value={maxSteps}
                  onChange={(e) => onMaxStepsChange(Number(e.target.value))}
                  className="rounded-md border border-[#232936] bg-[#0B0D11] px-2 py-1 font-mono text-xs text-[#98A2B3] focus:border-sky-500 focus:outline-none"
                >
                  <option value={10}>10 steps</option>
                  <option value={25}>25 steps</option>
                  <option value={50}>50 steps</option>
                </select>
              </div>

              {/* Run / Stop primary action */}
              {isRunning ? (
                <button
                  type="button"
                  onClick={onStop}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-400 whitespace-nowrap"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-[#061018] transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-[#1E2430] disabled:text-[#667085] disabled:opacity-100 whitespace-nowrap"
                  aria-label="Run task"
                >
                  <span>Run</span>
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
