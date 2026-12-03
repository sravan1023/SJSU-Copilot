import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { supabase } from '../supabaseClient';
import AuthLayout, { Field, Notice, OrRule, GoogleIcon, inputCls, primaryBtn, secondaryBtn, textLink } from './AuthLayout';

export default function Login({ onLogin, onSwitchToSignup, onContinueAsGuest, authError = '' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.endsWith('@sjsu.edu')) {
      setError('Only @sjsu.edu email addresses are allowed.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const timeoutMs = 12000;
      const signInRes = await Promise.race([
        supabase.auth.signInWithPassword({
          email,
          password,
        }),
        new Promise((_, reject) => {
          setTimeout(() => reject(new Error('Login timed out. Check your Supabase connection and try again.')), timeoutMs);
        }),
      ]);

      const { data, error: signInError } = signInRes;
      if (signInError) {
        setError(signInError.message);
        return;
      }
      onLogin(data.user);
    } catch (submitError) {
      setError(submitError?.message || 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGuest = async () => {
    if (!onContinueAsGuest) return;
    setError('');
    setGuestLoading(true);
    try {
      await onContinueAsGuest();
    } catch (guestError) {
      // startGuestSession throws with a message written for a person: an
      // unreachable backend, a server with no signing key, or too many
      // sessions from this address all read differently.
      setError(guestError?.message || 'Could not continue as a guest.');
    } finally {
      setGuestLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (oauthError) setError(oauthError.message);
  };

  return (
    <AuthLayout
      kicker="Welcome back"
      title="Sign in"
      subtitle="Use your SJSU email to pick up your conversations where you left them."
    >
      {error && <Notice tone="error">{error}</Notice>}
      {!error && authError && <Notice tone="warn">{authError}</Notice>}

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


        <button type="submit" disabled={loading} className={primaryBtn}>
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <OrRule />

      <button type="button" onClick={handleGoogleLogin} className={secondaryBtn}>
        <GoogleIcon />
        Continue with Google
      </button>

      {onContinueAsGuest && (
        <div className="mt-3">
          <button type="button" onClick={handleGuest} disabled={guestLoading} className={secondaryBtn}>
            {guestLoading ? 'Starting…' : 'Continue as a guest'}
          </button>
          <p className="mt-2 text-center text-xs text-text-secondary">
            No account needed. Nothing is saved, and refreshing ends the session.
          </p>
        </div>
      )}

      <p className="mt-8 border-t border-border-color pt-5 text-sm text-text-secondary">
        New to Copilot?{' '}
        <button type="button" onClick={onSwitchToSignup} className={textLink}>
          Create an account
        </button>
      </p>
    </AuthLayout>
  );
}
