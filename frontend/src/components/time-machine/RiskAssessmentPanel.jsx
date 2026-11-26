import { AlertTriangle, ShieldCheck, Info } from 'lucide-react';

const LEVEL_STYLES = {
  LOW: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
  MEDIUM: 'border-amber-400/30 bg-amber-500/10 text-amber-300',
  HIGH: 'border-orange-400/35 bg-orange-500/10 text-orange-300',
  CRITICAL: 'border-rose-400/35 bg-rose-500/10 text-rose-300',
};

export default function RiskAssessmentPanel({ risk }) {
  if (!risk) return null;

  const badgeStyle = LEVEL_STYLES[risk.level] || LEVEL_STYLES.LOW;

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-cyan-300" />
          <h3 className="font-display text-sm font-semibold text-white uppercase tracking-wide">
            Risk Assessment
          </h3>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-xs text-zinc-400">
            Score: <strong className="text-white">{risk.score}</strong> / {risk.maxScore}
          </span>
          <span
            className={`rounded-full border px-3 py-0.5 font-mono text-[11px] font-semibold uppercase ${badgeStyle}`}
          >
            {risk.level}
          </span>
        </div>
      </div>

      {/* Score Progress Bar */}
      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
        <div
          style={{ width: `${risk.score}%` }}
          className={`h-full transition-all duration-500 ${
            risk.level === 'CRITICAL'
              ? 'bg-rose-400'
              : risk.level === 'HIGH'
                ? 'bg-orange-400'
                : risk.level === 'MEDIUM'
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
          }`}
        />
      </div>

      {/* Factors */}
      <div className="mt-5 space-y-2.5">
        {risk.factors.map((f, idx) => (
          <div
            key={idx}
            className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 font-mono text-xs"
          >
            <div>
              <div className="text-zinc-200">{f.name}</div>
              <div className="mt-0.5 text-[11px] text-zinc-400">{f.evidence}</div>
            </div>
            <span className="shrink-0 rounded bg-white/10 px-2 py-0.5 text-[11px] text-cyan-300">
              +{f.points}
            </span>
          </div>
        ))}
      </div>

      {/* Formula & Uncertainty */}
      <div className="mt-4 space-y-2 border-t border-white/[0.07] pt-3 font-mono text-[11px] text-zinc-500">
        <div className="flex items-start gap-1.5">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span>Formula: {risk.formula}</span>
        </div>
        {risk.uncertainty?.map((u, i) => (
          <div key={i} className="flex items-start gap-1.5 text-amber-300/80">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{u}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
