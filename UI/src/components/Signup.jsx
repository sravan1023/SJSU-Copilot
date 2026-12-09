import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { supabase } from '../supabaseClient';
import AuthLayout, { Field, Notice, OrRule, GoogleIcon, inputCls, primaryBtn, secondaryBtn, textLink } from './AuthLayout';

export default function Signup({ onSignup, onSwitchToLogin }) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.endsWith('@sjsu.edu')) {
      setError('Only @sjsu.edu email addresses are allowed.');
      return;
    }
    setError('');
    setLoading(true);
    const { data, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin },
    });
    setLoading(false);
    if (authError) {
      setError(authError.message);
      return;
    }
    onSignup(data.user);
  };

  const handleGoogleSignup = async () => {
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (oauthError) setError(oauthError.message);
  };

  return (
    <AuthLayout
      kicker="New here"
      title="Create your account"
      subtitle="An account keeps your conversations, projects and profile between visits."
    >
      {error && <Notice tone="error">{error}</Notice>}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Field label="Full name" htmlFor="signup-name">
          <input
            id="signup-name"
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={inputCls}
            required
          />
        </Field>

        <Field label="SJSU email" htmlFor="signup-email">
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputCls}
            required
          />
        </Field>

        <Field label="Password" htmlFor="signup-password">
          <div className="relative">
            <input
              id="signup-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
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
          {loading ? 'Creating account…' : 'Create account'}
        </button>
      </form>

      <OrRule />

      <button type="button" onClick={handleGoogleSignup} className={secondaryBtn}>
        <GoogleIcon />
        Sign up with Google
      </button>

      <p className="mt-8 border-t border-border-color pt-5 text-sm text-text-secondary">
        Already have an account?{' '}
        <button type="button" onClick={onSwitchToLogin} className={textLink}>
          Sign in
        </button>
      </p>
    </AuthLayout>
  );
}
