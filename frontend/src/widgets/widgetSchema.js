/**
 * widgetSchema — the single registry every dashboard widget comes from.
 *
 * Adding a widget:
 *   1. Add one entry here (id, label, zone, adminOnly?, settings?).
 *   2. Add its render case in Dashboard's renderWidget() switch.
 *   Everything else — ordering, hide/show, lock, move pad, and the generic
 *   settings gear — is automatic.
 *
 * Fields:
 *   id        stable id — widget order/hidden/lock/settings prefs key on it
 *   label     shown on the hidden ghost pill + settings popover
 *   zone      'main' | 'sidebar' — default column before the user moves it
 *   adminOnly bool — only rendered for admin users
 *   settings  optional schema for the standard per-widget settings gear:
 *             [{ key, label, type: 'text'|'number'|'select'|'toggle',
 *                default, options?: [{value,label}], min?, max? }]
 *             Values persist per user (mdl prefs + localStorage mirror)
 *             and the widget reads them via useWidgetSettings(id).
 */
export const WIDGETS = [
  { id: 'admin-live-stats', label: 'Live Stats', zone: 'main', adminOnly: true, desc: 'Realtime server + user activity strip for admins.' },
  { id: 'add-items', label: 'Add Items', zone: 'main', desc: 'Item entry form, shortcuts, and quick-add chips.' },
  { id: 'list-recipes', label: 'List Recipes', zone: 'main', desc: 'Recipe ideas built from what\'s on your list.' },
  {
    id: 'looking-for-next',
    label: 'Looking for Next',
    zone: 'main',
    desc: 'Big next-item card with aisle hints and quick price entry.',
    settings: [
      { key: 'priceWidgetEnabled', label: 'Quick Price entry widget', type: 'toggle', default: true },
      { key: 'priceWidgetSize', label: 'Price widget size', type: 'select', default: 'default', options: [
        { value: 'compact', label: 'Compact' },
        { value: 'default', label: 'Default' },
        { value: 'large', label: 'Large' },
      ] },
      { key: 'priceControlsAutoHide', label: 'Auto-hide price controls (show on tap)', type: 'toggle', default: false },
    ],
  },
  { id: 'smart-suggestions', label: 'Smart Suggestions', zone: 'main', desc: 'Learned item suggestions based on your habits.' },
  { id: 'item-search', label: 'Item Search', zone: 'main', desc: 'Filter the current list as you type.' },
  { id: 'item-list', label: 'Shopping List', zone: 'main', desc: 'The active shopping list with swipe actions.' },
  { id: 'list-actions', label: 'Trip Actions', zone: 'main', desc: 'Trip wrap-up, share, and list management buttons.' },
  { id: 'animated-cart', label: 'Shopping Cart', zone: 'sidebar', desc: 'Animated cart that fills as you check items off.' },
  { id: 'budget-tracker', label: 'Budget Tracker', zone: 'sidebar', desc: 'Running total vs. your trip budget.' },
  { id: 'leveling', label: 'Leveling', zone: 'sidebar', desc: 'XP, levels, and streaks from shopping activity.' },
  { id: 'pantry-quick-view', label: 'Home Inventory', zone: 'sidebar', desc: 'Peek at home inventory without leaving the list.' },
  {
    id: 'deals',
    label: 'Deals & Weekly Ads',
    zone: 'sidebar',
    desc: 'Local deals and your store\'s weekly ad, ranked by what you look at.',
    settings: [
      { key: 'state', label: 'Your state (e.g. OH)', type: 'text', default: '' },
      { key: 'city', label: 'Your city', type: 'text', default: '' },
      { key: 'maxDeals', label: 'Max deals shown', type: 'number', default: 12, min: 4, max: 50 },
      { key: 'showAds', label: 'Show weekly ads', type: 'toggle', default: true },
      { key: 'minItems', label: 'Min ad items to display', type: 'number', default: 3, min: 1, max: 50 },
      { key: 'autoExpandAd', label: 'Auto-open my store\'s ad', type: 'toggle', default: true },
      { key: 'adSearch', label: 'Search box inside ad', type: 'toggle', default: true },
    ],
  },
  {
    id: 'world-time',
    label: 'World Time',
    zone: 'sidebar',
    adminOnly: true,
    desc: 'Side-by-side clocks for you and a friend in another timezone.',
    settings: [
      { key: 'friendName', label: 'Their name', type: 'text', default: 'Friend' },
      { key: 'myName', label: 'Your name', type: 'text', default: 'You' },
      { key: 'myZone', label: 'Your timezone', type: 'select', default: 'America/New_York', options: [
        { value: 'America/New_York', label: 'Eastern (New York)' },
        { value: 'America/Chicago', label: 'Central (Chicago)' },
        { value: 'America/Denver', label: 'Mountain (Denver)' },
        { value: 'America/Los_Angeles', label: 'Pacific (Los Angeles)' },
        { value: 'Europe/London', label: 'London' },
        { value: 'Europe/Vienna', label: 'Vienna' },
      ] },
      { key: 'friendZone', label: 'Their timezone', type: 'select', default: 'Europe/Vienna', options: [
        { value: 'Europe/Vienna', label: 'Vienna (Austria)' },
        { value: 'Europe/London', label: 'London' },
        { value: 'Europe/Berlin', label: 'Berlin' },
        { value: 'Europe/Paris', label: 'Paris' },
        { value: 'Europe/Athens', label: 'Athens' },
        { value: 'Europe/Helsinki', label: 'Helsinki' },
        { value: 'Asia/Dubai', label: 'Dubai' },
        { value: 'Asia/Shanghai', label: 'Shanghai' },
        { value: 'Asia/Tokyo', label: 'Tokyo' },
        { value: 'Australia/Sydney', label: 'Sydney' },
        { value: 'Pacific/Auckland', label: 'Auckland' },
        { value: 'America/New_York', label: 'Eastern US' },
        { value: 'America/Chicago', label: 'Central US' },
        { value: 'America/Denver', label: 'Mountain US' },
        { value: 'America/Los_Angeles', label: 'Pacific US' },
      ] },
      { key: 'wakeHour', label: 'They wake at (their time)', type: 'time', default: 7 },
      { key: 'sleepHour', label: 'They sleep at (their time)', type: 'time', default: 23 },
      { key: 'myWorkStart', label: 'You start work at (your time)', type: 'time', default: 9 },
      { key: 'myWorkEnd', label: 'You end work at (your time)', type: 'time', default: 17 },
      { key: 'myWakeHour', label: 'You wake at (your time)', type: 'time', default: 7 },
      { key: 'mySleepHour', label: 'You sleep at (your time)', type: 'time', default: 0 },
      { key: 'myLunchStart', label: 'Lunch break starts (your time)', type: 'time', default: 12 },
      { key: 'myLunchEnd', label: 'Lunch break ends (your time)', type: 'time', default: 13 },
      { key: 'friendOnlineStart', label: 'Usually online from (their time)', type: 'time', default: 17 },
      { key: 'friendOnlineEnd', label: 'Online until (their time)', type: 'time', default: 23 },
      { key: 'format', label: 'Time format', type: 'select', default: '12h', options: [
        { value: '12h', label: '12-hour (2:30 PM)' },
        { value: '24h', label: '24-hour (14:30)' },
      ] },
    ],
  },
];

export const widgetById = (id) => WIDGETS.find((w) => w.id === id);

// Default zone lists — Dashboard's ordering seeds from these.
export const zoneDefaults = (zone) =>
  WIDGETS.filter((w) => w.zone === zone).map((w) => w.id);

// id → label map (kept as a map because Dashboard reads WIDGET_LABELS[wid]).
export const widgetLabels = () =>
  Object.fromEntries(WIDGETS.map((w) => [w.id, w.label]));
