import { useRef, useState } from 'react';
import {
  ArrowUpRight,
  GitBranch,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Server,
  Loader2,
  FileArchive,
} from 'lucide-react';
import { ingestGithubRepository, ingestZipRepository } from '../services/api';

export default function HeroSection({
  health,
  healthError,
  onRefreshHealth,
  onRepositoryIngested,
}) {
  const [mode, setMode] = useState('github');
  const [repoUrl, setRepoUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef(null);

  const extractApiError = (err, fallback) =>
    err?.response?.data?.error || err?.message || fallback;

  const handleGithubSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!repoUrl.trim()) {
      setErrorMsg('Please enter a public GitHub repository URL.');
      return;
    }

    setIsLoading(true);
    try {
      const data = await ingestGithubRepository(repoUrl.trim());
      onRepositoryIngested(data.repository);
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Failed to ingest GitHub repository.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleZipSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!selectedFile) {
      setErrorMsg('Please select a .zip repository archive first.');
      return;
    }

    setIsLoading(true);
    try {
      const data = await ingestZipRepository(selectedFile);
      onRepositoryIngested(data.repository);
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Failed to ingest ZIP archive.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileChange = (file) => {
    setErrorMsg('');
    if (file) {
      setSelectedFile(file);
    }
  };

  return (
    <section className="relative mx-auto max-w-7xl px-6 pt-20 pb-20 md:pt-28 md:pb-24">
      <div className="max-w-4xl">
        <div className="mb-8 inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1.5 text-xs text-zinc-300 backdrop-blur-md">
          <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
          <span className="font-mono tracking-wide uppercase text-[11px]">
            Multi-Agent Repository Intelligence Platform
          </span>
        </div>

        <h1 className="font-display text-5xl leading-[1.02] font-semibold tracking-tight text-white sm:text-6xl md:text-7xl">
          Understand. Trace.{' '}
          <span className="bg-gradient-to-r from-zinc-100 via-cyan-200 to-zinc-400 bg-clip-text text-transparent">
            Predict. Release.
          </span>
        </h1>

        <p className="mt-6 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
          RepoMind AI builds a deterministic knowledge graph from your source code—mapping
          architecture, tracing execution flows, predicting change impact before you edit, and
          gating releases safely with Flagsmith.
        </p>
      </div>

      {/* Ingestion & Live System Status Grid */}
      <div id="ingest" className="mt-14 grid gap-6 lg:grid-cols-12">
        <div className="liquid-glass rounded-2xl p-6 lg:col-span-7 md:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-xs tracking-widest text-zinc-400 uppercase">
              01 / Ingest Repository
            </span>

            {/* Mode Switcher */}
            <div className="inline-flex rounded-xl border border-white/10 bg-black/40 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('github');
                  setErrorMsg('');
                }}
                className={`rounded-lg px-3 py-1.5 font-mono text-xs transition cursor-pointer ${
                  mode === 'github'
                    ? 'bg-white text-black font-medium'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                GitHub URL
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('zip');
                  setErrorMsg('');
                }}
                className={`rounded-lg px-3 py-1.5 font-mono text-xs transition cursor-pointer ${
                  mode === 'zip'
                    ? 'bg-white text-black font-medium'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                ZIP Upload
              </button>
            </div>
          </div>

          {mode === 'github' ? (
            <form onSubmit={handleGithubSubmit} className="mt-6">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <GitBranch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="url"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    disabled={isLoading}
                    placeholder="https://github.com/owner/repository"
                    className="w-full rounded-xl border border-white/10 bg-black/40 py-3 pr-4 pl-10 font-mono text-sm text-white placeholder-zinc-500 outline-none transition focus:border-cyan-400/50 disabled:opacity-60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-medium text-black transition hover:bg-cyan-100 disabled:opacity-60 cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Cloning...
                    </>
                  ) : (
                    <>
                      Analyze Repo
                      <ArrowUpRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
              <p className="mt-3 font-mono text-[11px] text-zinc-500">
                Strict HTTPS github.com policy · Shallow clone · No script execution
              </p>
            </form>
          ) : (
            <form onSubmit={handleZipSubmit} className="mt-6">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleFileChange(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-7 text-center transition ${
                  isDragging
                    ? 'border-cyan-400/60 bg-cyan-500/10'
                    : 'border-white/15 bg-black/30 hover:border-white/30'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
                {selectedFile ? (
                  <div className="flex items-center gap-3">
                    <FileArchive className="h-5 w-5 text-cyan-300" />
                    <div className="text-left">
                      <p className="font-mono text-xs text-white">{selectedFile.name}</p>
                      <p className="font-mono text-[11px] text-zinc-400">
                        {(selectedFile.size / 1024).toFixed(1)} KB · Click to replace
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <Upload className="h-5 w-5 text-cyan-300" />
                    <p className="mt-2 text-sm text-zinc-300">
                      Drop a <span className="font-mono text-white">.zip</span> repository here or
                      click to browse
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-zinc-500">
                      Magic-byte verified · Traversal & ZIP-bomb protected
                    </p>
                  </>
                )}
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="submit"
                  disabled={isLoading || !selectedFile}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-black transition hover:bg-cyan-100 disabled:opacity-50 cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Extracting...
                    </>
                  ) : (
                    <>
                      Ingest Archive
                      <ArrowUpRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {errorMsg && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Live Backend Health Panel */}
        <div id="system-status" className="liquid-glass rounded-2xl p-6 lg:col-span-5 md:p-8">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs tracking-widest text-zinc-400 uppercase">
              02 / Backend Telemetry
            </span>
            <button
              type="button"
              onClick={onRefreshHealth}
              className="font-mono text-[11px] text-cyan-300 transition hover:text-cyan-200 cursor-pointer"
            >
              Refresh
            </button>
          </div>

          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/30 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <Server className="h-4 w-4 text-zinc-400" />
                <span className="text-sm text-zinc-200">Express API</span>
              </div>
              {health?.status === 'ok' ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-xs text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Online (v{health.version})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-mono text-xs text-rose-300">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {healthError ? 'Unreachable' : 'Checking'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.07] bg-black/30 p-3.5">
                <div className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                  LLM Provider
                </div>
                <div className="mt-1 font-mono text-xs text-zinc-200">
                  {health?.integrations?.llm?.configured
                    ? health.integrations.llm.provider
                    : 'Not Configured'}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-black/30 p-3.5">
                <div className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                  Flagsmith
                </div>
                <div className="mt-1 font-mono text-xs text-zinc-200">
                  {health?.integrations?.flagsmith?.sdkConfigured
                    ? 'Connected'
                    : 'Awaiting Keys'}
                </div>
              </div>
            </div>

            {healthError && (
              <p className="font-mono text-[11px] text-rose-300/90">{healthError}</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
