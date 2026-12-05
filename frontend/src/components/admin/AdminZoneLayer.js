import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { X, Box, Trash2, Eye, EyeOff, Star, Save, RefreshCw, Layers, Sparkles, Rocket } from 'lucide-react';
import api from '../../services/api';
import { Portal } from '../../utils/autoPlacement';
import { track } from '../../services/learning';
import {
  useZonesActive, setZonesActive, ZONE_COLORS, ZONE_COLOR_KEYS, toFrac, toPx,
  captureElementsInRect, applyZoneShift, clearZoneShift,
} from '../../utils/zoneLayer';

const isAdminUser = () => {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return !!(u && (u.is_admin || u.isAdmin));
  } catch { return false; }
};

const MIN_PX = 24;

/**
 * AdminZoneLayer — layout-lab overlay. Admin draws zones over app regions,
 * names/colors/notes them, drags/resizes freely (zones may overlap). A zone
 * in apply-layout mode translates its captured elements live — assemble a
 * layout, then snapshot it as a Variant. Variants preview instantly and the
 * learning layer scores them (previews + favorites) for recommendations.
 * Pointer events throughout → mouse + touch + stylus all work.
 */
const AdminZoneLayer = () => {
  const active = useZonesActive();
  const location = useLocation();
  const page = location.pathname;

  const [zones, setZones] = useState([]);
  const [variants, setVariants] = useState([]);
  const [selected, setSelected] = useState(null);   // zone id
  const [tab, setTab] = useState('zones');           // zones | variants
  const [drawRect, setDrawRect] = useState(null);    // px rect while drawing
  const [drag, setDrag] = useState(null);            // {type:'move'|'resize', id, startX, startY, orig(px), moved}
  const [previewing, setPreviewing] = useState(null);// variant id + preview start ts
  const previewStart = useRef(null);
  const rootRef = useRef(null);
  const zoneCount = useRef(0);

  const isAdmin = isAdminUser();

  const load = useCallback(() => {
    if (!isAdmin) return;
    api.get('/zones', { params: { page_path: page } }).then((r) => {
      setZones(r.data?.zones || []);
      zoneCount.current = (r.data?.zones || []).length;
    }).catch(() => {});
    api.get('/zones/v/list', { params: { page_path: page } }).then((r) => setVariants(r.data?.variants || [])).catch(() => {});
  }, [page, isAdmin]);

  useEffect(() => { if (active && isAdmin) load(); }, [active, isAdmin, load]);

  // Drawer close + Escape both exit zone mode.
  useEffect(() => {
    const close = () => setZonesActive(false);
    const esc = (e) => { if (e.key === 'Escape') setZonesActive(false); };
    window.addEventListener('zones:close', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('zones:close', close); window.removeEventListener('keydown', esc); };
  }, []);

  // Re-apply saved shifts for apply_layout zones (admin-only preview state).
  useEffect(() => {
    if (!isAdmin) return;
    zones.filter((z) => z.apply_layout && (z.shift?.dx || z.shift?.dy)).forEach(applyZoneShift);
    return () => zones.filter((z) => z.apply_layout).forEach(clearZoneShift);
  }, [zones, isAdmin]);

  const saveZone = useCallback(async (z) => {
    await api.patch(`/zones/${z.id}`, z).catch(() => {});
  }, []);

  // ---------- zone drawing ----------
  const onOverlayDown = (e) => {
    if (e.target.closest('[data-zone-ui]')) return; // drawer/zone itself handles
    setDrawRect({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
    setSelected(null);
  };
  const onOverlayMove = (e) => {
    if (drawRect) {
      setDrawRect((r) => ({ ...r, w: e.clientX - r.x, h: e.clientY - r.y }));
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    setZones((zs) => zs.map((z) => {
      if (z.id !== drag.id) return z;
      const f = toFrac(drag.type === 'move'
        ? { x: drag.orig.x + dx, y: drag.orig.y + dy, w: drag.orig.w, h: drag.orig.h }
        : { x: drag.orig.x, y: drag.orig.y, w: Math.max(MIN_PX, drag.orig.w + dx), h: Math.max(MIN_PX, drag.orig.h + dy) });
      return { ...z, rect: f };
    }));
    // Apply-mode zones translate their captured elements live as they move.
    if (drag.type === 'move') {
      const z = zones.find((zz) => zz.id === drag.id);
      if (z?.apply_layout) {
        for (const sel of z.element_selectors || []) {
          try {
            document.querySelectorAll(sel).forEach((el) => {
              el.style.transform = `translate(${(z.shift?.dx || 0) + dx}px, ${(z.shift?.dy || 0) + dy}px)`;
              el.setAttribute('data-zone-shifted', String(z.id));
            });
          } catch { /* stale */ }
        }
      }
    }
  };
  const onOverlayUp = async (e) => {
    if (drawRect) {
      const r = { x: Math.min(drawRect.x, drawRect.x + drawRect.w), y: Math.min(drawRect.y, drawRect.y + drawRect.h), w: Math.abs(drawRect.w), h: Math.abs(drawRect.h) };
      setDrawRect(null);
      if (r.w < MIN_PX || r.h < MIN_PX) return;
      zoneCount.current += 1;
      const payload = {
        page_path: page,
        name: `Zone ${zoneCount.current}`,
        color: ZONE_COLOR_KEYS[zoneCount.current % ZONE_COLOR_KEYS.length],
        rect: toFrac(r),
        element_selectors: captureElementsInRect(r, rootRef.current),
      };
      const res = await api.post('/zones', payload).catch(() => null);
      if (res?.data) {
        setZones((zs) => [...zs, res.data]);
        setSelected(res.data.id);
        track('zone.create', { page, name: res.data.name, elements: payload.element_selectors.length });
      }
      return;
    }
    if (!drag) return;
    const z = zones.find((zz) => zz.id === drag.id);
    if (z) {
      const moved = Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) > 4;
      if (moved) {
        const patch = { rect: z.rect };
        if (drag.type === 'move' && z.apply_layout) {
          patch.shift = {
            dx: (z.shift?.dx || 0) + (e.clientX - drag.startX),
            dy: (z.shift?.dy || 0) + (e.clientY - drag.startY),
          };
          const saved = { ...z, shift: patch.shift };
          await saveZone({ ...z, ...patch });
          setZones((zs) => zs.map((zz) => (zz.id === z.id ? saved : zz)));
          track('zone.apply_move', { page, name: z.name, ...patch.shift });
        } else {
          await saveZone({ ...z, ...patch });
          track(drag.type === 'move' ? 'zone.move' : 'zone.resize', { page, name: z.name });
        }
      }
    }
    setDrag(null);
  };

  const startDrag = (e, z, type) => {
    e.stopPropagation();
    e.preventDefault();
    const px = toPx(z.rect);
    // LIVE zones re-capture their contents on every move — the DOM may have
    // re-rendered or shifted since the zone was drawn, leaving stale selectors.
    if (type === 'move' && z.apply_layout) {
      const fresh = captureElementsInRect(px, rootRef.current);
      if (fresh.length && JSON.stringify(fresh) !== JSON.stringify(z.element_selectors)) {
        z.element_selectors = fresh;
        setZones((zs) => zs.map((zz) => (zz.id === z.id ? { ...zz, element_selectors: fresh } : zz)));
        api.patch(`/zones/${z.id}`, { element_selectors: fresh }).catch(() => {});
      }
    }
    setDrag({ type, id: z.id, startX: e.clientX, startY: e.clientY, orig: px });
    setSelected(z.id);
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* ok */ }
  };

  // ---------- zone editor actions ----------
  const patchZone = async (id, patch, kind) => {
    setZones((zs) => zs.map((z) => (z.id === id ? { ...z, ...patch } : z)));
    await api.patch(`/zones/${id}`, patch).catch(() => {});
    if (kind) track(kind, { page, zone: id });
  };
  const removeZone = async (id) => {
    const z = zones.find((zz) => zz.id === id);
    if (z?.apply_layout) clearZoneShift(z);
    setZones((zs) => zs.filter((zz) => zz.id !== id));
    if (selected === id) setSelected(null);
    await api.delete(`/zones/${id}`).catch(() => {});
    track('zone.delete', { page, name: z?.name });
  };
  const recapture = async (z) => {
    const selectors = captureElementsInRect(toPx(z.rect), rootRef.current);
    patchZone(z.id, { element_selectors: selectors }, 'zone.recapture');
  };
  const bringForward = (z) => patchZone(z.id, { sort: Math.max(...zones.map((zz) => zz.sort || 0)) + 1 });

  // ---------- variants ----------
  const saveVariant = async () => {
    const shifted = [];
    const contributing = [];
    for (const z of zones) {
      if (!z.apply_layout || (!z.shift?.dx && !z.shift?.dy)) continue;
      contributing.push(z.id);
      for (const sel of z.element_selectors || []) shifted.push({ selector: sel, dx: z.shift.dx, dy: z.shift.dy });
    }
    if (!shifted.length) return;
    const name = `Variant ${variants.length + 1}`;
    const r = await api.post('/zones/v', { page_path: page, name, snapshot: shifted, zone_ids: contributing }).catch(() => null);
    if (r?.data) {
      setVariants((vs) => [...vs, r.data]);
      track('layout.variant_save', { page, name, shifts: shifted.length });
    }
  };
  const stopPreview = useCallback(async () => {
    if (!previewing) return;
    const secs = Math.round((Date.now() - (previewStart.current || Date.now())) / 1000);
    document.querySelectorAll('[data-variant-shifted]').forEach((el) => {
      el.style.transform = ''; el.removeAttribute('data-variant-shifted');
    });
    if (secs > 0) {
      await api.patch(`/zones/v/${previewing}`, { previewedSeconds: secs }).catch(() => {});
      setVariants((vs) => vs.map((v) => (v.id === previewing ? { ...v, preview_count: v.preview_count + 1, preview_seconds: v.preview_seconds + secs } : v)));
    }
    setPreviewing(null);
  }, [previewing]);
  const previewVariant = (v) => {
    if (previewing === v.id) { stopPreview(); return; }
    stopPreview();
    (v.snapshot || []).forEach((s) => {
      try {
        document.querySelectorAll(s.selector).forEach((el) => {
          el.style.transform = `translate(${s.dx}px, ${s.dy}px)`;
          el.setAttribute('data-variant-shifted', String(v.id));
        });
      } catch { /* stale selector */ }
    });
    previewStart.current = Date.now();
    setPreviewing(v.id);
    track('layout.preview', { page, variant: v.name });
  };
  useEffect(() => () => { // unmount cleanup — never leave phantom transforms
    document.querySelectorAll('[data-variant-shifted]').forEach((el) => { el.style.transform = ''; el.removeAttribute('data-variant-shifted'); });
  }, []);

  const favVariant = async (v) => {
    await api.patch(`/zones/v/${v.id}`, { favorite: !v.favorite }).catch(() => {});
    setVariants((vs) => vs.map((vv) => (vv.id === v.id ? { ...vv, favorite: !vv.favorite } : vv)));
    track('layout.favorite', { page, variant: v.name, fav: !v.favorite });
  };
  const delVariant = async (v) => {
    if (previewing === v.id) stopPreview();
    setVariants((vs) => vs.filter((vv) => vv.id !== v.id));
    await api.delete(`/zones/v/${v.id}`).catch(() => {});
  };
  // Graduate/take down — the live variant's shifts apply to every user
  // on this page via LiveLayoutShifts (one live variant per page).
  const toggleLive = async (v) => {
    const next = !v.live;
    await api.post(`/zones/v/${v.id}/live`, { live: next }).catch(() => {});
    setVariants((vs) => vs.map((vv) => ({ ...vv, live: next ? vv.id === v.id : false })));
    track('layout.go_live', { page, variant: v.name, live: next });
  };

  if (!active || !isAdmin) return null;
  const sel = zones.find((z) => z.id === selected);
  const best = variants.length ? [...variants].sort((a, b) =>
    (b.favorite - a.favorite) || ((b.preview_seconds + b.preview_count * 10) - (a.preview_seconds + a.preview_count * 10)))[0] : null;

  return (
    <Portal>
      {/* capture layer — draw zones by dragging; sits under the drawer */}
      <div
        ref={rootRef}
        onPointerDown={onOverlayDown}
        onPointerMove={onOverlayMove}
        onPointerUp={onOverlayUp}
        className="fixed inset-0 z-[280] cursor-crosshair touch-none"
        style={{ outline: '3px dashed rgba(167,139,250,0.55)', outlineOffset: -8, background: 'rgba(15,23,42,0.05)' }}
      >
        <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-slate-900/95 border border-violet-500/40 rounded-full px-4 py-1.5 text-[11px] text-violet-200 font-semibold pointer-events-none select-none">
          Layout zones — drag to draw · drag zones to move · corner to resize
        </div>

        {/* zones */}
        {zones.map((z) => {
          const px = toPx(z.rect);
          const c = ZONE_COLORS[z.color] || ZONE_COLORS.cyan;
          return (
            <div
              key={z.id}
              data-zone-ui
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && setSelected(z.id)}
              onPointerDown={(e) => startDrag(e, z, 'move')}
              onClick={() => setSelected(z.id)}
              className={`absolute rounded-lg select-none ${selected === z.id ? 'ring-2 ring-white/70' : ''}`}
              style={{
                left: px.x, top: px.y, width: px.w, height: px.h,
                border: `2px ${z.apply_layout ? 'solid' : 'dashed'} ${c.border}`,
                background: c.fill, zIndex: 10 + (z.sort || 0), touchAction: 'none',
              }}
            >
              <div className="absolute -top-5 left-0 flex items-center gap-1 pointer-events-none">
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-900/90" style={{ color: c.border }}>
                  {z.name}{z.apply_layout ? ' ·LIVE' : ''}
                </span>
              </div>
              {/* resize handle */}
              <div
                onPointerDown={(e) => startDrag(e, z, 'resize')}
                className="absolute -bottom-1.5 -right-1.5 w-4 h-4 rounded-full border-2 cursor-nwse-resize"
                style={{ background: c.border, borderColor: 'white', touchAction: 'none' }}
              />
            </div>
          );
        })}

        {/* draw ghost */}
        {drawRect && (
          <div className="absolute rounded-lg border-2 border-dashed border-violet-400 bg-violet-400/10 pointer-events-none"
            style={{
              left: Math.min(drawRect.x, drawRect.x + drawRect.w), top: Math.min(drawRect.y, drawRect.y + drawRect.h),
              width: Math.abs(drawRect.w), height: Math.abs(drawRect.h), zIndex: 60,
            }} />
        )}
      </div>

      {/* slide-out controls drawer */}
      <motion.div
        data-zone-ui
        initial={{ x: 60, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ type: 'spring', damping: 26, stiffness: 320 }}
        className="fixed right-3 top-14 bottom-14 z-[340] w-[300px] flex flex-col bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-700 shrink-0">
          <Layers className="w-4 h-4 text-violet-400" />
          <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">Layout zones</span>
          <span className="text-[10px] text-slate-500 ml-1">{zones.length} zone{zones.length === 1 ? '' : 's'}</span>
          <button type="button" onClick={() => window.dispatchEvent(new Event('zones:close'))} className="ml-auto p-1 text-slate-500 hover:text-slate-300"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex gap-1 px-2 py-1.5 border-b border-slate-700/60 shrink-0">
          {[['zones', 'Zones'], ['variants', `Variants (${variants.length})`]].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)}
              className={`flex-1 px-2 py-1 rounded-md text-[10px] font-bold ${tab === k ? 'bg-violet-500 text-white' : 'bg-slate-800 text-slate-400 hover:text-slate-200'}`}>
              {l}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-3d p-2.5 space-y-2">
          {tab === 'zones' && (<>
            {/* selected-zone editor */}
            {sel ? (
              <div className="rounded-lg bg-slate-800/70 border border-slate-700 p-2 space-y-2">
                <input value={sel.name} onChange={(e) => patchZone(sel.id, { name: e.target.value }, 'zone.rename')}
                  className="w-full px-2 py-1 text-[11px] rounded-md bg-slate-800 border border-slate-600 text-slate-200" />
                <div className="flex gap-1 flex-wrap">
                  {ZONE_COLOR_KEYS.map((k) => (
                    <button key={k} type="button" onClick={() => patchZone(sel.id, { color: k }, 'zone.recolor')}
                      className={`w-5 h-5 rounded-full ${ZONE_COLORS[k].chip} ${sel.color === k ? 'ring-2 ring-white' : 'opacity-50 hover:opacity-100'}`} />
                  ))}
                </div>
                <textarea value={sel.notes || ''} onChange={(e) => patchZone(sel.id, { notes: e.target.value }, 'zone.note')}
                  rows={2} placeholder="Notes — what are you testing here?"
                  className="w-full px-2 py-1 text-[11px] rounded-md bg-slate-800 border border-slate-600 text-slate-200 placeholder-slate-500 resize-none" />
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input type="checkbox" checked={!!sel.apply_layout}
                    onChange={(e) => {
                      const on = e.target.checked;
                      if (!on && sel.apply_layout) clearZoneShift(sel);
                      patchZone(sel.id, { apply_layout: on, ...(on ? {} : { shift: { dx: 0, dy: 0 } }) }, 'zone.apply_toggle');
                    }}
                    className="accent-violet-500" />
                  Apply layout — elements move with this zone
                </label>
                <div className="flex gap-1">
                  <button type="button" onClick={() => recapture(sel)} title="Re-capture elements inside the zone"
                    className="flex-1 px-2 py-1 rounded-md bg-slate-700 hover:bg-slate-600 text-slate-200 text-[10px] font-semibold flex items-center justify-center gap-1">
                    <RefreshCw className="w-3 h-3" /> {(sel.element_selectors || []).length} els
                  </button>
                  <button type="button" onClick={() => bringForward(sel)}
                    className="flex-1 px-2 py-1 rounded-md bg-slate-700 hover:bg-slate-600 text-slate-200 text-[10px] font-semibold">Bring fwd</button>
                  <button type="button" onClick={() => removeZone(sel.id)}
                    className="px-2 py-1 rounded-md bg-red-600/80 hover:bg-red-500 text-white text-[10px] font-semibold"><Trash2 className="w-3 h-3" /></button>
                </div>
              </div>
            ) : <div className="text-[11px] text-slate-500 text-center py-2">Tap a zone to edit it, or drag on the page to draw one.</div>}
            {/* zone list */}
            {zones.map((z) => (
              <button key={z.id} type="button" onClick={() => setSelected(z.id)}
                className={`w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left ${selected === z.id ? 'bg-slate-700/70' : 'bg-slate-800/50 hover:bg-slate-800'}`}>
                <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: (ZONE_COLORS[z.color] || ZONE_COLORS.cyan).border }} />
                <span className="flex-1 min-w-0 text-[11px] text-slate-200 truncate">{z.name}</span>
                {z.apply_layout && <span className="text-[8px] font-bold text-violet-300 shrink-0">LIVE</span>}
                <span className="text-[9px] text-slate-500 shrink-0">{(z.element_selectors || []).length} els</span>
              </button>
            ))}
          </>)}

          {tab === 'variants' && (<>
            <div className="text-[11px] text-slate-400">
              Assemble a layout by dragging LIVE zones, then save it as a variant. Preview toggles
              apply instantly — the system scores favorites + preview time and recommends a winner.
            </div>
            <button type="button" onClick={saveVariant}
              className="w-full px-2 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5">
              <Save className="w-3.5 h-3.5" /> Save current layout as variant
            </button>
            {best && variants.length > 1 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0" /> Learning pick: <b>{best.name}</b>
              </div>
            )}
            {variants.map((v) => (
              <div key={v.id} className={`rounded-lg border p-2 space-y-1.5 ${previewing === v.id ? 'border-violet-400 bg-violet-500/10' : 'border-slate-700 bg-slate-800/50'}`}>
                <div className="flex items-center gap-1.5">
                  <span className="flex-1 min-w-0 text-[11px] font-semibold text-slate-200 truncate">{v.name}</span>
                  {v.live && <span className="text-[8px] font-bold px-1 py-px rounded bg-emerald-500/20 text-emerald-300 shrink-0">LIVE</span>}
                  <button type="button" onClick={() => favVariant(v)} title="Favorite"
                    className={`p-1 ${v.favorite ? 'text-amber-400' : 'text-slate-500 hover:text-amber-300'}`}>
                    <Star className="w-3.5 h-3.5" fill={v.favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button type="button" onClick={() => delVariant(v)} className="p-1 text-slate-500 hover:text-red-400"><Trash2 className="w-3 h-3" /></button>
                </div>
                <div className="text-[9px] text-slate-500">{(v.snapshot || []).length} shifts · {v.preview_count} previews · {v.preview_seconds}s viewed</div>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => previewVariant(v)}
                    className={`flex-1 px-2 py-1 rounded-md text-[10px] font-bold flex items-center justify-center gap-1.5 ${
                      previewing === v.id ? 'bg-violet-500 text-white' : 'bg-slate-700 hover:bg-slate-600 text-slate-200'}`}>
                    {previewing === v.id ? <><EyeOff className="w-3 h-3" /> Stop</> : <><Eye className="w-3 h-3" /> Preview</>}
                  </button>
                  <button type="button" onClick={() => toggleLive(v)}
                    title={v.live ? 'Take down — stop applying this layout to users' : 'Go live — apply this layout to all users on this page'}
                    className={`flex-1 px-2 py-1 rounded-md text-[10px] font-bold flex items-center justify-center gap-1.5 ${
                      v.live ? 'bg-emerald-600 text-white hover:bg-emerald-500' : 'bg-slate-700 hover:bg-emerald-700/60 text-slate-200'}`}>
                    <Rocket className="w-3 h-3" /> {v.live ? 'Take down' : 'Go live'}
                  </button>
                </div>
              </div>
            ))}
            {!variants.length && <div className="text-[10px] text-slate-500 text-center py-2">No variants yet — drag a LIVE zone then save.</div>}
          </>)}
        </div>
        <div className="px-3 py-1.5 text-[9px] text-slate-500 border-t border-slate-700/60 shrink-0 flex items-center gap-1">
          <Box className="w-3 h-3" /> Zones are admin-only — users never see this overlay.
        </div>
      </motion.div>
    </Portal>
  );
};

export default AdminZoneLayer;
