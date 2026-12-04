require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');

const authRoutes = require('./routes/auth');
const shoppingRoutes = require('./routes/shopping');
const itemsRoutes = require('./routes/items');
const suggestionsRoutes = require('./routes/suggestions');
const inventoryRoutes = require('./routes/inventory_enhanced');
const stagingRoutes = require('./routes/staging');
const categoriesRoutes = require('./routes/categories');
const recipesRoutes = require('./routes/recipes');
const pantryRoutes = require('./routes/pantry');
const imagesRoutes = require('./routes/images');
const systemRoutes = require('./routes/system');
const cosmeticsRoutes = require('./routes/cosmetics');
const xpRoutes = require('./routes/xp');
const expirationRoutes = require('./routes/expiration');
const storesRoutes = require('./routes/stores');
const dealsRoutes = require('./routes/deals');
const gitRoutes = require('./routes/git');
const aiAppsRoutes = require('./routes/aiApps');
const subscriptionRoutes = require('./routes/subscription');
const featuresRoutes = require('./routes/features');
const usersRoutes = require('./routes/users');
const fingerprintsRoutes = require('./routes/fingerprints');
const versionRoutes = require('./routes/version');
const soundsRoutes = require('./routes/sounds');
const mdlRoutes = require('./routes/mdl');
const adminTrainingRoutes = require('./routes/admin/training');
const priceTrainingRoutes = require('./routes/admin/priceTraining');
const priceTrendsRoutes = require('./routes/priceTrends');
const betaTestingRoutes = require('./routes/betaTesting');
const betaFeedbackRoutes = require('./routes/betaFeedback');
const betaPinsRoutes = require('./routes/betaPins');
const betaPollsRoutes = require('./routes/betaPolls');
const betaIdeasRoutes = require('./routes/betaIdeas');
const betaMessagesRoutes = require('./routes/betaMessages');
const layoutsRoutes = require('./routes/layouts');
const aveRoutes = require('../routes/ave');
const storageRoutes = require('../routes/storage');
const sidebarRoutes = require('../routes/sidebar');
const householdRoutes = require('./routes/household');
const changelogRoutes = require('./routes/changelog');
const notificationsRoutes = require('./routes/notifications');
const ntfyRoutes = require('./routes/ntfy');
const priceReviewRoutes = require('./routes/priceReview');
const spicesRoutes = require('./routes/spices');
const plateRoutes = require('./routes/plate');

const app = express();
const PORT = process.env.PORT || 3007;

// Trust proxy for rate limiting behind reverse proxy
app.set('trust proxy', 1);

app.use(helmet());

// CORS — the frontend calls /api same-origin through the nginx proxy, so
// browsers need no cross-origin access at all. A strict allowlist blocks
// malicious cross-origin fetches (CSRF-by-XHR, token exfil attempts) while
// origin-less requests (curl, server-to-server, same-origin navs) pass.
// Extra origins (tunnel hostnames, LAN IPs) via CORS_ORIGINS="a,b".
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',').map((s) => s.trim()).filter(Boolean);
if (allowedOrigins.length === 0) {
  allowedOrigins.push(
    'https://listzy.app',
    'http://localhost:3000', 'http://localhost:3006',
    'http://127.0.0.1:3000', 'http://127.0.0.1:3006'
  );
}
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin)),
}));

// Restore uploads are full-DB JSON dumps — way past the global 5mb cap.
// This parser runs first; the global one skips already-parsed bodies.
app.use('/api/beta/admin/backup/restore', express.json({ limit: '250mb' }));
app.use(express.json({ limit: '5mb' }));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5000, // Allow 5000 requests per 15 minutes (333/min, 5.5/sec) - enough for rapid item adding
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
});

// Credential endpoints get a much tighter bucket — 30 failed attempts per
// 15 min per IP makes password spraying pointless, while successful
// logins/registers never count against the user (skipSuccessfulRequests).
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  skipSuccessfulRequests: true,
  message: 'Too many login attempts from this IP, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/api/', limiter);
app.use('/api/auth', authLimiter);

// Brute-force / bot guard — banned IPs get 403 on every API path, exploit
// probes (/.env, wp-admin, .php, cmd=…) are banned instantly, and unknown
// /api paths count toward the ban threshold.
const ipGuard = require('./services/ipGuard');
app.use('/api/', ipGuard.banMiddleware);
app.use('/api/', ipGuard.probeGuard);

