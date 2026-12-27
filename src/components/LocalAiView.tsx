import React, { useState } from 'react';
import { Check, Cpu, RefreshCw, Terminal } from 'lucide-react';
import type { LocalAiConfig, LocalAiProvider } from '../types';

interface LocalAiViewProps {
  config: LocalAiConfig;
  isDesktopMode: boolean;
  onChange: (next: LocalAiConfig) => void;
}

const PROVIDERS: Array<{
  id: LocalAiProvider;
  title: string;
  subtitle: string;
  defaultEndpoint: string;
  defaultModel: string;
}> = [
  {
    id: 'builtin',
    title: 'Built-in Local Engine',
    subtitle: 'Zero API keys, zero downloads, instant (< 10ms) multi-step MCP & workspace tool execution.',
    defaultEndpoint: '',
    defaultModel: 'roai-local-core',
  },
  {
    id: 'ollama',
    title: 'Ollama (Local LLM)',
    subtitle: 'Runs open-weight models directly on your Windows GPU/CPU with full MCP tool calling.',
    defaultEndpoint: 'http://127.0.0.1:11434',
    defaultModel: 'qwen2.5:3b',
  },
  {
    id: 'openai_local',
    title: 'LM Studio / llama.cpp',
    subtitle: 'Connects to any local OpenAI-compatible model server without an API key.',
    defaultEndpoint: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
  },
];

