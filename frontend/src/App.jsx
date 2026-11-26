import { useCallback, useEffect, useState } from 'react';
import ShaderBackground from './components/ShaderBackground';
import Navbar from './components/Navbar';
import HeroSection from './components/HeroSection';
import RepositorySummary from './components/RepositorySummary';
import ArchitectureExplorer from './components/ArchitectureExplorer';
import DataFlowExplorer from './components/DataFlowExplorer';
import CodebaseTimeMachine from './components/time-machine/CodebaseTimeMachine';
import FeatureReleaseCenter from './components/release/FeatureReleaseCenter';
import PillarsSection from './components/PillarsSection';
import {
  analyzeRepository,
  fetchHealthStatus,
  fetchRepositoryGraph,
} from './services/api';

export default function App() {
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');
  const [ingestedRepo, setIngestedRepo] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [graph, setGraph] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState('architecture');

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

  const runAstAnalysis = useCallback(
    async (repository) => {
      const targetRepo = repository || ingestedRepo;
      if (!targetRepo?.id) return;

      setIsAnalyzing(true);
      setAnalysisError('');
      try {
        const analyzeRes = await analyzeRepository(targetRepo.id);
        setAnalysis(analyzeRes.analysis);

        const graphRes = await fetchRepositoryGraph(targetRepo.id);
        setGraph(graphRes.graph);
      } catch (err) {
        setAnalysisError(
          err?.response?.data?.error || err?.message || 'AST analysis failed.'
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [ingestedRepo]
  );

  const handleRepositoryIngested = (repo) => {
    setIngestedRepo(repo);
    setAnalysis(null);
    setGraph(null);
    setAnalysisError('');
    setActiveWorkspaceTab('architecture');
    runAstAnalysis(repo);
  };

  const handleReset = () => {
    setIngestedRepo(null);
    setAnalysis(null);
    setGraph(null);
    setAnalysisError('');
  };

  return (
    <div className="relative min-h-screen text-zinc-100">
      <ShaderBackground />
      <Navbar health={health} healthError={healthError} />
      <main>
        <HeroSection
          health={health}
          healthError={healthError}
          onRefreshHealth={loadHealth}
          onRepositoryIngested={handleRepositoryIngested}
        />
        <RepositorySummary
          repository={ingestedRepo}
          analysis={analysis}
          isAnalyzing={isAnalyzing}
          analysisError={analysisError}
          onRunAnalysis={() => runAstAnalysis(ingestedRepo)}
          onReset={handleReset}
        />

        {graph && (
          <div className="mx-auto mb-6 flex max-w-7xl items-center gap-2 px-6">
            <button
              type="button"
              onClick={() => setActiveWorkspaceTab('architecture')}
              className={`rounded-xl border px-4 py-2 font-mono text-xs transition cursor-pointer ${
                activeWorkspaceTab === 'architecture'
                  ? 'border-cyan-400/40 bg-cyan-500/15 text-white'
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
                  ? 'border-cyan-400/40 bg-cyan-500/15 text-white'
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
                  ? 'border-cyan-400/40 bg-cyan-500/15 text-white'
                  : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
              }`}
            >
              Codebase Time Machine
            </button>
          </div>
        )}

        {graph && activeWorkspaceTab === 'architecture' && (
          <ArchitectureExplorer graph={graph} analysis={analysis} />
        )}
        {graph && activeWorkspaceTab === 'dataflow' && (
          <DataFlowExplorer repositoryId={ingestedRepo.id} />
        )}
        {graph && activeWorkspaceTab === 'timemachine' && (
          <CodebaseTimeMachine repositoryId={ingestedRepo.id} graph={graph} />
        )}

        <FeatureReleaseCenter repositoryId={ingestedRepo?.id || null} />
        <PillarsSection />
      </main>
    </div>
  );
}
