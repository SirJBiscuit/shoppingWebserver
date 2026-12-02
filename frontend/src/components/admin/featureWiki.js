// ============================================================================
// featureWiki — the admin's in-app encyclopedia. Every feature front to
// back: what it is, how it works, admin tips, and where the data lives.
// Rendered by FeatureWikiPanel inside the floating wiki window. Keep entries
// short and practical — this is a reference, not documentation for its own
// sake.
// ============================================================================

export const WIKI_CATEGORIES = ['Core app', 'Personalization', 'Deals & ads', 'Beta program', 'Usage learning', 'Admin tools'];

export const FEATURE_WIKI = [
  // ---- Core app ----------------------------------------------------------
  {
    id: 'dashboard', cat: 'Core app', title: 'Dashboard & widgets',
    what: 'The home page. Two widget zones (main + sidebar) where every block is a draggable, hideable, lockable widget.',
    how: [
      'Widget order and visibility persist per user via useWidgetOrder/useHiddenWidgets.',
      'Every widget gets a move pad (arrows), hide button, and settings gear automatically from widgetSchema.',
      'Moves and hides are tracked as widget.use events — that data feeds the "bad default position" signals in Usage Learning → Digest.',
    ],
    tips: ['Adding a widget: register in widgets/widgetSchema.js, add a renderWidget case in Dashboard.js. Everything else is automatic.'],
  },
  {
    id: 'shopping-lists', cat: 'Core app', title: 'Shopping lists',
    what: 'The core feature — named lists of items with quantity, unit, price, category, icon, store and aisle.',
    how: [
      'Adding an item hits smart suggestions first: MDL fills price/size/icon before the user finishes typing.',
      'Items can be checked off, moved to staging, or completed into inventory.',
      'A store can be attached to a list so aisle sorting and deal matching work.',
    ],
    tips: ['Item names users type are harvested into the training queue as MDL candidates — review them in Usage Learning → Training.'],
  },
  {
    id: 'staging', cat: 'Core app', title: 'Staging area (unpack)',
    what: 'A holding zone between shopping and pantry — items you bought that need to be put away or split.',
    how: [
      'Moving a list item to staging copies it with storage-location guesses (fridge/freezer/pantry).',
      'Rotation suggestions tell the user what older stock to use first — generated server-side, best-effort.',
      'Completing staging writes into inventory/items — the funnel endpoint tracks dashboard → staging → pantry flow.',
    ],
    tips: ['Every staged item name, store and category is enqueued into the training queue (learning source).'],
  },
  {
    id: 'pantry', cat: 'Core app', title: 'Pantry / home inventory',
    what: 'What the user owns — tracked quantities, storage locations, expiration dates.',
    how: [
      'Items arrive from staging or manual entry; expiration service flags expiring stock.',
      'ntfy expiry alerts fire when items near their dates (per-user topic + type toggles).',
    ],
    tips: [],
  },
  {
    id: 'recipes', cat: 'Core app', title: 'Recipes & import',
    what: 'Recipe browser plus universal import — paste a URL from supported sites and ingredients auto-parse.',
    how: [
      'Imported ingredients can be sent to a shopping list in one step.',
      'Site-specific importers exist for Food Network, AllRecipes, etc.',
    ],
    tips: [],
  },
  {
    id: 'statistics', cat: 'Core app', title: 'Statistics page',
    what: 'User-facing analytics about their own shopping — spend, item counts, category mix.',
    how: ['Separate from admin Usage Learning — this reads the user\'s own shopping data, not behavior events.'],
    tips: [],
  },
  {
    id: 'xp', cat: 'Core app', title: 'XP & leveling',
    what: 'Gamification — actions grant XP, levels unlock cosmetics and perks.',
    how: ['XP events server-side (/api/xp); the Leveling widget shows progress on the dashboard.'],
    tips: [],
  },
  {
    id: 'budget', cat: 'Core app', title: 'Budget tracker',
    what: 'Sidebar widget tracking spend vs budget per list/trip.',
    how: ['Reads item prices (learned or manual); flags over-budget states.'],
    tips: [],
  },

  // ---- Personalization ---------------------------------------------------
  {
    id: 'mdl', cat: 'Personalization', title: 'MDL — Master Data Learning',
    what: 'The app\'s learned vocabulary: item names, units, store names, categories, aisle layouts, price baselines.',
    how: [
      'mdl_custom_terms holds learned terms: pending → approved → rejected. Approved terms appear globally in pickers/autofill.',
      'product_master_data holds per-item price baselines fed by the price-training pipeline.',
      'Every MDL write goes through the training queue — nothing writes directly.',
    ],
    tips: ['The MDL ↔ Learning card in Digest shows who teaches MDL and which terms actually get used.'],
  },
  {
    id: 'price-training', cat: 'Personalization', title: 'Price training',
    what: 'Learns what items should cost — pending prices get reviewed, outliers quarantined.',
    how: [
      'price_history_pending holds candidates; approve → averages flow into product_master_data via approve-to-mdl.',
      'Outlier detection flags prices far outside the learned range for manual review.',
      'Pending count appears in the Training view stats so it\'s reviewed alongside other pipelines.',
    ],
    tips: ['Existing pipeline — /api/admin/training/prices/* and /api/admin/price-training/*.'],
  },
  {
    id: 'feature-flags', cat: 'Personalization', title: 'Feature flags & limits',
    what: 'Unified feature gating — every feature has a lifecycle state, tier requirement and optional per-user/group overrides. Managed right here in the wiki Flags tab.',
    how: [
      'States: disabled (off for everyone), admin_testing (admins only), beta (admins + testers), live (everyone at tier), premium (tier-gated), deprecated (admins only, sunsetting).',
      'Overrides grant or deny a flag to a specific user or group (admins, beta_testers, premium_users, free_users, guests) — deny beats allow, overrides beat the state gate.',
      'Premium setup is one checkbox + a tier select; premium_config holds extra settings.',
      'requireFeature(key) middleware enforces flags server-side; every change writes to the audit log.',
      'Every wiki entry auto-syncs to a flag row — the registry in services/featureRegistry.js.',
    ],
    tips: ['Flip a wiki entry to admin_testing to preview work-in-progress without hiding the docs.', 'Overrides work even while a flag is disabled — grant access to one user for live debugging.'],
  },
  {
    id: 'cosmetics', cat: 'Personalization', title: 'Cosmetics & themes',
    what: 'Unlockable visual customization — themes, icons, sounds tied to XP/purchases.',
    how: ['/api/cosmetics routes; element sound bindings map UI elements to sounds (migration 111).'],
    tips: [],
  },
  {
    id: 'quick-login', cat: 'Personalization', title: 'Quick login & pin pads',
    what: 'Fast re-entry: pin pads, glyph pads, quick secrets — several modes across migrations 102–110.',
    how: ['Configurable per deployment; reshuffle modes prevent shoulder-surfing.'],
    tips: [],
  },

  // ---- Deals & ads --------------------------------------------------------
  {
    id: 'store-locations', cat: 'Deals & ads', title: 'Store locations',
    what: 'Real stores with city/state/GPS — the backbone of deals, aisles and weekly ads.',
    how: [
      'store_locations: name, chain, address, city, state, zip, lat/lng, verified flag.',
      'Nearby lookup uses Haversine on the user\'s position (/api/deals nearby).',
    ],
    tips: [],
  },
  {
    id: 'store-deals', cat: 'Deals & ads', title: 'Store deals & coupons',
    what: 'Per-store sale items (original/sale price, savings, unit, category, validity) plus digital coupons users clip.',
    how: [
      'store_deals powers deal matching against shopping lists.',
      'digital_coupons + user_coupons form the coupon wallet.',
    ],
    tips: [],
  },
  {
    id: 'weekly-ads', cat: 'Deals & ads', title: 'Weekly ads (flyers)',
    what: 'Store flyers with week_start/week_end windows and scraped item data.',
    how: [
      '/api/deals/weekly-ads returns this week\'s flyers filtered to the user\'s region (user_deal_prefs).',
      'Scraped flyer items feed the deals harvester → training queue → MDL terms.',
    ],
    tips: ['Region/state prefs live in user_deal_prefs (migration 133) — set per user or via the Deals widget settings.'],
  },
  {
    id: 'deals-widget', cat: 'Deals & ads', title: 'Deals & Weekly Ads widget',
    what: 'Dashboard widget showing personalized deals ranked by learned interest.',
    how: [
      '/api/deals/for-you scores each deal: followed-store boost + learned category/store boosts + savings.',
      'Every view/expand/click emits deal.view/deal.click — the events that make ranking smarter.',
      'Violet "learned" badge appears once learning data is boosting results.',
      'Settings gear: state, city, max deals, weekly-ads toggle.',
    ],
    tips: ['The "weekly-deals" capability card in Digest tracks readiness: 5+ deal views per user + region set.'],
  },

  // ---- Beta program -------------------------------------------------------
  {
    id: 'beta-pins', cat: 'Beta program', title: 'Beta pins',
    what: 'Testers pin notes onto live elements — bug reports anchored to exactly what they saw.',
    how: [
      'Pin = note + severity + element label + page path + status (open → in_progress → fixed/hidden/removed).',
      'The pins tab in the viewer: search, funnel filters, bulk actions, per-page groups, .md export.',
      'Admin pins render with an amber dot + badge so testers\' vs admin notes are instantly distinct.',
      'Pin quota limits non-admin pins per page.',
    ],
    tips: ['Pin lifecycle events are a good learning source — consider tracking pin.create/pin.vote.'],
  },
  {
    id: 'beta-viewer', cat: 'Beta program', title: 'Beta / Admin viewer',
    what: 'The floating panel bundling pins, ideas, submissions, polls, history and chat.',
    how: [
      'Tester variant: their pins, polls, submissions, chat. Admin variant adds ideas board + admin history.',
      'Onboarding tours replay from the ? button — admin and tester variants differ.',
    ],
    tips: [],
  },
  {
    id: 'btcs', cat: 'Beta program', title: 'BTCS chat',
    what: 'Beta tester chat system — rooms, messages, moderation.',
    how: ['Separate float panel on the rail (BtcsFloatPanel); backend under /api/beta.'],
    tips: [],
  },
  {
    id: 'beta-backup', cat: 'Beta program', title: 'Beta backup & export',
    what: 'Full beta-program data export/restore — polls, pins, feedback, messages.',
    how: ['/api/beta/admin/backup endpoints; restore accepts large JSON payloads (250mb body limit).'],
    tips: [],
  },

  // ---- Usage learning ------------------------------------------------------
  {
    id: 'learning-pipeline', cat: 'Usage learning', title: 'Event pipeline',
    what: 'How behavior events get from the user\'s browser into analytics.',
    how: [
      'Client: events buffer in localStorage, batch every 15s/25 events, flush on hide/unload, requeue on failure.',
      'Server gates in order: global toggle → user opt-out → group gates → sampling → disabled kinds → payload strip → 2KB cap.',
      'Rate limits shed passive kinds first, then drop — the app can\'t be hurt by tracking volume.',
      'Nightly rollup aggregates to user_learning_daily; passive raw rows purge after 3 days.',
    ],
    tips: ['Controls → Learning health shows live ingest/shed rates + table size.'],
  },
  {
    id: 'learning-digest', cat: 'Usage learning', title: 'Digest view',
    what: 'The "so what" view: what each data area will unlock and how close it is.',
    how: [
      'Progress cards per capability with collecting → warming → ready status and per-user readiness counts.',
      'Ready cards get an Enable now button — enabling records in learning_settings.unlocks (audited).',
      'Also houses daily trend, feature adoption, retention cohorts, "what the data says" recommendations, and MDL ↔ learning cross-stats.',
    ],
    tips: ['When a capability crosses ready, admins get an ntfy push automatically.'],
  },
  {
    id: 'learning-analytics', cat: 'Usage learning', title: 'Analytics view',
    what: 'The deep data view: stats cards, 7×24 heatmap, funnel, widget usage, error correlation, timeline.',
    how: [
      'Heatmap renders events in each user\'s own timezone.',
      'Error correlation joins each api.error to the previous tracked action — bug reports pre-diagnosed.',
      'JSON export + full-text search over filtered events.',
    ],
    tips: [],
  },
  {
    id: 'learning-users', cat: 'Usage learning', title: 'Users & Beta cohort views',
    what: 'Per-user rollups with drill-in learned profiles, plus the merged beta-tester cohort.',
    how: [
      'User cards: events, kinds, last seen, badges. Drill in for learned profile + data maturity (sessions, avg length, contributing purposes).',
      'Cohort view: combined heatmap, per-tester breakdown — answers "are testers active?"',
    ],
    tips: ['insightsForUser(userId) and isUserProbablyActive(userId, tz) are the backend hooks other features should call.'],
  },
  {
    id: 'training-queue', cat: 'Usage learning', title: 'Training view & queue',
    what: 'The uncorruptable training pipeline — every source\'s candidates wait for review.',
    how: [
      'Sources: deals (store/item/category terms + flyer items), learning (searches, staged items, deal views), mdl (user suggestions), price (existing pipeline).',
      'Approve/reject one-by-one or bulk-select up to 200. Auto-approve exists but flows through the same validator.',
      'Per-source rules: auto_approve, min_confidence, max_pending, harvest cadence (off/daily/weekly).',
      'Harvest buttons run a source\'s scanner now; cadence runs it on schedule.',
    ],
    tips: ['Keep max_pending bounded — a runaway pipeline pauses instead of flooding you.'],
  },
  {
    id: 'learning-controls', cat: 'Usage learning', title: 'Controls view',
    what: 'Every tracking switch in one place.',
    how: [
      'Global toggle, payload storage, per-group gates (admins/beta/users), sampling (100/50/25/10%), retention window.',
      'Per-feature kind groups — disable whole prefixes (widget.*, api.*) at once.',
      'Personal opt-out ("track my own activity") and the full admin audit log.',
      'Learning health card: live ingest/shed rates, queue depth, table size, last rollup + Run rollup now.',
    ],
    tips: [],
  },
  {
    id: 'learning-guide', cat: 'Usage learning', title: 'Guide view',
    what: 'The data dictionary inside the learning panel — every event kind explained with live counts.',
    how: [
      'Each kind: what\'s collected, payload fields, what it powers, thresholds, consumers, volume notes.',
      'Data quality card: raw rows, users, empty/truncated payload share — can you trust the digest.',
      'Pipeline notes document batching, gates, rate limits, rollups.',
    ],
    tips: ['Show this view to anyone asking "what do you even track?"'],
  },

  // ---- Admin tools ---------------------------------------------------------
  {
    id: 'admin-rail', cat: 'Admin tools', title: 'Admin rail & float panels',
    what: 'The right-edge icon rail hosting draggable, minimizable admin windows.',
    how: [
      'Panels: Beta viewer, BTCS chat, MDL trainer, Usage Learning, this wiki.',
      'Panels render in a portal above the app — drag by title bar, minimize or close freely.',
      'The admin right-click menu (AdminContextPanel) opens every panel too.',
    ],
    tips: ['New panel pattern: clone the float-panel shell, add a rail button, listen for a beta:open* window event.'],
  },
  {
    id: 'context-panel', cat: 'Admin tools', title: 'Admin context menu',
    what: 'Right-click menu for admins — quick actions, panel shortcuts, inspect tools.',
    how: ['Dispatches beta:open* window events the rail listens for — adding a panel means adding a menu item.'],
    tips: [],
  },
  {
    id: 'ntfy', cat: 'Admin tools', title: 'ntfy notifications',
    what: 'Push notifications via ntfy.sh — per-user topics and one admin topic.',
    how: [
      'Types are opt-out per user (expiry alerts, learning unlocks, etc.).',
      'The learning unlock watcher pushes admins when a capability crosses ready.',
      'Everything is fire-and-forget — ntfy failures never break requests.',
    ],
    tips: ['notifyUser(userId, type, title, message) / notifyAdmin(type, title, message) / notifyUsers(...).'],
  },
  {
    id: 'error-log', cat: 'Admin tools', title: 'Error log & app errors',
    what: 'Server error tracking (migration 117) plus learning api.error correlation.',
    how: [
      'app_error_log captures server-side failures.',
      'learning api.error events attach the user action that preceded each failure.',
    ],
    tips: [],
  },
  {
    id: 'ip-guard', cat: 'Admin tools', title: 'IP bans & probe guard',
    what: 'Security layer — banned IPs, bot-probe detection, endpoint scan counting.',
    how: ['ipGuard middleware: banMiddleware, probeGuard, notFoundGuard on unknown /api paths (migration 104).'],
    tips: [],
  },
  {
    id: 'git-panel', cat: 'Admin tools', title: 'Git integration',
    what: 'In-app git status/commit/deploy tooling under /api/admin/git.',
    how: ['Powers the update-server.sh deploy flow from inside the admin UI.'],
    tips: [],
  },
  {
    id: 'audit-log', cat: 'Admin tools', title: 'Admin audit log',
    what: 'learning_admin_audit records every settings change, data purge, unlock, harvest and rules update.',
    how: ['Visible at the bottom of Controls view — who did what and when, with JSON detail.'],
    tips: [],
  },
];
