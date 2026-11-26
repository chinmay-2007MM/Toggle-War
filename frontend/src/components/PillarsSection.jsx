import { Network, GitCommitHorizontal, Clock, Flag } from 'lucide-react';

const PILLARS = [
  {
    index: '01',
    title: 'Architecture Intelligence',
    description:
      'Deterministic AST parsing of JS/TS repositories into an interactive React Flow dependency graph—never fabricated.',
    icon: Network,
    tag: 'Phase 1 Core',
  },
  {
    index: '02',
    title: 'Deep Data-Flow Tracing',
    description:
      'Trace operations from UI components through API routes, controllers, services, and models with file and line evidence.',
    icon: GitCommitHorizontal,
    tag: 'Phase 3',
  },
  {
    index: '03',
    title: 'Codebase Time Machine',
    description:
      'Predict direct and indirect dependencies, regression risks, and file-by-file implementation plans before changing a line.',
    icon: Clock,
    tag: 'Signature Feature',
  },
  {
    index: '04',
    title: 'Safe Release with Flagsmith',
    description:
      'Propose feature flags, require explicit human approval, execute via backend Management API, and record an audit trail.',
    icon: Flag,
    tag: 'Phase 4',
  },
];

export default function PillarsSection() {
  return (
    <section id="pillars" className="mx-auto max-w-7xl px-6 pb-28">
      <div className="mb-10 flex flex-col justify-between gap-4 border-t border-white/[0.08] pt-12 md:flex-row md:items-end">
        <div>
          <span className="font-mono text-xs tracking-widest text-cyan-300 uppercase">
            Four Core Pillars
          </span>
          <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-white md:text-4xl">
            Engineered for real codebase clarity.
          </h2>
        </div>
        <p className="max-w-md text-sm text-zinc-400">
          Every answer is grounded in parsed repository structure, explicit confidence levels, and
          verifiable file references.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {PILLARS.map((pillar) => {
          const Icon = pillar.icon;
          return (
            <article
              key={pillar.index}
              className="liquid-glass liquid-glass-hover rounded-2xl p-6 md:p-7"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04]">
                    <Icon className="h-4 w-4 text-cyan-300" />
                  </div>
                  <span className="font-mono text-xs text-zinc-500">{pillar.index}</span>
                </div>
                <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
                  {pillar.tag}
                </span>
              </div>

              <h3 className="mt-5 font-display text-xl font-semibold text-white">
                {pillar.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{pillar.description}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
