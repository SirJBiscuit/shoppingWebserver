// ============================================================================
// learningGuide — the data dictionary for the Usage Learning system.
// Every event kind and every unlock purpose gets a plain-language explainer:
// what's captured, the payload fields, what it powers, how much data is
// needed, and exactly which APIs/services consume it. Rendered by the Guide
// view; the Digest view reuses PURPOSE_GUIDE for expandable explainers.
// ============================================================================

export const KIND_GUIDE = [
  {
    kind: 'app.active',
    title: 'Activity heartbeat',
    collect: 'One ping per minute while the app tab is visible.',
    fields: ['(no payload — timestamp + user timezone only)'],
    powers: 'Learned daily active window — the single most important signal for scheduling.',
    threshold: '15+ events/day on 3+ distinct days per user before predictions are trustworthy.',
    consumers: ['insights.activeWindow', 'World Time learned band', 'isUserProbablyActive() backend hook'],
    volume: 'High — raw rows purge after 3 days; daily rollups keep the history.',
  },
  {
    kind: 'app.page',
    title: 'Page views',
    collect: 'Every route change — which screens users actually visit.',
    fields: ['path'],
    powers: 'Feature adoption map, funnel stages, navigation ordering.',
    threshold: '15+ events over 2+ days per user.',
    consumers: ['Admin funnel', 'feature adoption bars', 'Digest progress'],
    volume: 'Medium — passive kind, raw rows purge early.',
  },
  {
    kind: 'session.start / session.end',
    title: 'Sessions',
    collect: 'App visible/hidden transitions with session duration.',
    fields: ['durMin (on session.end)'],
    powers: 'Session rhythm — how long people stay, when they come back.',
    threshold: '8+ sessions over 3+ days per user.',
    consumers: ['User digest (avg session)', 'retention cohorts', 'welcome-back timing'],
    volume: 'Low — one pair per session.',
  },
  {
    kind: 'ui.click',
    title: 'UI clicks',
    collect: 'Clicks on instrumented surfaces — tabs, menus, buttons that call trackClick().',
    fields: ['target', 'plus per-surface extras'],
    powers: 'Error correlation (last action before a failure), click-through analysis.',
    threshold: 'Useful immediately; correlation improves with volume.',
    consumers: ['Error correlation table', 'event timeline'],
    volume: 'Medium — action kind, full retention.',
  },
  {
    kind: 'widget.use',
    title: 'Widget interactions',
    collect: 'Settings opens/saves via the standard gear, plus move/hide actions.',
    fields: ['widget', 'action'],
    powers: 'Widget UX report — which widgets get moved (bad default position), hidden (disliked), or ignored.',
    threshold: '6+ events over 2+ days per user.',
    consumers: ['Insights report widget signals', 'Digest widget-tuning card'],
    volume: 'Low.',
  },
  {
    kind: 'api.error',
    title: 'API errors',
    collect: 'Every failed API request, attached to the user who hit it.',
    fields: ['url', 'method', 'status', 'error'],
    powers: 'Bug reports pre-filled with the exact action that caused the failure.',
    threshold: '5+ events globally to be trustworthy.',
    consumers: ['Error correlation table', 'Digest error-watch card'],
    volume: 'Should stay low — a spike is itself a signal.',
  },
  {
    kind: 'search.query',
    title: 'Search terms',
    collect: 'What users type into item/recipe search.',
    fields: ['q'],
    powers: 'Search ranking by real queries; harvested into MDL as vocabulary candidates.',
    threshold: '5+ per user; terms seen 2+ times become training candidates.',
    consumers: ['Training queue (learning harvest)', 'Search tuning', 'MDL terms'],
    volume: 'Low — full retention (action kind).',
  },
  {
    kind: 'deal.view / deal.clip',
    title: 'Deal interactions',
    collect: 'Deals and weekly ads a user views or clips.',
    fields: ['store', 'category', 'item'],
    powers: 'Weekly-ads personalization — rank ads by the stores/categories each user actually looks at.',
    threshold: '5+ views per user.',
    consumers: ['/api/deals/for-you ranking', 'Training queue (store terms)'],
    volume: 'Low.',
  },
  {
    kind: 'feature.use',
    title: 'Feature actions',
    collect: 'Named feature interactions — pins, votes, messages, guide replays.',
    fields: ['feature', 'per-feature extras'],
    powers: 'Beta-feature engagement; premium-candidate detection.',
    threshold: 'Qualitative — look at per-feature depth.',
    consumers: ['Insights report adoption', 'Beta cohort view'],
    volume: 'Low.',
  },
];

