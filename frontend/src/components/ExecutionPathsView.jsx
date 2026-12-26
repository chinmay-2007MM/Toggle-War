import { ArrowDown, FileCode2, GitBranch, Lock, Unlink } from 'lucide-react';

const STATUS_BADGE = {
  confirmed: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300',
  resolved: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300',
  inferred: 'border-amber-400/35 bg-amber-500/12 text-amber-300',
  unresolved: 'border-rose-400/35 bg-rose-500/12 text-rose-300',
};

const STAGE_LABEL = {
  source_operation: 'Source Operation',
  cross_language_link: 'Backend Resolver / Handler',
  downstream_dependency: 'Downstream Dependency',
};

export default function ExecutionPathsView({ paths = [], onOpenSource }) {
  if (!Array.isArray(paths) || paths.length === 0) {
    return (
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.015] px-4 py-4 font-mono text-[11px] text-zinc-500">
        No validated execution paths were reconstructed for this investigation.
        Static analysis only creates paths backed by graph edges, route mappings,
        stack frames, or validated cross-language operation matches.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {paths.map((path) => {
        const isUnresolved =
          path.resolutionStatus === 'unresolved' ||
          path.kind === 'unresolved_cross_language';
        const badgeStyle = STATUS_BADGE[path.resolutionStatus] || STATUS_BADGE.unresolved;

        return (
          <div
            key={path.pathId}
            className={`rounded-xl border p-4 ${
              isUnresolved
                ? 'border-rose-400/25 bg-rose-500/[0.04]'
                : 'border-white/[0.08] bg-black/35'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] pb-2.5">
              {isUnresolved ? (
                <Unlink className="h-3.5 w-3.5 text-rose-300" />
              ) : (
                <GitBranch className="h-3.5 w-3.5 text-[#B8F227]" />
              )}
              <span className="font-mono text-[11px] font-semibold text-white">
                {isUnresolved ? 'Unresolved Connection' : 'Reconstructed Execution Path'}
              </span>
              <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${badgeStyle}`}>
                {path.resolutionStatus}
              </span>
              <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {path.provenance}
              </span>
            </div>

            <div className="mt-3 space-y-1.5">
              {path.steps.map((step, idx) => {
                const nextStep = path.steps[idx + 1] || null;
                const stepBadge =
                  STATUS_BADGE[step.resolutionStatus] || STATUS_BADGE.unresolved;
                const showConnector = nextStep && !isUnresolved;

                return (
                  <div key={`${path.pathId}-step-${idx}`}>
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 font-mono text-[11px]">
                      <span className="text-[10px] text-zinc-500 uppercase">
                        {STAGE_LABEL[step.stage] || step.stage}
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[9px] uppercase ${stepBadge}`}>
                        {step.resolutionStatus}
                      </span>
                      {step.relationship && (
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[9px] text-zinc-300">
                          {step.relationship}
                        </span>
                      )}
                      {step.requiresAuth && (
                        <span className="inline-flex items-center gap-1 rounded border border-cyan-400/30 bg-cyan-500/10 px-1.5 py-0.5 text-[9px] text-cyan-200">
                          <Lock className="h-2.5 w-2.5" />
                          Auth required
                        </span>
                      )}

                      <div className="w-full flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenSource?.({
                              filePath: step.filePath,
                              lineStart: step.line || 1,
                              lineEnd: step.line || 1,
                              title: STAGE_LABEL[step.stage] || step.stage,
                              evidence: step.provenance || path.provenance,
                            })
                          }
                          className="inline-flex items-center gap-1.5 text-left text-white hover:text-[#B8F227] cursor-pointer"
                        >
                          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#B8F227]" />
                          <span className="break-all">
                            {step.filePath}
                            {step.line ? `:${step.line}` : ''}
                          </span>
                        </button>
                        {step.symbol && (
                          <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-zinc-300">
                            {step.symbol}
                          </span>
                        )}
                      </div>
                      {step.provenance && (
                        <div className="w-full text-[10px] text-zinc-500">
                          Provenance: {step.provenance}
                        </div>
                      )}
                    </div>

                    {showConnector && (
                      <div className="flex items-center gap-1.5 py-1 pl-4 font-mono text-[10px] text-zinc-500">
                        <ArrowDown className="h-3 w-3 text-[#B8F227]/70" />
                        <span>
                          {nextStep.relationship
                            ? `${nextStep.relationship} (${nextStep.resolutionStatus})`
                            : `${nextStep.resolutionStatus} link`}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}

              {isUnresolved && (
                <div className="mt-2 rounded-lg border border-dashed border-rose-400/35 bg-rose-500/[0.06] px-3 py-2 font-mono text-[11px] text-rose-200">
                  Link unresolved — no connected downstream target established statically.
                </div>
              )}
            </div>

            {path.missingLinks?.length > 0 && (
              <div className="mt-2.5 space-y-0.5 border-t border-white/[0.06] pt-2 font-mono text-[10px] text-amber-200/90">
                {path.missingLinks.map((msg, i) => (
                  <div key={i}>• {msg}</div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
