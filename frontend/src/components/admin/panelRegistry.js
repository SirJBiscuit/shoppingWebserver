import {
  Award, Brain, BarChart3, BookOpen, Server, Users, Volume2, Store,
  LayoutDashboard, GraduationCap, Tag, MessageSquare,
} from 'lucide-react';

/**
 * panelRegistry — the canonical list of admin float panels, used by the
 * PanelSwitcher jump menu inside every panel's header. Each entry carries
 * the window event BetaPinLayer listens for — dispatching it opens that
 * panel from anywhere.
 */
export const ADMIN_PANELS = [
  { id: 'viewer',    event: 'beta:openViewer',    icon: MessageSquare,   accent: 'amber',   label: 'Admin viewer',    desc: 'Pins, messages, polls & history' },
  { id: 'btcs',      event: 'beta:openBtcs',      icon: Award,           accent: 'rose',    label: 'BTCS panel',      desc: 'Testers, scores, features & backups' },
  { id: 'betadash',  event: 'beta:openBetaDash',  icon: LayoutDashboard, accent: 'rose',    label: 'Beta dashboard',  desc: 'Analytics, codes, testers & feedback' },
  { id: 'mdl',       event: 'beta:openMdl',       icon: Brain,           accent: 'violet',  label: 'MDL panel',       desc: 'Learned vocabulary & products' },
  { id: 'stores',    event: 'beta:openStores',    icon: Store,           accent: 'violet',  label: 'Store admin',     desc: 'Manage stores across all users' },
  { id: 'analytics', event: 'beta:openAnalytics', icon: BarChart3,       accent: 'cyan',    label: 'Usage learning',  desc: 'Activity, funnels, widgets & controls' },
  { id: 'training',  event: 'beta:openTraining',  icon: GraduationCap,   accent: 'cyan',    label: 'Training queue',  desc: 'Price training & harvested terms' },
  { id: 'wiki',      event: 'beta:openWiki',      icon: BookOpen,        accent: 'indigo',  label: 'Feature wiki',    desc: 'Feature docs + flag controls' },
  { id: 'system',    event: 'beta:openSystem',    icon: Server,          accent: 'emerald', label: 'System',          desc: 'Updates, health, logs & changelog' },
  { id: 'users',     event: 'beta:openUsers',     icon: Users,           accent: 'blue',    label: 'User management', desc: 'Accounts, roles & impersonation' },
  { id: 'sounds',    event: 'beta:openSounds',    icon: Volume2,         accent: 'violet',  label: 'Sound studio',    desc: 'Library, events & element bindings' },
  { id: 'review',    event: 'beta:openReview',    icon: Tag,             accent: 'emerald', label: 'Price review',    desc: 'Flagged prices & corrections' },
];

export const openPanel = (event) => window.dispatchEvent(new CustomEvent(event));

export default ADMIN_PANELS;
