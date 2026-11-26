import { Handle, Position } from '@xyflow/react';
import {
  Cpu,
  Database,
  FileCode2,
  Globe,
  MousePointerClick,
  Send,
  Server,
  AlertTriangle,
} from 'lucide-react';

const OP_ICONS = {
  component: Cpu,
  event_handler: MousePointerClick,
  api_call: Send,
  api_route: Globe,
  controller: Server,
  service: FileCode2,
  database_operation: Database,
  function_call: FileCode2,
  unresolved: AlertTriangle,
};

const RELATION_STYLES = {
  DIRECT: 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300',
  INFERRED: 'border-amber-400/35 bg-amber-500/10 text-amber-300',
  UNRESOLVED: 'border-rose-400/35 bg-rose-500/10 text-rose-300',
};

export default function DataFlowNode({ data, selected }) {
  const Icon = OP_ICONS[data.operationType] || FileCode2;
  const relStyle = RELATION_STYLES[data.relationType] || RELATION_STYLES.DIRECT;

  return (
    <div
      className={`min-w-[235px] max-w-[270px] rounded-xl border bg-[#101116]/95 shadow-xl transition ${
        data.relationType === 'UNRESOLVED'
          ? 'border-rose-400/40'
          : data.relationType === 'INFERRED'
            ? 'border-amber-400/35'
            : 'border-cyan-400/35'
      } ${selected ? 'ring-2 ring-cyan-400/75' : ''}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-zinc-400 !bg-[#101116]"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-zinc-400 !bg-[#101116]"
      />

      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-white/[0.03] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
          <span className="truncate font-mono text-xs font-medium text-white">
            {data.symbolName}
          </span>
        </div>
        <span
          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase ${relStyle}`}
        >
          {data.relationType}
        </span>
      </div>

      <div className="space-y-1 px-3 py-2 font-mono text-[10px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-zinc-500">layer</span>
          <span className="text-zinc-300">{data.operationType}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-zinc-500">file</span>
          <span className="truncate text-zinc-300">{data.filePath}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-zinc-500">line</span>
          <span className="text-zinc-300">
            L{data.startLine}
            {data.endLine && data.endLine !== data.startLine ? `–${data.endLine}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
