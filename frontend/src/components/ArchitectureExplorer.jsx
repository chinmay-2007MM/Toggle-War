import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Search,
  Maximize2,
  X,
  Filter,
  ArrowRight,
  ArrowLeft,
  Info,
} from 'lucide-react';
import ArchitectureNode from './ArchitectureNode';

const NODE_TYPES_CONFIG = [
  { id: 'file', label: 'Files' },
  { id: 'component', label: 'Components' },
  { id: 'api_route', label: 'API Routes' },
  { id: 'class', label: 'Classes' },
  { id: 'function', label: 'Functions' },
  { id: 'external_package', label: 'Packages' },
  { id: 'folder', label: 'Folders' },
];

const ARCHITECTURAL_DEFAULT_TYPES = new Set([
  'file',
  'component',
  'api_route',
  'class',
  'external_package',
]);

const COLUMN_ORDER = [
  'repository',
  'folder',
  'api_route',
  'component',
  'file',
  'class',
  'function',
  'external_package',
];

const nodeTypes = {
  architecture: ArchitectureNode,
};

const MAX_VISIBLE_NODES = 180;

function computeLayout(
  rawNodes,
  rawEdges,
  visibleTypes,
  searchQuery,
  focusNodeId = null
) {
  const query = searchQuery.trim().toLowerCase();

  let neighborhoodIds = null;
  if (focusNodeId) {
    neighborhoodIds = new Set([focusNodeId]);
    for (const e of rawEdges) {
      if (e.source === focusNodeId) neighborhoodIds.add(e.target);
      if (e.target === focusNodeId) neighborhoodIds.add(e.source);
    }
  }

  const matchedNodes = rawNodes.filter((n) => {
    if (neighborhoodIds) {
      return neighborhoodIds.has(n.id);
    }
    if (n.type !== 'repository' && !visibleTypes.has(n.type)) {
      return false;
    }
    if (query) {
      const hay = `${n.label} ${n.relativePath || ''} ${n.type}`.toLowerCase();
      return hay.includes(query);
    }
    return true;
  });

  const isCapped = !neighborhoodIds && matchedNodes.length > MAX_VISIBLE_NODES;
  const filteredRawNodes = isCapped
    ? matchedNodes.slice(0, MAX_VISIBLE_NODES)
    : matchedNodes;

  const visibleIds = new Set(filteredRawNodes.map((n) => n.id));

  // Group nodes by type column for clean non-overlapping layout
  const buckets = new Map();
  for (const col of COLUMN_ORDER) {
    buckets.set(col, []);
  }
  for (const node of filteredRawNodes) {
    const bucket = buckets.get(node.type) || buckets.get('file');
    bucket.push(node);
  }

  const flowNodes = [];
  let colIndex = 0;
  for (const col of COLUMN_ORDER) {
    const group = buckets.get(col) || [];
    if (group.length === 0) continue;

    group.forEach((node, rowIndex) => {
      flowNodes.push({
        id: node.id,
        type: 'architecture',
        position: {
          x: colIndex * 320,
          y: rowIndex * 135,
        },
        data: node,
      });
    });
    colIndex += 1;
  }

  const flowEdges = rawEdges
    .filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target))
    .map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'smoothstep',
      label: e.type,
      animated: e.type === 'HANDLES_ROUTE' || e.type === 'RENDERS_COMPONENT',
      style: {
        stroke:
          e.resolutionStatus === 'inferred'
            ? 'rgba(161, 161, 170, 0.45)'
            : 'rgba(228, 228, 231, 0.55)',
        strokeWidth: 1.4,
        strokeDasharray: e.resolutionStatus === 'inferred' ? '4 4' : undefined,
      },
      labelStyle: {
        fill: '#a1a1aa',
        fontSize: 9,
        fontFamily: 'JetBrains Mono, monospace',
      },
      labelBgStyle: {
        fill: '#09090c',
        fillOpacity: 0.85,
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: 'rgba(228, 228, 231, 0.65)',
        width: 14,
        height: 14,
      },
      data: e,
    }));

  return { flowNodes, flowEdges, isCapped, totalMatched: matchedNodes.length };
}

