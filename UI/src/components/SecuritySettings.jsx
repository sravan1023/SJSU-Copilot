import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { Notice } from './AuthLayout';

const action = 'settings-button';

function displayDate(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Unavailable';
}

function displayProviders(metadata) {
  const providers = Array.isArray(metadata?.providers) && metadata.providers.length ? metadata.providers : [metadata?.provider];
  const labels = { google: 'Google (SJSU)', email: 'Email' };
  return [...new Set(providers.map(provider => labels[provider]).filter(Boolean))].join(', ') || 'Unavailable';
}

export default function SecuritySettings({ user, appRole, onSignOut }) {
  const [state, setState] = useState({ account: null, error: false, loading: true });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failedScope, setFailedScope] = useState(null);
  const operation = useRef(false);
  const dialog = useRef(null);
  const trigger = useRef(null);

  useEffect(() => {
    let active = true;
    async function fetchAccount() {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!active) return;
        if (error || data?.user?.id !== user.id) {
          setState({ account: null, error: true, loading: false });
          return;
        }
        setState({ account: data.user, error: false, loading: false });
      } catch {
        if (active) setState({ account: null, error: true, loading: false });
      }
    }
    void fetchAccount();
    return () => { active = false; };
  }, [user.id, attempt]);

  const signOut = async (scope) => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setFailedScope(null);
    try {
      await onSignOut(scope);
      dialog.current?.close();
    } catch {
      setFailedScope(scope);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };

  const account = state.account;
  const rows = [
    ['Sign-in methods', account ? displayProviders(account.app_metadata) : 'Unavailable'],
    ['Email', account?.email || 'Unavailable'],
    ['App role', appRole],
    ['Account created', displayDate(account?.created_at)],
    ['Last sign-in', displayDate(account?.last_sign_in_at)],
  ];
  return (
    <div className="settings-stack">
      <section className="settings-card" aria-labelledby="settings-account-title">
        <h3 id="settings-account-title" className="settings-card-title">Sign-in details</h3>
        {state.loading && <p role="status" className="settings-row text-sm text-text-secondary">Loading account details…</p>}
        {state.error && (
          <div className="settings-row">
            <Notice>Couldn’t load account details.</Notice>
            <button type="button" className={action} onClick={() => {
              setState({ account: null, error: false, loading: true });
              setAttempt(value => value + 1);
            }}>Retry</button>
          </div>
        )}
        {account && (
          <dl>
            {rows.map(([label, value]) => (
              <div key={label} className="settings-row grid gap-1 sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="settings-label">{label}</dt>
                <dd className="min-w-0 text-sm text-text-secondary [overflow-wrap:anywhere]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <section className="settings-card" aria-labelledby="settings-sessions-title">
        <h3 id="settings-sessions-title" className="settings-card-title">Sessions</h3>
        {failedScope === 'local' && <div className="settings-row"><Notice>Couldn’t sign out. Try again.</Notice></div>}
        <div className="settings-row settings-control-row">
          <div>
            <h4 className="settings-label">This device</h4>
            <p className="settings-detail">End your current session.</p>
          </div>
          <button type="button" className={action} disabled={busy} onClick={() => signOut('local')}>Sign out</button>
        </div>
        <div className="settings-row settings-control-row">
          <div>
            <h4 className="settings-label">All devices</h4>
            <p className="settings-detail">End your other sessions as well.</p>
          </div>
          <button ref={trigger} type="button" className={action} disabled={busy} onClick={() => {
            setFailedScope(null);
            dialog.current.showModal();
          }}>Sign out of all devices</button>
        </div>
      </section>
      <dialog ref={dialog} aria-labelledby="global-sign-out-title" aria-describedby="global-sign-out-detail"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-border-color bg-bg-surface p-6 text-text-primary shadow-xl backdrop:bg-black/55"
        onCancel={event => { if (operation.current) event.preventDefault(); }}
        onClose={() => trigger.current?.focus()}>
        <h3 id="global-sign-out-title" className="font-display text-2xl">Sign out of all devices</h3>
        <p id="global-sign-out-detail" className="mb-4 mt-2 text-sm text-text-secondary">
          This signs you out here and ends your other sessions when their access tokens expire.
        </p>
        {failedScope === 'global' && <Notice>Couldn’t sign out of all devices. Try again.</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus className={action} disabled={busy} onClick={() => dialog.current.close()}>Cancel</button>
          <button type="button" className={action} disabled={busy} onClick={() => signOut('global')}>
            {busy ? 'Signing out…' : 'Sign out of all devices'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
