import { useState } from 'react';
import {
  AlertCircle,
  Bug,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FolderCode,
  HelpCircle,
  Info,
  Loader2,
  MessageSquare,
  RotateCcw,
  Search,
  ShieldAlert,
  Terminal,
  Wrench,
} from 'lucide-react';
import { investigateBug } from '../services/api';
import ExecutionPathsView from './ExecutionPathsView';
import {
  FINDING_GROUPS,
  normalizeInvestigationResult,
} from '../utils/bugInvestigationViewModel';

const CONFIDENCE_STYLES = {
  high: 'border-[#B8F227]/40 bg-[#B8F227]/15 text-[#B8F227]',
  medium: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
  low: 'border-rose-400/40 bg-rose-500/15 text-rose-300',
};

const FINDING_BADGE_STYLES = {
  root_cause: 'border-[#B8F227]/35 bg-[#B8F227]/10 text-[#B8F227]',
  fact: 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300',
  hypothesis: 'border-amber-400/35 bg-amber-500/10 text-amber-300',
  symptom: 'border-cyan-400/35 bg-cyan-500/10 text-cyan-200',
  configuration_dependent: 'border-violet-400/35 bg-violet-500/10 text-violet-200',
  runtime_only: 'border-orange-400/35 bg-orange-500/10 text-orange-200',
  missing_evidence: 'border-rose-400/35 bg-rose-500/10 text-rose-300',
};

function SectionToggle({ title, count, open, onToggle, subtitle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-left transition hover:bg-white/[0.05] cursor-pointer"
    >
      <div className="flex flex-wrap items-center gap-2">
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-[#B8F227]" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
        )}
        <span className="font-mono text-[11px] font-semibold tracking-wider text-zinc-200 uppercase">
          {title}
        </span>
        {typeof count === 'number' && (
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
            {count}
          </span>
        )}
        {subtitle && (
          <span className="font-mono text-[10px] text-zinc-500">{subtitle}</span>
        )}
      </div>
    </button>
  );
}

