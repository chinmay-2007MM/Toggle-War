import { ShieldCheck, Cpu, Lock, ArrowRight } from 'lucide-react';

export default function AboutPage({ health, onNavigate }) {
  return (
    <section className="animate-fade-up mx-auto max-w-7xl px-6 py-16">
      <div className="liquid-glass rounded-3xl p-8 md:p-12">
        <span className="font-mono text-xs tracking-widest text-[#B8F227] uppercase">
          System Architecture & Security
        </span>
        <h1 className="mt-3 font-display text-4xl font-bold text-white md:text-5xl">
          Deterministic Intelligence. Human-Approved Releases.
        </h1>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-zinc-300">
          RepoMind AI never guesses architecture or executes uploaded code. Every dependency,
          execution trace, and impact score is derived from static AST parsing via{' '}
          <code className="text-[#B8F227]">ts-morph</code>, while every Flagsmith change requires
          a 256-bit single-use approval token and read-after-write verification.
        </p>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-black/40 p-6">
            <Cpu className="h-5 w-5 text-[#B8F227]" />
            <h3 className="mt-4 font-display text-lg font-semibold text-white">
              Static AST Engine
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              Parses JS/TS/JSX/TSX in memory without executing repository scripts. Extracts
              imports, exports, functions, classes, components, and Express routes.
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/40 p-6">
            <Lock className="h-5 w-5 text-[#B8F227]" />
            <h3 className="mt-4 font-display text-lg font-semibold text-white">
              Security Boundaries
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              Strict github.com host allowlist, ZIP magic-byte & traversal protection, excluded
              secrets/binaries, and backend-only Flagsmith Management API credentials.
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/40 p-6">
            <ShieldCheck className="h-5 w-5 text-[#B8F227]" />
            <h3 className="mt-4 font-display text-lg font-semibold text-white">
              Live Telemetry
            </h3>
            <p className="mt-2 font-mono text-xs text-zinc-400">
              Backend: {health?.status === 'ok' ? `Online v${health.version}` : 'Checking'}
              <br />
              Flagsmith Mgmt:{' '}
              {health?.integrations?.flagsmith?.managementConfigured
                ? 'Configured'
                : 'Unconfigured'}
            </p>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap gap-4">
          <button
            type="button"
            onClick={() => onNavigate('workspace')}
            className="inline-flex items-center gap-2 rounded-full bg-[#B8F227] px-6 py-3 font-mono text-xs font-bold text-black hover:bg-[#c8fa48] cursor-pointer"
          >
            Go to Repository Workspace
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('release')}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-6 py-3 font-mono text-xs text-white hover:border-white/30 cursor-pointer"
          >
            Open Feature Release Center
          </button>
        </div>
      </div>
    </section>
  );
}
