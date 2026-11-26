import { ShieldCheck, AlertTriangle, X, Loader2 } from 'lucide-react';

export default function ReleaseApprovalDialog({
  proposal,
  isOpen,
  isSubmitting,
  errorMsg,
  onConfirm,
  onCancel,
}) {
  if (!isOpen || !proposal) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="liquid-glass w-full max-w-xl rounded-3xl p-6 font-mono text-xs shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-cyan-300" />
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Explicit Human Approval Required
              </h3>
              <p className="text-[11px] text-zinc-400">
                Issues a 5-minute, single-use, proposal-bound cryptographic token.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
              <div className="text-[10px] text-zinc-500 uppercase">Exact Operation</div>
              <div className="mt-1 font-semibold text-cyan-300">{proposal.operation}</div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
              <div className="text-[10px] text-zinc-500 uppercase">Feature Flag</div>
              <div className="mt-1 font-semibold text-white">
                {proposal.featureName}
                {proposal.featureId ? ` (#${proposal.featureId})` : ''}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
              <div className="text-[10px] text-zinc-500 uppercase">Project & Environment</div>
              <div className="mt-1 text-white">
                #{proposal.projectId} · {proposal.environmentName} (#{proposal.environmentId})
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
              <div className="text-[10px] text-zinc-500 uppercase">State Transition</div>
              <div className="mt-1 text-white">
                {proposal.expectedCurrentState === null
                  ? 'NEW'
                  : proposal.expectedCurrentState
                    ? 'ENABLED'
                    : 'DISABLED'}{' '}
                → {proposal.desiredState ? 'ENABLED' : 'DISABLED'}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-[11px] text-amber-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                Time Machine Risk: <strong>{proposal.riskLevel}</strong> ({proposal.riskScore}/100) ·{' '}
                {proposal.affectedFiles.length} affected file(s). Approval alone does not modify
                Flagsmith.
              </span>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-[11px] text-rose-200">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-white/[0.08] pt-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-xl border border-white/12 bg-white/[0.04] px-4 py-2 text-xs text-zinc-300 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-cyan-100 disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Confirm & Approve Release
          </button>
        </div>
      </div>
    </div>
  );
}
