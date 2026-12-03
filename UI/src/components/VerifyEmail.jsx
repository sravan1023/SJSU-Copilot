import { useState } from 'react';
import { Mail, RefreshCw } from 'lucide-react';
import { supabase } from '../supabaseClient';
import AuthLayout, { Notice, secondaryBtn, textLink } from './AuthLayout';

export default function VerifyEmail({ email, onBackToLogin }) {
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState('');

  const handleResend = async () => {
    setError('');
    setResending(true);
    const { error: resendError } = await supabase.auth.resend({
      type: 'signup',
      email,
    });
    setResending(false);
    if (resendError) {
      setError(resendError.message);
      return;
    }
    setResent(true);
    setTimeout(() => setResent(false), 5000);
  };

  const handleBackToLogin = async () => {
    await supabase.auth.signOut();
    onBackToLogin();
  };

  return (
    <AuthLayout narrow kicker="One more step" title="Check your email">
      <p className="-mt-4 text-[15px] leading-relaxed text-text-secondary">
        We sent a verification link to
      </p>
      <p className="mt-1 mb-4 flex items-center gap-2 font-mono text-[15px] text-text-primary">
        <Mail size={16} className="text-primary shrink-0" aria-hidden="true" />
        <span className="break-all">{email}</span>
      </p>
      <p className="mb-8 text-[15px] leading-relaxed text-text-secondary">
        Open it to confirm your account, then come back and sign in.
      </p>

      {error && <Notice tone="error">{error}</Notice>}
      {resent && <Notice tone="ok">Sent again. Check your inbox, and your spam folder.</Notice>}

      <button type="button" onClick={handleResend} disabled={resending} className={`${secondaryBtn} mb-3`}>
        <RefreshCw size={15} className={resending ? 'animate-spin' : ''} aria-hidden="true" />
        {resending ? 'Sending…' : 'Resend the link'}
      </button>

      <p className="mt-6 border-t border-border-color pt-5 text-sm text-text-secondary">
        Wrong address?{' '}
        <button type="button" onClick={handleBackToLogin} className={textLink}>
          Back to sign in
        </button>
      </p>
    </AuthLayout>
  );
}
