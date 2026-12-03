import { UserCog, LogOut } from 'lucide-react';

/**
 * ImpersonationBanner — fixed pill shown while an admin is impersonating
 * another user. The impersonator's own token is stashed in
 * impersonator_token; clicking restores it and reloads.
 */
const ImpersonationBanner = () => {
  const impersonator = localStorage.getItem('impersonator_token');
  const asName = localStorage.getItem('impersonated_as');
  if (!impersonator || !asName) return null;

  const exit = () => {
    const savedUser = localStorage.getItem('impersonator_user');
    localStorage.setItem('token', impersonator);
    if (savedUser) localStorage.setItem('user', savedUser);
    localStorage.removeItem('impersonator_token');
    localStorage.removeItem('impersonator_user');
    localStorage.removeItem('impersonated_as');
    window.location.href = '/';
  };

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[130] flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-full bg-blue-600 text-white shadow-2xl text-xs font-medium">
      <UserCog className="w-4 h-4" />
      <span>Viewing as <b>{asName}</b></span>
      <button type="button" onClick={exit}
        className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/20 hover:bg-white/30 font-semibold"
        data-tip="Return to your admin account">
        <LogOut className="w-3 h-3" /> Exit
      </button>
    </div>
  );
};

export default ImpersonationBanner;
