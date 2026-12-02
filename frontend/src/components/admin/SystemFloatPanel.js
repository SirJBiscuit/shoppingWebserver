import { useState, useEffect, useCallback } from 'react';
import { Server, RefreshCw, ArrowUpCircle, GitBranch, Layers, FileText, Shield, HardDrive, ScrollText } from 'lucide-react';
import AdminFloatShell from './AdminFloatShell';
import ServiceStatus from './ServiceStatus';
import ChangelogPanel from './ChangelogPanel';
import QuickLoginSetup from './QuickLoginSetup';
import StorageDashboard from './StorageDashboard';
import GitIntegration from './GitIntegration';
import api from '../../services/api';

const TABS = [
  { key: 'updates', label: 'Updates', icon: ArrowUpCircle },
  { key: 'services', label: 'Services', icon: Layers },
  { key: 'logs', label: 'Logs', icon: FileText },
  { key: 'changelog', label: 'Changelog', icon: ScrollText },
  { key: 'security', label: 'Security', icon: Shield },
  { key: 'storage', label: 'Storage', icon: HardDrive },
  { key: 'git', label: 'Git', icon: GitBranch },
];

const LOG_SERVICES = ['backend', 'frontend', 'postgres'];
const LOG_LINES = [50, 100, 200, 500];

const UpdatesTab = () => {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [updateResult, setUpdateResult] = useState(null);
  const [updateStatus, setUpdateStatus] = useState(null);

  const check = useCallback(async () => {
    setBusy(true);
    try {
      const { data } = await api.get('/system/check-updates');
      setInfo(data);
    } catch (e) {
      setInfo({ error: e.response?.data?.error || 'Update check failed' });
    } finally { setBusy(false); }
  }, []);

  const pollStatus = useCallback(async () => {
    try {
      const { data } = await api.get('/system/update-status');
      setUpdateStatus(data);
      return data?.running;
    } catch { return false; }
  }, []);

  useEffect(() => { check(); }, [check]);

  const runUpdate = async () => {
    setBusy(true); setUpdateResult(null);
    try {
      const { data } = await api.post('/system/run-update-script');
      setUpdateResult(data);
      const poll = setInterval(async () => {
        const stillRunning = await pollStatus();
        if (!stillRunning) { clearInterval(poll); check(); }
      }, 5000);
      setTimeout(() => clearInterval(poll), 10 * 60 * 1000);
    } catch (e) {
      setUpdateResult({ success: false, message: e.response?.data?.error || 'Update failed to start' });
    } finally { setBusy(false); }
  };

  if (!info) {
    return <div className="p-6 text-center text-xs text-gray-400">Checking for updates…</div>;
  }
  if (info.error) {
    return (
      <div className="p-4 space-y-3">
        <p className="text-xs text-red-500">{info.error}</p>
        <button type="button" onClick={check} className="px-3 py-1.5 text-xs rounded-lg bg-slate-700 text-white">Retry</button>
      </div>
    );
  }

  return (
    <div className="p-4 space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {[
          ['Deployed', info.currentCommit],
          ['Latest', info.latestCommit],
          ['Previous', info.previousCommit],
        ].map(([label, val]) => (
          <div key={label} className="bg-white dark:bg-gray-800 rounded-lg shadow p-3">
            <p className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400">{label}</p>
            <p className="font-mono text-sm font-bold text-gray-800 dark:text-gray-100 truncate">{val || '?'}</p>
          </div>
        ))}
      </div>

      <div className={`rounded-lg p-3 text-xs font-medium ${info.hasUpdates ? 'bg-amber-500/10 text-amber-600 dark:text-amber-300' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'}`}>
        {info.hasUpdates
          ? `Updates available — ${info.pending?.length || 0} commit(s) behind`
          : 'Server is up to date'}
        {info.lastUpdated && <span className="block text-[10px] opacity-70 mt-0.5">last deployed {new Date(info.lastUpdated).toLocaleString()}</span>}
      </div>

      {info.pending?.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-3">
          <p className="text-[10px] uppercase tracking-wider text-gray-500 mb-2">Pending commits</p>
          <ul className="space-y-1 font-mono text-[11px] text-gray-600 dark:text-gray-300">
            {info.pending.slice(0, 8).map((c) => <li key={c} className="truncate">{c}</li>)}
          </ul>
        </div>
      )}

      {info.pendingMigrations?.length > 0 && (
        <div className="bg-violet-500/10 rounded-lg p-3">
          <p className="text-[10px] uppercase tracking-wider text-violet-500 mb-1">Pending migrations</p>
          <ul className="space-y-0.5 font-mono text-[11px] text-violet-600 dark:text-violet-300">
            {info.pendingMigrations.map((m) => <li key={m}>{m}</li>)}
          </ul>
        </div>
      )}

      {updateResult && (
        <div className={`rounded-lg p-3 text-xs ${updateResult.success ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300' : 'bg-red-500/10 text-red-600 dark:text-red-300'}`}>
          {updateResult.message}
          {updateStatus?.running && <span className="block mt-1">{updateStatus.message} ({updateStatus.progress}%)</span>}
        </div>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={check} disabled={busy}
          className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600 disabled:opacity-50">
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Recheck
        </button>
        <button type="button" onClick={runUpdate} disabled={busy || !info.hasUpdates}
          className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
          data-tip="Runs update-server.sh on the host" data-tip-desc="Pulls latest code, rebuilds, restarts services" data-tip-accent="emerald">
          <ArrowUpCircle className="w-3.5 h-3.5" /> Run update
        </button>
      </div>
      <p className="text-[10px] text-gray-400">Manual path: <code className="font-mono">cd /opt/cloudmc-shop && ./update-server.sh</code></p>
    </div>
  );
};

