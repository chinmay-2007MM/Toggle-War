import { useEffect, useState } from 'react';
import { FilePlus2, Loader2, AlertCircle } from 'lucide-react';
import { createReleaseProposal } from '../../services/api';

export default function ReleaseProposalForm({
  repositoryId,
  impactAnalysisId,
  projectId,
  devEnvironment,
  features,
  selectedFeature,
  onProposalCreated,
}) {
  const [operation, setOperation] = useState('CREATE_FEATURE_DISABLED');
  const [featureName, setFeatureName] = useState('');
  const [featureId, setFeatureId] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (selectedFeature) {
      setFeatureId(String(selectedFeature.id));
      const devEnabled = selectedFeature.environmentStates?.Development?.enabled;
      if (devEnabled === false) {
        setOperation('ENABLE_FEATURE');
      } else if (devEnabled === true) {
        setOperation('DISABLE_FEATURE');
      }
    }
  }, [selectedFeature]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!repositoryId) {
      setErrorMsg('Ingest and analyze a repository first.');
      return;
    }
    if (!impactAnalysisId) {
      setErrorMsg('Select a Codebase Time Machine impact analysis first.');
      return;
    }
    if (!devEnvironment) {
      setErrorMsg('A Development Flagsmith environment is required.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        impactAnalysisId,
        operation,
        projectId: Number(projectId),
        environmentId: Number(devEnvironment.id),
        reason,
        ...(operation === 'CREATE_FEATURE_DISABLED'
          ? { featureName }
          : { featureId: Number(featureId) }),
      };

      const res = await createReleaseProposal(repositoryId, payload);
      onProposalCreated(res.proposal);
      setReason('');
      if (operation === 'CREATE_FEATURE_DISABLED') {
        setFeatureName('');
      }
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error || err?.message || 'Failed to create release proposal.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-white/[0.08] bg-black/35 p-5 font-mono text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-white uppercase tracking-wide">
          <FilePlus2 className="h-4 w-4 text-cyan-300" />
          <span className="font-display text-sm font-semibold">Create Release Proposal</span>
        </div>
        {devEnvironment && (
          <span className="rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-0.5 text-[10px] text-cyan-300">
            Target: {devEnvironment.name} (#{devEnvironment.id})
          </span>
        )}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-[10px] text-zinc-500 uppercase">Operation</label>
          <select
            value={operation}
            onChange={(e) => setOperation(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-xs text-white outline-none focus:border-cyan-400/50"
          >
            <option value="CREATE_FEATURE_DISABLED">
              CREATE_FEATURE_DISABLED (New Flag — Disabled)
            </option>
            <option value="ENABLE_FEATURE">ENABLE_FEATURE (Enable Existing in Dev)</option>
            <option value="DISABLE_FEATURE">DISABLE_FEATURE (Disable Existing in Dev)</option>
          </select>
        </div>

        <div>
          <label className="block text-[10px] text-zinc-500 uppercase">
            {operation === 'CREATE_FEATURE_DISABLED' ? 'New Feature Name' : 'Existing Feature'}
          </label>
          {operation === 'CREATE_FEATURE_DISABLED' ? (
            <input
              type="text"
              value={featureName}
              onChange={(e) => setFeatureName(e.target.value)}
              placeholder="e.g. google_auth_enabled"
              className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-400/50"
            />
          ) : (
            <select
              value={featureId}
              onChange={(e) => setFeatureId(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-xs text-white outline-none focus:border-cyan-400/50"
            >
              <option value="">Select a feature...</option>
              {features.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} (#{f.id})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="mt-4">
        <label className="block text-[10px] text-zinc-500 uppercase">Release Reason</label>
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Gate new Google OAuth login service behind disabled feature flag"
          className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-400/50"
        />
      </div>

      {errorMsg && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-[11px] text-zinc-500">
          Proposals are saved as AWAITING_APPROVAL — no Flagsmith writes occur in Phase 4B.
        </span>
        <button
          type="submit"
          disabled={submitting || !impactAnalysisId || !devEnvironment}
          className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-medium text-black transition hover:bg-cyan-100 disabled:opacity-50 cursor-pointer"
        >
          {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Generate Proposal
        </button>
      </div>
    </form>
  );
}
