import { useEffect, useState } from 'react';
import {
  ShieldAlert,
  FileCode2,
  Globe,
  Clock,
  ShieldCheck,
  XCircle,
  Ban,
  Play,
  Loader2,
} from 'lucide-react';
import {
  approveReleaseProposal,
  executeReleaseProposal,
  fetchApprovalStatus,
  invalidateProposalApproval,
} from '../../services/api';
import ReleaseApprovalDialog from './ReleaseApprovalDialog';

function formatCountdown(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const STATUS_BADGE = {
  AWAITING_APPROVAL: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  APPROVED: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
  EXPIRED: 'border-rose-400/35 bg-rose-500/15 text-rose-200',
  INVALIDATED: 'border-rose-400/35 bg-rose-500/15 text-rose-200',
  CONSUMED: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200',
  REJECTED: 'border-rose-400/35 bg-rose-500/15 text-rose-200',
};

export default function ReleaseProposalPreview({
  repositoryId,
  proposal,
  onProposalUpdated,
  onExecutionCompleted,
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [executeConfirmOpen, setExecuteConfirmOpen] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [approvalError, setApprovalError] = useState('');
  const [executionError, setExecutionError] = useState('');
  const [approvalStatus, setApprovalStatus] = useState(null);
  const [approvalNotice, setApprovalNotice] = useState('');
  // Ephemeral in-memory only; never persisted to localStorage/sessionStorage
  const [ephemeralToken, setEphemeralToken] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  useEffect(() => {
    setApprovalError('');
    setExecutionError('');
    setApprovalNotice('');
    setApprovalStatus(null);
    setEphemeralToken(null);
    setExecuteConfirmOpen(false);
    setRemainingSeconds(0);

    if (!repositoryId || !proposal?.proposalId) return;

    fetchApprovalStatus(repositoryId, proposal.proposalId)
      .then((res) => {
        setApprovalStatus(res.approvalStatus);
        setRemainingSeconds(res.approvalStatus?.remainingSeconds || 0);
      })
      .catch(() => {});
  }, [repositoryId, proposal?.proposalId]);

  useEffect(() => {
    if (remainingSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setEphemeralToken(null);
          if (repositoryId && proposal?.proposalId) {
            fetchApprovalStatus(repositoryId, proposal.proposalId)
              .then((res) => setApprovalStatus(res.approvalStatus))
              .catch(() => {});
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [remainingSeconds, repositoryId, proposal?.proposalId]);

  if (!proposal) return null;

  const effectiveStatus = approvalStatus?.status || proposal.status;
  const badgeStyle = STATUS_BADGE[effectiveStatus] || STATUS_BADGE.AWAITING_APPROVAL;
  const isProduction =
    String(proposal.environmentName || '').trim().toLowerCase() === 'production' ||
    Number(proposal.environmentId) === 120777;

  const handleConfirmApproval = async () => {
    setIsApproving(true);
    setApprovalError('');
    try {
      const res = await approveReleaseProposal(repositoryId, proposal.proposalId);
      setApprovalStatus(res.approval);
      setEphemeralToken(res.approvalToken);
      setRemainingSeconds(res.approval?.remainingSeconds || 0);
      setApprovalNotice(res.notice);
      setDialogOpen(false);
      onProposalUpdated?.({ ...proposal, status: res.approval.status });
    } catch (err) {
      setApprovalError(
        err?.response?.data?.error || err?.message || 'Approval validation failed.'
      );
    } finally {
      setIsApproving(false);
    }
  };

  const handleInvalidate = async () => {
    setApprovalError('');
    setEphemeralToken(null);
    setExecuteConfirmOpen(false);
    try {
      const res = await invalidateProposalApproval(
        repositoryId,
        proposal.proposalId,
        'Invalidated by developer in Feature Release Center.'
      );
      setApprovalStatus(res.approval);
      setRemainingSeconds(0);
      setApprovalNotice('');
      onProposalUpdated?.({ ...proposal, status: res.approval.status });
    } catch (err) {
      setApprovalError(
        err?.response?.data?.error || err?.message || 'Failed to invalidate approval.'
      );
    }
  };

  const handleExecuteApproved = async () => {
    if (!ephemeralToken || isExecuting || isProduction) return;
    setIsExecuting(true);
    setExecutionError('');
    const tokenToUse = ephemeralToken;
    // Clear token from frontend memory immediately
    setEphemeralToken(null);

    try {
      const res = await executeReleaseProposal(repositoryId, proposal.proposalId, tokenToUse);
      setExecuteConfirmOpen(false);
      setRemainingSeconds(0);
      setApprovalStatus((prev) => (prev ? { ...prev, status: 'CONSUMED' } : prev));
      onProposalUpdated?.({ ...proposal, status: 'CONSUMED' });
      onExecutionCompleted?.(res.execution);
    } catch (err) {
      const maybeExec = err?.response?.data?.execution;
      if (maybeExec) {
        onExecutionCompleted?.(maybeExec);
      }
      setExecutionError(
        err?.response?.data?.error || err?.message || 'Execution failed.'
      );
      setExecuteConfirmOpen(false);
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/[0.04] p-5 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
        <div>
          <span className="text-[10px] text-zinc-400 uppercase">Release Proposal Preview</span>
          <h4 className="mt-1 text-base font-semibold text-white">{proposal.featureName}</h4>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {effectiveStatus === 'APPROVED' && remainingSeconds > 0 && (
            <span className="rounded-full border border-white/10 bg-black/40 px-3 py-1 text-[11px] text-cyan-200">
              Expires in {formatCountdown(remainingSeconds)}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${badgeStyle}`}
          >
            {effectiveStatus === 'APPROVED' ? (
              <ShieldCheck className="h-3 w-3" />
            ) : effectiveStatus === 'EXPIRED' || effectiveStatus === 'INVALIDATED' ? (
              <XCircle className="h-3 w-3" />
            ) : (
              <Clock className="h-3 w-3" />
            )}
            {effectiveStatus}
          </span>
        </div>
      </div>

      {effectiveStatus === 'APPROVED' && (
        <div className="mt-4 space-y-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3.5 text-emerald-200">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold">APPROVED — READY FOR SECURE EXECUTION</div>
              <div className="mt-0.5 text-[11px] text-emerald-200/80">
                {approvalNotice || 'Single-use token held in ephemeral memory.'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleInvalidate}
                disabled={isExecuting}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-[11px] text-rose-200 hover:bg-rose-500/25 cursor-pointer"
              >
                <Ban className="h-3.5 w-3.5" />
                Invalidate
              </button>
              {!isProduction && ephemeralToken && (
                <button
                  type="button"
                  onClick={() => setExecuteConfirmOpen(true)}
                  disabled={isExecuting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-1.5 text-[11px] font-semibold text-black hover:bg-cyan-100 disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  Execute Approved Operation
                </button>
              )}
            </div>
          </div>

          {executeConfirmOpen && (
            <div className="rounded-xl border border-white/15 bg-black/60 p-4 text-zinc-200">
              <div className="font-semibold text-white">
                Final Execution Confirmation ({proposal.environmentName})
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                Execute <strong>{proposal.operation}</strong> on{' '}
                <strong>{proposal.featureName}</strong> in project #{proposal.projectId} /{' '}
                {proposal.environmentName} (#{proposal.environmentId}) — transitioning{' '}
                {proposal.expectedCurrentState === null
                  ? 'NEW'
                  : proposal.expectedCurrentState
                    ? 'ENABLED'
                    : 'DISABLED'}{' '}
                → {proposal.desiredState ? 'ENABLED' : 'DISABLED'}.
              </p>
              <div className="mt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setExecuteConfirmOpen(false)}
                  disabled={isExecuting}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-[11px] text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteApproved}
                  disabled={isExecuting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3.5 py-1.5 text-[11px] font-semibold text-black hover:bg-emerald-300 disabled:opacity-60 cursor-pointer"
                >
                  {isExecuting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Confirm & Execute in Flagsmith
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {executionError && (
        <div className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3.5 text-[11px] text-rose-200">
          {executionError}
        </div>
      )}

      {(effectiveStatus === 'EXPIRED' || effectiveStatus === 'INVALIDATED') && (
        <div className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3.5 text-[11px] text-rose-200">
          This approval is <strong>{effectiveStatus}</strong> and cannot be executed. Create a
          fresh proposal to re-verify live Flagsmith state.
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Operation</div>
          <div className="mt-1 text-cyan-300">{proposal.operation}</div>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Environment</div>
          <div className="mt-1 text-white">
            {proposal.environmentName} (#{proposal.environmentId})
          </div>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Current → Desired</div>
          <div className="mt-1 text-white">
            {proposal.expectedCurrentState === null
              ? 'NEW'
              : proposal.expectedCurrentState
                ? 'ENABLED'
                : 'DISABLED'}{' '}
            → {proposal.desiredState ? 'ENABLED' : 'DISABLED'}
          </div>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-black/40 p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Time Machine Risk</div>
          <div className="mt-1 text-white">
            {proposal.riskLevel} ({proposal.riskScore}/100)
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <div className="text-[10px] text-zinc-500 uppercase">Reason</div>
          <p className="mt-1 text-zinc-200">{proposal.reason}</p>
        </div>

        {proposal.affectedFiles.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase">
              <FileCode2 className="h-3.5 w-3.5 text-cyan-300" />
              Affected Files ({proposal.affectedFiles.length})
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {proposal.affectedFiles.map((file) => (
                <span
                  key={file}
                  className="rounded border border-white/10 bg-black/40 px-2 py-0.5 text-[11px] text-zinc-300"
                >
                  {file}
                </span>
              ))}
            </div>
          </div>
        )}

        {proposal.affectedRoutes.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase">
              <Globe className="h-3.5 w-3.5 text-emerald-300" />
              Affected Routes ({proposal.affectedRoutes.length})
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {proposal.affectedRoutes.map((r, i) => (
                <span
                  key={i}
                  className="rounded border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200"
                >
                  {r.label}
                </span>
              ))}
            </div>
          </div>
        )}

        {proposal.riskObservations?.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
              Risk Observations
            </div>
            <ul className="mt-1.5 space-y-1 text-[11px] text-zinc-300">
              {proposal.riskObservations.map((obs, idx) => (
                <li key={idx}>
                  • <strong>{obs.name}:</strong> {obs.evidence}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {effectiveStatus === 'AWAITING_APPROVAL' && !isProduction && (
        <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
          <span className="text-[11px] text-zinc-400">
            Approval verifies live Flagsmith state and issues a single-use token.
          </span>
          <button
            type="button"
            onClick={() => {
              setApprovalError('');
              setDialogOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-cyan-100 cursor-pointer"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Review & Approve Proposal
          </button>
        </div>
      )}

      <ReleaseApprovalDialog
        proposal={proposal}
        isOpen={dialogOpen}
        isSubmitting={isApproving}
        errorMsg={approvalError}
        onConfirm={handleConfirmApproval}
        onCancel={() => setDialogOpen(false)}
      />
    </div>
  );
}
