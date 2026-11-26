import { Sparkles, Loader2, CheckCircle2, Info } from 'lucide-react';

export default function ImplementationPlan({
  impact,
  aiPlan,
  isGeneratingPlan,
  onGeneratePlan,
}) {
  if (!impact) return null;

  const plan = aiPlan?.implementationPlan || impact.implementationPlan;
  const groups = [
    { title: 'Required Changes', items: plan.requiredChanges || [], badge: 'bg-rose-500/15 text-rose-300' },
    { title: 'Recommended Changes', items: plan.recommendedChanges || [], badge: 'bg-amber-500/15 text-amber-300' },
    { title: 'Optional Improvements', items: plan.optionalImprovements || [], badge: 'bg-zinc-500/20 text-zinc-300' },
  ];

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-cyan-300" />
          <h3 className="font-display text-sm font-semibold text-white uppercase tracking-wide">
            File-by-File Implementation Plan
          </h3>
        </div>
        <button
          type="button"
          onClick={onGeneratePlan}
          disabled={isGeneratingPlan}
          className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3.5 py-1.5 font-mono text-xs text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-60 cursor-pointer"
        >
          {isGeneratingPlan ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Planning...
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              Generate AI / Refined Plan
            </>
          )}
        </button>
      </div>

      {aiPlan?.message && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 font-mono text-xs text-zinc-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
          <div>
            <p>{aiPlan.message}</p>
            {aiPlan.explanation && (
              <p className="mt-1 text-zinc-400">{aiPlan.explanation}</p>
            )}
          </div>
        </div>
      )}

      <div className="mt-5 space-y-5">
        {groups.map((group) =>
          group.items.length > 0 ? (
            <div key={group.title}>
              <h4 className="mb-2.5 font-mono text-[11px] tracking-wider text-zinc-400 uppercase">
                {group.title} ({group.items.length})
              </h4>
              <div className="space-y-2.5">
                {group.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 font-mono text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">{item.filePath}</span>
                      <span className={`rounded px-2 py-0.5 text-[10px] uppercase ${group.badge}`}>
                        {item.priority}
                      </span>
                    </div>
                    <p className="mt-1.5 text-zinc-300">{item.suggestedChange}</p>
                    <p className="mt-1 text-[11px] text-zinc-500">Reason: {item.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null
        )}
      </div>
    </div>
  );
}
