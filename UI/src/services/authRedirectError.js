// When a Google sign-in fails on Supabase's side, Supabase sends the browser
// back with the reason in the URL (?error_description=... or #error_description=...).
// The usual cause here is the database's @sjsu.edu rule refusing a non-SJSU
// Google account, which Supabase reports as "Database error saving new user".
// Without this the login page came back blank and the user never learned why.
//
// Imported by supabaseClient.js before createClient(), so the URL is read
// before supabase-js parses or clears it.

export const NON_SJSU_MESSAGE =
  'Only @sjsu.edu accounts can sign in. Use your SJSU Google account, or continue as a guest.';

const AUTH_PARAMS = ['error', 'error_code', 'error_description'];

export function messageFor(description) {
  if (/database error saving new user|sjsu\.edu/i.test(description)) return NON_SJSU_MESSAGE;
  return `Sign-in failed: ${description}`;
}

function readAuthRedirectError() {
  if (typeof window === 'undefined') return '';
  try {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const raw =
      url.searchParams.get('error_description') || hash.get('error_description') ||
      url.searchParams.get('error') || hash.get('error');
    if (!raw) return '';
    // Take the reason out of the address bar so a reload doesn't show it again.
    for (const p of AUTH_PARAMS) {
      url.searchParams.delete(p);
      hash.delete(p);
    }
    const rest = hash.toString();
    url.hash = rest ? `#${rest}` : '';
    window.history.replaceState(window.history.state, '', url.toString());
    return messageFor(raw.replace(/\+/g, ' '));
  } catch {
    return '';
  }
}

export const authRedirectError = readAuthRedirectError();
