import { Cpu, Activity, ShieldCheck } from 'lucide-react';

export default function Navbar({ health, healthError }) {
  const isOnline = health?.status === 'ok';

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#050507]/70 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        <a href="#" className="flex items-center gap-3 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] transition group-hover:border-cyan-400/40">
            <Cpu className="h-4 w-4 text-cyan-300" />
          </div>
          <div className="flex flex-col">
            <span className="font-display text-sm font-semibold tracking-wider text-white uppercase">
              RepoMind AI
            </span>
            <span className="font-mono text-[10px] tracking-widest text-zinc-400 uppercase">
              Codebase Intelligence
            </span>
          </div>
        </a>

        <nav className="hidden items-center gap-8 text-xs font-medium tracking-wider text-zinc-400 uppercase md:flex">
          <a href="#pillars" className="transition hover:text-white">
            Capabilities
          </a>
          <a href="#ingest" className="transition hover:text-white">
            Ingest Repo
          </a>
          <a href="#system-status" className="transition hover:text-white">
            System
          </a>
        </nav>

        <div className="flex items-center gap-3">
          <div
            className={`flex items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[11px] ${
              isOnline
                ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
                : healthError
                  ? 'border-rose-400/25 bg-rose-500/10 text-rose-300'
                  : 'border-white/10 bg-white/[0.04] text-zinc-400'
            }`}
          >
            <Activity className="h-3 w-3" />
            <span>
              {isOnline ? 'API Connected' : healthError ? 'API Offline' : 'Connecting...'}
            </span>
          </div>
          <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-zinc-300 sm:inline-flex">
            <ShieldCheck className="h-3 w-3 text-cyan-300" />
            Phase 1 MVP
          </span>
        </div>
      </div>
    </header>
  );
}
