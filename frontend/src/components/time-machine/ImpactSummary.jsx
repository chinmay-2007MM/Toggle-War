import { FileCode2, GitFork, Globe, Layers, Activity } from 'lucide-react';

export default function ImpactSummary({ impact }) {
  if (!impact) return null;

  const cards = [
    {
      label: 'Direct Dependents',
      value: impact.directDependents.length,
      icon: GitFork,
      accent: 'text-cyan-300',
    },
    {
      label: 'Indirect Dependents',
      value: impact.indirectDependents.length,
      icon: Layers,
      accent: 'text-amber-300',
    },
    {
      label: 'Affected Routes',
      value: impact.affectedRoutes.length,
      icon: Globe,
      accent: 'text-emerald-300',
    },
    {
      label: 'Related Traces',
      value: impact.relatedTraces.length,
      icon: Activity,
      accent: 'text-violet-300',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-black/35 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-400/25 bg-cyan-500/10">
            <FileCode2 className="h-4 w-4 text-cyan-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-white">
                {impact.target.label}
              </span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 uppercase">
                {impact.target.type}
              </span>
            </div>
            <p className="font-mono text-xs text-zinc-400">
              {impact.target.relativePath}
              {impact.target.startLine ? ` (L${impact.target.startLine})` : ''}
            </p>
          </div>
        </div>
        <span className="font-mono text-[11px] text-zinc-500">
          Analysis ID: {impact.analysisId.slice(0, 8)}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.label}
              className="rounded-2xl border border-white/[0.07] bg-black/30 p-4"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                  {c.label}
                </span>
                <Icon className={`h-4 w-4 ${c.accent}`} />
              </div>
              <div className="mt-2 font-display text-2xl font-semibold text-white">
                {c.value}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
