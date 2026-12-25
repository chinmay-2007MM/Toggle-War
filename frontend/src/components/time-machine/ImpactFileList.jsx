import { useState } from 'react';
import { FileCode2, Search } from 'lucide-react';

export default function ImpactFileList({ impact, onOpenSource }) {
  const [filter, setFilter] = useState('');
  const [selectedDep, setSelectedDep] = useState(null);

  if (!impact) return null;

  const allItems = [
    ...impact.directDependents.map((d) => ({ ...d, tier: 'DIRECT' })),
    ...impact.indirectDependents.map((d) => ({ ...d, tier: 'INFERRED / TRANSITIVE' })),
  ].filter((item) => {
    if (!filter.trim()) return true;
    const q = filter.toLowerCase();
    return (
      item.label.toLowerCase().includes(q) ||
      (item.relativePath || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-sm font-semibold text-white uppercase tracking-wide">
          Impacted Files & Symbols ({allItems.length})
        </h3>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter impacted..."
            className="rounded-lg border border-white/10 bg-black/50 py-1.5 pr-3 pl-8 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-400/50"
          />
        </div>
      </div>

      {allItems.length === 0 ? (
        <p className="mt-4 font-mono text-xs text-zinc-500">
          No downstream dependents matched.
        </p>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-12">
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1 lg:col-span-7">
            {allItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedDep(item)}
                className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left font-mono text-xs transition cursor-pointer ${
                  selectedDep?.id === item.id
                    ? 'border-cyan-400/45 bg-cyan-500/10'
                    : 'border-white/[0.06] bg-white/[0.02] hover:border-white/20'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                    <span className="truncate text-white">{item.label}</span>
                  </div>
                  {item.relativePath && (
                    <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                      {item.relativePath}
                    </div>
                  )}
                </div>
                <span
                  className={`shrink-0 rounded px-2 py-0.5 text-[10px] uppercase ${
                    item.tier === 'DIRECT'
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {item.tier === 'DIRECT' ? 'Direct' : `Depth ${item.depth}`}
                </span>
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-black/40 p-4 font-mono text-xs lg:col-span-5">
            {selectedDep ? (
              <div className="space-y-2.5">
                <div className="text-[10px] text-zinc-500 uppercase">Evidence Inspector</div>
                <div className="text-sm font-semibold text-white">{selectedDep.label}</div>
                {selectedDep.relativePath && (
                  <div className="text-zinc-300">
                    File: {selectedDep.relativePath}
                    {selectedDep.line ? ` (L${selectedDep.line})` : ''}
                  </div>
                )}
                <div className="text-cyan-300">Relationship: {selectedDep.relationshipType}</div>
                <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5 text-[11px] text-zinc-300">
                  {selectedDep.evidence}
                </div>
                {selectedDep.dependencyPath?.length > 0 && (
                  <div className="text-[11px] text-zinc-400">
                    Path: {selectedDep.dependencyPath.join(' → ')}
                  </div>
                )}
                {selectedDep.relativePath && onOpenSource && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenSource({
                        filePath: selectedDep.relativePath,
                        lineStart: selectedDep.line || 1,
                        lineEnd: selectedDep.line || 1,
                        title: selectedDep.label,
                        evidence: `${selectedDep.relationshipType} — ${selectedDep.evidence}`,
                      })
                    }
                    className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#B8F227]/35 bg-[#B8F227]/10 px-3 py-1.5 text-[11px] font-medium text-[#B8F227] transition hover:bg-[#B8F227]/20 cursor-pointer"
                  >
                    View Source{selectedDep.line ? ` (L${selectedDep.line})` : ''}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-center text-zinc-500">
                Click an impacted file or symbol to inspect its dependency evidence.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
