import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FilePlus2,
  History,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { fetchReleaseAudit } from '../../services/api';

const QUICK_FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'SUCCEEDED', label: 'Succeeded' },
  { id: 'FAILED', label: 'Failed' },
  { id: 'UNKNOWN', label: 'Unknown' },
  { id: 'APPROVALS', label: 'Approvals' },
  { id: 'PROPOSALS', label: 'Proposals' },
];

const EVENT_VISUALS = {
  EXECUTION_VERIFIED: {
    icon: ShieldCheck,
    badgeClass: 'border-[#B8F227]/40 bg-[#B8F227]/15 text-[#B8F227]',
    dotClass: 'border-[#B8F227]/60 bg-[#B8F227]/15 text-[#B8F227]',
  },
  EXECUTION_SUCCEEDED: {
    icon: CheckCircle2,
    badgeClass: 'border-[#B8F227]/40 bg-[#B8F227]/15 text-[#B8F227]',
    dotClass: 'border-[#B8F227]/60 bg-[#B8F227]/15 text-[#B8F227]',
  },
  EXECUTION_FAILED: {
    icon: XCircle,
    badgeClass: 'border-red-400/40 bg-red-500/15 text-red-300',
    dotClass: 'border-red-400/60 bg-red-500/15 text-red-300',
  },
  EXECUTION_OUTCOME_UNKNOWN: {
    icon: AlertTriangle,
    badgeClass: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
    dotClass: 'border-amber-400/60 bg-amber-500/15 text-amber-300',
  },
  APPROVAL_GRANTED: {
    icon: ShieldCheck,
    badgeClass: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200',
    dotClass: 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200',
  },
  APPROVAL_EXPIRED: {
    icon: Clock,
    badgeClass: 'border-amber-400/35 bg-amber-500/10 text-amber-300',
    dotClass: 'border-amber-400/50 bg-amber-500/10 text-amber-300',
  },
  APPROVAL_INVALIDATED: {
    icon: Ban,
    badgeClass: 'border-rose-400/35 bg-rose-500/10 text-rose-300',
    dotClass: 'border-rose-400/50 bg-rose-500/10 text-rose-300',
  },
  PROPOSAL_CREATED: {
    icon: FilePlus2,
    badgeClass: 'border-white/20 bg-white/[0.06] text-zinc-200',
    dotClass: 'border-white/25 bg-white/[0.06] text-zinc-200',
  },
};

