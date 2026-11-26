import { useCallback, useEffect, useState } from 'react';
import { Flag, RefreshCw, CheckCircle2, AlertCircle, FolderKanban, Layers } from 'lucide-react';
import {
  fetchFlagsmithEnvironments,
  fetchFlagsmithProjects,
  fetchFlagsmithStatus,
} from '../services/api';

export default function FlagsmithConnectionStatus() {
  const [statusData, setStatusData] = useState(null);
  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [environments, setEnvironments] = useState([]);
  const [selectedEnvId, setSelectedEnvId] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadFlagsmith = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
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
          const envList = envRes.environments || [];
          setEnvironments(envList);
          if (envList.length > 0) {
            setSelectedEnvId(String(envList[0].id));
          }
        }
      }
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error || err?.message || 'Unable to check Flagsmith connectivity.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFlagsmith();
  }, [loadFlagsmith]);

  const handleProjectChange = async (nextProjectId) => {
    setSelectedProjectId(nextProjectId);
    setEnvironments([]);
    setSelectedEnvId('');
    if (!nextProjectId) return;

    try {
      const envRes = await fetchFlagsmithEnvironments(nextProjectId);
      const envList = envRes.environments || [];
      setEnvironments(envList);
      if (envList.length > 0) {
        setSelectedEnvId(String(envList[0].id));
      }
    } catch (err) {
      setErrorMsg(err?.response?.data?.error || 'Failed to load environments.');
    }
  };

  const isConnected = statusData?.status === 'CONNECTED';

  return (
    <section id="flagsmith" className="mx-auto max-w-7xl px-6 pb-20">
      <div className="liquid-glass rounded-3xl p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-5">
          <div className="flex items-center gap-2.5">
            <Flag className="h-4 w-4 text-cyan-300" />
            <span className="font-mono text-xs font-medium text-white uppercase tracking-wider">
              Feature Release Center — Flagsmith Connectivity
            </span>
          </div>
          <button
            type="button"
            onClick={loadFlagsmith}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 font-mono text-xs text-zinc-200 transition hover:border-white/25 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Verify Connection
          </button>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {/* Status Card */}
          <div className="rounded-2xl border border-white/[0.07] bg-black/35 p-4 font-mono text-xs">
            <div className="text-[10px] text-zinc-500 uppercase">Connection Status</div>
            <div className="mt-2 flex items-center gap-2">
              {isConnected ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-300" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-300" />
              )}
              <span
                className={`font-semibold ${
                  isConnected ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {statusData?.status || (loading ? 'CHECKING' : 'UNKNOWN')}
              </span>
            </div>
            <p className="mt-2 text-[11px] text-zinc-400">{statusData?.message}</p>
          </div>

          {/* Project Selector */}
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
              {projects.length === 0 ? (
                <option value="">No projects loaded</option>
              ) : (
                projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (#{p.id})
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Environment Selector */}
          <div className="rounded-2xl border border-white/[0.07] bg-black/35 p-4 font-mono text-xs">
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase">
              <Layers className="h-3.5 w-3.5" />
              Environment ({environments.length})
            </div>
            <select
              value={selectedEnvId}
              onChange={(e) => setSelectedEnvId(e.target.value)}
              disabled={!isConnected || environments.length === 0}
              className="mt-2.5 w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400/50 disabled:opacity-50"
            >
              {environments.length === 0 ? (
                <option value="">No environments loaded</option>
              ) : (
                environments.map((envItem) => (
                  <option key={envItem.id} value={envItem.id}>
                    {envItem.name} (#{envItem.id})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 font-mono text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </div>
    </section>
  );
}
