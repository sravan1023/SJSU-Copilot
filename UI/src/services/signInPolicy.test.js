import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NEW_ACCOUNT_HINT, NON_SJSU_MESSAGE, UNCONFIRMED_MESSAGE, googleSignInOptions,
  normalizeSjsuEmail, passwordSignInError, sessionAccessError,
} from './signInPolicy.js';
import { authRedirectResult } from './authRedirectError.js';

test('Google sends the original app origin and opens the SJSU account picker', () => {
  const origin = 'https://sjsuss-demo.firebaseapp.com';
  assert.deepEqual(googleSignInOptions(origin), {
    redirectTo: origin,
    queryParams: { hd: 'sjsu.edu', prompt: 'select_account' },
  });
});

test('account sessions require a confirmed address in the exact SJSU domain', () => {
  assert.equal(normalizeSjsuEmail('  Setup@SJSU.EDU '), 'setup@sjsu.edu');
  for (const email of ['', null, '@sjsu.edu', 'name@gmail.com', 'name@sjsu.edu.example', 'name@other@sjsu.edu']) {
    assert.equal(sessionAccessError({ email, email_confirmed_at: '2026-12-09' }), NON_SJSU_MESSAGE);
  }
  assert.equal(sessionAccessError({ email: 'name@sjsu.edu' }), UNCONFIRMED_MESSAGE);
  assert.equal(sessionAccessError({ email: 'name@sjsu.edu', email_confirmed_at: '2026-12-09' }), '');
});

test('password errors direct new users to Google without exposing provider details', () => {
  assert.match(passwordSignInError({ code: 'invalid_credentials' }), /Continue with Google/);
  assert.ok(passwordSignInError({ message: 'Invalid login credentials' }).includes(NEW_ACCOUNT_HINT));
  assert.equal(passwordSignInError({ code: 'email_not_confirmed' }), UNCONFIRMED_MESSAGE);
  assert.ok(!passwordSignInError({ message: 'upstream private detail' }).includes('private'));
});

test('OAuth refusal messages remove provider parameters from query and hash', () => {
  const origin = 'https://app.example.test';
  const refusal = authRedirectResult(origin + '/?keep=1&error=server_error#error_description=Database+error+saving+new+user');
  assert.equal(refusal.message, NON_SJSU_MESSAGE);
  assert.equal(refusal.url, origin + '/?keep=1');
  const denied = authRedirectResult(origin + '/#error=access_denied&tab=chat');
  assert.match(denied.message, /cancelled or denied/);
  assert.equal(denied.url, origin + '/#tab=chat');
  const opaque = authRedirectResult(origin + '/?error_code=unavailable&error_description=private+details#campus');
  assert.match(opaque.message, /couldn’t be completed/);
  assert.equal(opaque.url, origin + '/#campus');
  assert.equal(authRedirectResult(origin + '/#access_token=example&token_type=bearer'), null);
});