function formatTimestamp(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatStateLabel(value) {
  if (value === true) return 'ENABLED';
  if (value === false) return 'DISABLED';
  return 'NOT PRESENT';
}

export default function ReleaseAuditHistory({ repositoryId, refreshKey = 0 }) {
  const [events, setEvents] = useState([]);
  const [summary, setSummary] = useState({
    totalEvents: 0,
    succeededCount: 0,
    failedCount: 0,
    unknownCount: 0,
    approvalCount: 0,
    proposalCount: 0,
    verifiedCount: 0,
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const limit = 20;

  const [quickFilter, setQuickFilter] = useState('ALL');
  const [featureQuery, setFeatureQuery] = useState('');
  const [operationFilter, setOperationFilter] = useState('');
  const [expandedIds, setExpandedIds] = useState({});

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadAudit = useCallback(async () => {
    if (!repositoryId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const params = { page, limit };

      if (quickFilter === 'SUCCEEDED') params.eventType = 'EXECUTION_SUCCEEDED';
      else if (quickFilter === 'FAILED') params.eventType = 'EXECUTION_FAILED';
      else if (quickFilter === 'UNKNOWN') params.eventType = 'EXECUTION_OUTCOME_UNKNOWN';
      else if (quickFilter === 'APPROVALS') params.eventType = 'APPROVAL_GRANTED';
      else if (quickFilter === 'PROPOSALS') params.eventType = 'PROPOSAL_CREATED';

      if (featureQuery.trim()) params.featureName = featureQuery.trim();
      if (operationFilter) params.operation = operationFilter;

      const res = await fetchReleaseAudit(repositoryId, params);
      setEvents(res.events || []);
      setTotal(res.total || 0);
      if (res.summary) {
        setSummary(res.summary);
      }
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error || err?.message || 'Failed to load release audit history.'
      );
    } finally {
      setLoading(false);
    }
  }, [repositoryId, page, limit, quickFilter, featureQuery, operationFilter]);

  useEffect(() => {
    loadAudit();
  }, [loadAudit, refreshKey]);

  const toggleExpand = (eventId) => {
    setExpandedIds((prev) => ({
      ...prev,
      [eventId]: !prev[eventId],
    }));
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#B8F227]/30 bg-[#B8F227]/10 text-[#B8F227]">
            <History className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Release Audit History</h3>
            <p className="font-mono text-[11px] text-zinc-500">
              Chronological trail of proposals, approvals, executions, and Flagsmith verifications (session-scoped)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadAudit}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-zinc-300 transition hover:bg-white/[0.07] disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary Stats */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5 font-mono">
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
          <div className="text-[10px] text-zinc-500 uppercase">Total Events</div>
          <div className="mt-0.5 text-base font-semibold text-white">{summary.totalEvents}</div>
        </div>
        <div className="rounded-xl border border-[#B8F227]/20 bg-[#B8F227]/[0.04] px-3 py-2.5">
          <div className="text-[10px] text-[#B8F227]/80 uppercase">Succeeded</div>
          <div className="mt-0.5 text-base font-semibold text-[#B8F227]">
            {summary.succeededCount}
          </div>
        </div>
        <div className="rounded-xl border border-red-400/20 bg-red-500/[0.04] px-3 py-2.5">
          <div className="text-[10px] text-red-300/80 uppercase">Failed</div>
          <div className="mt-0.5 text-base font-semibold text-red-300">{summary.failedCount}</div>
        </div>
        <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.04] px-3 py-2.5">
          <div className="text-[10px] text-amber-300/80 uppercase">Unknown</div>
          <div className="mt-0.5 text-base font-semibold text-amber-300">
            {summary.unknownCount}
          </div>
        </div>
        <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/[0.04] px-3 py-2.5">
          <div className="text-[10px] text-cyan-200/80 uppercase">Approvals</div>
          <div className="mt-0.5 text-base font-semibold text-cyan-200">
            {summary.approvalCount}
          </div>
        </div>
      </div>

      {/* Filter Controls */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 font-mono">
          {QUICK_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setQuickFilter(item.id);
                setPage(1);
              }}
              className={`rounded-lg border px-2.5 py-1 text-[11px] transition cursor-pointer ${
                quickFilter === item.id
                  ? 'border-[#B8F227]/45 bg-[#B8F227]/15 text-[#B8F227]'
                  : 'border-white/10 bg-white/[0.02] text-zinc-400 hover:bg-white/[0.05]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={featureQuery}
              onChange={(e) => {
                setFeatureQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Filter by feature..."
              className="rounded-lg border border-white/10 bg-black/50 py-1.5 pr-3 pl-8 text-[11px] text-white placeholder-zinc-500 outline-none focus:border-[#B8F227]/50"
            />
          </div>

          <select
            value={operationFilter}
            onChange={(e) => {
              setOperationFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-[11px] text-zinc-200 outline-none focus:border-[#B8F227]/50"
          >
            <option value="">All operations</option>
            <option value="ENABLE_FEATURE">ENABLE_FEATURE</option>
            <option value="DISABLE_FEATURE">DISABLE_FEATURE</option>
            <option value="CREATE_FEATURE_DISABLED">CREATE_FEATURE_DISABLED</option>
          </select>
        </div>
      </div>

      {/* Error State */}
      {errorMsg && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 font-mono text-xs text-red-200">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Timeline Content */}
      <div className="mt-5">
        {loading && events.length === 0 ? (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-8 text-center font-mono text-xs text-zinc-400">
            Loading release audit events...
          </div>
        ) : events.length === 0 ? (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-8 text-center font-mono text-xs text-zinc-500">
            No release audit events recorded yet for this repository session.
          </div>
        ) : (
          <div className="relative space-y-3 pl-5 before:absolute before:top-2 before:bottom-2 before:left-[11px] before:w-px before:bg-white/10">
            {events.map((event) => {
              const visual = EVENT_VISUALS[event.eventType] || EVENT_VISUALS.PROPOSAL_CREATED;
              const Icon = visual.icon;
              const isExpanded = Boolean(expandedIds[event.eventId]);

              return (
                <div key={event.eventId} className="relative">
                  <div
                    className={`absolute top-3 -left-5 flex h-6 w-6 items-center justify-center rounded-full border ${visual.dotClass}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>

                  <div className="ml-4 rounded-xl border border-white/[0.08] bg-white/[0.02] transition hover:border-white/15">
                    <button
                      type="button"
                      onClick={() => toggleExpand(event.eventId)}
                      className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-white">{event.title}</span>
                          <span
                            className={`rounded-md border px-2 py-0.5 font-mono text-[10px] ${visual.badgeClass}`}
                          >
                            {event.status}
                          </span>
                          <span className="rounded-md border border-white/10 bg-black/40 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                            {event.featureName}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-500">
                            {event.operation}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-zinc-400">{event.summary}</p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-zinc-500">
                        <span>{formatTimestamp(event.timestamp)}</span>
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-zinc-400" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-zinc-400" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-white/[0.06] bg-black/30 px-4 py-3 font-mono text-[11px] text-zinc-300">
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          <div>
                            <span className="text-zinc-500">Environment:</span>{' '}
                            <span className="text-zinc-200">
                              {event.environmentName} (#{event.environmentId})
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-500">Proposal ID:</span>{' '}
                            <span className="text-zinc-200">{event.proposalId}</span>
                          </div>
                          {event.executionId && (
                            <div>
                              <span className="text-zinc-500">Execution ID:</span>{' '}
                              <span className="text-zinc-200">{event.executionId}</span>
                            </div>
                          )}
                          {event.approvalId && (
                            <div>
                              <span className="text-zinc-500">Approval ID:</span>{' '}
                              <span className="text-zinc-200">{event.approvalId}</span>
                            </div>
                          )}
                          {event.impactAnalysisId && (
                            <div>
                              <span className="text-zinc-500">Impact Analysis:</span>{' '}
                              <span className="text-zinc-200">{event.impactAnalysisId}</span>
                            </div>
                          )}
                          {event.details?.expectedPreviousState !== undefined && (
                            <div>
                              <span className="text-zinc-500">Expected Prev:</span>{' '}
                              <span className="text-zinc-200">
                                {formatStateLabel(event.details.expectedPreviousState)}
                              </span>
                            </div>
                          )}
                          {event.details?.requestedState !== undefined && (
                            <div>
                              <span className="text-zinc-500">Requested:</span>{' '}
                              <span className="text-zinc-200">
                                {formatStateLabel(event.details.requestedState)}
                              </span>
                            </div>
                          )}
                          {event.details?.verifiedActualState !== undefined &&
                            event.details?.verifiedActualState !== null && (
                              <div>
                                <span className="text-zinc-500">Verified Actual:</span>{' '}
                                <span className="text-[#B8F227]">
                                  {formatStateLabel(event.details.verifiedActualState)}
                                </span>
                              </div>
                            )}
                          {event.details?.riskLevel && (
                            <div>
                              <span className="text-zinc-500">Risk Level:</span>{' '}
                              <span className="text-zinc-200">
                                {event.details.riskLevel} ({event.details.riskScore ?? '—'})
                              </span>
                            </div>
                          )}
                        </div>

                        {event.details?.reason && (
                          <div className="mt-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-zinc-300">
                            <span className="text-zinc-500">Reason:</span> {event.details.reason}
                          </div>
                        )}

                        {event.details?.safeErrorMessage && (
                          <div className="mt-2 rounded-lg border border-red-400/25 bg-red-500/10 px-3 py-2 text-red-200">
                            <span className="text-red-300">Error:</span>{' '}
                            {event.details.safeErrorMessage}
                          </div>
                        )}

                        {event.details?.verificationNotice && (
                          <div className="mt-2 rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-amber-200">
                            <span className="text-amber-300">Notice:</span>{' '}
                            {event.details.verificationNotice}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pagination */}
      {total > limit && (
        <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 font-mono text-[11px] text-zinc-400">
          <span>
            Page {page} of {totalPages} ({total} events)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1 text-zinc-300 disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1 text-zinc-300 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