app.use('/api/auth', authRoutes);
app.use('/api/auth/quick-login', require('./routes/quickLogin'));
app.use('/api/shopping', shoppingRoutes);
app.use('/api/items', itemsRoutes);
app.use('/api/suggestions', suggestionsRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/staging', stagingRoutes);
app.use('/api/categories', categoriesRoutes);
app.use('/api/recipes', recipesRoutes);
app.use('/api/pantry', pantryRoutes);
app.use('/api/images', imagesRoutes);
app.use('/api/system', systemRoutes);
app.use('/api/cosmetics', cosmeticsRoutes);
app.use('/api/xp', xpRoutes);
app.use('/api/expiration', expirationRoutes);
app.use('/api/stores', storesRoutes);
app.use('/api/deals', dealsRoutes);
app.use('/api/admin/git', gitRoutes);
app.use('/api/admin/ai-apps', aiAppsRoutes);
app.use('/api/subscription', subscriptionRoutes);
app.use('/api/features', featuresRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/fingerprints', fingerprintsRoutes);
app.use('/api/version', versionRoutes);
app.use('/api/sounds', soundsRoutes);
app.use('/api/mdl', mdlRoutes);
app.use('/api/admin/training', adminTrainingRoutes);
app.use('/api/admin/price-training', priceTrainingRoutes);
app.use('/api/price-trends', priceTrendsRoutes);
app.use('/api/beta', betaTestingRoutes);
app.use('/api/beta/feedback', betaFeedbackRoutes);
app.use('/api/beta/pins', betaPinsRoutes);
app.use('/api/beta/polls', betaPollsRoutes);
app.use('/api/beta/messages', betaMessagesRoutes);
app.use('/api/beta/ideas', betaIdeasRoutes);
app.use('/api/layouts', layoutsRoutes);
app.use('/api/ave', aveRoutes);
app.use('/api/admin/storage', storageRoutes);

// Serve uploaded files — storage.js writes to ../../storage/{category}
app.use('/storage', express.static(path.join(__dirname, '../../storage'), {
  maxAge: '30d',
  immutable: true
}));

// Sound uploads — sounds.js writes to ../public/sounds. These files were
// stored on disk but never routed, which is why every sound 404'd.
app.use('/sounds', express.static(path.join(__dirname, '../public/sounds'), {
  maxAge: '30d',
  immutable: true
}));
app.use('/api/sidebar', sidebarRoutes);
app.use('/api/household', householdRoutes);
app.use('/api/changelog', changelogRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/ntfy', ntfyRoutes);
app.use('/api/price-review', priceReviewRoutes);
app.use('/api/spices', spicesRoutes);
app.use('/api/plate', plateRoutes);
app.use('/api/admin/security', require('./routes/security'));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api/learning', require('./routes/learning'));
app.use('/api/element-controls', require('./routes/elementControls'));
app.use('/api/zones', require('./routes/zones'));
app.use('/api/training', require('./routes/training'));
require('./services/learningRollup').start();

// These must mount BEFORE the notFoundGuard catch-all — anything after it 404s.
app.use('/api/errors', require('./routes/errors'));
app.use('/api/backup', require('./routes/selfBackup'));

// Unknown /api path — counts toward the scan ban (bots probing random
// endpoints rack up failures fast; one legit typo won't).
app.use('/api', ipGuard.notFoundGuard);

app.use((err, req, res, next) => {
  console.error('Error:', err);
  // Feed the admin diagnostics log — "what caused the problem" next to
  // the save points in the BTCS recovery panel.
  try { require('./services/errorLog').recordRouteError(err, req); } catch { /* never break the error handler */ }
  res.status(500).json({ error: 'Internal server error' });
});

// Run migrations on startup — shared tracked runner auto-scans
// backend/migrations/*.sql; each file runs exactly once and is recorded in
// schema_migrations (see src/database/runMigrations.js).
const { runMigrations: runTrackedMigrations } = require('./database/runMigrations');
const runMigrations = () => runTrackedMigrations();
const server = app.listen(PORT, '0.0.0.0', async () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);

  // Run migrations after server starts
  await runMigrations();

  // Feature wiki → flag registry sync: every wiki entry gets a flag row so
  // every documented feature is flaggable. Runs after migrations so the
  // state/wiki_key columns exist.
  try {
    const { syncWikiFlags } = require('./services/featureRegistry');
    const result = await syncWikiFlags(require('./database/db'));
    if (result.created || result.linked) {
      console.log(`Feature registry sync: ${result.created} flags created, ${result.linked} linked to wiki entries`);
    }
  } catch (error) {
    console.error('❌ Feature registry sync failed:', error.message);
  }

  // Restore active IP bans written before the last restart
  ipGuard.loadBans();

  // Daily MDL training-data backups (first run ~30s after boot)
  try {
    require('./services/mdlBackup').startDailyBackup();
  } catch (error) {
    console.error('❌ Failed to start MDL backup service:', error.message);
  }

  // Beta program auto-backups — interval/dir from beta_backup_settings
  try {
    require('./services/betaBackup').startScheduler();
  } catch (error) {
    console.error('❌ Failed to start beta backup scheduler:', error.message);
  }

  // Process-level crash capture → app_error_log
  try {
    require('./services/errorLog').installProcessHooks();
  } catch (error) {
    console.error('❌ Failed to install error hooks:', error.message);
  }

  // Initialize auto-updater (non-blocking, runs in background)
  if (process.env.NODE_ENV === 'production') {
    setImmediate(async () => {
      try {
        const autoUpdater = require('./services/autoUpdaterSimple');
        await autoUpdater.initialize();
        console.log('✅ Auto-updater initialized');
      } catch (error) {
        console.error('❌ Failed to initialize auto-updater:', error.message);
      }
    });
  } else {
    console.log('ℹ️  Auto-updater disabled in development mode');
  }
});

// Slow-request hardening — keepAlive stays above nginx's proxy idle (60s)
// so the proxy wins the close race; headers/request timeouts kill stalled
// connections that would otherwise pin a worker (slowloris-style).
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 60_000;
