import { PanelRight, BookOpen } from 'lucide-react';
import { ADMIN_PANELS, openPanel } from './panelRegistry';
import { useFeatureFlags } from '../../context/FeatureFlagContext';

const ACCENT_TEXT = {
  amber: 'text-amber-500', rose: 'text-rose-500', violet: 'text-violet-500',
  cyan: 'text-cyan-500', indigo: 'text-indigo-500', emerald: 'text-emerald-500',
  blue: 'text-blue-500',
};

/**
 * LegacyAdminGate — temporary off-switch for the retired /admin pages.
 * The `legacy_admin_pages` flag (wiki → Flags tab) is `disabled` by
 * default; while it's off, hitting an old /admin URL renders this card
 * instead — the pages still exist and can be re-lit instantly by flipping
 * the flag to admin_testing when the admin wants to verify parity.
 */
const LegacyAdminGate = ({ children }) => {
  const { hasFeature, loading } = useFeatureFlags();

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-gray-400 text-sm">Loading…</div>;
  }
  if (hasFeature('legacy_admin_pages')) return children;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-500/15 flex items-center justify-center">
            <PanelRight className="w-5 h-5 text-violet-500" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-gray-900 dark:text-gray-100">This page moved to the admin rail</h1>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Legacy admin pages are parked — everything runs from the floating rail panels now.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {ADMIN_PANELS.map((p) => {
            const Icon = p.icon;
            return (
              <button key={p.id} type="button" onClick={() => openPanel(p.event)}
                className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-left bg-gray-50 dark:bg-gray-700/50 hover:bg-gray-100 dark:hover:bg-gray-700 transition"
                title={p.desc}>
                <Icon className={`w-3.5 h-3.5 shrink-0 ${ACCENT_TEXT[p.accent] || 'text-gray-400'}`} />
                <span className="text-[11px] font-medium text-gray-700 dark:text-gray-200 truncate">{p.label}</span>
              </button>
            );
          })}
        </div>

        <button type="button" onClick={() => openPanel('beta:openWiki')}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-500">
          <BookOpen className="w-3.5 h-3.5" />
          Feature wiki — flip <code className="font-mono">legacy_admin_pages</code> to admin_testing to re-enable this page
        </button>
      </div>
    </div>
  );
};

export default LegacyAdminGate;
