import { useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { supabase } from '../supabaseClient';
import AuthLayout, { Field, Notice, OrRule, GoogleIcon, inputCls, primaryBtn, secondaryBtn } from './AuthLayout';
import {
  NON_SJSU_MESSAGE, googleSignInOptions, normalizeSjsuEmail, passwordSignInError,
} from '../services/signInPolicy';
import { rememberFeatureBookmark } from '../services/featureNavigation';

export default function Login({ onContinueAsGuest, authError = '', authNotice = '' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(null);
  const inFlight = useRef(false);

  const runSignIn = async (method, signIn) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError('');
    setPending(method);
    try {
      await signIn();
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const address = normalizeSjsuEmail(email);
    if (!address) {
      setError(NON_SJSU_MESSAGE);
      return;
    }
    return runSignIn('password', async () => {
      try {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: address, password });
        if (signInError) setError(passwordSignInError(signInError));
      } catch {
        setError(passwordSignInError());
      }
    });
  };

  const handleGoogleLogin = () => runSignIn('google', async () => {
    try {
      rememberFeatureBookmark();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: googleSignInOptions(window.location.origin),
      });
      if (oauthError) throw oauthError;
    } catch {
      setError('Google sign-in is unavailable right now. Try again or continue as a guest.');
    }
  });

  const handleGuest = () => runSignIn('guest', async () => {
    try {
      await onContinueAsGuest();
    } catch (guestError) {
      setError(guestError?.message || 'Could not continue as a guest.');
    }
  });

  return (
    <AuthLayout
      kicker="Welcome back"
      title="Sign in"
      subtitle="Use your SJSU email to pick up your conversations where you left them."
      footer="Unofficial SJSU service"
    >
      {error && <Notice tone="error">{error}</Notice>}
      {!error && authError && <Notice tone="warn">{authError}</Notice>}
      {authNotice && <Notice tone="ok">{authNotice}</Notice>}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Field label="SJSU email" htmlFor="login-email">
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputCls}
            required
          />
        </Field>

        <Field label="Password" htmlFor="login-password">
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${inputCls} pr-11`}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-text-secondary transition-colors hover:text-text-primary"
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
        </Field>


        <button type="submit" disabled={Boolean(pending)} className={primaryBtn}>
          {pending === 'password' ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <OrRule />

      <button type="button" onClick={handleGoogleLogin} disabled={Boolean(pending)} className={secondaryBtn}>
        <GoogleIcon />
        {pending === 'google' ? 'Opening Google…' : 'Continue with Google'}
      </button>

      {onContinueAsGuest && (
        <div className="mt-3">
          <button type="button" onClick={handleGuest} disabled={Boolean(pending)} className={secondaryBtn}>
            {pending === 'guest' ? 'Starting…' : 'Continue as a guest'}
          </button>
        </div>
      )}
    </AuthLayout>
  );
}
