import { useState, useEffect, useRef, useCallback } from 'react';
import { Send, Trash2, Crown, ShieldOff, ImagePlus, Loader2, X } from 'lucide-react';
import api, { imagesAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import FormattedNote from '../FormattedNote';

// Beta chatroom — one shared room for admins + testers.
// Admins always render gold with a crown; testers get a stable color from
// their user id. Admin sees beta_username/display_name; testers only see
// plain usernames (server strips nicknames for non-admins anyway).
// Polls ?after=<lastId> every 3s — refreshes are tiny and feel instant.

const TESTER_COLORS = [
  'text-sky-400', 'text-emerald-400', 'text-violet-400', 'text-rose-400',
  'text-amber-300', 'text-cyan-300', 'text-fuchsia-400', 'text-lime-300',
  'text-orange-400', 'text-teal-300', 'text-pink-400', 'text-indigo-300',
];

const testerColor = (id) => TESTER_COLORS[(id || 0) % TESTER_COLORS.length];

const BetaChatroom = ({ tiers = {}, className = '' }) => {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [canChat, setCanChat] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [attachment, setAttachment] = useState(null); // {url, preview, name}
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const listRef = useRef(null);
  const fileRef = useRef(null);
  const dragDepth = useRef(0);
  const lastId = useRef(0);
  const isAdmin = user?.is_admin === true;

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    });
  }, []);

  const poll = useCallback(async () => {
    try {
      const res = await api.get('/beta/messages/room', { params: { after: lastId.current || undefined } });
      const { messages: incoming, canChat: cc } = res.data;
      setCanChat(cc !== false || isAdmin);
      setError(null);
      if (incoming?.length) {
        lastId.current = incoming[incoming.length - 1].id;
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...incoming.filter((m) => !seen.has(m.id))];
        });
        scrollToEnd();
      }
    } catch {
      setError('Chatroom unavailable');
    }
  }, [isAdmin, scrollToEnd]);

  useEffect(() => {
    lastId.current = 0;
    setMessages([]);
    poll();
    const id = setInterval(poll, 3000);
    return () => clearInterval(id);
  }, [poll]);

  // Screenshot pipeline — picker, drag-drop or paste all funnel here.
  // Uploads via the shared images pipeline, then the URL rides the message.
  const attachFile = useCallback(async (file) => {
    if (!file?.type?.startsWith('image/')) {
      setError('Only image files can be attached');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      fd.append('image_type', 'chatroom');
      const { data } = await imagesAPI.upload(fd);
      const url = data.image_url;
      if (!url) throw new Error('No image URL returned');
      setAttachment({ url, preview: URL.createObjectURL(file), name: file.name || 'screenshot' });
      setError(null);
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }, []);

  const onDrop = (e) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) attachFile(file);
  };

  const onPaste = (e) => {
    const file = [...(e.clipboardData?.items || [])].find((i) => i.type?.startsWith('image/'))?.getAsFile();
    if (file) { e.preventDefault(); attachFile(file); }
  };

  const send = async () => {
    const body = draft.trim();
    if ((!body && !attachment) || sending) return;
    setSending(true);
    try {
      await api.post('/beta/messages/room', { body, image_url: attachment?.url || null });
      setDraft('');
      if (attachment?.preview) URL.revokeObjectURL(attachment.preview);
      setAttachment(null);
      await poll();
    } catch (e) {
      setError(e.response?.data?.error || 'Send failed');
    } finally {
      setSending(false);
    }
  };

  const remove = async (id) => {
    try {
      await api.delete(`/beta/messages/room/${id}`);
      setMessages((prev) => prev.filter((m) => m.id !== id));
    } catch {
      setError('Could not remove message');
    }
  };

  const nameOf = (m) => {
    if (!isAdmin) return m.sender_username || 'someone';
    return m.display_name || m.beta_username || m.sender_username || 'someone';
  };

  return (
    <div
      className={`relative flex flex-col bg-slate-900 border rounded-xl overflow-hidden transition ${dragging ? 'border-blue-500 ring-2 ring-blue-500/40' : 'border-slate-700'} ${className}`}
      onDragEnter={(e) => { e.preventDefault(); dragDepth.current += 1; setDragging(true); }}
      onDragLeave={() => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      {dragging && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-blue-600/20 backdrop-blur-[1px] pointer-events-none">
          <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900/90 border border-blue-500 text-blue-300 text-sm font-semibold">
            <ImagePlus className="w-5 h-5" /> Drop screenshot to attach
          </div>
        </div>
      )}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800">
        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">Listzy Beta Chatroom</span>
        {error && <span className="text-[10px] text-red-400 ml-auto">{error}</span>}
      </div>

      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto scrollbar-3d px-3 py-2 space-y-2">
        {messages.map((m) => {
          const mine = m.sender_id === user?.id;
          const adminMsg = m.sender_is_admin === true;
          return (
            <div key={m.id} className="group flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {adminMsg && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                  <span className={`text-xs font-semibold ${adminMsg ? 'text-amber-400' : testerColor(m.sender_id)}`}>
                    {nameOf(m)}
                  </span>
                  {adminMsg && (
                    <span className="text-[9px] px-1 py-px rounded bg-amber-500/20 text-amber-300 font-bold uppercase">Admin</span>
                  )}
                  {isAdmin && !adminMsg && tiers[m.sender_id] && (
                    <span className="text-[9px] px-1 py-px rounded bg-slate-700 text-slate-300 font-medium">{tiers[m.sender_id]}</span>
                  )}
                  <span className="text-[9px] text-slate-600">
                    {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                {m.body && <div className="text-sm text-slate-200 break-words"><FormattedNote text={m.body} /></div>}
                {m.image_url && (
                  <a href={m.image_url} target="_blank" rel="noreferrer" className="block mt-1 max-w-[260px]">
                    <img
                      src={m.image_url}
                      alt="screenshot"
                      className="rounded-lg border border-slate-700 max-h-40 w-auto object-cover hover:border-blue-500 transition"
                      loading="lazy"
                    />
                  </a>
                )}
              </div>
              {(isAdmin || mine) && (
                <button
                  type="button"
                  onClick={() => remove(m.id)}
                  className="opacity-0 group-hover:opacity-100 text-slate-600 hover:text-red-400 transition shrink-0 mt-1"
                  title={isAdmin && !mine ? 'Moderate — remove message' : 'Remove your message'}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
        {!messages.length && (
          <p className="text-sm text-slate-500 text-center py-8">
            {error ? 'Could not load the chatroom' : 'No messages yet — start the conversation'}
          </p>
        )}
      </div>

      <div className="border-t border-slate-800 p-2">
        {attachment && (
          <div className="flex items-center gap-2 mb-2 px-2 py-1.5 rounded-lg bg-slate-800 border border-slate-700">
            <img src={attachment.preview} alt="" className="w-10 h-10 rounded object-cover" />
            <span className="text-[11px] text-slate-400 truncate flex-1">{attachment.name}</span>
            <button type="button" onClick={() => { URL.revokeObjectURL(attachment.preview); setAttachment(null); }}
              className="p-1 rounded text-slate-500 hover:text-red-400" title="Remove attachment">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {canChat ? (
          <div className="flex gap-1.5">
            <input type="file" ref={fileRef} accept="image/*" className="hidden"
              onChange={(e) => { attachFile(e.target.files?.[0]); e.target.value = ''; }} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="px-2.5 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-blue-400 hover:border-blue-500 transition disabled:opacity-40"
              title="Attach a screenshot — or drag one in / paste"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
            </button>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              onPaste={onPaste}
              placeholder={isAdmin ? 'Message the beta testers…' : 'Message the room… (drop/paste a screenshot)'}
              maxLength={2000}
              className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={send}
              disabled={sending || (!draft.trim() && !attachment)}
              className="px-3 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 transition"
              title="Send"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 px-2 py-2 text-xs text-slate-500">
            <ShieldOff className="w-4 h-4" /> Chat access disabled — you can read but not post
          </div>
        )}
      </div>
    </div>
  );
};

export default BetaChatroom;
