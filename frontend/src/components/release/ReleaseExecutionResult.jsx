import { CheckCircle2, AlertTriangle, XCircle, Info } from 'lucide-react';

const EXEC_BADGE = {
  SUCCESS: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
  VERIFICATION_FAILED: 'border-rose-400/35 bg-rose-500/15 text-rose-200',
  FAILED: 'border-rose-400/35 bg-rose-500/15 text-rose-200',
  EXECUTION_OUTCOME_UNKNOWN: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
};

export default function ReleaseExecutionResult({ execution }) {
  if (!execution) return null;

  const badge = EXEC_BADGE[execution.status] || EXEC_BADGE.FAILED;

  return (
    <div className="rounded-2xl border border-white/[0.1] bg-black/45 p-5 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
        <div>
          <span className="text-[10px] text-zinc-400 uppercase">
            Execution & Read-After-Write Verification
          </span>
          <h4 className="mt-1 text-base font-semibold text-white">
            {execution.featureName}
            {execution.featureId ? ` (#${execution.featureId})` : ''}
          </h4>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${badge}`}
        >
          {execution.status === 'SUCCESS' ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : execution.status === 'EXECUTION_OUTCOME_UNKNOWN' ? (
            <AlertTriangle className="h-3.5 w-3.5" />
          ) : (
            <XCircle className="h-3.5 w-3.5" />
          )}
          {execution.status}
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Operation</div>
          <div className="mt-1 text-cyan-300">{execution.operation}</div>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Requested State</div>
          <div className="mt-1 text-white">
            {execution.requestedState ? 'ENABLED' : 'DISABLED'}
          </div>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Verified Actual State</div>
          <div className="mt-1 text-white">
            {execution.verifiedActualState === null
              ? 'UNKNOWN'
              : execution.verifiedActualState
                ? 'ENABLED'
                : 'DISABLED'}
          </div>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Verified At</div>
          <div className="mt-1 text-zinc-300">
            {execution.verificationTimestamp
              ? new Date(execution.verificationTimestamp).toLocaleTimeString()
              : 'N/A'}
          </div>
        </div>
      </div>

      {execution.safeErrorMessage && (
        <div className="mt-4 rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-[11px] text-rose-200">
          {execution.safeErrorMessage}
        </div>
      )}

      {execution.verificationNotice && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-[11px] text-zinc-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
          <span>{execution.verificationNotice}</span>
        </div>
      )}
    </div>
  );
}
