import { useMemo } from 'react';
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import ArchitectureNode from '../ArchitectureNode';

const nodeTypes = {
  architecture: ArchitectureNode,
};

const MAX_GRAPH_ITEMS = 35;

export default function ImpactDependencyGraph({ impact }) {
  const { nodes, edges, isTruncated } = useMemo(() => {
    if (!impact) return { nodes: [], edges: [], isTruncated: false };

    const target = impact.target;
    const directs = impact.directDependents.slice(0, 15);
    const indirects = impact.indirectDependents.slice(0, MAX_GRAPH_ITEMS - directs.length);
    const truncated =
      impact.directDependents.length + impact.indirectDependents.length >
      directs.length + indirects.length;

    const flowNodes = [
      {
        id: target.id,
        type: 'architecture',
        position: { x: 40, y: Math.max(directs.length * 60, 80) },
        data: {
          ...target,
          metadata: { role: 'TARGET' },
        },
      },
    ];

    const flowEdges = [];
    const seenIds = new Set([target.id]);

    directs.forEach((dep, idx) => {
      if (seenIds.has(dep.id)) return;
      seenIds.add(dep.id);
      flowNodes.push({
        id: dep.id,
        type: 'architecture',
        position: { x: 380, y: idx * 125 },
        data: {
          ...dep,
          metadata: { impact: 'DIRECT' },
        },
      });
      flowEdges.push({
        id: `imp-edge:${target.id}->${dep.id}`,
        source: target.id,
        target: dep.id,
        type: 'smoothstep',
        label: dep.relationshipType,
        animated: true,
        style: { stroke: '#22d3ee', strokeWidth: 1.5 },
        labelStyle: { fill: '#e4e4e7', fontSize: 9, fontFamily: 'JetBrains Mono, monospace' },
        labelBgStyle: { fill: '#09090c', fillOpacity: 0.9 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#22d3ee', width: 14, height: 14 },
      });
    });

    indirects.forEach((dep, idx) => {
      if (seenIds.has(dep.id)) return;
      seenIds.add(dep.id);
      flowNodes.push({
        id: dep.id,
        type: 'architecture',
        position: { x: 720, y: idx * 125 },
        data: {
          ...dep,
          metadata: { depth: dep.depth },
        },
      });
      const parentSource = directs[idx % Math.max(directs.length, 1)]?.id || target.id;
      flowEdges.push({
        id: `imp-edge:${parentSource}->${dep.id}`,
        source: parentSource,
        target: dep.id,
        type: 'smoothstep',
        label: `DEPTH ${dep.depth}`,
        style: { stroke: '#fbbf24', strokeWidth: 1.3, strokeDasharray: '4 4' },
        labelStyle: { fill: '#fbbf24', fontSize: 9, fontFamily: 'JetBrains Mono, monospace' },
        labelBgStyle: { fill: '#09090c', fillOpacity: 0.9 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#fbbf24', width: 14, height: 14 },
      });
    });

    return { nodes: flowNodes, edges: flowEdges, isTruncated: truncated };
  }, [impact]);

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#09090c]">
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0d0e13] px-4 py-2.5 font-mono text-xs">
        <span className="text-zinc-200">Affected Dependency Graph</span>
        {isTruncated && (
          <span className="text-[11px] text-amber-300">
            Showing top {MAX_GRAPH_ITEMS} affected nodes for clarity
          </span>
        )}
      </div>
      <div className="h-[380px]">
        <ReactFlowProvider>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            colorMode="dark"
          >
            <Background color="#27272a" gap={20} size={1} />
            <Controls className="!border-white/10 !bg-[#101116] !text-zinc-200" />
          </ReactFlow>
        </ReactFlowProvider>
      </div>
    </div>
  );
}
