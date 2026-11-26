import { FlaskConical } from 'lucide-react';

export default function TestingRecommendations({ recommendations, existingTestsFound }) {
  if (!recommendations?.length) return null;

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-emerald-300" />
          <h3 className="font-display text-sm font-semibold text-white uppercase tracking-wide">
            Testing Strategy & Recommendations
          </h3>
        </div>
        <span className="font-mono text-[11px] text-zinc-500">
          {existingTestsFound?.length
            ? `${existingTestsFound.length} test file(s) discovered in repo`
            : 'No existing test files discovered in repo'}
        </span>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {recommendations.map((rec, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 font-mono text-xs"
          >
            <div className="text-emerald-300 uppercase text-[10px] tracking-wider">
              {rec.category}
            </div>
            <div className="mt-1 text-white">{rec.recommendation}</div>
            <div className="mt-1.5 text-[11px] text-zinc-500">
              Protects: {rec.protects}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
