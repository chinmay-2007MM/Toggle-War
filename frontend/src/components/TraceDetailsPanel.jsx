import { AlertTriangle, CheckCircle2, Info, ShieldQuestion, X } from 'lucide-react';

const BADGE_MAP = {
  DIRECT: {
    classes: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
    icon: CheckCircle2,
  },
  INFERRED: {
    classes: 'border-amber-400/30 bg-amber-500/10 text-amber-300',
    icon: ShieldQuestion,
  },
  UNRESOLVED: {
    classes: 'border-rose-400/30 bg-rose-500/10 text-rose-300',
    icon: AlertTriangle,
  },
};

export default function TraceDetailsPanel({ step, trace, onClose, onOpenSource }) {
  if (!step) {
    return (
      <aside className="w-80 shrink-0 overflow-y-auto border-l border-white/[0.08] bg-[#0d0e13] p-4 font-mono text-xs">
        <div className="flex items-center gap-2 text-zinc-400">
          <Info className="h-4 w-4 text-cyan-300" />
          <span className="uppercase tracking-wider text-[11px]">Trace Inspector</span>
        </div>
        <p className="mt-3 leading-relaxed text-zinc-400">
          Click any step in the execution path to inspect its file path, line numbers, confidence
          level, and static evidence.
        </p>

        {trace?.disclaimer && (
          <div className="mt-4 rounded-xl border border-white/[0.07] bg-black/35 p-3 text-[11px] text-zinc-400">
            {trace.disclaimer}
          </div>
        )}

        {trace?.limitations?.length > 0 && (
          <div className="mt-4 space-y-2">
            <div className="text-[10px] uppercase tracking-wider text-amber-300">
              Static Analysis Limitations
            </div>
            {trace.limitations.map((lim, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-amber-400/20 bg-amber-500/10 p-2.5 text-[11px] text-amber-200"
              >
                {lim}
              </div>
            ))}
          </div>
        )}
      </aside>
    );
  }

  const badge = BADGE_MAP[step.relationType] || BADGE_MAP.DIRECT;
  const BadgeIcon = badge.icon;

  return (
    <aside className="w-80 shrink-0 overflow-y-auto border-l border-white/[0.08] bg-[#0d0e13] p-4 font-mono text-xs">
      <div className="flex items-start justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div className="min-w-0">
          <span
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] uppercase ${badge.classes}`}
          >
            <BadgeIcon className="h-3 w-3" />
            {step.relationType}
          </span>
          <h4 className="mt-2 truncate text-sm font-semibold text-white">
            {step.symbolName}
          </h4>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 space-y-3.5">
        <div>
          <div className="text-[10px] text-zinc-500 uppercase">Operation Type</div>
          <div className="mt-0.5 text-zinc-200">{step.operationType}</div>
        </div>

        <div>
          <div className="text-[10px] text-zinc-500 uppercase">Source File</div>
          <div className="mt-0.5 break-all text-zinc-200">{step.filePath}</div>
        </div>

        <div>
          <div className="text-[10px] text-zinc-500 uppercase">Line Range</div>
          <div className="mt-0.5 text-zinc-200">
            Line {step.startLine}
            {step.endLine && step.endLine !== step.startLine ? ` – ${step.endLine}` : ''}
          </div>
        </div>

        <div>
          <div className="text-[10px] text-zinc-500 uppercase">Confidence</div>
          <div className="mt-0.5 capitalize text-zinc-200">{step.confidence}</div>
        </div>

        <div>
          <div className="text-[10px] text-zinc-500 uppercase">Evidence</div>
          <div className="mt-1 rounded-xl border border-white/[0.07] bg-black/40 p-3 leading-relaxed text-zinc-300">
            {step.evidence}
          </div>
        </div>

        {step.filePath && onOpenSource && (
          <button
            type="button"
            onClick={() =>
              onOpenSource({
                filePath: step.filePath,
                lineStart: step.startLine || 1,
                lineEnd: step.endLine || step.startLine || 1,
                title: step.symbolName,
                evidence: `${step.relationType} — ${step.evidence}`,
              })
            }
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#B8F227]/35 bg-[#B8F227]/10 px-3 py-2 text-[11px] font-medium text-[#B8F227] transition hover:bg-[#B8F227]/20 cursor-pointer"
          >
            Open Source{step.startLine ? ` (L${step.startLine})` : ''}
          </button>
        )}
      </div>
    </aside>
  );
}
