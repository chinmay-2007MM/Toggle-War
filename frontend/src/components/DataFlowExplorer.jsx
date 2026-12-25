import { useMemo, useState } from 'react';
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { GitCommitHorizontal, Loader2, AlertCircle, Play } from 'lucide-react';
import { traceRepositoryFlow } from '../services/api';
import DataFlowNode from './DataFlowNode';
import TraceDetailsPanel from './TraceDetailsPanel';

const nodeTypes = {
  dataFlow: DataFlowNode,
};

function buildFlowFromPath(pathObj) {
  if (!pathObj?.steps?.length) {
    return { nodes: [], edges: [] };
  }

  const nodes = pathObj.steps.map((step, idx) => ({
    id: step.id,
    type: 'dataFlow',
    position: {
      x: idx * 320,
      y: 120,
    },
    data: step,
  }));

  const edges = [];
  for (let i = 0; i < pathObj.steps.length - 1; i += 1) {
    const src = pathObj.steps[i];
    const tgt = pathObj.steps[i + 1];
    edges.push({
      id: `trace-edge:${src.id}->${tgt.id}`,
      source: src.id,
      target: tgt.id,
      type: 'smoothstep',
      label: tgt.relationType,
      animated: tgt.relationType === 'DIRECT',
      style: {
        stroke:
          tgt.relationType === 'UNRESOLVED'
            ? '#fb7185'
            : tgt.relationType === 'INFERRED'
              ? '#fbbf24'
              : '#22d3ee',
        strokeWidth: 1.6,
        strokeDasharray: tgt.relationType === 'INFERRED' ? '5 4' : undefined,
      },
      labelStyle: {
        fill: '#e4e4e7',
        fontSize: 9,
        fontFamily: 'JetBrains Mono, monospace',
      },
      labelBgStyle: {
        fill: '#09090c',
        fillOpacity: 0.9,
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: '#22d3ee',
        width: 14,
        height: 14,
      },
    });
  }

  return { nodes, edges };
}

export default function DataFlowExplorer({ repositoryId, onOpenSource }) {
  const [query, setQuery] = useState('');
  const [isTracing, setIsTracing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [trace, setTrace] = useState(null);
  const [activePathIdx, setActivePathIdx] = useState(0);
  const [selectedStep, setSelectedStep] = useState(null);

  const handleTrace = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!query.trim()) {
      setErrorMsg('Enter a function, route, component, or operation to trace.');
      return;
    }

    setIsTracing(true);
    setSelectedStep(null);
    try {
      const data = await traceRepositoryFlow(repositoryId, query.trim());
      setTrace(data.trace);
      setActivePathIdx(0);
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error || err?.message || 'Failed to trace repository data flow.'
      );
    } finally {
      setIsTracing(false);
    }
  };

  const activePath = trace?.paths?.[activePathIdx] || null;
  const { nodes, edges } = useMemo(() => buildFlowFromPath(activePath), [activePath]);

  return (
    <section className="animate-fade-up mx-auto max-w-7xl px-6 pb-20">
      <div className="overflow-hidden rounded-3xl border border-white/[0.1] bg-[#09090c] shadow-2xl">
        {/* Query Header */}
        <div className="border-b border-white/[0.08] bg-[#0d0e13] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <GitCommitHorizontal className="h-4 w-4 text-cyan-300" />
              <span className="font-mono text-xs font-medium text-white uppercase tracking-wider">
                Deep Data-Flow Tracer
              </span>
            </div>
            <span className="font-mono text-[11px] text-zinc-500">
              Evidence-backed static execution paths
            </span>
          </div>

          <form onSubmit={handleTrace} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={isTracing}
              placeholder="e.g. Trace the login operation from frontend to database"
              className="flex-1 rounded-xl border border-white/10 bg-black/50 px-4 py-2.5 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-400/50"
            />
            <button
              type="submit"
              disabled={isTracing}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 font-mono text-xs font-medium text-black transition hover:bg-cyan-100 disabled:opacity-60 cursor-pointer"
            >
              {isTracing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Tracing...
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Run Trace
                </>
              )}
            </button>
          </form>

          {errorMsg && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Path Switcher */}
          {trace?.paths?.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] text-zinc-500 uppercase">
                Discovered Paths:
              </span>
              {trace.paths.map((p, idx) => (
                <button
                  key={p.pathId}
                  type="button"
                  onClick={() => {
                    setActivePathIdx(idx);
                    setSelectedStep(null);
                  }}
                  className={`rounded-lg border px-3 py-1 font-mono text-[11px] transition cursor-pointer ${
                    idx === activePathIdx
                      ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                  }`}
                >
                  Path {idx + 1} ({p.stepCount} steps)
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Canvas + Details */}
        {!trace ? (
          <div className="flex h-[360px] items-center justify-center px-6 text-center font-mono text-xs text-zinc-500">
            Enter a natural-language query, route path, or symbol name above to trace its
            execution flow across the repository.
          </div>
        ) : trace.paths.length === 0 ? (
          <div className="flex h-[320px] flex-col items-center justify-center gap-2 px-6 text-center font-mono text-xs text-zinc-400">
            <p>No matching multi-step execution paths were statically resolved for "{trace.query}".</p>
            <p className="text-[11px] text-zinc-500">{trace.disclaimer}</p>
          </div>
        ) : (
          <div className="flex h-[480px]">
            <div className="flex-1 bg-[#09090c]">
              <ReactFlowProvider>
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={nodeTypes}
                  onNodeClick={(_e, node) => setSelectedStep(node.data)}
                  onPaneClick={() => setSelectedStep(null)}
                  fitView
                  fitViewOptions={{ padding: 0.25 }}
                  colorMode="dark"
                >
                  <Background color="#27272a" gap={20} size={1} />
                  <Controls className="!border-white/10 !bg-[#101116] !text-zinc-200" />
                </ReactFlow>
              </ReactFlowProvider>
            </div>
            <TraceDetailsPanel
              step={selectedStep}
              trace={trace}
              onClose={() => setSelectedStep(null)}
              onOpenSource={onOpenSource}
            />
          </div>
        )}
      </div>
    </section>
  );
}