export default function BugInvestigator({
  repositoryId,
  repositoryName,
  onOpenSource,
  onOpenAssistant,
}) {
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [stackTrace, setStackTrace] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [rawResult, setRawResult] = useState(null);
  const [openSections, setOpenSections] = useState({
    frames: true,
    findings: true,
    paths: true,
    diagnostic: true,
    contextual: false,
    relatedFiles: false,
  });

  const result = normalizeInvestigationResult(rawResult);

  const toggleSection = (key) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const runInvestigation = async () => {
    setErrorMsg('');

    if (!description.trim() && !endpoint.trim() && !errorMessage.trim() && !stackTrace.trim()) {
      setErrorMsg('Provide a bug description, failing endpoint, error message, or stack trace.');
      return;
    }

    setLoading(true);
    try {
      const res = await investigateBug(repositoryId, {
        description: description.trim(),
        method: method.trim(),
        endpoint: endpoint.trim(),
        errorMessage: errorMessage.trim(),
        stackTrace: stackTrace.trim(),
      });
      setRawResult(res?.investigation || null);
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error || err?.message || 'Bug investigation failed.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    runInvestigation();
  };

  return (
    <section className="mx-auto mb-16 max-w-7xl px-6">
      <div className="rounded-2xl border border-white/[0.08] bg-black/40 p-6 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#B8F227]/35 bg-[#B8F227]/12 text-[#B8F227]">
              <Bug className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">Structured Bug Investigator</h2>
              <p className="font-mono text-xs text-zinc-400">
                Evidence-grounded investigation for{' '}
                <span className="text-[#B8F227]">{repositoryName || 'active repository'}</span>{' '}
                using JS/TS & Python tracebacks, routes, and execution paths
              </p>
            </div>
          </div>
          <span className="font-mono text-[10px] text-zinc-500 uppercase">
            Read-only diagnosis · No auto-edits
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3 font-mono text-xs">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder="Describe the bug (e.g. GitHub OAuth login fails or does not sync user session with backend)"
            className="w-full rounded-xl border border-white/10 bg-black/50 px-4 py-2.5 text-white placeholder-zinc-500 outline-none focus:border-[#B8F227]/50"
          />

          <div className="grid gap-3 sm:grid-cols-12">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-zinc-200 outline-none focus:border-[#B8F227]/50 sm:col-span-2"
            >
              <option value="">Any method</option>
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PUT">PUT</option>
              <option value="PATCH">PATCH</option>
              <option value="DELETE">DELETE</option>
            </select>
            <input
              type="text"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              placeholder="Failing endpoint (optional, e.g. /api/auth/login)"
              className="rounded-xl border border-white/10 bg-black/50 px-4 py-2.5 text-white placeholder-zinc-500 outline-none focus:border-[#B8F227]/50 sm:col-span-5"
            />
            <input
              type="text"
              value={errorMessage}
              onChange={(e) => setErrorMessage(e.target.value)}
              placeholder="Error message (optional, e.g. Cannot read properties of undefined)"
              className="rounded-xl border border-white/10 bg-black/50 px-4 py-2.5 text-white placeholder-zinc-500 outline-none focus:border-[#B8F227]/50 sm:col-span-5"
            />
          </div>

          <textarea
            value={stackTrace}
            onChange={(e) => setStackTrace(e.target.value)}
            rows={4}
            placeholder="Paste JS/TS stack trace or Python traceback (optional, never executed)..."
            className="w-full rounded-xl border border-white/10 bg-black/50 px-4 py-2.5 text-[11px] text-zinc-200 placeholder-zinc-500 outline-none focus:border-[#B8F227]/50"
          />

          <div className="flex flex-wrap items-center justify-end gap-3">
            {onOpenAssistant && (
              <button
                type="button"
                onClick={onOpenAssistant}
                className="mr-auto inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-zinc-300 transition hover:bg-white/[0.07] cursor-pointer"
              >
                <MessageSquare className="h-3.5 w-3.5 text-[#B8F227]" />
                Ask Follow-up in Assistant
              </button>
            )}
            {result && (
              <button
                type="button"
                onClick={() => setRawResult(null)}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2 text-zinc-300 hover:bg-white/[0.07] cursor-pointer"
              >
                Clear Results
              </button>
            )}
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-[#B8F227] px-5 py-2.5 font-semibold text-black transition hover:bg-[#c8fa48] disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Investigating...
                </>
              ) : (
                <>
                  <Search className="h-3.5 w-3.5" />
                  Investigate Bug
                </>
              )}
            </button>
          </div>
        </form>

        {errorMsg && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 font-mono text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={runInvestigation}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300/30 bg-rose-500/15 px-3 py-1 text-[11px] text-rose-100 hover:bg-rose-500/25 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Retry
            </button>
          </div>
        )}

        {!result && !loading && (
          <div className="mt-6 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-6 text-center font-mono text-xs text-zinc-500">
            Submit a bug description, endpoint, error message, or JS/TS/Python traceback to inspect findings, evidence, and validated execution paths.
          </div>
        )}

        {result && (
          <div className="mt-6 space-y-5 border-t border-white/[0.07] pt-5 font-mono text-xs">
            {/* A & B: Diagnosis Summary + Separate Confidence Metrics */}
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-white">Diagnosis Summary</span>
                <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-300 uppercase">
                  {String(result.diagnosticStatus).replace(/_/g, ' ')}
                </span>
                {result.aiAvailable ? (
                  <span className="rounded border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-200">
                    {result.model || 'Gemini'}
                  </span>
                ) : (
                  <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-400">
                    {result.fallbackUsed ? 'Deterministic Fallback' : 'Deterministic'}
                  </span>
                )}
              </div>

              <p className="mt-2.5 text-sm leading-relaxed text-zinc-200">{result.summary}</p>

              {/* Separate Evidence vs Diagnosis Confidence */}
              <div className="mt-4 grid gap-3 border-t border-white/[0.06] pt-3 sm:grid-cols-2">
                <div className="rounded-lg border border-white/[0.06] bg-black/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-zinc-400 uppercase">
                      Diagnosis Confidence
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] uppercase ${
                        CONFIDENCE_STYLES[result.diagnosisConfidence] || CONFIDENCE_STYLES.low
                      }`}
                    >
                      {result.diagnosisConfidence}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-zinc-500">
                    How strongly the evidence supports the proposed root cause.
                  </p>
                </div>

                <div className="rounded-lg border border-white/[0.06] bg-black/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-zinc-400 uppercase">
                      Evidence Confidence
                    </span>
                    {result.evidenceConfidence ? (
                      <span
                        className={`rounded border px-2 py-0.5 text-[10px] uppercase ${
                          CONFIDENCE_STYLES[result.evidenceConfidence] || CONFIDENCE_STYLES.low
                        }`}
                      >
                        {result.evidenceConfidence}
                      </span>
                    ) : (
                      <span className="rounded border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] text-zinc-500 uppercase">
                        Not reported
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[10px] text-zinc-500">
                    How strongly repository evidence supports the observations.
                  </p>
                </div>
              </div>

              {result.calibrationRule && (
                <div className="mt-2 flex items-center gap-1.5 text-[10px] text-zinc-500">
                  <Info className="h-3 w-3 shrink-0" />
                  <span>
                    Calibration rule: <span className="text-zinc-300">{result.calibrationRule}</span>
                  </span>
                </div>
              )}

              {result.relevantRoute && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenSource?.({
                      filePath: result.relevantRoute.relativePath,
                      lineStart: result.relevantRoute.startLine || 1,
                      lineEnd: result.relevantRoute.endLine || result.relevantRoute.startLine || 1,
                      title: result.relevantRoute.label,
                    })
                  }
                  className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] text-[#B8F227] hover:underline cursor-pointer"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  Relevant Route: {result.relevantRoute.label} ({result.relevantRoute.relativePath})
                </button>
              )}
            </div>

            {/* Matched Stack Frames */}
            {result.stackFramesMatched.length > 0 && (
              <div className="space-y-2">
                <SectionToggle
                  title="Matched Stack Frames"
                  count={result.stackFramesMatched.length}
                  open={openSections.frames}
                  onToggle={() => toggleSection('frames')}
                  subtitle={
                    result.externalFramesCount > 0
                      ? `${result.externalFramesCount} external/unmatched filtered`
                      : undefined
                  }
                />
                {openSections.frames && (
                  <div className="space-y-1.5 pl-1">
                    {result.stackFramesMatched.map((frame, idx) => (
                      <button
                        key={`${frame.matchedPath}-${frame.line}-${idx}`}
                        type="button"
                        onClick={() =>
                          onOpenSource?.({
                            filePath: frame.matchedPath,
                            lineStart: Math.max(1, frame.line - 3),
                            lineEnd: frame.line + 3,
                            title: frame.functionName || 'Matched Stack Frame',
                            evidence: `Frame at line ${frame.line}`,
                          })
                        }
                        className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-left transition hover:border-[#B8F227]/40 cursor-pointer"
                      >
                        <Terminal className="h-3.5 w-3.5 text-[#B8F227]" />
                        <span className="text-white">{frame.matchedPath}:{frame.line}</span>
                        {frame.functionName && (
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-300">
                            {frame.functionName}
                          </span>
                        )}
                        {frame.language && (
                          <span className="text-[10px] text-zinc-500 uppercase">
                            {frame.language}
                          </span>
                        )}
                        {typeof frame.chainIndex === 'number' && frame.chainIndex > 0 && (
                          <span className="rounded border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] text-amber-200">
                            chained #{frame.chainIndex}
                          </span>
                        )}
                        <span className="ml-auto text-[10px] text-[#B8F227]">Open →</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* G: Diagnostic Findings Grouped by Classification */}
            {result.totalFindings > 0 && (
              <div className="space-y-2">
                <SectionToggle
                  title="Diagnostic Findings"
                  count={result.totalFindings}
                  open={openSections.findings}
                  onToggle={() => toggleSection('findings')}
                />
                {openSections.findings && (
                  <div className="space-y-4 pl-1">
                    {FINDING_GROUPS.map((group) => {
                      const items = result.findingsByKey[group.key] || [];
                      if (items.length === 0) return null;
                      return (
                        <div key={group.key} className="space-y-2">
                          <div className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                            {group.label} ({items.length})
                          </div>
                          {items.map((cause, idx) => (
                            <div
                              key={`${group.key}-${idx}`}
                              className="rounded-xl border border-white/[0.07] bg-black/35 p-3.5"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-white">{cause.title}</span>
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${
                                    FINDING_BADGE_STYLES[cause.kind] ||
                                    FINDING_BADGE_STYLES.hypothesis
                                  }`}
                                >
                                  {cause.diagnosticStatus.replace(/_/g, ' ')}
                                </span>
                                <span className="text-[10px] text-zinc-500 uppercase">
                                  {cause.confidence}
                                </span>
                                {cause.filePath && onOpenSource && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenSource({
                                        filePath: cause.filePath,
                                        lineStart: cause.lineStart || 1,
                                        lineEnd: cause.lineEnd || cause.lineStart || 1,
                                        title: cause.title,
                                        evidence: cause.explanation,
                                      })
                                    }
                                    className="ml-auto text-[10px] text-[#B8F227] hover:underline cursor-pointer"
                                  >
                                    View {cause.filePath}
                                    {cause.lineStart ? `:${cause.lineStart}` : ''} →
                                  </button>
                                )}
                              </div>
                              <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-300">
                                {cause.explanation}
                              </p>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* E: Execution Path Visualization */}
            <div className="space-y-2">
              <SectionToggle
                title="Execution Paths"
                count={result.executionPaths.length}
                open={openSections.paths}
                onToggle={() => toggleSection('paths')}
                subtitle="Confirmed, inferred, and unresolved relationships"
              />
              {openSections.paths && (
                <ExecutionPathsView
                  paths={result.executionPaths}
                  onOpenSource={onOpenSource}
                />
              )}
            </div>

            {/* C: Diagnostic Evidence */}
            <div className="space-y-2">
              <SectionToggle
                title="Diagnostic Evidence"
                count={result.diagnosticEvidence.length}
                open={openSections.diagnostic}
                onToggle={() => toggleSection('diagnostic')}
                subtitle="Implementation source citations"
              />
              {openSections.diagnostic && (
                result.diagnosticEvidence.length > 0 ? (
                  <div className="space-y-2">
                    {result.diagnosticEvidence.map((ev, idx) => (
                      <button
                        key={`${ev.filePath}-${idx}`}
                        type="button"
                        onClick={() =>
                          onOpenSource?.({
                            filePath: ev.filePath,
                            lineStart: ev.lineStart || 1,
                            lineEnd: ev.lineEnd || ev.lineStart || 1,
                            title: 'Diagnostic Evidence',
                            evidence: ev.description,
                          })
                        }
                        className="w-full rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-left transition hover:border-[#B8F227]/40 hover:bg-[#B8F227]/[0.05] cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <FileCode2 className="h-3.5 w-3.5 text-[#B8F227]" />
                          <span className="font-semibold text-white">{ev.filePath}</span>
                          {ev.lineStart && (
                            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-300">
                              L{ev.lineStart}
                              {ev.lineEnd && ev.lineEnd !== ev.lineStart ? `–L${ev.lineEnd}` : ''}
                            </span>
                          )}
                          <span className="ml-auto text-[10px] text-[#B8F227]">View Source →</span>
                        </div>
                        <p className="mt-1 text-[11px] text-zinc-400">{ev.description}</p>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.015] px-4 py-3 text-[11px] text-zinc-500">
                    No direct implementation evidence cited.
                  </div>
                )
              )}
            </div>

            {/* D: Contextual Evidence */}
            {result.contextualEvidence.length > 0 && (
              <div className="space-y-2">
                <SectionToggle
                  title="Contextual Evidence"
                  count={result.contextualEvidence.length}
                  open={openSections.contextual}
                  onToggle={() => toggleSection('contextual')}
                  subtitle="Manifests & docs — not root-cause proof"
                />
                {openSections.contextual && (
                  <div className="space-y-2">
                    {result.contextualEvidence.map((ev, idx) => (
                      <button
                        key={`ctx-${ev.filePath}-${idx}`}
                        type="button"
                        onClick={() =>
                          onOpenSource?.({
                            filePath: ev.filePath,
                            lineStart: ev.lineStart || 1,
                            lineEnd: ev.lineEnd || ev.lineStart || 1,
                            title: 'Contextual Evidence',
                            evidence: ev.description,
                          })
                        }
                        className="w-full rounded-xl border border-white/[0.06] bg-white/[0.015] p-3 text-left transition hover:border-zinc-500/50 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <FileCode2 className="h-3.5 w-3.5 text-zinc-400" />
                          <span className="text-zinc-200">{ev.filePath}</span>
                          {ev.lineStart && (
                            <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-zinc-400">
                              L{ev.lineStart}
                              {ev.lineEnd && ev.lineEnd !== ev.lineStart ? `–L${ev.lineEnd}` : ''}
                            </span>
                          )}
                          <span className="ml-auto text-[10px] text-zinc-400">View →</span>
                        </div>
                        <p className="mt-1 text-[11px] text-zinc-500">{ev.description}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* F: Related Files */}
            {result.relatedFiles.length > 0 && (
              <div className="space-y-2">
                <SectionToggle
                  title="Related Files"
                  count={result.relatedFiles.length}
                  open={openSections.relatedFiles}
                  onToggle={() => toggleSection('relatedFiles')}
                  subtitle="Supporting files — not all participate in execution paths"
                />
                {openSections.relatedFiles && (
                  <div className="flex flex-wrap gap-2 rounded-xl border border-white/[0.06] bg-black/25 p-3">
                    {result.relatedFiles.map((filePath) => (
                      <button
                        key={filePath}
                        type="button"
                        onClick={() =>
                          onOpenSource?.({
                            filePath,
                            lineStart: 1,
                            lineEnd: 1,
                            title: 'Related File',
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-zinc-300 transition hover:border-[#B8F227]/40 hover:text-[#B8F227] cursor-pointer"
                      >
                        <FolderCode className="h-3 w-3 shrink-0" />
                        <span>{filePath}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Debugging Steps & Missing Info */}
            <div className="grid gap-4 md:grid-cols-2">
              {result.debuggingSteps.length > 0 && (
                <div className="rounded-xl border border-white/[0.07] bg-black/35 p-4">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-400 uppercase">
                    <Wrench className="h-3.5 w-3.5 text-[#B8F227]" />
                    Recommended Debugging Steps
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-zinc-300">
                    {result.debuggingSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.missingInformation.length > 0 && (
                <div className="rounded-xl border border-white/[0.07] bg-black/35 p-4">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-400 uppercase">
                    <HelpCircle className="h-3.5 w-3.5 text-amber-300" />
                    Missing Information
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-zinc-300">
                    {result.missingInformation.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {result.limitations.length > 0 && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.07] p-3 text-[11px] text-amber-200">
                <div className="flex items-center gap-1.5 font-semibold">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Limitations
                </div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {result.limitations.map((lim, i) => (
                    <li key={i}>{lim}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
