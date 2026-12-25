import { signInWith } from './socialSignIn';

// What the API asks for before it deletes the account or changes the email: the password, or a fresh
// Apple or Google sign-in from a member who has none. null when they close the sign-in sheet
export default async function confirmation(hasPassword, password, provider) {
  if (hasPassword) return { password };
  const proof = await signInWith(provider);
  return proof && { provider: proof.provider, idToken: proof.idToken };
}
