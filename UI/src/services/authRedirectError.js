// Read failed redirects before the Supabase client parses the browser URL.
import { NON_SJSU_MESSAGE } from './signInPolicy.js';

const AUTH_PARAMS = ['error', 'error_code', 'error_description'];
const RETRY_MESSAGE = 'Google sign-in couldn’t be completed. Try again or continue as a guest.';

export function messageFor(description, code = '') {
  if (/^database error saving new user[.!]?$|only @sjsu\.edu/i.test(description.trim())) return NON_SJSU_MESSAGE;
  if (code === 'access_denied' || description === 'access_denied') {
    return 'Google sign-in was cancelled or denied. Try again or continue as a guest.';
  }
  return RETRY_MESSAGE;
}

export function authRedirectResult(href) {
  const url = new URL(href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const param = (name) => url.searchParams.get(name) || hash.get(name);
  const code = param('error_code') || param('error') || '';
  const description = param('error_description') || '';
  if (!code && !description) return null;
  for (const name of AUTH_PARAMS) {
    url.searchParams.delete(name);
    if (hash.has(name)) {
      hash.delete(name);
      url.hash = hash.toString();
    }
  }
  return { url: url.href, message: messageFor(description, code) };
}

function readAuthRedirectError() {
  if (typeof window === 'undefined') return '';
  try {
    const result = authRedirectResult(window.location.href);
    if (!result) return '';
    window.history.replaceState(window.history.state, '', result.url);
    return result.message;
  } catch {
    return RETRY_MESSAGE;
  }
}

export const authRedirectError = readAuthRedirectError();