const LogsTab = () => {
  const [service, setService] = useState('backend');
  const [lines, setLines] = useState(100);
  const [logs, setLogs] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (svc = service, n = lines) => {
    setLoading(true);
    try {
      const { data } = await api.get(`/system/logs/${svc}?lines=${n}`);
      setLogs(data.logs || 'No logs');
    } catch (e) {
      setLogs(`Failed to load logs: ${e.response?.data?.error || e.message}`);
    } finally { setLoading(false); }
  }, [service, lines]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-4 pt-3 pb-2 flex-wrap">
        {LOG_SERVICES.map((s) => (
          <button key={s} type="button" onClick={() => setService(s)}
            className={`px-2.5 py-1 text-[11px] rounded-lg font-medium ${service === s ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}`}>
            {s}
          </button>
        ))}
        <select value={lines} onChange={(e) => setLines(Number(e.target.value))}
          className="text-[11px] rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 px-2 py-1 border-0">
          {LOG_LINES.map((n) => <option key={n} value={n}>{n} lines</option>)}
        </select>
        <button type="button" onClick={() => load()} disabled={loading}
          className="ml-auto p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300" title="Refresh logs">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <pre className="h-[420px] mx-4 mb-4 p-3 rounded-lg bg-slate-950 text-emerald-300/90 text-[10px] font-mono overflow-auto whitespace-pre-wrap scrollbar-3d">{logs}</pre>
    </div>
  );
};

/**
 * SystemFloatPanel — the old admin System tab rebuilt for the rail:
 * deploy/version + run updates, service health, docker logs, changelog,
 * security (quick login), storage, and git — all in one window.
 */
const SystemFloatPanel = ({ onClose, initialTab = 'updates' }) => {
  const [tab, setTab] = useState(initialTab);
  const Active = TABS.find((t) => t.key === tab);

  return (
    <AdminFloatShell icon={Server} accent="emerald" title="System" width={780} onClose={onClose} panelId="system">
      <div className="flex items-center gap-1 px-3 py-2 border-b border-gray-200 dark:border-gray-700 overflow-x-auto shrink-0">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.key} type="button" onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition ${
                tab === t.key ? 'bg-emerald-600 text-white' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}>
              <Icon className="w-3.5 h-3.5" />{t.label}
            </button>
          );
        })}
      </div>
      <div>
        {tab === 'updates' && <UpdatesTab />}
        {tab === 'services' && <div className="p-4"><ServiceStatus /></div>}
        {tab === 'logs' && <LogsTab />}
        {tab === 'changelog' && <div className="p-4"><ChangelogPanel /></div>}
        {tab === 'security' && <div className="p-4"><QuickLoginSetup /></div>}
        {tab === 'storage' && <div className="p-4"><StorageDashboard /></div>}
        {tab === 'git' && <div className="p-4"><GitIntegration /></div>}
        {!Active && null}
      </div>
    </AdminFloatShell>
  );
};

export default SystemFloatPanel;
