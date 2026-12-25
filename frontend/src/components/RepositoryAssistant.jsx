import { useState } from 'react';
import {
  AlertCircle,
  Bot,
  ChevronDown,
  ChevronRight,
  FileCode2,
  GitBranch,
  Loader2,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { askRepositoryChat } from '../services/api';

const SUGGESTED_QUESTIONS = [
  'Explain the architecture of this repository.',
  'How does authentication work in this codebase?',
  'Which API routes and controllers are implemented?',
  'What are the main frontend components and their responsibilities?',
];

const CONFIDENCE_STYLES = {
  high: 'border-[#B8F227]/40 bg-[#B8F227]/15 text-[#B8F227]',
  medium: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
  low: 'border-rose-400/40 bg-rose-500/15 text-rose-300',
};

export default function RepositoryAssistant({
  repositoryId,
  repositoryName,
  onOpenArchitecture,
  onOpenSource,
}) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [expandedEvidence, setExpandedEvidence] = useState({});

  const toggleEvidence = (msgId) => {
    setExpandedEvidence((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  };

  const handleSend = async (overrideQuestion = null) => {
    const questionText = (overrideQuestion ?? input).trim();
    if (!questionText || !repositoryId || loading) return;

    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: questionText,
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!overrideQuestion) {
      setInput('');
    }
    setErrorMsg('');
    setLoading(true);

    try {
      const res = await askRepositoryChat(repositoryId, questionText);
      const data = res?.data || {};
      const assistantId = `assistant-${Date.now()}`;

      setMessages((prev) => [
        ...prev,
        {
          id: assistantId,
          role: 'assistant',
          text: data.answer || 'No response received.',
          evidence: Array.isArray(data.evidence) ? data.evidence : [],
          filesReferenced: Array.isArray(data.filesReferenced) ? data.filesReferenced : [],
          confidence: data.confidence || 'medium',
          limitations: Array.isArray(data.limitations) ? data.limitations : [],
          followUpSuggestions: Array.isArray(data.followUpSuggestions)
            ? data.followUpSuggestions
            : [],
          model: data.model || null,
          fallbackUsed: Boolean(data.fallbackUsed),
          providerDiagnostic: data.providerDiagnostic || null,
          reusedTracesCount: data.reusedTracesCount || 0,
        },
      ]);

      if (Array.isArray(data.evidence) && data.evidence.length > 0) {
        setExpandedEvidence((prev) => ({ ...prev, [assistantId]: true }));
      }
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error ||
          err?.message ||
          'Unable to get an answer from Repository AI Assistant.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setMessages([]);
    setErrorMsg('');
    setExpandedEvidence({});
  };

  return (
    <section className="mx-auto mb-12 max-w-7xl px-6">
      <div className="rounded-2xl border border-white/[0.08] bg-black/40 p-6 backdrop-blur-md">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#B8F227]/35 bg-[#B8F227]/12 text-[#B8F227]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Repository AI Assistant
              </h2>
              <p className="font-mono text-xs text-zinc-400">
                Evidence-grounded answers for{' '}
                <span className="text-[#B8F227]">{repositoryName || 'active repository'}</span>{' '}
                using AST, graph, trace, and source excerpts
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onOpenArchitecture && (
              <button
                type="button"
                onClick={onOpenArchitecture}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-zinc-300 transition hover:bg-white/[0.07] cursor-pointer"
              >
                <GitBranch className="h-3.5 w-3.5 text-[#B8F227]" />
                Architecture Graph
              </button>
            )}
            <button
              type="button"
              onClick={handleClear}
              disabled={messages.length === 0 && !errorMsg}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-zinc-300 transition hover:bg-white/[0.07] disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        </div>

        {/* Suggested Questions */}
        {messages.length === 0 && (
          <div className="mt-5">
            <div className="font-mono text-[11px] text-zinc-500 uppercase">
              Suggested Questions
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleSend(q)}
                  disabled={loading}
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-left font-mono text-xs text-zinc-300 transition hover:border-[#B8F227]/40 hover:bg-[#B8F227]/10 hover:text-white cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Messages */}
        <div className="mt-5 max-h-[540px] space-y-4 overflow-y-auto pr-1">
          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="flex max-w-2xl items-start gap-2.5 rounded-2xl border border-[#B8F227]/30 bg-[#B8F227]/10 px-4 py-3 text-sm text-white">
                    <User className="mt-0.5 h-4 w-4 shrink-0 text-[#B8F227]" />
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                  </div>
                </div>
              );
            }

            const isEvOpen = Boolean(expandedEvidence[msg.id]);
            const confClass =
              CONFIDENCE_STYLES[msg.confidence] || CONFIDENCE_STYLES.medium;

            return (
              <div key={msg.id} className="flex justify-start">
                <div className="w-full max-w-4xl rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
                    <div className="flex items-center gap-2">
                      <Bot className="h-4 w-4 text-[#B8F227]" />
                      <span className="font-mono text-xs font-semibold text-white">
                        RepoMind Assistant
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] uppercase ${confClass}`}
                      >
                        {msg.confidence} confidence
                      </span>
                      {msg.reusedTracesCount > 0 && (
                        <span className="rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-cyan-200">
                          Reused {msg.reusedTracesCount} trace{msg.reusedTracesCount > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                    {msg.fallbackUsed ? (
                      <span className="rounded-md border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-200">
                        Deterministic fallback{msg.providerDiagnostic ? ` · ${msg.providerDiagnostic}` : ''}
                      </span>
                    ) : (
                      msg.model && (
                        <span className="font-mono text-[10px] text-zinc-500">
                          {msg.model}
                        </span>
                      )
                    )}
                  </div>

                  <div className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-zinc-200">
                    {msg.text}
                  </div>

                  {/* Evidence Toggle */}
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => toggleEvidence(msg.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 font-mono text-[11px] text-zinc-300 transition hover:bg-white/[0.06] cursor-pointer"
                    >
                      {isEvOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 text-[#B8F227]" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-[#B8F227]" />
                      )}
                      Code Evidence ({msg.evidence.length}) & Files ({msg.filesReferenced.length})
                    </button>

                    {isEvOpen && (
                      <div className="mt-3 space-y-3 rounded-xl border border-white/[0.07] bg-black/40 p-3.5 font-mono text-xs">
                        {msg.evidence.length > 0 ? (
                          <div className="space-y-2">
                            {msg.evidence.map((ev, idx) => (
                              <button
                                key={`${ev.filePath}-${idx}`}
                                type="button"
                                onClick={() =>
                                  onOpenSource?.({
                                    filePath: ev.filePath,
                                    lineStart: ev.lineStart || 1,
                                    lineEnd: ev.lineEnd || ev.lineStart || 1,
                                    title: 'AI Assistant Evidence',
                                    evidence: ev.description,
                                  })
                                }
                                className="w-full rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5 text-left transition hover:border-[#B8F227]/40 hover:bg-[#B8F227]/[0.05] cursor-pointer"
                              >
                                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                  <FileCode2 className="h-3.5 w-3.5 text-[#B8F227]" />
                                  <span className="font-semibold text-white">{ev.filePath}</span>
                                  {ev.lineStart && (
                                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-300">
                                      L{ev.lineStart}
                                      {ev.lineEnd && ev.lineEnd !== ev.lineStart
                                        ? `–L${ev.lineEnd}`
                                        : ''}
                                    </span>
                                  )}
                                  {onOpenSource && (
                                    <span className="ml-auto text-[10px] text-[#B8F227]">
                                      View Source →
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1 text-[11px] text-zinc-400">{ev.description}</p>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-zinc-500">
                            No specific line-level evidence items were returned for this answer.
                          </p>
                        )}

                        {msg.filesReferenced.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
                            <span className="text-[10px] text-zinc-500 uppercase">
                              Referenced Files:
                            </span>
                            {msg.filesReferenced.map((file) => (
                              <button
                                key={file}
                                type="button"
                                onClick={() =>
                                  onOpenSource?.({
                                    filePath: file,
                                    lineStart: 1,
                                    lineEnd: 1,
                                    title: 'Referenced File',
                                  })
                                }
                                className="rounded border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] text-zinc-300 transition hover:border-[#B8F227]/40 hover:text-[#B8F227] cursor-pointer"
                              >
                                {file}
                              </button>
                            ))}
                          </div>
                        )}

                        {msg.limitations.length > 0 && (
                          <div className="rounded-lg border border-amber-400/25 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                            <div className="flex items-center gap-1.5 font-semibold">
                              <ShieldAlert className="h-3.5 w-3.5" />
                              Limitations & Uncertainties
                            </div>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4">
                              {msg.limitations.map((lim, i) => (
                                <li key={i}>{lim}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Follow-up Suggestions */}
                  {msg.followUpSuggestions.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {msg.followUpSuggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => handleSend(s)}
                          disabled={loading}
                          className="rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-1 font-mono text-[11px] text-zinc-400 transition hover:border-[#B8F227]/35 hover:text-[#B8F227] cursor-pointer"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 font-mono text-xs text-zinc-300">
              <Loader2 className="h-4 w-4 animate-spin text-[#B8F227]" />
              Retrieving repository evidence and generating grounded explanation...
            </div>
          )}
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 font-mono text-xs text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="mt-5 flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about architecture, auth flow, routes, dependencies, or a file..."
            maxLength={1000}
            disabled={loading}
            className="flex-1 rounded-xl border border-white/10 bg-black/50 px-4 py-3 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-[#B8F227]/50 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#B8F227] px-5 py-3 font-mono text-xs font-semibold text-black transition hover:bg-[#c8fa48] disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            Ask AI
          </button>
        </form>
      </div>
    </section>
  );
}