export const PURPOSE_GUIDE = {
  'active-window': {
    what: 'Learns when each user is actually awake/active, in their own timezone.',
    how: 'Powered by the app.active heartbeat histogram. Once a user has 3+ days of pings, the longest run of busy hours becomes their learned window.',
    use: 'World Time shows a cyan "learned" band automatically. Backend: insights.isUserProbablyActive(userId, tz) returns true/null for timing decisions (ntfy sends, digests).',
    need: '15+ events/day on 3+ distinct days per user.',
  },
  'session-rhythm': {
    what: 'How long sessions last and how often users return.',
    how: 'session.start/end pairs give duration + frequency per user.',
    use: 'Digest timing, "welcome back" summaries, streak detection, churn early-warning.',
    need: '8+ sessions over 3+ days per user.',
  },
  'feature-map': {
    what: 'Which pages/features get used and which get ignored.',
    how: 'app.page events rank every route by visits + distinct users.',
    use: 'Reorder nav by real usage; find hidden features nobody opens (fix discoverability or cut them).',
    need: '15+ events over 2+ days per user.',
  },
  'widget-tuning': {
    what: 'Widget satisfaction — what gets opened, moved, hidden.',
    how: 'widget.use actions aggregate per widget. High move counts = bad default position. High hides = disliked.',
    use: 'Fix default layout, promote loved widgets, rework or remove ignored ones.',
    need: '6+ events over 2+ days per user.',
  },
  'error-watch': {
    what: 'Which UI action immediately preceded each API failure.',
    how: 'api.error events join to the previous tracked action per user.',
    use: 'Bug reports come pre-diagnosed: "clicked X → POST /y 500".',
    need: '5+ events globally.',
  },
  'beta-cohort': {
    what: 'All beta testers as one cohort vs regular users.',
    how: 'Events grouped by is_beta_tester — merged heatmap + per-tester breakdown.',
    use: 'Release impact: did the new feature get used after deploy? Are testers active before shipping?',
    need: '3+ active beta testers.',
  },
  'search-tuning': {
    what: 'What users search for that MDL does not yet know.',
    how: 'search.query terms seen 2+ times get harvested into the training queue as item candidates.',
    use: 'Review the queue → approve → terms become global MDL vocabulary for everyone.',
    need: '5+ searches per user.',
  },
  'weekly-deals': {
    what: 'Which local stores/categories each user cares about.',
    how: 'deal.view events build a per-user store/category boost map; /api/deals/for-you ranks by it.',
    use: 'The Deals widget ranks weekly ads by learned interest. Region prefs (state/city) filter the pool.',
    need: '5+ deal views per user + region set.',
  },
};

export const ARCHITECTURE_NOTES = [
  'Events buffer client-side (localStorage) and batch every 15s or 25 events — failures requeue, nothing blocks the UI.',
  'Server-side gates in order: global toggle → per-user opt-out → group gates (admins/beta/users) → deterministic sampling → disabled kinds → payload strip → 2KB cap.',
  'Rate limits shed passive kinds first (heartbeats/page views), then drop — the app stays fast even if tracking floods.',
  'Nightly rollup: raw events → user_learning_daily aggregates. Passive raw rows purge after 3 days; action kinds keep full retention.',
  'Training data is never written directly: candidates → training_queue → validated applyItem() → mdl_custom_terms. Auto-approve still runs the same validator.',
  'Everything admin-facing is read-only + audited; only unlocks, rules, and queue reviews mutate.',
];
