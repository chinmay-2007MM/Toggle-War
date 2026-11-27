import { ArrowUpRight, Activity, Menu, X } from 'lucide-react';
import { useState } from 'react';

const NAV_ITEMS = [
  { id: 'landing', label: 'Home' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'release', label: 'Release Center' },
  { id: 'about', label: 'Architecture' },
];

export default function Navbar({
  health,
  healthError,
  activePage,
  onNavigate,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const isOnline = health?.status === 'ok';

  const handleNav = (pageId) => {
    setMobileOpen(false);
    onNavigate(pageId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#050507]/75 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        <button
          type="button"
          onClick={() => handleNav('landing')}
          className="group flex items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="font-display text-xl font-bold tracking-tight text-[#B8F227] transition group-hover:opacity-90">
            REPOMIND
          </span>
          <span className="rounded border border-[#B8F227]/30 bg-[#B8F227]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#B8F227]">
            AI
          </span>
        </button>

        {/* Center Nav Links */}
        <nav className="hidden items-center gap-7 text-xs font-medium tracking-wide text-zinc-400 md:flex">
          {NAV_ITEMS.map((item) => {
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`relative py-1 transition cursor-pointer ${
                  active ? 'text-white' : 'hover:text-white'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute right-0 -bottom-1 left-0 h-0.5 rounded-full bg-[#B8F227]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Status + CTA Pill */}
        <div className="flex items-center gap-3">
          <div
            className={`hidden items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] sm:flex ${
              isOnline
                ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
                : healthError
                  ? 'border-rose-400/25 bg-rose-500/10 text-rose-300'
                  : 'border-white/10 bg-white/[0.04] text-zinc-400'
            }`}
          >
            <Activity className="h-3 w-3" />
            <span>{isOnline ? 'API Live' : healthError ? 'Offline' : 'Syncing'}</span>
          </div>

          <button
            type="button"
            onClick={() => handleNav('workspace')}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#B8F227] px-4 py-2 font-mono text-xs font-semibold text-black transition hover:bg-[#c8fa48] cursor-pointer"
          >
            START ANALYSIS
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="rounded-lg border border-white/10 p-2 text-zinc-300 md:hidden cursor-pointer"
            aria-label="Toggle Menu"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Drawer */}
      {mobileOpen && (
        <div className="border-t border-white/[0.08] bg-[#090a0d] px-6 py-4 md:hidden">
          <div className="flex flex-col gap-3">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`text-left font-mono text-xs py-1.5 cursor-pointer ${
                  activePage === item.id ? 'text-[#B8F227] font-semibold' : 'text-zinc-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </header>
  );
}
