import { useCallback, useEffect, useRef, useState } from 'react';
import ShaderBackground from './components/ShaderBackground';
import Navbar from './components/Navbar';
import LandingPage from './components/LandingPage';
import HeroSection from './components/HeroSection';
import RepositorySummary from './components/RepositorySummary';
import ArchitectureExplorer from './components/ArchitectureExplorer';
import DataFlowExplorer from './components/DataFlowExplorer';
import CodebaseTimeMachine from './components/time-machine/CodebaseTimeMachine';
import RepositoryAssistant from './components/RepositoryAssistant';
import BugInvestigator from './components/BugInvestigator';
import CodeViewerDrawer from './components/CodeViewerDrawer';
import FeatureReleaseCenter from './components/release/FeatureReleaseCenter';
import AboutPage from './components/AboutPage';
import Footer from './components/Footer';
import {
  cancelRepositoryAnalysis,
  fetchAnalysisStatus,
  fetchHealthStatus,
  fetchRepositoryGraph,
  startRepositoryAnalysis,
} from './services/api';

const VALID_PAGES = new Set(['landing', 'workspace', 'release', 'about']);

function getInitialPage() {
  const hash = window.location.hash.replace('#', '').trim();
  return VALID_PAGES.has(hash) ? hash : 'landing';
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');
  const [activePage, setActivePage] = useState(getInitialPage);
  const [ingestedRepo, setIngestedRepo] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [graph, setGraph] = useState(null);
  const [analysisJob, setAnalysisJob] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState('architecture');
  const [codeViewerTarget, setCodeViewerTarget] = useState(null);
  const pollTimerRef = useRef(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const loadHealth = useCallback(async () => {
    try {
      setHealthError('');
      const data = await fetchHealthStatus();
      setHealth(data);
    } catch (err) {
      setHealth(null);
      setHealthError(err?.message || 'Unable to reach backend /api/health');
    }
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.replace('#', '').trim();
      if (VALID_PAGES.has(hash)) {
        setActivePage(hash);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleNavigate = useCallback((pageId, tabId = null) => {
    if (VALID_PAGES.has(pageId)) {
      setActivePage(pageId);
      window.location.hash = pageId;
    }
    if (tabId) {
      setActiveWorkspaceTab(tabId);
    }
  }, []);

  const pollAnalysis = useCallback(
    async (repositoryId) => {
      try {
        const statusRes = await fetchAnalysisStatus(repositoryId);
        const job = statusRes?.analysisJob || null;
        setAnalysisJob(job);

        if (job?.status === 'completed' || job?.status === 'partial') {
          if (statusRes.analysis) {
            setAnalysis(statusRes.analysis);
          }
          const graphRes = await fetchRepositoryGraph(repositoryId);
          setGraph(graphRes.graph);
          setIsAnalyzing(false);
          stopPolling();
          return;
        }

        if (job?.status === 'failed' || job?.status === 'cancelled') {
          setAnalysisError(
            job.error ||
              (job.status === 'cancelled'
                ? 'Analysis was cancelled. Any previously completed graph is preserved.'
                : 'Analysis failed.')
          );
          setIsAnalyzing(false);
          stopPolling();
          return;
        }

        pollTimerRef.current = setTimeout(() => {
          pollAnalysis(repositoryId);
        }, 1200);
      } catch (err) {
        setAnalysisError(
          err?.response?.data?.error || err?.message || 'Unable to fetch analysis progress.'
        );
        setIsAnalyzing(false);
        stopPolling();
      }
    },
    [stopPolling]
  );

  const runAstAnalysis = useCallback(
    async (repository) => {
      const targetRepo = repository || ingestedRepo;
      if (!targetRepo?.id) return;

      stopPolling();
      setIsAnalyzing(true);
      setAnalysisError('');
      try {
        const startRes = await startRepositoryAnalysis(targetRepo.id);
        setAnalysisJob(startRes?.analysisJob || null);
        pollTimerRef.current = setTimeout(() => {
          pollAnalysis(targetRepo.id);
        }, 400);
      } catch (err) {
        setAnalysisError(
          err?.response?.data?.error || err?.message || 'Unable to start AST analysis.'
        );
        setIsAnalyzing(false);
      }
    },
    [ingestedRepo, pollAnalysis, stopPolling]
  );

  const cancelAstAnalysis = useCallback(async () => {
    if (!ingestedRepo?.id) return;
    try {
      const res = await cancelRepositoryAnalysis(ingestedRepo.id);
      if (res?.analysisJob) setAnalysisJob(res.analysisJob);
      setAnalysisError('Cancellation requested. Previously completed results are preserved.');
    } catch (err) {
      setAnalysisError(err?.response?.data?.error || err?.message || 'Failed to cancel analysis.');
    } finally {
      setIsAnalyzing(false);
      stopPolling();
    }
  }, [ingestedRepo, stopPolling]);

  const handleRepositoryIngested = (repo) => {
    stopPolling();
    setIngestedRepo(repo);
    setAnalysis(null);
    setGraph(null);
    setAnalysisJob(null);
    setAnalysisError('');
    setActiveWorkspaceTab('architecture');
    runAstAnalysis(repo);
  };

  const handleReset = () => {
    stopPolling();
    setIngestedRepo(null);
    setAnalysis(null);
    setGraph(null);
    setAnalysisJob(null);
    setIsAnalyzing(false);
    setAnalysisError('');
    setCodeViewerTarget(null);
  };

  return (
    <div className="relative flex min-h-screen flex-col text-zinc-100">
      <ShaderBackground />
      <Navbar
        health={health}
        healthError={healthError}
        activePage={activePage}
        onNavigate={handleNavigate}
      />

      <main className="flex-1">
        {activePage === 'landing' && <LandingPage onNavigate={handleNavigate} />}

        {activePage === 'workspace' && (
          <div className="animate-fade-up">
            <HeroSection
              health={health}
              healthError={healthError}
              onRefreshHealth={loadHealth}
              onRepositoryIngested={handleRepositoryIngested}
            />
            <RepositorySummary
              repository={ingestedRepo}
              analysis={analysis}
              analysisJob={analysisJob}
              isAnalyzing={isAnalyzing}
              analysisError={analysisError}
              onRunAnalysis={() => runAstAnalysis(ingestedRepo)}
              onCancelAnalysis={cancelAstAnalysis}
              onReset={handleReset}
            />

            {graph && (
              <div className="mx-auto mb-6 flex max-w-7xl flex-wrap items-center gap-2 px-6">
                <button
                  type="button"
                  onClick={() => setActiveWorkspaceTab('architecture')}
                  className={`rounded-xl border px-4 py-2 font-mono text-xs transition cursor-pointer ${
                    activeWorkspaceTab === 'architecture'
                      ? 'border-[#B8F227]/50 bg-[#B8F227]/15 text-white'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                  }`}
                >
                  Architecture Graph
                </button>
                <button
                  type="button"
                  onClick={() => setActiveWorkspaceTab('dataflow')}
                  className={`rounded-xl border px-4 py-2 font-mono text-xs transition cursor-pointer ${
                    activeWorkspaceTab === 'dataflow'
                      ? 'border-[#B8F227]/50 bg-[#B8F227]/15 text-white'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                  }`}
                >
                  Data-Flow Tracer
                </button>
                <button
                  type="button"
                  onClick={() => setActiveWorkspaceTab('timemachine')}
                  className={`rounded-xl border px-4 py-2 font-mono text-xs transition cursor-pointer ${
                    activeWorkspaceTab === 'timemachine'
                      ? 'border-[#B8F227]/50 bg-[#B8F227]/15 text-white'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                  }`}
                >
                  Codebase Time Machine
                </button>
                <button
                  type="button"
                  onClick={() => setActiveWorkspaceTab('assistant')}
                  className={`rounded-xl border px-4 py-2 font-mono text-xs transition cursor-pointer ${
                    activeWorkspaceTab === 'assistant'
                      ? 'border-[#B8F227]/50 bg-[#B8F227]/15 text-white'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                  }`}
                >
                  AI Assistant
                </button>
                <button
                  type="button"
                  onClick={() => setActiveWorkspaceTab('investigate')}
                  className={`rounded-xl border px-4 py-2 font-mono text-xs transition cursor-pointer ${
                    activeWorkspaceTab === 'investigate'
                      ? 'border-[#B8F227]/50 bg-[#B8F227]/15 text-white'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                  }`}
                >
                  Bug Investigator
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('release')}
                  className="ml-auto rounded-xl border border-[#B8F227]/35 bg-[#B8F227]/10 px-4 py-2 font-mono text-xs text-[#B8F227] transition hover:bg-[#B8F227]/20 cursor-pointer"
                >
                  Open Flagsmith Release Center →
                </button>
              </div>
            )}

            {graph && activeWorkspaceTab === 'architecture' && (
              <ArchitectureExplorer
                graph={graph}
                analysis={analysis}
                onOpenSource={setCodeViewerTarget}
              />
            )}
            {graph && activeWorkspaceTab === 'dataflow' && (
              <DataFlowExplorer
                repositoryId={ingestedRepo.id}
                onOpenSource={setCodeViewerTarget}
              />
            )}
            {graph && activeWorkspaceTab === 'timemachine' && (
              <CodebaseTimeMachine
                repositoryId={ingestedRepo.id}
                graph={graph}
                onOpenSource={setCodeViewerTarget}
              />
            )}
            {graph && activeWorkspaceTab === 'assistant' && (
              <RepositoryAssistant
                repositoryId={ingestedRepo.id}
                repositoryName={ingestedRepo.name}
                onOpenArchitecture={() => setActiveWorkspaceTab('architecture')}
                onOpenSource={setCodeViewerTarget}
              />
            )}
            {graph && activeWorkspaceTab === 'investigate' && (
              <BugInvestigator
                repositoryId={ingestedRepo.id}
                repositoryName={ingestedRepo.name}
                onOpenSource={setCodeViewerTarget}
                onOpenAssistant={() => setActiveWorkspaceTab('assistant')}
              />
            )}
          </div>
        )}

        {activePage === 'release' && (
          <div className="animate-fade-up pt-10">
            <FeatureReleaseCenter repositoryId={ingestedRepo?.id || null} />
          </div>
        )}

        {activePage === 'about' && (
          <AboutPage health={health} onNavigate={handleNavigate} />
        )}
      </main>

      <Footer health={health} onNavigate={handleNavigate} />

      <CodeViewerDrawer
        repositoryId={ingestedRepo?.id || null}
        target={codeViewerTarget}
        onClose={() => setCodeViewerTarget(null)}
      />
    </div>
  );
}