function ExplorerCanvas({ graph, analysis, onOpenSource }) {
  const { fitView } = useReactFlow();
  const isLargeGraph = (graph?.nodes?.length || 0) > 80;

  const [visibleTypes, setVisibleTypes] = useState(() =>
    isLargeGraph
      ? new Set(ARCHITECTURAL_DEFAULT_TYPES)
      : new Set(NODE_TYPES_CONFIG.map((t) => t.id))
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNode, setSelectedNode] = useState(null);
  const [focusNeighborhood, setFocusNeighborhood] = useState(false);

  useEffect(() => {
    setVisibleTypes(
      (graph?.nodes?.length || 0) > 80
        ? new Set(ARCHITECTURAL_DEFAULT_TYPES)
        : new Set(NODE_TYPES_CONFIG.map((t) => t.id))
    );
    setSelectedNode(null);
    setFocusNeighborhood(false);
  }, [graph]);

  const typeCounts = useMemo(() => {
    const counts = {};
    for (const n of graph?.nodes || []) {
      counts[n.type] = (counts[n.type] || 0) + 1;
    }
    return counts;
  }, [graph]);

  const { flowNodes, flowEdges, isCapped, totalMatched } = useMemo(
    () =>
      computeLayout(
        graph?.nodes || [],
        graph?.edges || [],
        visibleTypes,
        searchQuery,
        focusNeighborhood && selectedNode ? selectedNode.id : null
      ),
    [graph, visibleTypes, searchQuery, focusNeighborhood, selectedNode]
  );

  const selectedNodeEdges = useMemo(() => {
    if (!selectedNode) return { incoming: [], outgoing: [] };
    const allEdges = graph?.edges || [];
    return {
      incoming: allEdges.filter((e) => e.target === selectedNode.id),
      outgoing: allEdges.filter((e) => e.source === selectedNode.id),
    };
  }, [graph, selectedNode]);

  const toggleType = (typeId) => {
    setVisibleTypes((prev) => {
      const next = new Set(prev);
      if (next.has(typeId)) {
        next.delete(typeId);
      } else {
        next.add(typeId);
      }
      return next;
    });
  };

  if (!graph || (graph.nodes?.length || 0) === 0) {
    return (
      <div className="flex h-[420px] items-center justify-center rounded-2xl border border-white/[0.08] bg-[#09090c] text-sm text-zinc-400">
        No JS/TS architecture nodes were extracted from this repository.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-3xl border border-white/[0.1] bg-[#09090c] shadow-2xl">
      {/* Top Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] bg-[#0d0e13] px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs font-medium text-white">
            Architecture Knowledge Graph
          </span>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 font-mono text-[10px] text-zinc-400">
            {flowNodes.length} / {graph.nodes.length} nodes · {flowEdges.length} edges
          </span>
          {isCapped && (
            <span className="rounded-full border border-amber-400/35 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[10px] text-amber-200">
              Capped at {MAX_VISIBLE_NODES} of {totalMatched} matched — use search or focus
            </span>
          )}
          {selectedNode && (
            <button
              type="button"
              onClick={() => setFocusNeighborhood((v) => !v)}
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] transition cursor-pointer ${
                focusNeighborhood
                  ? 'border-[#B8F227]/50 bg-[#B8F227]/15 text-[#B8F227]'
                  : 'border-white/15 bg-white/[0.04] text-zinc-300 hover:border-white/30'
              }`}
            >
              {focusNeighborhood ? 'Exit Focus' : 'Focus Neighborhood'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search nodes or paths..."
              className="w-48 rounded-lg border border-white/10 bg-black/50 py-1.5 pr-3 pl-8 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-400/50 sm:w-64"
            />
          </div>
          <button
            type="button"
            onClick={() => fitView({ padding: 0.2, duration: 300 })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 font-mono text-xs text-zinc-200 transition hover:border-white/25 hover:text-white cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fit View
          </button>
        </div>
      </div>

      {isLargeGraph && (
        <div className="flex items-center gap-2 border-b border-cyan-400/15 bg-cyan-500/[0.06] px-4 py-2 font-mono text-[11px] text-cyan-200">
          <Info className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
          <span>
            Large graph detected ({graph.nodes.length} nodes). Filtered to core architectural
            layers by default — toggle node types on the left rail to inspect functions/folders.
          </span>
        </div>
      )}

      {/* Main Workspace: Left Filter Rail + Flow Canvas + Right Inspector */}
      <div className="relative flex h-[640px]">
        {/* Left Vertical Filter Rail */}
        <aside className="flex w-44 shrink-0 flex-col gap-1.5 border-r border-white/[0.08] bg-[#0c0d11] p-3">
          <div className="mb-1 flex items-center gap-1.5 px-1 font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
            <Filter className="h-3 w-3" />
            Node Layers
          </div>
          {NODE_TYPES_CONFIG.map((item) => {
            const active = visibleTypes.has(item.id);
            const count = typeCounts[item.id] || 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleType(item.id)}
                className={`flex items-center justify-between rounded-lg border px-2.5 py-2 font-mono text-[11px] transition cursor-pointer ${
                  active
                    ? 'border-cyan-400/35 bg-cyan-500/10 text-white'
                    : 'border-white/[0.05] bg-transparent text-zinc-500 hover:border-white/15 hover:text-zinc-300'
                }`}
              >
                <span>{item.label}</span>
                <span className="text-[10px] opacity-75">{count}</span>
              </button>
            );
          })}

          {analysis?.failedFiles > 0 && (
            <div className="mt-auto rounded-lg border border-amber-400/20 bg-amber-500/10 p-2.5 font-mono text-[10px] text-amber-200">
              {analysis.failedFiles} file(s) had syntax errors and were skipped safely.
            </div>
          )}
        </aside>

        {/* React Flow Canvas */}
        <div className="flex-1 bg-[#09090c]">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            onNodeClick={(_event, node) => setSelectedNode(node.data)}
            onPaneClick={() => setSelectedNode(null)}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.15}
            maxZoom={1.8}
            colorMode="dark"
          >
            <Background color="#27272a" gap={20} size={1} />
            <Controls className="!border-white/10 !bg-[#101116] !text-zinc-200" />
            <MiniMap
              nodeColor="#22d3ee"
              maskColor="rgba(5, 5, 7, 0.78)"
              className="!border !border-white/10 !bg-[#0d0e13]"
            />
          </ReactFlow>
        </div>

        {/* Right Node Inspector Drawer */}
        {selectedNode && (
          <aside className="w-80 shrink-0 overflow-y-auto border-l border-white/[0.08] bg-[#0d0e13] p-4">
            <div className="flex items-start justify-between gap-2 border-b border-white/[0.08] pb-3">
              <div className="min-w-0">
                <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300 uppercase">
                  {selectedNode.type}
                </span>
                <h4 className="mt-1.5 truncate font-mono text-sm font-semibold text-white">
                  {selectedNode.label}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNode(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 font-mono text-xs">
              {selectedNode.relativePath && (
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase">Source File</div>
                  <div className="mt-0.5 break-all text-zinc-200">
                    {selectedNode.relativePath}
                  </div>
                  {onOpenSource && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenSource({
                          filePath: selectedNode.relativePath,
                          lineStart: selectedNode.startLine || 1,
                          lineEnd: selectedNode.endLine || selectedNode.startLine || 1,
                          title: selectedNode.label,
                          evidence: `${selectedNode.type} node`,
                        })
                      }
                      className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#B8F227]/35 bg-[#B8F227]/10 px-3 py-1.5 text-[11px] font-medium text-[#B8F227] transition hover:bg-[#B8F227]/20 cursor-pointer"
                    >
                      View Source{selectedNode.startLine ? ` (L${selectedNode.startLine})` : ''}
                    </button>
                  )}
                </div>
              )}

              {selectedNode.startLine && (
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase">Location</div>
                  <div className="mt-0.5 text-zinc-200">
                    Line {selectedNode.startLine}
                    {selectedNode.endLine && selectedNode.endLine !== selectedNode.startLine
                      ? ` – ${selectedNode.endLine}`
                      : ''}
                  </div>
                </div>
              )}

              {selectedNode.metadata && Object.keys(selectedNode.metadata).length > 0 && (
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase">Metadata</div>
                  <pre className="mt-1 overflow-x-auto rounded-lg border border-white/[0.07] bg-black/40 p-2.5 text-[11px] text-zinc-300">
                    {JSON.stringify(selectedNode.metadata, null, 2)}
                  </pre>
                </div>
              )}

              {/* Outgoing Relationships */}
              <div>
                <div className="flex items-center gap-1 text-[10px] text-zinc-500 uppercase">
                  <ArrowRight className="h-3 w-3 text-cyan-300" />
                  Outgoing ({selectedNodeEdges.outgoing.length})
                </div>
                <div className="mt-1.5 space-y-1.5">
                  {selectedNodeEdges.outgoing.slice(0, 12).map((e) => (
                    <div
                      key={e.id}
                      className="rounded-lg border border-white/[0.06] bg-black/30 p-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between text-cyan-300">
                        <span>{e.type}</span>
                        {e.line && <span className="text-zinc-500">L{e.line}</span>}
                      </div>
                      <div className="mt-0.5 truncate text-zinc-300">{e.target}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Incoming Relationships */}
              <div>
                <div className="flex items-center gap-1 text-[10px] text-zinc-500 uppercase">
                  <ArrowLeft className="h-3 w-3 text-emerald-300" />
                  Incoming ({selectedNodeEdges.incoming.length})
                </div>
                <div className="mt-1.5 space-y-1.5">
                  {selectedNodeEdges.incoming.slice(0, 12).map((e) => (
                    <div
                      key={e.id}
                      className="rounded-lg border border-white/[0.06] bg-black/30 p-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between text-emerald-300">
                        <span>{e.type}</span>
                        {e.line && <span className="text-zinc-500">L{e.line}</span>}
                      </div>
                      <div className="mt-0.5 truncate text-zinc-300">{e.source}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

export default function ArchitectureExplorer({ graph, analysis, onOpenSource }) {
  return (
    <section className="animate-fade-up mx-auto max-w-7xl px-6 pb-20">
      <ReactFlowProvider>
        <ExplorerCanvas graph={graph} analysis={analysis} onOpenSource={onOpenSource} />
      </ReactFlowProvider>
    </section>
  );
}
