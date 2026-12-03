import { useState, useEffect, useCallback } from 'react';
import { Users, Shield, ShieldCheck, KeyRound, Trash2, UserCog, Search, Ban, RefreshCw, ChevronDown, ChevronRight, Crown, Image as ImageIcon } from 'lucide-react';
import AdminFloatShell from './AdminFloatShell';
import ConfirmModal from '../../limbo/modals/ConfirmModal';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const TIER_BADGE = {
  premium: 'bg-amber-500/15 text-amber-500',
  guest: 'bg-slate-500/15 text-slate-400',
};

const UserRow = ({ user, me, onChanged, onImpersonate }) => {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const isSelf = user.id === me?.id;

  const update = async (fields) => {
    setBusy(true);
    try { await api.put(`/users/admin/${user.id}`, fields); onChanged(); }
    catch (e) { alert(e.response?.data?.error || 'Update failed'); }
    finally { setBusy(false); setConfirm(null); }
  };

  const del = async () => {
    setBusy(true);
    try { await api.delete(`/users/admin/${user.id}`); onChanged(); }
    catch (e) { alert(e.response?.data?.error || 'Delete failed'); }
    finally { setBusy(false); setConfirm(null); }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
      <button type="button" onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50">
        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold ${user.is_admin ? 'bg-amber-500/20 text-amber-500' : 'bg-blue-500/20 text-blue-500'}`}>
          {(user.username || '?')[0].toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-gray-800 dark:text-gray-100 truncate">{user.username}</span>
            {user.is_admin && <ShieldCheck className="w-3 h-3 text-amber-500 shrink-0" />}
            {user.subscription_tier && TIER_BADGE[user.subscription_tier] && (
              <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium ${TIER_BADGE[user.subscription_tier]}`}>{user.subscription_tier}</span>
            )}
            {isSelf && <span className="text-[9px] text-gray-400">(you)</span>}
          </div>
          <span className="text-[10px] text-gray-400 truncate block">{user.email || 'no email'} · joined {user.created_at ? new Date(user.created_at).toLocaleDateString() : '?'}</span>
        </div>
        {open ? <ChevronDown className="w-4 h-4 text-gray-400" /> : <ChevronRight className="w-4 h-4 text-gray-400" />}
      </button>

      {open && (
        <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-gray-100 dark:border-gray-700">
          <div className="flex flex-wrap gap-1.5 pt-2">
            <button type="button" disabled={busy || isSelf}
              onClick={() => setConfirm({ kind: 'role', admin: !user.is_admin })}
              className={`flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg ${user.is_admin ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'} disabled:opacity-40`}
              data-tip={user.is_admin ? 'Revoke admin' : 'Grant admin'}>
              <Shield className="w-3.5 h-3.5" />{user.is_admin ? 'Revoke admin' : 'Make admin'}
            </button>
            <button type="button" disabled={busy || isSelf || user.is_admin}
              onClick={() => onImpersonate(user)}
              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 disabled:opacity-40"
              data-tip="Log in as this user" data-tip-desc="2h token — your session is saved and restorable" data-tip-accent="blue">
              <UserCog className="w-3.5 h-3.5" />Impersonate
            </button>
            <button type="button" disabled={busy || isSelf}
              onClick={() => setConfirm({ kind: 'delete' })}
              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-red-500/15 text-red-600 dark:text-red-400 disabled:opacity-40"
              data-tip="Permanently delete account">
              <Trash2 className="w-3.5 h-3.5" />Delete
            </button>
            <button type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('beta:openWiki'))}
              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400"
              data-tip="Feature flag overrides" data-tip-desc="Grant/deny flags for this user in the wiki Flags tab" data-tip-accent="indigo">
              <Crown className="w-3.5 h-3.5" />Flag overrides
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <input type="text" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password…"
              className="flex-1 min-w-0 px-2 py-1.5 text-[11px] rounded-lg bg-gray-100 dark:bg-gray-700 border-0 text-gray-800 dark:text-gray-100" />
            <button type="button" disabled={busy || !pw.trim()}
              onClick={() => setConfirm({ kind: 'password', pw: pw.trim() })}
              className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40">
              Reset
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!confirm}
        backdropClassName="z-[95] p-4"
        title={confirm?.kind === 'delete' ? 'Delete user?' : confirm?.kind === 'password' ? 'Reset password?' : confirm?.admin ? 'Grant admin?' : 'Revoke admin?'}
        message={confirm?.kind === 'delete'
          ? `Permanently delete "${user.username}" and all their data? This can't be undone.`
          : confirm?.kind === 'password'
            ? `Set a new password for "${user.username}"?`
            : `${confirm?.admin ? 'Grant' : 'Revoke'} admin for "${user.username}"?`}
        confirmText={confirm?.kind === 'delete' ? 'Delete' : 'Confirm'}
        type={confirm?.kind === 'delete' ? 'danger' : 'warning'}
        onConfirm={() => {
          if (confirm.kind === 'delete') del();
          else if (confirm.kind === 'password') { update({ password: confirm.pw }); setPw(''); }
          else update({ isAdmin: confirm.admin });
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
};

const BansTab = () => {
  const [bans, setBans] = useState([]);
  const [ip, setIp] = useState('');
  const [hours, setHours] = useState(24);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    try { const { data } = await api.get('/admin/security/bans'); setBans(data || []); }
    catch { setBans([]); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const ban = async () => {
    if (!ip.trim()) return;
    setLoading(true);
    try { await api.post('/admin/security/bans', { ip: ip.trim(), hours }); setIp(''); load(); }
    catch (e) { alert(e.response?.data?.error || 'Ban failed'); }
    finally { setLoading(false); }
  };

  const unban = async (target) => {
    try { await api.delete(`/admin/security/bans/${encodeURIComponent(target)}`); load(); }
    catch { /* ignore */ }
  };

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center gap-1.5">
        <input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="IP address to ban…"
          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg bg-gray-100 dark:bg-gray-800 border-0 text-gray-800 dark:text-gray-100 font-mono" />
        <select value={hours} onChange={(e) => setHours(Number(e.target.value))}
          className="text-xs rounded-lg bg-gray-100 dark:bg-gray-800 border-0 text-gray-700 dark:text-gray-200 px-2 py-1.5">
          {[1, 6, 24, 72, 168, 720].map((h) => <option key={h} value={h}>{h}h</option>)}
        </select>
        <button type="button" onClick={ban} disabled={loading || !ip.trim()}
          className="px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-500 disabled:opacity-40">
          Ban
        </button>
      </div>
      {bans.length === 0 ? (
        <p className="text-xs text-gray-400 text-center py-6">No active bans — ipGuard bans IPs automatically after repeated auth failures.</p>
      ) : (
        <ul className="space-y-1.5">
          {bans.map((b) => (
            <li key={b.ip} className="flex items-center gap-2 bg-white dark:bg-gray-800 rounded-lg shadow px-3 py-2">
              <Ban className="w-3.5 h-3.5 text-red-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="font-mono text-xs text-gray-800 dark:text-gray-100">{b.ip}</span>
                <span className="block text-[10px] text-gray-400 truncate">{b.reason}{b.expires_at ? ` · until ${new Date(b.expires_at).toLocaleString()}` : ''}</span>
              </div>
              <button type="button" onClick={() => unban(b.ip)}
                className="text-[10px] font-medium px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-300">Unban</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

// "Who uploaded what" — every image in the system with its owner.
const UploadsTab = () => {
  const [images, setImages] = useState([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/images/admin/all', { params: typeFilter ? { image_type: typeFilter } : {} });
      setImages(data.images || []);
    } catch { setImages([]); }
    finally { setLoading(false); }
  }, [typeFilter]);

  useEffect(() => { load(); }, [load]);

  const types = [...new Set(images.map((i) => i.image_type).filter(Boolean))];

  return (
    <div className="p-3 space-y-2">
      <div className="flex items-center gap-1.5">
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}
          className="flex-1 text-xs rounded-lg bg-gray-100 dark:bg-gray-800 border-0 text-gray-700 dark:text-gray-200 px-2 py-1.5">
          <option value="">All image types</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
          {!types.includes('chatroom') && <option value="chatroom">chatroom</option>}
        </select>
        <button type="button" onClick={load} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700" title="Refresh">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {loading ? (
        <p className="text-xs text-gray-400 text-center py-6">Loading uploads…</p>
      ) : images.length === 0 ? (
        <p className="text-xs text-gray-400 text-center py-6">No uploads recorded.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {images.map((img) => (
            <a key={img.id} href={img.image_url} target="_blank" rel="noreferrer"
              className="block bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden hover:ring-2 hover:ring-blue-500 transition">
              <img src={img.thumbnail_url || img.image_url} alt="" className="w-full h-20 object-cover bg-gray-100 dark:bg-gray-900" loading="lazy" />
              <div className="px-2 py-1.5">
                <span className="text-[11px] font-semibold text-gray-800 dark:text-gray-100 truncate block">{img.username || 'system'}</span>
                <span className="text-[9px] text-gray-400 truncate block">
                  {img.image_type || 'image'}{img.file_size ? ` · ${(img.file_size / 1024).toFixed(0)}KB` : ''} · {img.created_at ? new Date(img.created_at).toLocaleDateString() : '?'}
                </span>
                {img.shared_status && img.shared_status !== 'none' && (
                  <span className={`inline-block mt-0.5 text-[9px] px-1 py-0.5 rounded ${img.shared_status === 'approved' ? 'bg-emerald-500/15 text-emerald-600' : 'bg-amber-500/15 text-amber-600'}`}>
                    {img.shared_status}
                  </span>
                )}
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * UsersFloatPanel — user management in the rail: account list, role
 * toggles, password resets, deletion, impersonation, and the IP ban
 * table — replaces the dead Users tab in the old admin page.
 */
const UsersFloatPanel = ({ onClose }) => {
  const { user: me } = useAuth();
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [impersonating, setImpersonating] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { const { data } = await api.get('/users/admin/all'); setUsers(data.users || []); }
    catch { setUsers([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const impersonate = (target) => {
    if (localStorage.getItem('impersonator_token')) return; // already impersonating
    setImpersonating(target);
  };

  const confirmImpersonate = async () => {
    const target = impersonating;
    setImpersonating(null);
    try {
      const { data } = await api.post(`/users/admin/${target.id}/impersonate`);
      localStorage.setItem('impersonator_token', localStorage.getItem('token'));
      localStorage.setItem('impersonator_user', localStorage.getItem('user') || '');
      localStorage.setItem('impersonated_as', target.username);
      localStorage.setItem('token', data.token);
      // Swap the stored user too — isAdmin and every admin surface (rail,
      // widgets, AVE) key off this object, so impersonating must look
      // exactly like the target logging in themselves.
      if (data.user) localStorage.setItem('user', JSON.stringify(data.user));
      window.location.href = '/';
    } catch (e) {
      alert(e.response?.data?.error || 'Impersonation failed');
    }
  };

  const filtered = users.filter((u) =>
    !q || u.username?.toLowerCase().includes(q.toLowerCase()) || u.email?.toLowerCase().includes(q.toLowerCase()));

  return (
    <AdminFloatShell icon={Users} accent="blue" title="User Management" width={620} onClose={onClose} panelId="users">
      <div className="flex items-center gap-1 px-3 py-2 border-b border-gray-200 dark:border-gray-700 shrink-0">
        {[['users', Users, 'Users'], ['uploads', ImageIcon, 'Uploads'], ['bans', Ban, 'IP bans']].map(([k, Icon, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium ${
              tab === k ? 'bg-blue-600 text-white' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}>
            <Icon className="w-3.5 h-3.5" />{label}
          </button>
        ))}
        {tab === 'users' && (
          <button type="button" onClick={load} className="ml-auto p-1.5 rounded-lg text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700" title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>

      {tab === 'users' && (
        <div className="p-3 space-y-2">
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-800">
            <Search className="w-3.5 h-3.5 text-gray-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search users…"
              className="flex-1 bg-transparent text-xs text-gray-800 dark:text-gray-100 placeholder-gray-400 outline-none" />
            <span className="text-[10px] text-gray-400">{filtered.length}</span>
          </div>
          {loading ? (
            <p className="text-xs text-gray-400 text-center py-6">Loading users…</p>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-6">No users match.</p>
          ) : (
            filtered.map((u) => (
              <UserRow key={u.id} user={u} me={me} onChanged={load} onImpersonate={impersonate} />
            ))
          )}
        </div>
      )}
      {tab === 'uploads' && <UploadsTab />}
      {tab === 'bans' && <BansTab />}

      <ConfirmModal
        isOpen={!!impersonating}
        backdropClassName="z-[95] p-4"
        title="Impersonate user?"
        message={`You'll be logged in as "${impersonating?.username}" for up to 2 hours. Your admin session is saved — an "Exit" banner lets you return instantly.`}
        confirmText="Impersonate"
        type="warning"
        onConfirm={confirmImpersonate}
        onCancel={() => setImpersonating(null)}
      />
    </AdminFloatShell>
  );
};

export default UsersFloatPanel;