export function LocalAiView({ config, isDesktopMode, onChange }: LocalAiViewProps) {
  const [detecting, setDetecting] = useState(false);
  const [detectedModels, setDetectedModels] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [statusOk, setStatusOk] = useState<boolean | null>(null);

  const selectProvider = (id: LocalAiProvider) => {
    const preset = PROVIDERS.find((p) => p.id === id);
    if (!preset) return;
    setStatusMessage('');
    setStatusOk(null);
    setDetectedModels([]);
    onChange({
      ...config,
      provider: id,
      endpoint: preset.defaultEndpoint,
      model: preset.defaultModel,
    });
  };

  const handleDetectModels = async () => {
    setDetecting(true);
    setStatusMessage('');
    try {
      const res = await fetch('/api/local-ai/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ localAi: config }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        models?: string[];
        message?: string;
      };
      setStatusOk(Boolean(data.ok));
      setStatusMessage(data.message ?? '');
      if (Array.isArray(data.models) && data.models.length > 0) {
        setDetectedModels(data.models);
        if (!data.models.includes(config.model)) {
          onChange({ ...config, model: data.models[0] });
        }
      }
    } catch (err) {
      setStatusOk(false);
      setStatusMessage(err instanceof Error ? err.message : 'Could not check local models.');
    } finally {
      setDetecting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-8 lg:px-8">
      <div className="mb-7 border-b border-[#232936] pb-6">
        <div className="mb-2 flex items-center gap-2 text-xs text-[#98A2B3]">
          <Cpu className="h-4 w-4 text-sky-400" />
          <span>100% Local AI</span>
          <span aria-hidden="true">·</span>
          <span>No cloud API keys</span>
          <span aria-hidden="true">·</span>
          <span>Zero external AI billing</span>
        </div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F8FAFC]">
          Local AI Engine
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[#98A2B3]">
          roai runs completely without cloud AI APIs. Use the instant built-in autonomous planner right now, or connect a local model running on your PC via Ollama, LM Studio, or llama.cpp.
        </p>
      </div>

      {/* Engine selector */}
      <div className="mb-8 grid gap-3 md:grid-cols-3">
        {PROVIDERS.map((p) => {
          const active = config.provider === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => selectProvider(p.id)}
              aria-pressed={active}
              className={`flex flex-col items-start rounded-xl border p-4 text-left transition-colors ${
                active
                  ? 'border-sky-500/70 bg-[#141E2C]'
                  : 'border-[#232936] bg-[#11141B] hover:border-[#374151] hover:bg-[#161B25]'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-display text-sm font-semibold text-[#F8FAFC]">
                  {p.title}
                </span>
                {active && <Check className="h-4 w-4 shrink-0 text-sky-400" />}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#98A2B3]">{p.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Provider configuration */}
      <section className="mb-8 rounded-xl border border-[#232936] bg-[#11141B] p-5">
        {config.provider === 'builtin' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                Built-in Local Core (Active)
              </h2>
              <span className="text-xs font-medium text-emerald-400">Ready offline</span>
            </div>
            <p className="text-sm leading-relaxed text-[#B4BDCB]">
              Runs locally with zero downloads and zero API keys. It parses your goals, evaluates math safely, plans and updates checklists, saves/reads scratchpad notes, performs keyless public web lookups (DuckDuckGo &amp; Wikipedia), and automatically calls matching tools discovered on your MCP servers.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                {config.provider === 'ollama' ? 'Ollama Connection' : 'LM Studio / llama.cpp Connection'}
              </h2>
              <button
                type="button"
                onClick={handleDetectModels}
                disabled={detecting}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2D3546] bg-[#161A23] px-3 py-1.5 text-xs font-medium text-[#E8ECF4] transition-colors hover:bg-[#1F2633] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${detecting ? 'animate-spin' : ''}`} />
                <span>{detecting ? 'Checking...' : 'Detect Models'}</span>
              </button>
            </div>

            {!isDesktopMode && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
                Localhost model servers (<span className="font-mono">127.0.0.1</span>) connect live when you launch <span className="font-mono">roai.exe</span> on your Windows PC. In this cloud preview, switch to <strong>Built-in Local Engine</strong> for instant offline runs.
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="local-endpoint" className="mb-1.5 block text-xs font-medium text-[#98A2B3]">
                  Local Server URL
                </label>
                <input
                  id="local-endpoint"
                  type="url"
                  value={config.endpoint}
                  onChange={(e) => onChange({ ...config, endpoint: e.target.value })}
                  placeholder={config.provider === 'ollama' ? 'http://127.0.0.1:11434' : 'http://127.0.0.1:1234/v1'}
                  className="w-full rounded-lg border border-[#232936] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E8ECF4] placeholder-[#667085] focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="local-model" className="mb-1.5 block text-xs font-medium text-[#98A2B3]">
                  Model Name
                </label>
                <input
                  id="local-model"
                  type="text"
                  value={config.model}
                  onChange={(e) => onChange({ ...config, model: e.target.value })}
                  placeholder={config.provider === 'ollama' ? 'qwen2.5:3b' : 'local-model'}
                  className="w-full rounded-lg border border-[#232936] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E8ECF4] placeholder-[#667085] focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            {detectedModels.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {detectedModels.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onChange({ ...config, model: m })}
                    className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors ${
                      config.model === m
                        ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                        : 'border-[#232936] bg-[#0B0D11] text-[#B4BDCB] hover:border-[#374151]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            {statusMessage && (
              <p className={`text-xs ${statusOk ? 'text-emerald-400' : 'text-amber-300'}`}>
                {statusMessage}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Quick Windows setup tips */}
      <section className="rounded-xl border border-[#232936] bg-[#11141B] p-5">
        <div className="mb-3 flex items-center gap-2 text-xs font-medium text-[#E8ECF4]">
          <Terminal className="h-4 w-4 text-sky-400" />
          <span>Fastest local LLM recommendations for Windows (no API needed)</span>
        </div>
        <div className="space-y-3 text-xs text-[#98A2B3]">
          <div>
            <div className="text-[#E8ECF4]">Ollama — ultra-fast small model with native MCP tool calling</div>
            <pre className="mt-1.5 overflow-x-auto rounded-lg bg-[#0B0D11] px-3 py-2 font-mono text-[12px] text-sky-300">
              ollama pull qwen2.5:3b
            </pre>
          </div>
          <div>
            <div className="text-[#E8ECF4]">Ollama — stronger local reasoning &amp; coding model</div>
            <pre className="mt-1.5 overflow-x-auto rounded-lg bg-[#0B0D11] px-3 py-2 font-mono text-[12px] text-sky-300">
              ollama pull qwen2.5:7b
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
