import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { accountRequest, downloadAccountData, saveDataFile } from '../services/accountService';
import { pendingChatPurge, readBrowserData, savePendingChatPurge } from '../services/accountStorage';
import { getAuthTokenForUser } from '../services/authToken';
import { Notice, inputCls, textLink } from './AuthLayout';

const button = 'settings-button';
const dangerButton = 'settings-button settings-button-danger';
const labels = { account: 'Delete account', chats: 'Delete all chats' };

const titles = {
  reauth_required: 'Sign out, then sign in again with your SJSU Google account or existing email and password. Return here within 10 minutes.',
  session_invalid: 'Your session has ended. Sign in again to use Data controls.',
  admin_account: 'An administrator must remove your active grants before you can delete this account.',
  email_confirmation_failed: 'Enter the current email address on your account.',
  deletion_unconfirmed: 'Account deletion could not be confirmed. Retry with the same session.',
  chat_deletion_unconfirmed: 'Chat deletion could not be confirmed. Retry to check the same request.',
  export_failed: 'Your download did not complete. Try again.',
  request_failed: 'The request could not be completed. Try again.',
  account_check_unavailable: 'We could not verify your account right now. Try again.',
};

export default function AccountDataControls({ user, onSignOut, onMemory, onMutationStart, onMutationEnd }) {
  const dialog = useRef(null);
  const dialogTrigger = useRef(null);
  const busyRef = useRef(false);
  const exportAbort = useRef(null);
  const deletionToken = useRef(null);
  const retryDelay = useRef(null);
  const pendingPurge = useRef(pendingChatPurge(user.id));
  const [choice, setChoice] = useState(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [accountUnconfirmed, setAccountUnconfirmed] = useState(false);
  const [chatUnconfirmed, setChatUnconfirmed] = useState(Boolean(pendingPurge.current));

  useEffect(() => () => {
    exportAbort.current?.abort();
    clearTimeout(retryDelay.current);
  }, []);

  const show = (kind, event) => {
    dialogTrigger.current = event.currentTarget;
    setChoice(kind);
    setEmail('');
    setError(null);
    dialog.current.showModal();
  };

  const showError = (err) => {
    if (err.code === 'rate_limited') {
      setWaiting(Boolean(err.retryAfter));
      clearTimeout(retryDelay.current);
      if (err.retryAfter) retryDelay.current = setTimeout(() => setWaiting(false), err.retryAfter * 1000);
    }
    setError(err);
  };

  const download = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    const abort = new AbortController();
    exportAbort.current = abort;
    setError(null);
    setNotice('');
    setBusy('export');
    try {
      await downloadAccountData(user.id, abort.signal);
      if (!abort.signal.aborted) setNotice('Your account data download is ready.');
    } catch (err) {
      if (!abort.signal.aborted) showError(err.code ? err : { code: 'export_failed' });
    } finally {
      busyRef.current = false;
      setBusy(null);
      exportAbort.current = null;
    }
  };

  const downloadBrowserData = () => {
    setError(null);
    try {
      const data = readBrowserData(user.id);
      const blob = new Blob([JSON.stringify({ schema_version: 1, ...data }, null, 2)], { type: 'application/json' });
      saveDataFile(blob, 'sjsu-student-support-browser-data.json');
      setNotice('Your browser data download is ready.');
    } catch {
      showError({ code: 'export_failed' });
    }
  };

  const remove = async (event) => {
    event.preventDefault();
    if (busyRef.current || waiting || !choice) return;
    busyRef.current = true;
    const kind = choice;
    let confirmed = false;
    let uncertain = false;
    setNotice('');
    setError(null);
    setBusy(kind);
    try {
      await onMutationStart(kind, user.id);
      if (kind === 'account') {
        deletionToken.current ||= await getAuthTokenForUser(user.id);
        await accountRequest('', { method: 'DELETE', body: { confirm_email: email }, token: deletionToken.current, userId: user.id });
      } else {
        pendingPurge.current ||= crypto.randomUUID();
        savePendingChatPurge(user.id, pendingPurge.current);
        await accountRequest('/chats', { method: 'DELETE', body: { operation_id: pendingPurge.current }, userId: user.id });
        pendingPurge.current = null;
        savePendingChatPurge(user.id, null);
        setChatUnconfirmed(false);
      }
      confirmed = true;
      if (kind === 'chats') {
        dialog.current?.close();
        setNotice('All chats deleted.');
      }
    } catch (err) {
      uncertain = err.code?.includes('unconfirmed') || (kind === 'account' ? accountUnconfirmed : chatUnconfirmed);
      if (kind === 'account') {
        if (uncertain) setAccountUnconfirmed(true);
        else deletionToken.current = null;
      } else if (uncertain) setChatUnconfirmed(true);
      else {
        pendingPurge.current = null;
        savePendingChatPurge(user.id, null);
      }
      showError(err);
    } finally {
      try {
        await onMutationEnd(kind, user.id, { confirmed, uncertain });
      } finally {
        busyRef.current = false;
        setBusy(null);
      }
    }
  };

  const close = () => {
    exportAbort.current?.abort();
    setChoice(null);
    setEmail('');
    setError(null);
    dialogTrigger.current?.focus();
  };
  const errorMessage = error?.code === 'rate_limited'
    ? (waiting ? `Try again in about ${error.retryAfter} seconds.` : 'You can retry now.')
    : error?.code === 'request_unconfirmed'
      ? titles[choice === 'account' ? 'deletion_unconfirmed' : 'chat_deletion_unconfirmed']
      : titles[error?.code] || titles.request_failed;

  const errorNotice = error && (
    <div className="mt-4">
      <Notice>{accountUnconfirmed && error.code === 'session_invalid'
        ? 'We could not confirm account deletion. Contact SJSU Student Support before signing in again.'
        : errorMessage}</Notice>
      {!accountUnconfirmed && (error.code === 'reauth_required' || error.code === 'session_invalid') && (
        <button className={button} type="button" disabled={Boolean(busy)} onClick={onSignOut}>Sign out to sign in again</button>
      )}
    </div>
  );
  const progress = busy === 'export' ? 'Preparing your download…' : 'Deleting…';
  const matches = Boolean(user.email) && email.trim().toLowerCase() === user.email.trim().toLowerCase();

  return (
    <div className="settings-stack">
      {!choice && notice && <Notice tone="ok">{notice}</Notice>}
      {!choice && errorNotice}
      {!choice && busy && <p role="status" className="text-sm text-text-secondary">{progress}</p>}
      <section className="settings-card" aria-labelledby="settings-download-title">
        <h3 id="settings-download-title" className="settings-card-title">Download my data</h3>
        <div className="settings-row settings-control-row">
          <div>
            <h4 className="settings-label">Account records</h4>
            <p className="settings-detail">Save a copy of your account records as JSON.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={button} type="button" disabled={Boolean(busy) || waiting || accountUnconfirmed} onClick={download}>
              <Download size={16} aria-hidden="true" /> Download account data
            </button>
            {!choice && busy === 'export' && <button className={button} type="button" onClick={() => exportAbort.current?.abort()}>Cancel download</button>}
          </div>
        </div>
        <div className="settings-row settings-control-row">
          <div>
            <h4 className="settings-label">This browser</h4>
            <p className="settings-detail">Save your schedule plans, watched deadlines, and chat preferences.</p>
          </div>
          <button className={button} type="button" disabled={Boolean(busy) || accountUnconfirmed} onClick={downloadBrowserData}>
            <Download size={16} aria-hidden="true" /> Download browser data
          </button>
        </div>
      </section>
      <section className="settings-card" aria-labelledby="settings-delete-title">
        <h3 id="settings-delete-title" className="settings-card-title settings-danger-title">Danger zone</h3>
        <div className="settings-row settings-control-row">
          <div>
            <h4 className="settings-label">Chat history</h4>
            <p className="settings-detail">Clear conversations in every project and audience while keeping your account.</p>
          </div>
          <button className={dangerButton} type="button" disabled={Boolean(busy) || accountUnconfirmed} onClick={(event) => show('chats', event)}>
            {chatUnconfirmed ? 'Check chat deletion' : 'Delete all chats'}
          </button>
        </div>
        <div className="settings-row settings-control-row">
          <div>
            <h4 className="settings-label">Account and data</h4>
            <p className="settings-detail">Permanently remove your account and its stored data.</p>
          </div>
          <button className={dangerButton} type="button" disabled={Boolean(busy)} onClick={(event) => show('account', event)}>
            {accountUnconfirmed ? 'Check account deletion' : 'Delete account'}
          </button>
        </div>
      </section>
      <dialog
        ref={dialog}
        aria-labelledby="data-action-title"
        aria-describedby="data-action-description"
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-lg border border-border-color bg-bg-surface p-6 text-text-primary shadow-xl backdrop:bg-black/55"
        onCancel={(event) => { if (busyRef.current && !exportAbort.current) event.preventDefault(); }}
        onClose={close}
      >
        <form onSubmit={remove} className="space-y-4">
          <h3 id="data-action-title" className="font-display text-2xl">{labels[choice]}</h3>
          <p id="data-action-description" className="text-sm text-text-secondary">
            {choice === 'account'
              ? 'This permanently deletes your account, chats, notes, resumes, Degree Progress, and settings. It clears account data on this site in this browser. Downloads, other devices, and retained logs and backups follow their own lifecycles.'
              : 'This permanently deletes all chats and their automatic summaries. Projects, notes, account settings, and saved global and project memories stay.'}
          </p>
          {choice === 'chats' && onMemory && <button type="button" disabled={Boolean(busy)} className={textLink} onClick={() => { dialog.current.close(); onMemory(); }}>Memory Management</button>}
          <div>
            {busy === 'export'
              ? <button type="button" className={textLink} onClick={() => exportAbort.current?.abort()}>Cancel download</button>
              : <button type="button" className={textLink} disabled={Boolean(busy) || waiting || accountUnconfirmed} onClick={download}>Download my data first</button>}
          </div>
          {choice === 'account' && (
            <div>
              <label htmlFor="delete-account-email" className="mb-1.5 block text-sm">Type {user.email} to confirm</label>
              <input id="delete-account-email" type="email" autoComplete="off" maxLength={320} className={inputCls} value={email} onChange={(event) => setEmail(event.target.value)} disabled={Boolean(busy)} />
            </div>
          )}
          {busy && <p role="status" className="text-sm text-text-secondary">{progress}</p>}
          {notice && <Notice tone="ok">{notice}</Notice>}
          {errorNotice}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={button} autoFocus disabled={Boolean(busy && busy !== 'export')} onClick={() => dialog.current.close()}>Cancel</button>
            <button type="submit" className="settings-button settings-button-confirm" disabled={Boolean(busy) || waiting || (choice === 'account' && !matches)}>
              {choice === 'account' ? 'Permanently delete account' : 'Delete all chats'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
