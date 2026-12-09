export const NON_SJSU_MESSAGE =
  'Only @sjsu.edu accounts can sign in. Use your SJSU Google account, or continue as a guest.';
export const NEW_ACCOUNT_HINT = 'New here? Continue with Google using your SJSU account.';
export const UNCONFIRMED_MESSAGE = 'This email has not been confirmed. Continue with your SJSU Google account.';

export function normalizeSjsuEmail(email) {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return /^[^@\s]+@sjsu\.edu$/.test(normalized) ? normalized : null;
}

export function sessionAccessError(user) {
  if (!normalizeSjsuEmail(user.email)) return NON_SJSU_MESSAGE;
  return user.email_confirmed_at ? '' : UNCONFIRMED_MESSAGE;
}

export function googleSignInOptions(origin) {
  return { redirectTo: origin, queryParams: { hd: 'sjsu.edu', prompt: 'select_account' } };
}

export function passwordSignInError(error) {
  if (error?.code === 'email_not_confirmed') return UNCONFIRMED_MESSAGE;
  if (error?.code === 'invalid_credentials' || error?.message === 'Invalid login credentials') {
    return `That email or password didn’t match. ${NEW_ACCOUNT_HINT}`;
  }
  return 'Email sign-in is unavailable right now. Try again in a moment.';
}
