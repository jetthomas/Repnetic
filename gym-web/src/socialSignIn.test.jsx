import { readFileSync } from 'node:fs';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { expect, test, vi } from 'vitest';
import { GOOGLE_KEPT, signInWith } from './socialSignIn';

// The plugin as it behaves on the website: a Google sign-in leaves its tokens in localStorage
vi.mock('@capgo/capacitor-social-login', () => ({
  SocialLogin: {
    initialize: vi.fn(() => Promise.resolve()),
    login: vi.fn(async () => {
      localStorage.setItem(
        GOOGLE_KEPT,
        JSON.stringify({ accessToken: 'google-access', idToken: 'google-id-token' }),
      );
      return { result: { idToken: 'google-id-token' } };
    }),
  },
}));

test('a Google sign-in hands over its token and leaves no copy in the browser', async () => {
  const proof = await signInWith('google');
  expect(proof).toEqual(
    expect.objectContaining({ provider: 'google', idToken: 'google-id-token' }),
  );
  // Left there, it would sign the member back in for whoever uses this browser next
  expect(localStorage.getItem(GOOGLE_KEPT)).toBeNull();
});

// Without a nonce the iPhone plugin reuses the last sign-in's token, too old for the API
test('every Google sign-in asks for a fresh token with a nonce of its own', async () => {
  await signInWith('google');
  await signInWith('google');
  const nonces = SocialLogin.login.mock.calls.map(([{ options }]) => options.nonce);
  expect(nonces).toHaveLength(2);
  expect(nonces[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(nonces[1]).not.toBe(nonces[0]);
});

// An upgrade that renames the key would quietly undo the clean-up above
test('GOOGLE_KEPT is the key the installed plugin keeps Google tokens under', () => {
  const plugin = readFileSync(
    'node_modules/@capgo/capacitor-social-login/dist/esm/google-provider.js',
    'utf8',
  );
  expect(plugin).toContain(`GOOGLE_STATE_KEY = '${GOOGLE_KEPT}'`);
});
