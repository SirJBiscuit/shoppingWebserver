import { useState, useEffect } from 'react';
import { FlaskConical, BarChart3, Key, Users, MessageSquare } from 'lucide-react';
import AdminFloatShell from './AdminFloatShell';
import BetaAnalyticsCFS from './BetaAnalyticsCFS';
import BetaCodeManagerCFS from './BetaCodeManagerCFS';
import BetaTesterManagementCFS from './BetaTesterManagementCFS';
import BetaFeedbackDashboardCFS from './BetaFeedbackDashboardCFS';
import BetaChat from '../beta/BetaChat';

const TABS = [
  { id: 'analytics', name: 'Analytics', icon: BarChart3, component: BetaAnalyticsCFS,
    description: 'Beta tester metrics and MDL impact' },
  { id: 'codes', name: 'Beta Codes', icon: Key, component: BetaCodeManagerCFS,
    description: 'Generate and manage beta access codes' },
  { id: 'testers', name: 'Testers', icon: Users, component: BetaTesterManagementCFS,
    description: 'Manage beta testers and send messages' },
  { id: 'feedback', name: 'Feedback', icon: MessageSquare, component: BetaFeedbackDashboardCFS,
    description: 'View and respond to feedback' },
  { id: 'chat', name: 'Chat', icon: MessageSquare, component: BetaChat,
    description: 'Instant messaging with beta testers' },
];

/**
 * BetaDashFloatPanel — the /admin/beta dashboard as a rail float panel.
 * Same CFS tab set as the page; the setBetaTab event still deep-links.
 */
const BetaDashFloatPanel = ({ onClose }) => {
  const [activeTab, setActiveTab] = useState('analytics');

  useEffect(() => {
    const onSetTab = (e) => { if (typeof e.detail === 'string') setActiveTab(e.detail); };
    window.addEventListener('setBetaTab', onSetTab);
    return () => window.removeEventListener('setBetaTab', onSetTab);
  }, []);

  const Active = TABS.find((t) => t.id === activeTab)?.component;
  const info = TABS.find((t) => t.id === activeTab);

  return (
    <AdminFloatShell icon={FlaskConical} accent="rose" title="Beta Dashboard" width={860} onClose={onClose} panelId="betadash">
      <div className="border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
        <nav className="flex -mb-px overflow-x-auto">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-colors
                  ${activeTab === tab.id
                    ? 'border-purple-500 text-purple-600 dark:text-purple-400'
                    : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'}`}
                data-tip={tab.description} data-tip-accent="rose">
                <Icon className="w-4 h-4" />{tab.name}
              </button>
            );
          })}
        </nav>
      </div>
      {info && (
        <div className="px-4 py-2 bg-purple-50 dark:bg-purple-900/10 border-b border-purple-100 dark:border-purple-900/30">
          <p className="text-xs text-purple-700 dark:text-purple-300">{info.description}</p>
        </div>
      )}
      <div className="p-4">{Active && <Active />}</div>
    </AdminFloatShell>
  );
};

export default BetaDashFloatPanel;
