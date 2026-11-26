import { RefreshCw, Lock, ToggleLeft, ToggleRight } from 'lucide-react';

export default function FeatureList({
  features,
  loading,
  errorMsg,
  fetchedAt,
  isConnected,
  selectedFeatureId,
  onSelectFeature,
  onRefresh,
}) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-white uppercase tracking-wide">
            Flagsmith Feature Flags ({features.length})
          </h3>
          <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
            Production environment is strictly read-only in Phase 4B.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {fetchedAt && (
            <span className="font-mono text-[10px] text-zinc-500">
              Refreshed {new Date(fetchedAt).toLocaleTimeString()}
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={!isConnected || loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 font-mono text-xs text-zinc-200 transition hover:border-white/25 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Flags
          </button>
        </div>
      </div>

      {!isConnected ? (
        <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 font-mono text-xs text-zinc-500">
          Connect Flagsmith Management API above to load live project feature flags.
        </div>
      ) : errorMsg ? (
        <div className="mt-4 rounded-xl border border-rose-400/25 bg-rose-500/10 p-4 font-mono text-xs text-rose-200">
          {errorMsg}
        </div>
      ) : features.length === 0 ? (
        <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 font-mono text-xs text-zinc-400">
          No feature flags exist in this Flagsmith project yet. You can propose creating one below.
        </div>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {features.map((f) => {
            const devState = f.environmentStates?.Development?.enabled;
            const prodState = f.environmentStates?.Production?.enabled;
            const isSelected = String(selectedFeatureId) === String(f.id);

            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onSelectFeature(f)}
                className={`flex flex-col justify-between rounded-xl border p-4 text-left font-mono text-xs transition cursor-pointer ${
                  isSelected
                    ? 'border-cyan-400/50 bg-cyan-500/10'
                    : 'border-white/[0.07] bg-white/[0.02] hover:border-white/20'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-white">{f.name}</span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-zinc-400">
                      #{f.id}
                    </span>
                  </div>
                  {f.description && (
                    <p className="mt-1 line-clamp-2 text-[11px] text-zinc-400">{f.description}</p>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-2.5 text-[10px]">
                  <span
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${
                      devState
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-zinc-500/20 text-zinc-300'
                    }`}
                  >
                    {devState ? (
                      <ToggleRight className="h-3 w-3" />
                    ) : (
                      <ToggleLeft className="h-3 w-3" />
                    )}
                    Dev: {devState === null || devState === undefined ? 'N/A' : devState ? 'ON' : 'OFF'}
                  </span>

                  <span className="inline-flex items-center gap-1 rounded border border-white/10 bg-black/40 px-2 py-0.5 text-zinc-400">
                    <Lock className="h-2.5 w-2.5" />
                    Prod (Read-Only):{' '}
                    {prodState === null || prodState === undefined ? 'N/A' : prodState ? 'ON' : 'OFF'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
