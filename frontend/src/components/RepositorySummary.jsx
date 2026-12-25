import {
  CheckCircle2,
  FileCode2,
  Files,
  FolderGit2,
  Layers,
  ShieldAlert,
  Archive,
  Cpu,
  Loader2,
  AlertCircle,
} from 'lucide-react';

const LANGUAGE_COLORS = {
  javascript: 'bg-amber-400',
  typescript: 'bg-cyan-400',
  python: 'bg-lime-400',
  toml: 'bg-rose-400',
  yaml: 'bg-indigo-400',
  json: 'bg-emerald-400',
  html: 'bg-orange-400',
  css: 'bg-sky-400',
  scss: 'bg-pink-400',
  markdown: 'bg-violet-400',
};

const EXCLUSION_LABELS = {
  excludedDirectory: 'Excluded dirs',
  symlink: 'Symlinks',
  sensitiveFile: 'Sensitive files',
  binaryOrMedia: 'Binaries / media',
  unsupportedLanguage: 'Unsupported ext',
  oversizedFile: 'Oversized files',
};

export default function RepositorySummary({
  repository,
  analysis,
  analysisJob,
  isAnalyzing,
  analysisError,
  onRunAnalysis,
  onCancelAnalysis,
  onReset,
}) {
  if (!repository) {
    return null;
  }

  const languageEntries = Object.entries(repository.languages || {}).sort(
    ([, a], [, b]) => b - a
  );
  const totalSupported = repository.supportedFiles || 0;
  const profile = analysis?.profile || null;

  return (
    <section
      id="repo-summary"
      className="animate-fade-up mx-auto max-w-7xl px-6 pb-12"
    >
      <div className="liquid-glass rounded-3xl p-6 md:p-10">
        <div className="flex flex-col justify-between gap-6 border-b border-white/[0.08] pb-6 md:flex-row md:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/25 bg-cyan-500/10">
              {repository.source === 'github' ? (
                <FolderGit2 className="h-5 w-5 text-cyan-300" />
              ) : (
                <Archive className="h-5 w-5 text-cyan-300" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-2xl font-semibold text-white md:text-3xl">
                  {repository.name}
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-0.5 font-mono text-[11px] text-emerald-300 uppercase">
                  <CheckCircle2 className="h-3 w-3" />
                  {repository.status}
                </span>
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 font-mono text-[11px] text-zinc-400 uppercase">
                  {repository.source}
                </span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-zinc-500">
                Session ID: <span className="text-zinc-300">{repository.id}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isAnalyzing && onCancelAnalysis && (
              <button
                type="button"
                onClick={onCancelAnalysis}
                className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2 font-mono text-xs text-rose-200 transition hover:bg-rose-500/20 cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={onRunAnalysis}
              disabled={isAnalyzing}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 font-mono text-xs font-medium text-black transition hover:bg-cyan-100 disabled:opacity-60 cursor-pointer"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Analyzing...
                </>
              ) : (
                <>
                  <Cpu className="h-3.5 w-3.5" />
                  {analysis ? 'Re-Run Analysis' : 'Build Knowledge Graph'}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onReset}
              className="rounded-xl border border-white/12 bg-white/[0.04] px-4 py-2 font-mono text-xs text-zinc-300 transition hover:border-white/25 hover:text-white cursor-pointer"
            >
              Ingest Another
            </button>
          </div>
        </div>

        {(isAnalyzing || (analysisJob && analysisJob.status !== 'idle' && analysisJob.status !== 'completed')) && (
          <div className="mt-5 rounded-2xl border border-cyan-400/20 bg-cyan-500/[0.04] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
              <div className="flex items-center gap-2 text-cyan-200">
                {isAnalyzing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span className="uppercase">{analysisJob?.status || 'running'}</span>
                {analysisJob?.phase && (
                  <span className="text-zinc-400">· {analysisJob.phase}</span>
                )}
              </div>
              <div className="text-zinc-400">
                {analysisJob?.analyzedFiles || 0} / {analysisJob?.totalCodeFiles || 0} code files
                {analysisJob?.pendingFiles > 0 ? ` (${analysisJob.pendingFiles} pending)` : ''}
                {analysisJob?.failedFiles > 0 ? ` · ${analysisJob.failedFiles} failed` : ''}
              </div>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className={`h-full transition-all duration-300 ${
                  analysisJob?.status === 'failed'
                    ? 'bg-rose-400'
                    : analysisJob?.status === 'partial'
                      ? 'bg-amber-400'
                      : 'bg-cyan-400'
                }`}
                style={{
                  width: `${
                    analysisJob?.totalCodeFiles > 0
                      ? Math.min(
                          100,
                          Math.round(
                            ((analysisJob.analyzedFiles || 0) / analysisJob.totalCodeFiles) * 100
                          )
                        )
                      : isAnalyzing
                        ? 15
                        : 0
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {analysisError && (
          <div className="mt-5 flex items-center gap-2.5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
            <span>{analysisError}</span>
          </div>
        )}

        {/* Real File Metrics */}
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/[0.07] bg-black/35 p-5">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="font-mono text-[11px] tracking-wider uppercase">Total Files</span>
              <Files className="h-4 w-4 text-zinc-500" />
            </div>
            <div className="mt-3 font-display text-3xl font-semibold text-white">
              {repository.totalFiles}
            </div>
            <p className="mt-1 text-xs text-zinc-500">Discovered outside ignored trees</p>
          </div>

          <div className="rounded-2xl border border-cyan-400/20 bg-cyan-500/[0.04] p-5">
            <div className="flex items-center justify-between text-cyan-200/80">
              <span className="font-mono text-[11px] tracking-wider uppercase">
                Supported Source
              </span>
              <FileCode2 className="h-4 w-4 text-cyan-300" />
            </div>
            <div className="mt-3 font-display text-3xl font-semibold text-white">
              {repository.supportedFiles}
            </div>
            <p className="mt-1 text-xs text-zinc-400">Ready for AST & graph analysis</p>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-black/35 p-5">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="font-mono text-[11px] tracking-wider uppercase">Excluded</span>
              <ShieldAlert className="h-4 w-4 text-zinc-500" />
            </div>
            <div className="mt-3 font-display text-3xl font-semibold text-white">
              {repository.excludedFiles}
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Secrets, binaries, builds & oversized
            </p>
          </div>
        </div>

        {/* Excluded File Breakdown */}
        {repository.excludedBreakdown && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/25 px-4 py-3 font-mono text-[11px]">
            <span className="text-zinc-500 uppercase">Excluded breakdown:</span>
            {Object.entries(repository.excludedBreakdown)
              .filter(([, count]) => count > 0)
              .map(([key, count]) => (
                <span
                  key={key}
                  className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5 text-zinc-300"
                >
                  {EXCLUSION_LABELS[key] || key}: <span className="text-white">{count}</span>
                </span>
              ))}
            {Array.isArray(repository.unsupportedExtensions) &&
              repository.unsupportedExtensions.length > 0 && (
                <span className="ml-auto text-zinc-500">
                  Top unsupported:{' '}
                  {repository.unsupportedExtensions
                    .slice(0, 5)
                    .map((item) => `${item.extension || '(none)'} (${item.count})`)
                    .join(', ')}
                </span>
              )}
          </div>
        )}

        {/* AST Analysis Metrics Strip */}
        {analysis && (
          <div className="mt-6">
            {analysis.status === 'partial' && (
              <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/10 px-3 py-1 font-mono text-[10px] text-amber-200 uppercase">
                <AlertCircle className="h-3 w-3" />
                Partial graph ({analysis.failedFilesCount || 0} file(s) failed to parse)
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: 'Analyzed Files', value: analysis.analyzedFiles },
                { label: 'Functions', value: analysis.functions },
                { label: 'Classes', value: analysis.classes },
                { label: 'Components', value: analysis.components },
                { label: 'API Routes', value: analysis.routes },
                { label: 'Dependencies', value: analysis.dependencies },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-white/[0.07] bg-black/30 px-4 py-3"
                >
                  <div className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                    {stat.label}
                  </div>
                  <div className="mt-1 font-display text-xl font-semibold text-white">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Repository Profile */}
        {profile && (
          <div className="mt-6 rounded-2xl border border-white/[0.07] bg-black/30 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold tracking-wide text-white uppercase">
                Repository Profile
              </h3>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                {profile.primaryLanguage && (
                  <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 text-cyan-200 uppercase">
                    Detected: {profile.primaryLanguage}
                  </span>
                )}
                {profile.workspace?.isMonorepo && (
                  <span className="rounded-full border border-[#B8F227]/35 bg-[#B8F227]/10 px-2.5 py-0.5 text-[#B8F227] uppercase">
                    Monorepo ({profile.workspace.type || 'workspace'})
                  </span>
                )}
                {profile.packageManagers?.length > 0 && (
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-zinc-300 uppercase">
                    {profile.packageManagers.join(', ')}
                  </span>
                )}
              </div>
            </div>

            {(profile.description || profile.readme?.summary) && (
              <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs text-zinc-300">
                <div className="mb-1 font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                  Documented Purpose ({profile.description ? 'package.json' : profile.readme?.path})
                </div>
                <p className="leading-relaxed">
                  {profile.description || profile.readme?.summary}
                </p>
              </div>
            )}

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {/* Frameworks & Tooling */}
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                <div className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                  Detected Frameworks & Tooling
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {profile.frameworks?.map((fw) => (
                    <span
                      key={fw.name}
                      className="rounded-md border border-[#B8F227]/30 bg-[#B8F227]/10 px-2 py-0.5 text-[#B8F227]"
                    >
                      {fw.name}
                    </span>
                  ))}
                  {profile.tooling?.slice(0, 8).map((tl) => (
                    <span
                      key={tl.name}
                      className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-zinc-300"
                    >
                      {tl.name}
                    </span>
                  ))}
                  {(!profile.frameworks?.length && !profile.tooling?.length) && (
                    <span className="text-zinc-500">None detected from manifests</span>
                  )}
                </div>
              </div>

              {/* Entry Points */}
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                <div className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                  Entry Points ({profile.entryPoints?.length || 0})
                </div>
                {profile.entryPoints?.length > 0 ? (
                  <ul className="mt-2.5 space-y-1.5 font-mono text-[11px]">
                    {profile.entryPoints.slice(0, 6).map((ep) => (
                      <li key={ep.path} className="flex items-center justify-between gap-2">
                        <span className="truncate text-zinc-200">{ep.path}</span>
                        <span className="shrink-0 rounded border border-white/10 bg-black/40 px-1.5 py-0.5 text-[10px] text-zinc-400 uppercase">
                          {ep.confidence}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2.5 font-mono text-[11px] text-zinc-500">
                    No entry points detected.
                  </p>
                )}
              </div>
            </div>

            {/* Scripts & Workspace Packages */}
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {profile.scripts?.length > 0 && (
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                  <div className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                    Available Scripts ({profile.scripts.length})
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                    {profile.scripts.slice(0, 10).map((s, idx) => (
                      <span
                        key={`${s.manifestPath}:${s.name}:${idx}`}
                        className="rounded border border-white/10 bg-black/40 px-2 py-0.5 text-zinc-300"
                        title={s.command}
                      >
                        {s.packageDir !== '.' ? `${s.packageDir}: ` : ''}
                        {s.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {(profile.applications?.length > 0 || profile.packages?.length > 0) && (
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                  <div className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                    Applications & Packages (
                    {(profile.applications?.length || 0) + (profile.packages?.length || 0)})
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                    {[...(profile.applications || []), ...(profile.packages || [])]
                      .slice(0, 8)
                      .map((pkg) => (
                        <span
                          key={pkg.manifestPath}
                          className="rounded border border-cyan-400/20 bg-cyan-500/[0.06] px-2 py-0.5 text-cyan-100"
                        >
                          {pkg.path}
                        </span>
                      ))}
                  </div>
                </div>
              )}
            </div>

            {Array.isArray(profile.warnings) && profile.warnings.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-3.5 font-mono text-[11px] text-amber-200">
                <div className="text-[10px] font-semibold tracking-wider text-amber-300 uppercase">
                  Profile Warnings ({profile.warnings.length})
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-amber-100/90">
                  {profile.warnings
                    .filter((w) => typeof w === 'string' && w.trim())
                    .slice(0, 6)
                    .map((w, idx) => (
                      <li key={idx} className="break-words">
                        {w}
                      </li>
                    ))}
                </ul>
                {profile.warnings.length > 6 && (
                  <p className="mt-1 text-[10px] text-amber-300/80">
                    +{profile.warnings.length - 6} more warning(s)
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Language Distribution */}
        <div className="mt-8 rounded-2xl border border-white/[0.07] bg-black/30 p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-cyan-300" />
              <h3 className="font-display text-sm font-semibold tracking-wide text-white uppercase">
                Language Distribution
              </h3>
            </div>
            <span className="font-mono text-xs text-zinc-500">
              {languageEntries.length} detected
            </span>
          </div>

          {languageEntries.length > 0 ? (
            <>
              <div className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                {languageEntries.map(([lang, count]) => {
                  const pct = totalSupported > 0 ? (count / totalSupported) * 100 : 0;
                  const barColor = LANGUAGE_COLORS[lang] || 'bg-zinc-400';
                  return (
                    <div
                      key={lang}
                      style={{ width: `${pct}%` }}
                      className={`${barColor} transition-all duration-500`}
                      title={`${lang}: ${count} files (${pct.toFixed(1)}%)`}
                    />
                  );
                })}
              </div>

              <div className="mt-5 flex flex-wrap gap-2.5">
                {languageEntries.map(([lang, count]) => {
                  const pct = totalSupported > 0 ? ((count / totalSupported) * 100).toFixed(1) : '0';
                  const dotColor = LANGUAGE_COLORS[lang] || 'bg-zinc-400';
                  return (
                    <div
                      key={lang}
                      className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 font-mono text-xs text-zinc-200"
                    >
                      <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                      <span className="capitalize">{lang}</span>
                      <span className="text-zinc-500">
                        {count} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="mt-4 text-sm text-zinc-500">
              No supported source files were found in this repository.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
