import { Handle, Position } from '@xyflow/react';
import {
  Box,
  Cpu,
  FileCode2,
  Folder,
  Globe,
  Package,
  Parentheses,
  Database,
} from 'lucide-react';

const TYPE_STYLES = {
  repository: {
    border: 'border-white/30',
    badge: 'text-white bg-white/10',
    icon: Database,
    label: 'repo',
  },
  folder: {
    border: 'border-zinc-500/35',
    badge: 'text-zinc-300 bg-zinc-500/15',
    icon: Folder,
    label: 'folder',
  },
  file: {
    border: 'border-cyan-400/40',
    badge: 'text-cyan-300 bg-cyan-500/15',
    icon: FileCode2,
    label: 'file',
  },
  component: {
    border: 'border-violet-400/45',
    badge: 'text-violet-300 bg-violet-500/15',
    icon: Cpu,
    label: 'component',
  },
  function: {
    border: 'border-sky-400/40',
    badge: 'text-sky-300 bg-sky-500/15',
    icon: Parentheses,
    label: 'function',
  },
  class: {
    border: 'border-amber-400/45',
    badge: 'text-amber-300 bg-amber-500/15',
    icon: Box,
    label: 'class',
  },
  api_route: {
    border: 'border-emerald-400/45',
    badge: 'text-emerald-300 bg-emerald-500/15',
    icon: Globe,
    label: 'route',
  },
  external_package: {
    border: 'border-zinc-600/50',
    badge: 'text-zinc-400 bg-zinc-700/30',
    icon: Package,
    label: 'pkg',
  },
};

export default function ArchitectureNode({ data, selected }) {
  const style = TYPE_STYLES[data.type] || TYPE_STYLES.file;
  const Icon = style.icon;

  const rows = [];
  if (data.relativePath) {
    rows.push({ key: 'path', value: data.relativePath });
  }
  if (data.startLine) {
    const lineStr =
      data.endLine && data.endLine !== data.startLine
        ? `L${data.startLine}–${data.endLine}`
        : `L${data.startLine}`;
    rows.push({ key: 'line', value: lineStr });
  }
  if (data.metadata?.functionsCount > 0) {
    rows.push({ key: 'functions', value: String(data.metadata.functionsCount) });
  }
  if (data.metadata?.routesCount > 0) {
    rows.push({ key: 'routes', value: String(data.metadata.routesCount) });
  }
  if (data.metadata?.handlerName) {
    rows.push({ key: 'handler', value: data.metadata.handlerName });
  }
  if (data.metadata?.methods?.length > 0) {
    rows.push({ key: 'methods', value: `${data.metadata.methods.length} methods` });
  }

  return (
    <div
      className={`min-w-[210px] max-w-[260px] rounded-lg border bg-[#101116]/95 shadow-xl transition ${
        style.border
      } ${selected ? 'ring-2 ring-cyan-400/70' : ''}`}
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

      {/* Header bar */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-white/[0.03] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
          <span className="truncate font-mono text-xs font-medium text-white">
            {data.label}
          </span>
        </div>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${style.badge}`}
        >
          {style.label}
        </span>
      </div>

      {/* Structured key-value rows */}
      {rows.length > 0 && (
        <div className="divide-y divide-white/[0.05] px-3 py-1.5">
          {rows.slice(0, 3).map((row) => (
            <div
              key={row.key}
              className="flex items-center justify-between gap-3 py-1 font-mono text-[10px]"
            >
              <span className="text-zinc-500">{row.key}</span>
              <span className="truncate text-zinc-300">{row.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
