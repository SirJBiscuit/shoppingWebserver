import api, { onApiError } from './api';

/**
 * Learning DataStorage — client side of the user-learning event store.
 *
 * track(kind, data) buffers events in localStorage and flushes them to
 * POST /api/learning/events in small batches — the backend aggregates them
 * into per-user patterns (active hours, day-of-week habits, frequency).
 * startLearning() adds an activity heartbeat so the system learns when the
 * user is actually around without any manual input.
 */

const QUEUE_KEY = 'learningQueue';
const FLUSH_MS = 15000;
const BATCH_MAX = 25;

let queue = [];
try { queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { queue = []; }
let flushTimer = null;
let started = false;
let sessionStart = 0;

const persist = () => {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-100))); } catch { /* private mode */ }
};

export const flush = async () => {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (!queue.length || !localStorage.getItem('token')) return;
  const batch = queue.splice(0, 50);
  try {
    await api.post('/learning/events', {
      events: batch,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    persist();
  } catch {
    queue.unshift(...batch.slice(0, BATCH_MAX)); // keep most recent on failure
    persist();
  }
};

let lastAction = null;

export const track = (kind, data = {}) => {
  if (!localStorage.getItem('token')) return;
  lastAction = { kind, data, ts: new Date().toISOString() };
  queue.push({ kind: String(kind).slice(0, 40), data });
  persist();
  if (queue.length >= BATCH_MAX) { flush(); return; }
  if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
};

// The most recent tracked action — errorReporter attaches it (when the
// error-watch unlock is on) so crash reports carry what preceded them.
export const getLastAction = () => lastAction;

export const trackClick = (target, data = {}) => track('ui.click', { target, ...data });
export const trackFeature = (feature, data = {}) => track('feature.use', { feature, ...data });
export const trackWidget = (widgetId, action, data = {}) => track('widget.use', { widgetId, action, ...data });

export const fetchSummary = async () => (await api.get('/learning/summary')).data;
export const fetchEvents = (kind, limit = 50) => api.get('/learning/events', { params: { kind, limit } }).then((r) => r.data);
export const clearLearning = (kind) => api.delete('/learning/events', { params: kind ? { kind } : {} }).then((r) => r.data);

// ---- activity heartbeat ----------------------------------------------------
let lastPing = 0;
const heartbeat = () => {
  if (document.visibilityState !== 'visible') return;
  if (Date.now() - lastPing < 3 * 60 * 1000) return;
  lastPing = Date.now();
  track('app.active');
};

export const startLearning = () => {
  if (started) return;
  started = true;
  onApiError((info) => track('api.error', info));
  sessionStart = Date.now();
  track('session.start');
  heartbeat();
  setInterval(heartbeat, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (sessionStart) track('session.end', { durMin: Math.round((Date.now() - sessionStart) / 60000) });
      flush();
    } else {
      sessionStart = Date.now();
      track('session.start');
      heartbeat();
    }
  });
  window.addEventListener('beforeunload', () => { flush(); });
};

// ---- pattern helpers -------------------------------------------------------
// Longest contiguous run of "active" hours (count >= 20% of peak) on a
// circular 24h histogram → { from, to } minutes-of-day, or null.
export const activeWindowFromHours = (hours) => {
  const counts = Array.from({ length: 24 }, (_, h) => hours[String(h)] || 0);
  const peak = Math.max(...counts);
  if (peak < 3) return null;
  const on = new Set();
  counts.forEach((c, h) => { if (c >= Math.max(2, peak * 0.2)) on.add(h); });
  if (on.size === 24) return { from: 0, to: 1440 };
  let best = null;
  for (let start = 0; start < 24; start += 1) {
    if (!on.has(start) || on.has((start + 23) % 24)) continue;
    let end = start;
    while (on.has((end + 1) % 24) && end !== (start + 23) % 24) end = (end + 1) % 24;
    const len = (end - start + 25) % 24 || 24;
    if (!best || len > best.len) best = { start, end, len };
  }
  return best ? { from: best.start * 60, to: ((best.end + 1) % 24) * 60 || 1440 } : null;
};
