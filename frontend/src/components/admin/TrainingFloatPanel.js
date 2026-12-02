import { useState, useEffect, useCallback } from 'react';
import { GraduationCap, DollarSign, TrendingUp, Package, ExternalLink } from 'lucide-react';
import AdminFloatShell from './AdminFloatShell';
import PriceTrainingTab from './PriceTrainingTab';
import api from '../../services/api';

/**
 * TrainingFloatPanel — the /admin/training surface as a rail float panel:
 * price-training stats + the training tab. The vocabulary training queue
 * lives in the Usage Learning panel — a deep-link button jumps there.
 */
const TrainingFloatPanel = ({ onClose }) => {
  const [stats, setStats] = useState(null);

  const loadStats = useCallback(async () => {
    try {
      const { data } = await api.get('/admin/training/prices/stats');
      setStats(data);
    } catch { /* stats strip is optional */ }
  }, []);

  useEffect(() => { loadStats(); }, [loadStats]);

  return (
    <AdminFloatShell icon={GraduationCap} accent="cyan" title="Training System" width={800} onClose={onClose} panelId="training">
      <div className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Teach the app real prices and products — corrections train the MDL prediction layer.
          </p>
          <button type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('beta:openAnalytics'))}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-cyan-600/20 text-cyan-600 dark:text-cyan-300 hover:bg-cyan-600/30"
            data-tip="Open the vocabulary training queue" data-tip-desc="Pending learned terms live in Usage Learning" data-tip-accent="cyan">
            <ExternalLink className="w-3.5 h-3.5" /> Term queue
          </button>
        </div>

        {stats && (
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-500 dark:text-gray-400">Pending</p>
                <p className="text-xl font-bold text-amber-600">{stats.pending_count || 0}</p>
              </div>
              <DollarSign className="w-6 h-6 text-amber-500" />
            </div>
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-500 dark:text-gray-400">Outliers</p>
                <p className="text-xl font-bold text-red-600">{stats.outlier_count || 0}</p>
              </div>
              <TrendingUp className="w-6 h-6 text-red-500" />
            </div>
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-500 dark:text-gray-400">Approved</p>
                <p className="text-xl font-bold text-green-600">{stats.approved_count || 0}</p>
              </div>
              <Package className="w-6 h-6 text-green-500" />
            </div>
          </div>
        )}

        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <PriceTrainingTab onStatsUpdate={loadStats} />
        </div>
      </div>
    </AdminFloatShell>
  );
};

export default TrainingFloatPanel;
