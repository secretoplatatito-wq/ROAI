import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2, Monitor } from 'lucide-react';
import type { DesktopBundleFile } from '../types';
import { TALKTOAI_ARGS, TALKTOAI_COMMAND } from '../utils/defaultConfig';

export function DesktopExeView() {
  const [files, setFiles] = useState<DesktopBundleFile[]>([]);
  const [selectedPath, setSelectedPath] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/export/bundle-files')
      .then((res) => {
        if (!res.ok) throw new Error('Could not load desktop packaging files.');
        return res.json();
      })
      .then((data: { files: DesktopBundleFile[] }) => {
        if (!active) return;
        setFiles(data.files);
        if (data.files[0]) setSelectedPath(data.files[0].path);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load desktop bundle.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleCopyFile = async () => {
    if (!selectedFile) return;
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    setError('');
    try {
      const res = await fetch('/api/export/roai-zip');
      if (!res.ok) throw new Error('Failed to build GitHub repository ZIP.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'roai-github-exe.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-5 border-b border-[#232936] pb-7 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <div className="mb-2 flex items-center gap-2 text-xs text-[#98A2B3]">
            <Monitor className="h-4 w-4 text-sky-400" />
            <span>Windows Desktop Packaging</span>
            <span aria-hidden="true">·</span>
            <span>GitHub Actions</span>
            <span aria-hidden="true">·</span>
            <span>Electron Builder</span>
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F8FAFC] sm:text-3xl">
            Build roai.exe from GitHub
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#98A2B3]">
            Download the complete GitHub repository with an automated Windows build workflow,
            native Electron desktop shell, and pre-configured stdio bridge for your local{' '}
            <span className="font-mono text-[#E8ECF4]">talktoai_bridge.py</span> server.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloading}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-[#061018] transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
        >
          <Download className="h-4 w-4" />
          <span>{downloading ? 'Packaging ZIP...' : 'Download GitHub Repo (.zip)'}</span>
        </button>
      </div>

      {error && (
        <div className="mt-5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* 3-step guide */}
      <div className="my-7 grid gap-5 md:grid-cols-3">
        <div className="border-t border-[#232936] pt-4">
          <div className="font-display text-sm font-semibold text-[#F8FAFC]">
            01. Push to GitHub
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-[#98A2B3]">
            Extract <span className="font-mono text-xs text-[#E8ECF4]">roai-github-exe.zip</span> and push it to a new GitHub repository. All source files and workflows are included.
          </p>
        </div>
        <div className="border-t border-[#232936] pt-4">
          <div className="font-display text-sm font-semibold text-[#F8FAFC]">
            02. Actions builds roai.exe
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-[#98A2B3]">
            GitHub runs <span className="font-mono text-xs text-[#E8ECF4]">build-windows-exe.yml</span> on <span className="font-mono text-xs text-[#E8ECF4]">windows-latest</span> and outputs both the NSIS installer and portable <span className="font-mono text-xs text-[#E8ECF4]">roai.exe</span>.
          </p>
        </div>
        <div className="border-t border-[#232936] pt-4">
          <div className="font-display text-sm font-semibold text-[#F8FAFC]">
            03. Connects talktoai live
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-[#98A2B3]">
            When <span className="font-mono text-xs text-[#E8ECF4]">roai.exe</span> runs on your PC, it sets <span className="font-mono text-xs text-[#E8ECF4]">ROAI_DESKTOP_MODE=1</span> and spawns your Python MCP bridge automatically.
          </p>
        </div>
      </div>

      {/* Pre-configured command strip */}
      <div className="mb-7 rounded-xl border border-[#232936] bg-[#11141B] px-4 py-3">
        <div className="text-xs font-medium text-[#667085]">Embedded Windows MCP target</div>
        <div className="mt-1 overflow-x-auto font-mono text-xs text-sky-300 whitespace-nowrap">
          &quot;{TALKTOAI_COMMAND}&quot; {TALKTOAI_ARGS.map((a) => `"${a}"`).join(' ')}
        </div>
      </div>

      {/* File explorer */}
      {loading ? (
        <div className="h-80 animate-pulse rounded-xl border border-[#232936] bg-[#11141B]" />
      ) : (
        <div className="grid overflow-hidden rounded-xl border border-[#232936] bg-[#11141B] lg:grid-cols-[290px_1fr]">
          <div className="border-b border-[#232936] bg-[#0E1117] p-2 lg:border-r lg:border-b-0">
            <div className="px-3 py-2 text-xs font-medium text-[#667085]">Generated desktop files</div>
            <ul className="space-y-0.5">
              {files.map((file) => {
                const active = selectedFile?.path === file.path;
                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'bg-[#1A2230] font-medium text-sky-300'
                          : 'text-[#B4BDCB] hover:bg-[#161B24] hover:text-[#F8FAFC]'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
                      <span className="truncate font-mono">{file.path}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {selectedFile && (
            <div className="flex min-w-0 flex-col">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232936] px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate font-mono text-sm font-medium text-[#F8FAFC]">
                    {selectedFile.path}
                  </div>
                  <div className="mt-0.5 text-xs text-[#98A2B3]">{selectedFile.description}</div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyFile}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#2D3546] bg-[#161A23] px-3 py-1.5 text-xs font-medium text-[#E8ECF4] transition-colors hover:bg-[#1F2633]"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="max-h-[480px] overflow-auto bg-[#0B0D11] p-4 font-mono text-[12.5px] leading-relaxed text-[#D8E1EE]">
                <code>{selectedFile.content}</code>
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
