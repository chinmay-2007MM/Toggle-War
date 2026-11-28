import { useCallback, useEffect, useState } from 'react';
import { Flag, RefreshCw, CheckCircle2, AlertCircle, FolderKanban, Layers } from 'lucide-react';
import {
  fetchFlagsmithEnvironments,
  fetchFlagsmithFeatures,
  fetchFlagsmithProjects,
  fetchFlagsmithStatus,
  fetchImpactAnalyses,
  fetchReleaseProposals,
} from '../../services/api';
import FeatureList from './FeatureList';
import ImpactAnalysisSelector from './ImpactAnalysisSelector';
import ReleaseProposalForm from './ReleaseProposalForm';
import ReleaseProposalPreview from './ReleaseProposalPreview';
import ReleaseExecutionResult from './ReleaseExecutionResult';
import ReleaseAuditHistory from './ReleaseAuditHistory';

export default function FeatureReleaseCenter({ repositoryId }) {
  const [statusData, setStatusData] = useState(null);
  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [environments, setEnvironments] = useState([]);
  const [features, setFeatures] = useState([]);
  const [featuresFetchedAt, setFeaturesFetchedAt] = useState(null);
  const [selectedFeature, setSelectedFeature] = useState(null);
  const [loadingConn, setLoadingConn] = useState(false);
  const [loadingFeatures, setLoadingFeatures] = useState(false);
  const [featureError, setFeatureError] = useState('');
  const [analyses, setAnalyses] = useState([]);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState('');
  const [proposals, setProposals] = useState([]);
  const [activeProposal, setActiveProposal] = useState(null);
  const [latestExecution, setLatestExecution] = useState(null);
  const [auditRefreshKey, setAuditRefreshKey] = useState(0);

  const loadFeaturesForProject = useCallback(async (projId) => {
    if (!projId) return;
    setLoadingFeatures(true);
    setFeatureError('');
    try {
      const res = await fetchFlagsmithFeatures(projId, true);
      setFeatures(res.features || []);
      setFeaturesFetchedAt(res.fetchedAt);
    } catch (err) {
      setFeatureError(
        err?.response?.data?.error || err?.message || 'Failed to load Flagsmith features.'
      );
    } finally {
      setLoadingFeatures(false);
    }
  }, []);

  const loadFlagsmith = useCallback(async () => {
    setLoadingConn(true);
    setFeatureError('');
    try {
      const res = await fetchFlagsmithStatus();
      const fs = res.flagsmith;
      setStatusData(fs);

      if (fs?.connected) {
        const projRes = await fetchFlagsmithProjects();
        const projList = projRes.projects || [];
        setProjects(projList);

        if (projList.length > 0) {
          const defaultId =
            fs.defaultProjectId && projList.some((p) => String(p.id) === String(fs.defaultProjectId))
              ? String(fs.defaultProjectId)
              : String(projList[0].id);
          setSelectedProjectId(defaultId);

          const envRes = await fetchFlagsmithEnvironments(defaultId);
          setEnvironments(envRes.environments || []);
          await loadFeaturesForProject(defaultId);
        }
      }
    } catch (err) {
      setFeatureError(
        err?.response?.data?.error || err?.message || 'Unable to verify Flagsmith connectivity.'
      );
    } finally {
      setLoadingConn(false);
    }
  }, [loadFeaturesForProject]);

  useEffect(() => {
    loadFlagsmith();
  }, [loadFlagsmith]);

  useEffect(() => {
    if (!repositoryId) {
      setAnalyses([]);
      setSelectedAnalysisId('');
      setProposals([]);
      setActiveProposal(null);
      return;
    }

    (async () => {
      try {
        const [impRes, propRes] = await Promise.all([
          fetchImpactAnalyses(repositoryId),
          fetchReleaseProposals(repositoryId),
        ]);
        const list = impRes.impactAnalyses || [];
        setAnalyses(list);
        if (list.length > 0) {
          setSelectedAnalysisId(list[list.length - 1].analysisId);
        }
        const props = propRes.proposals || [];
        setProposals(props);
        if (props.length > 0) {
          setActiveProposal(props[props.length - 1]);
        }
      } catch {
        // Session may not have impact analyses yet
      }
    })();
  }, [repositoryId]);

  const handleProjectChange = async (nextId) => {
    setSelectedProjectId(nextId);
    setEnvironments([]);
    setFeatures([]);
    setSelectedFeature(null);
    if (!nextId) return;

    const envRes = await fetchFlagsmithEnvironments(nextId);
    setEnvironments(envRes.environments || []);
    await loadFeaturesForProject(nextId);
  };

  const isConnected = statusData?.status === 'CONNECTED';
  const devEnvironment =
    environments.find((e) => e.name.toLowerCase() === 'development') ||
    environments.find((e) => e.name.toLowerCase() !== 'production') ||
    null;

  return (
    <section id="flagsmith" className="mx-auto max-w-7xl px-6 pb-20">
      <div className="liquid-glass space-y-6 rounded-3xl p-6 md:p-8">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-5">
          <div className="flex items-center gap-2.5">
            <Flag className="h-4 w-4 text-cyan-300" />
            <span className="font-mono text-xs font-medium text-white uppercase tracking-wider">
              Feature Release Center — Flagsmith Integration
            </span>
          </div>
          <button
            type="button"
            onClick={loadFlagsmith}
            disabled={loadingConn}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 font-mono text-xs text-zinc-200 transition hover:border-white/25 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingConn ? 'animate-spin' : ''}`} />
            Verify Connection
          </button>
        </div>

        {/* Connection + Project + Environment Strip */}
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-white/[0.07] bg-black/35 p-4 font-mono text-xs">
            <div className="text-[10px] text-zinc-500 uppercase">Connection Status</div>
            <div className="mt-2 flex items-center gap-2">
              {isConnected ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-300" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-300" />
              )}
              <span className={`font-semibold ${isConnected ? 'text-emerald-300' : 'text-amber-300'}`}>
                {statusData?.status || (loadingConn ? 'CHECKING' : 'UNKNOWN')}
              </span>
            </div>
            <p className="mt-2 text-[11px] text-zinc-400">{statusData?.message}</p>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-black/35 p-4 font-mono text-xs">
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase">
              <FolderKanban className="h-3.5 w-3.5" />
              Flagsmith Project ({projects.length})
            </div>
            <select
              value={selectedProjectId}
              onChange={(e) => handleProjectChange(e.target.value)}
              disabled={!isConnected || projects.length === 0}
              className="mt-2.5 w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400/50 disabled:opacity-50"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (#{p.id})
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-black/35 p-4 font-mono text-xs">
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase">
              <Layers className="h-3.5 w-3.5" />
              Environments ({environments.length})
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {environments.map((envItem) => (
                <span
                  key={envItem.id}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] ${
                    envItem.name.toLowerCase() === 'production'
                      ? 'border-white/10 bg-black/40 text-zinc-400'
                      : 'border-cyan-400/30 bg-cyan-500/10 text-cyan-200'
                  }`}
                >
                  {envItem.name} (#{envItem.id})
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Live Feature Flags */}
        <FeatureList
          features={features}
          loading={loadingFeatures}
          errorMsg={featureError}
          fetchedAt={featuresFetchedAt}
          isConnected={isConnected}
          selectedFeatureId={selectedFeature?.id}
          onSelectFeature={setSelectedFeature}
          onRefresh={() => loadFeaturesForProject(selectedProjectId)}
        />

        {/* Time Machine Link + Proposal Form */}
        {repositoryId && (
          <>
            <ImpactAnalysisSelector
              analyses={analyses}
              selectedAnalysisId={selectedAnalysisId}
              onSelectAnalysis={setSelectedAnalysisId}
            />

            <ReleaseProposalForm
              repositoryId={repositoryId}
              impactAnalysisId={selectedAnalysisId}
              projectId={selectedProjectId}
              devEnvironment={devEnvironment}
              features={features}
              selectedFeature={selectedFeature}
              onProposalCreated={(prop) => {
                setProposals((prev) => [...prev, prop]);
                setActiveProposal(prop);
                setAuditRefreshKey((k) => k + 1);
              }}
            />

            {proposals.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="text-[10px] text-zinc-500 uppercase">Saved Proposals:</span>
                {proposals.map((p) => (
                  <button
                    key={p.proposalId}
                    type="button"
                    onClick={() => setActiveProposal(p)}
                    className={`rounded-lg border px-3 py-1 text-[11px] cursor-pointer ${
                      activeProposal?.proposalId === p.proposalId
                        ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                        : 'border-white/10 bg-white/[0.03] text-zinc-400'
                    }`}
                  >
                    {p.featureName} ({p.operation})
                  </button>
                ))}
              </div>
            )}

            <ReleaseProposalPreview
              repositoryId={repositoryId}
              proposal={activeProposal}
              onProposalUpdated={(updated) => {
                setActiveProposal(updated);
                setProposals((prev) =>
                  prev.map((p) => (p.proposalId === updated.proposalId ? updated : p))
                );
                setAuditRefreshKey((k) => k + 1);
              }}
              onExecutionCompleted={(execRecord) => {
                setLatestExecution(execRecord);
                loadFeaturesForProject(selectedProjectId);
                setAuditRefreshKey((k) => k + 1);
              }}
            />

            <ReleaseExecutionResult execution={latestExecution} />

            <ReleaseAuditHistory repositoryId={repositoryId} refreshKey={auditRefreshKey} />
          </>
        )}
      </div>
    </section>
  );
}
