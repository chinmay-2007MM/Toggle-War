import { useState } from 'react';
import {
  AlertCircle,
  Bug,
  FileCode2,
  HelpCircle,
  Loader2,
  Search,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { investigateBug } from '../services/api';

const CONFIDENCE_STYLES = {
  high: 'border-[#B8F227]/40 bg-[#B8F227]/15 text-[#B8F227]',
  medium: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
  low: 'border-rose-400/40 bg-rose-500/15 text-rose-300',
};

export default function BugInvestigator({ repositoryId, repositoryName, onOpenSource }) {
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [stackTrace, setStackTrace] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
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
      setResult(res?.investigation || null);
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error || err?.message || 'Bug investigation failed.'
      );
    } finally {
      setLoading(false);
    }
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
                using stack traces, routes, and graph neighborhoods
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
            placeholder="Describe the bug (e.g. Login returns 500 when password is missing)"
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
            placeholder="Paste JS/TS stack trace (optional, never executed)..."
            className="w-full rounded-xl border border-white/10 bg-black/50 px-4 py-2.5 text-[11px] text-zinc-200 placeholder-zinc-500 outline-none focus:border-[#B8F227]/50"
          />

          <div className="flex items-center justify-end gap-3">
            {result && (
              <button
                type="button"
                onClick={() => setResult(null)}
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
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 font-mono text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!result && !loading && (
          <div className="mt-6 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-6 text-center font-mono text-xs text-zinc-500">
            Submit a bug description, endpoint, error message, or stack trace to trace potential root causes with code evidence.
          </div>
        )}

        {result && (
          <div className="mt-6 space-y-5 border-t border-white/[0.07] pt-5 font-mono text-xs">
            {/* Summary */}
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-white">Investigation Summary</span>
                <span
                  className={`rounded border px-2 py-0.5 text-[10px] uppercase ${
                    CONFIDENCE_STYLES[result.confidence] || CONFIDENCE_STYLES.low
                  }`}
                >
                  {result.confidence} confidence
                </span>
                {result.aiAvailable ? (
                  <span className="rounded border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-200">
                    {result.model || 'Gemini'}
                  </span>
                ) : (
                  <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-400">
                    Deterministic
                  </span>
                )}
              </div>
              <p className="mt-2 leading-relaxed text-zinc-200">{result.summary}</p>
              {result.relevantRoute && (
                <div className="mt-2 text-[11px] text-[#B8F227]">
                  Relevant Route: {result.relevantRoute.label} ({result.relevantRoute.relativePath})
                </div>
              )}
            </div>

            {/* Potential Causes */}
            {result.potentialCauses?.length > 0 && (
              <div>
                <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                  Potential Causes ({result.potentialCauses.length})
                </h3>
                <div className="space-y-2">
                  {result.potentialCauses.map((cause, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-white/[0.07] bg-black/35 p-3.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-white">{cause.title}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${
                            cause.kind === 'fact'
                              ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300'
                              : 'border-amber-400/35 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {cause.kind}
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
                      <p className="mt-1.5 text-[11px] text-zinc-300">{cause.explanation}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Supporting Evidence */}
            {result.evidence?.length > 0 && (
              <div>
                <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                  Supporting Evidence ({result.evidence.length})
                </h3>
                <div className="space-y-2">
                  {result.evidence.map((ev, idx) => (
                    <button
                      key={`${ev.filePath}-${idx}`}
                      type="button"
                      onClick={() =>
                        onOpenSource?.({
                          filePath: ev.filePath,
                          lineStart: ev.lineStart || 1,
                          lineEnd: ev.lineEnd || ev.lineStart || 1,
                          title: 'Investigation Evidence',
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
              </div>
            )}

            {/* Debugging Steps & Missing Info */}
            <div className="grid gap-4 md:grid-cols-2">
              {result.debuggingSteps?.length > 0 && (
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

              {result.missingInformation?.length > 0 && (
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

            {result.limitations?.length > 0 && (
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
