import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  FileCode2,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import { fetchRepositoryFileContent } from '../services/api';

const CONTEXT_PADDING_LINES = 60;

export default function CodeViewerDrawer({ repositoryId, target, onClose }) {
  const [fileData, setFileData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const highlightRef = useRef(null);

  const filePath = target?.filePath || null;
  const highlightStart = Number.isFinite(Number(target?.lineStart))
    ? Number(target.lineStart)
    : null;
  const highlightEnd = Number.isFinite(Number(target?.lineEnd))
    ? Number(target.lineEnd)
    : highlightStart;

  useEffect(() => {
    if (!target || !repositoryId || !filePath) {
      setFileData(null);
      setErrorMsg('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setErrorMsg('');

    const windowStart =
      highlightStart && highlightStart > CONTEXT_PADDING_LINES
        ? highlightStart - CONTEXT_PADDING_LINES
        : 1;
    const windowEnd = highlightEnd
      ? highlightEnd + CONTEXT_PADDING_LINES
      : undefined;

    fetchRepositoryFileContent(repositoryId, filePath, {
      startLine: windowStart,
      endLine: windowEnd,
    })
      .then((res) => {
        if (!cancelled) {
          setFileData(res?.file || null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFileData(null);
          setErrorMsg(
            err?.response?.data?.error ||
              err?.message ||
              'Unable to load source file from repository.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [repositoryId, filePath, highlightStart, highlightEnd, target]);

  useEffect(() => {
    if (!loading && fileData && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [loading, fileData]);

  useEffect(() => {
    if (!target) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  if (!target) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Read-only source code viewer"
    >
      <div className="flex h-full w-full max-w-4xl flex-col border-l border-white/10 bg-[#090a0f] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] bg-[#0d0e14] px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <FileCode2 className="h-4 w-4 shrink-0 text-[#B8F227]" />
              <span className="truncate font-mono text-sm font-semibold text-white">
                {filePath}
              </span>
              {highlightStart && (
                <span className="rounded border border-[#B8F227]/35 bg-[#B8F227]/10 px-2 py-0.5 font-mono text-[10px] text-[#B8F227]">
                  L{highlightStart}
                  {highlightEnd && highlightEnd !== highlightStart ? `–L${highlightEnd}` : ''}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-zinc-400 uppercase">
                <Lock className="h-2.5 w-2.5" />
                Read-Only
              </span>
            </div>

            {(target.title || target.evidence) && (
              <p className="mt-1.5 font-mono text-[11px] text-zinc-400">
                {target.title && <span className="text-zinc-200">{target.title} — </span>}
                {target.evidence}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close source viewer"
            className="rounded-lg border border-white/10 p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto bg-[#07080c]">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 font-mono text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-[#B8F227]" />
              Loading source file...
            </div>
          ) : errorMsg ? (
            <div className="m-6 flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-500/10 p-4 font-mono text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <span>{errorMsg}</span>
            </div>
          ) : !fileData || fileData.lines?.length === 0 ? (
            <div className="flex h-full items-center justify-center font-mono text-xs text-zinc-500">
              No source lines available for this file.
            </div>
          ) : (
            <div className="min-w-max py-3 font-mono text-xs leading-6">
              {fileData.lines.map((line) => {
                const isHighlighted =
                  highlightStart !== null &&
                  line.number >= highlightStart &&
                  line.number <= (highlightEnd ?? highlightStart);
                const isFirstHighlight = isHighlighted && line.number === highlightStart;

                return (
                  <div
                    key={line.number}
                    ref={isFirstHighlight ? highlightRef : null}
                    className={`flex px-4 ${
                      isHighlighted
                        ? 'border-l-2 border-[#B8F227] bg-[#B8F227]/12 text-white'
                        : 'border-l-2 border-transparent text-zinc-300 hover:bg-white/[0.025]'
                    }`}
                  >
                    <span
                      className={`mr-5 w-12 shrink-0 select-none text-right ${
                        isHighlighted ? 'font-semibold text-[#B8F227]' : 'text-zinc-600'
                      }`}
                    >
                      {line.number}
                    </span>
                    <pre className="whitespace-pre">{line.content || ' '}</pre>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        {fileData && !loading && !errorMsg && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0d0e14] px-5 py-2.5 font-mono text-[11px] text-zinc-500">
            <span>
              Showing lines {fileData.startLine}–{fileData.endLine} of {fileData.totalLines} ({fileData.language})
            </span>
            {fileData.truncated && (
              <span className="text-amber-300">
                Window truncated for performance (max 300 lines per view)
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
