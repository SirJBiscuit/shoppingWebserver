// Shared helpers for the admin layout-zone overlay — active-flag store (same
// pattern as pinLayer's tick), colors, rect<->fraction math, and the
// element-capture walk that records which selectors live inside a drawn zone.
import { useEffect, useState } from 'react';
import { selectorFor } from './pinLayer';

let zonesActiveFlag = false;
const listeners = new Set();
export const setZonesActive = (v) => {
  zonesActiveFlag = !!v;
  listeners.forEach((fn) => fn(zonesActiveFlag));
};
export const useZonesActive = () => {
  const [v, setV] = useState(zonesActiveFlag);
  useEffect(() => {
    const fn = (nv) => setV(nv);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  return v;
};

export const ZONE_COLORS = {
  cyan:    { border: 'rgba(34,211,238,0.9)',   fill: 'rgba(34,211,238,0.10)',   chip: 'bg-cyan-500' },
  violet:  { border: 'rgba(167,139,250,0.9)',  fill: 'rgba(167,139,250,0.10)',  chip: 'bg-violet-500' },
  amber:   { border: 'rgba(251,191,36,0.9)',   fill: 'rgba(251,191,36,0.10)',   fill2: 'rgba(251,191,36,0.14)', chip: 'bg-amber-500' },
  emerald: { border: 'rgba(52,211,153,0.9)',   fill: 'rgba(52,211,153,0.10)',   chip: 'bg-emerald-500' },
  rose:    { border: 'rgba(251,113,133,0.9)',  fill: 'rgba(251,113,133,0.10)',  chip: 'bg-rose-500' },
  blue:    { border: 'rgba(96,165,250,0.9)',   fill: 'rgba(96,165,250,0.10)',   chip: 'bg-blue-500' },
  orange:  { border: 'rgba(251,146,60,0.9)',   fill: 'rgba(251,146,60,0.10)',   chip: 'bg-orange-500' },
  fuchsia: { border: 'rgba(232,121,249,0.9)',  fill: 'rgba(232,121,249,0.10)',  chip: 'bg-fuchsia-500' },
};
export const ZONE_COLOR_KEYS = Object.keys(ZONE_COLORS);

export const toFrac = (pxRect) => ({
  x: pxRect.x / window.innerWidth,
  y: pxRect.y / window.innerHeight,
  w: pxRect.w / window.innerWidth,
  h: pxRect.h / window.innerHeight,
});
export const toPx = (fracRect) => ({
  x: (fracRect?.x || 0) * window.innerWidth,
  y: (fracRect?.y || 0) * window.innerHeight,
  w: (fracRect?.w || 0) * window.innerWidth,
  h: (fracRect?.h || 0) * window.innerHeight,
});

// Elements that count as "content" for zone capture — skip pure layout shells
// and the overlay's own nodes.
const SKIP_TAGS = new Set(['html', 'body', 'script', 'style', 'svg', 'path', 'br', 'hr']);
export const captureElementsInRect = (rect, ownRoot) => {
  const out = [];
  const seen = new Set();
  const els = document.querySelectorAll('button, a, input, select, textarea, [role="button"], [data-widget], h1, h2, h3, img, [data-zone-capture]');
  for (const el of els) {
    if (out.length >= 60) break;
    if (ownRoot && ownRoot.contains(el)) continue;
    if (SKIP_TAGS.has(el.tagName.toLowerCase())) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 12 || r.height < 12) continue;
    // Element counts as inside when its center falls in the zone rect.
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (cx < rect.x || cx > rect.x + rect.w || cy < rect.y || cy > rect.y + rect.h) continue;
    const sel = selectorFor(el);
    if (!sel || seen.has(sel)) continue;
    seen.add(sel);
    out.push(sel);
  }
  return out;
};

// Live-translate captured elements by a px shift (apply-layout preview).
export const applyZoneShift = (zone) => {
  const shift = zone?.shift || { dx: 0, dy: 0 };
  for (const sel of zone?.element_selectors || []) {
    try {
      document.querySelectorAll(sel).forEach((el) => {
        el.style.transform = `translate(${shift.dx}px, ${shift.dy}px)`;
        el.setAttribute('data-zone-shifted', String(zone.id));
      });
    } catch { /* stale selector */ }
  }
};
export const clearZoneShift = (zone) => {
  document.querySelectorAll(`[data-zone-shifted="${zone.id}"]`).forEach((el) => {
    el.style.transform = '';
    el.removeAttribute('data-zone-shifted');
  });
};
