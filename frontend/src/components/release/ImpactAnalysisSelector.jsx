import { Clock } from 'lucide-react';

export default function ImpactAnalysisSelector({
  analyses,
  selectedAnalysisId,
  onSelectAnalysis,
}) {
  const selected = analyses.find((a) => a.analysisId === selectedAnalysisId);

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-5 font-mono text-xs">
      <div className="flex items-center gap-2 text-white uppercase tracking-wide">
        <Clock className="h-4 w-4 text-cyan-300" />
        <span className="font-display text-sm font-semibold">
          Link Codebase Time Machine Analysis
        </span>
      </div>

      {analyses.length === 0 ? (
        <p className="mt-3 text-zinc-400">
          No Codebase Time Machine impact analyses exist for this session yet. Run an impact
          analysis in the <strong>Codebase Time Machine</strong> tab first to link real code
          evidence to a release proposal.
        </p>
      ) : (
        <>
          <select
            value={selectedAnalysisId}
            onChange={(e) => onSelectAnalysis(e.target.value)}
            className="mt-3 w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-xs text-white outline-none focus:border-cyan-400/50"
          >
            {analyses.map((a) => (
              <option key={a.analysisId} value={a.analysisId}>
                {a.target.label} ({a.target.relativePath}) — Risk: {a.riskAssessment.level} ({a.riskAssessment.score}/100)
              </option>
            ))}
          </select>

          {selected && (
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
                <div className="text-[10px] text-zinc-500 uppercase">Risk</div>
                <div className="mt-0.5 text-white">
                  {selected.riskAssessment.level} ({selected.riskAssessment.score}/100)
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
                <div className="text-[10px] text-zinc-500 uppercase">Direct Deps</div>
                <div className="mt-0.5 text-white">{selected.directDependents.length}</div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
                <div className="text-[10px] text-zinc-500 uppercase">Routes</div>
                <div className="mt-0.5 text-white">{selected.affectedRoutes.length}</div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
                <div className="text-[10px] text-zinc-500 uppercase">Traces</div>
                <div className="mt-0.5 text-white">{selected.relatedTraces.length}</div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
