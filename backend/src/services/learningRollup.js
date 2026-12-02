const db = require('../database/db');
const ntfy = require('./ntfyService');
const insights = require('./learningInsights');
const { HARVESTERS } = require('./trainingHarvest');

// ============================================================================
// Learning rollup + maintenance scheduler — the scale backbone.
//
// Every 30 minutes:
//   1. Roll yesterday + today's raw events into user_learning_daily so admin
//      analytics read compact aggregates instead of scanning raw rows.
//   2. Smart purge: passive kinds (heartbeats, page views, sessions) lose raw
//      rows after PASSIVE_RAW_DAYS — their value lives in aggregates — while
//      action kinds keep the full configured retention window.
//   3. Scheduled harvest: each training source with a cadence runs its
//      harvester (dedupe + max_pending bounds keep this safe).
//   4. Unlock watch: when a capability crosses to 'ready', notify admins via
//      ntfy once — the Digest card then offers "Enable now".
// ============================================================================

const PASSIVE_KINDS = ['app.active', 'session.start', 'session.end', 'app.page'];
const PASSIVE_RAW_DAYS = 3;

let lastRun = null;
let lastResult = null;

const rollupDay = async (day) => {
  const r = await db.query(
    `INSERT INTO user_learning_daily (user_id, day, kind, events)
     SELECT user_id, created_at::date AS day, kind, COUNT(*)::int
     FROM user_learning_events
     WHERE created_at::date = $1::date
     GROUP BY user_id, day, kind
     ON CONFLICT (user_id, day, kind) DO UPDATE SET events = EXCLUDED.events`,
    [day]
  );
  return r.rowCount;
};

const smartPurge = async (retentionDays) => {
  const p = await db.query(
    `DELETE FROM user_learning_events
     WHERE kind = ANY($1::text[]) AND created_at < NOW() - ($2::int * INTERVAL '1 day')`,
    [PASSIVE_KINDS, PASSIVE_RAW_DAYS]
  );
  const a = await db.query(
    `DELETE FROM user_learning_events
     WHERE created_at < NOW() - ($1::int * INTERVAL '1 day')`,
    [Math.min(Math.max(retentionDays || 90, 1), 365)]
  );
  return { passivePurged: p.rowCount, expiredPurged: a.rowCount };
};

// Each source with a cadence runs its harvester when due.
const checkHarvest = async () => {
  const rules = await db.query(
    "SELECT source, harvest_cadence, last_harvest_at FROM training_rules WHERE harvest_cadence IN ('daily','weekly')"
  );
  const ran = [];
  for (const r of rules.rows) {
    const harvest = HARVESTERS[r.source];
    if (!harvest) continue;
    const dueMs = r.last_harvest_at ? Date.now() - new Date(r.last_harvest_at).getTime() : Infinity;
    const needMs = r.harvest_cadence === 'daily' ? 20 * 3600000 : 6.5 * 24 * 3600000;
    if (dueMs < needMs) continue;
    try {
      const result = await harvest();
      await db.query('UPDATE training_rules SET last_harvest_at = NOW() WHERE source = $1', [r.source]);
      ran.push({ source: r.source, ...result });
    } catch (e) {
      console.error(`Scheduled harvest failed for ${r.source}:`, e.message);
    }
  }
  return ran;
};

// Notify admins once when a capability first crosses to 'ready'.
const checkUnlocks = async () => {
  const settings = (await db.query('SELECT unlocks FROM learning_settings WHERE id = TRUE')).rows[0] || {};
  const unlocks = settings.unlocks || {};
  const progress = await insights.purposeProgress(30);
  const newlyReady = progress.filter((p) => p.status === 'ready' && !unlocks[p.id]?.notified);
  if (!newlyReady.length) return [];
  for (const p of newlyReady) {
    unlocks[p.id] = { ...(unlocks[p.id] || {}), notified: true };
    await ntfy.notifyAdmin(
      'learning.unlock',
      `Capability ready: ${p.label}`,
      `${p.unlock}\n\nEnable it from Admin → Usage Learning → Digest.`,
      { tags: 'chart_with_upwards_trend', priority: 3 }
    );
  }
  await db.query('UPDATE learning_settings SET unlocks = $1 WHERE id = TRUE', [JSON.stringify(unlocks)]);
  return newlyReady.map((p) => p.id);
};

const tick = async () => {
  const settings = (await db.query('SELECT retention_days FROM learning_settings WHERE id = TRUE')).rows[0] || {};
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const rolled = (await rollupDay(yesterday)) + (await rollupDay(today));
  const purge = await smartPurge(settings.retention_days);
  const harvested = await checkHarvest();
  const notified = await checkUnlocks();
  lastRun = new Date();
  lastResult = { rolled, ...purge, harvested, notified };
  return lastResult;
};

let started = false;
const start = () => {
  if (started) return;
  started = true;
  setInterval(() => tick().catch((e) => console.error('Learning rollup tick failed:', e.message)), 30 * 60000).unref();
  setTimeout(() => tick().catch((e) => console.error('Learning rollup boot tick failed:', e.message)), 90000).unref();
};

module.exports = { start, tick, rollupDay, getStatus: () => ({ lastRun, lastResult }) };
