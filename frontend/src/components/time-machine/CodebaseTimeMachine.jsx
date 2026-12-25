import { useMemo, useState } from 'react';
import { Clock, Loader2, AlertCircle, Play, HelpCircle } from 'lucide-react';
import { generateImpactPlan, runImpactAnalysis } from '../../services/api';
import ImpactSummary from './ImpactSummary';
import RiskAssessmentPanel from './RiskAssessmentPanel';
import ImpactDependencyGraph from './ImpactDependencyGraph';
import ImpactFileList from './ImpactFileList';
import ImplementationPlan from './ImplementationPlan';
import TestingRecommendations from './TestingRecommendations';

export default function CodebaseTimeMachine({ repositoryId, graph, onOpenSource }) {
  const [targetType, setTargetType] = useState('auto');
  const [targetValue, setTargetValue] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [candidates, setCandidates] = useState(null);
  const [impact, setImpact] = useState(null);
  const [aiPlan, setAiPlan] = useState(null);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);

  const quickTargets = useMemo(() => {
    const nodes = graph?.nodes || [];
    return nodes
      .filter((n) => n.type === 'file' || n.type === 'function' || n.type === 'class')
      .slice(0, 12);
  }, [graph]);

  const executeAnalysis = async (type, value) => {
    setErrorMsg('');
    setCandidates(null);
    setAiPlan(null);

    if (!value.trim()) {
      setErrorMsg('Enter a file path, function name, class, or component to analyze.');
      return;
    }

    setIsAnalyzing(true);
    try {
      const data = await runImpactAnalysis(repositoryId, {
        type,
        value: value.trim(),
      });

      if (data.disambiguationRequired) {
        setCandidates(data.candidates);
        setImpact(null);
      } else {
        setImpact(data.impactAnalysis);
      }
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error || err?.message || 'Change-impact analysis failed.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    executeAnalysis(targetType, targetValue);
  };

  const handleGeneratePlan = async () => {
    if (!impact?.analysisId) return;
    setIsGeneratingPlan(true);
    setErrorMsg('');
    try {
      const data = await generateImpactPlan(repositoryId, impact.analysisId);
      setAiPlan(data.plan);
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error || err?.message || 'Failed to generate implementation plan.'
      );
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  return (
    <section className="animate-fade-up mx-auto max-w-7xl px-6 pb-20">
      <div className="liquid-glass rounded-3xl p-6 md:p-8">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-5">
          <div className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 text-cyan-300" />
            <span className="font-mono text-xs font-medium text-white uppercase tracking-wider">
              Codebase Time Machine — Change-Impact Simulator
            </span>
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            Predicts downstream impact before you edit
          </span>
        </div>

        {/* Target Input Form */}
        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <select
            value={targetType}
            onChange={(e) => setTargetType(e.target.value)}
            className="rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 font-mono text-xs text-zinc-200 outline-none focus:border-cyan-400/50"
          >
            <option value="auto">Auto Detect</option>
            <option value="file">File Path</option>
            <option value="symbol">Symbol / Function</option>
          </select>

          <input
            type="text"
            value={targetValue}
            onChange={(e) => setTargetValue(e.target.value)}
            disabled={isAnalyzing}
            placeholder="e.g. authService.js or authenticateUser"
            className="flex-1 rounded-xl border border-white/10 bg-black/50 px-4 py-2.5 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-400/50"
          />

          <button
            type="submit"
            disabled={isAnalyzing}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 font-mono text-xs font-medium text-black transition hover:bg-cyan-100 disabled:opacity-60 cursor-pointer"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Simulating...
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Analyze Impact
              </>
            )}
          </button>
        </form>

        {/* Quick-Pick Targets from Analyzed Graph */}
        {quickTargets.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] text-zinc-500 uppercase">Quick Pick:</span>
            {quickTargets.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  const type = n.type === 'file' ? 'file' : 'symbol';
                  const val = n.type === 'file' ? n.relativePath : n.label;
                  setTargetType(type);
                  setTargetValue(val);
                  executeAnalysis(type, val);
                }}
                className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-zinc-300 transition hover:border-cyan-400/40 hover:text-white cursor-pointer"
              >
                {n.type === 'file' ? n.relativePath : n.label}
              </button>
            ))}
          </div>
        )}

        {errorMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Disambiguation Picker */}
        {candidates && (
          <div className="mt-6 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-5">
            <div className="flex items-center gap-2 font-mono text-xs text-amber-200">
              <HelpCircle className="h-4 w-4 text-amber-300" />
              <span>
                Multiple matches found. Select the exact target you want to analyze:
              </span>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    const type = c.type === 'file' ? 'file' : 'symbol';
                    const val = c.type === 'file' ? c.relativePath : c.label;
                    setTargetType(type);
                    setTargetValue(val);
                    executeAnalysis(type, val);
                  }}
                  className="rounded-xl border border-white/15 bg-black/40 p-3 text-left font-mono text-xs hover:border-cyan-400/50 cursor-pointer"
                >
                  <div className="text-white">{c.label}</div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    {c.relativePath} {c.startLine ? `(L${c.startLine})` : ''}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Results */}
        {impact ? (
          <div className="mt-8 space-y-6">
            <ImpactSummary impact={impact} />
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <ImpactDependencyGraph impact={impact} />
              </div>
              <div className="lg:col-span-5">
                <RiskAssessmentPanel risk={impact.riskAssessment} />
              </div>
            </div>
            <ImpactFileList impact={impact} onOpenSource={onOpenSource} />
            <ImplementationPlan
              impact={impact}
              aiPlan={aiPlan}
              isGeneratingPlan={isGeneratingPlan}
              onGeneratePlan={handleGeneratePlan}
            />
            <TestingRecommendations
              recommendations={impact.testingRecommendations}
              existingTestsFound={impact.existingTestsFound}
            />
          </div>
        ) : (
          !candidates && (
            <div className="mt-8 flex h-48 items-center justify-center rounded-2xl border border-white/[0.06] bg-black/25 px-6 text-center font-mono text-xs text-zinc-500">
              Select a file or symbol above to simulate change impact, inspect transitive
              dependents, and generate a file-by-file implementation plan.
            </div>
          )
        )}
      </div>
    </section>
  );
}
