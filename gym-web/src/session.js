import { confirmEmail, logout, refresh } from './api';
import { userIdOf } from './outbox';

// What App.jsx keeps on this device about who is signed in, and its calls to the server about it

// The plan and name kept on this phone between visits (useProfile), with whose they are
export const SAVED_PROFILE = 'profile-saved';
export function savedProfile(token) {
  try {
    const kept = JSON.parse(localStorage.getItem(SAVED_PROFILE));
    return kept?.user === userIdOf(token) ? kept : null;
  } catch {
    return null; // not JSON: as if nothing was saved
  }
}

// On this phone while the server hasn't heard about a log out (no signal). Its "Stay logged in"
// cookie still works, and only the server can clear it, so until then it mustn't sign anyone in
export const LOG_OUT_OWED = 'log-out-owed';

// Tells the server to end the session, so its token and cookie stop working. With no signal it stays
// owed: tried again once online, or when the app is next opened
export async function endOnServer(token) {
  // A token over an hour old, or none left: the cookie gives a fresh one
  const withCookie = async () => {
    const { accessToken } = await refresh();
    // Someone logged in while that was on its way: the session is theirs now
    if (localStorage.getItem(LOG_OUT_OWED)) await logout(accessToken);
  };
  try {
    if (!token) await withCookie();
    else
      await logout(token).catch((err) => {
        if (err.status !== 401) throw err;
        return withCookie();
      });
  } catch (err) {
    // Only a 401 means there's no session left to end
    if (err.status !== 401) return;
  }
  localStorage.removeItem(LOG_OUT_OWED);
}

// Opens a new email address's link as whoever stayed logged in on this phone. The link works once, and
// StrictMode runs effects twice in development: both runs share the one answer, or the second would
// show "invalid" over the first one's "Email changed"
const emailLinks = new Map();
export function confirmEmailHere(link) {
  if (!emailLinks.has(link))
    emailLinks.set(
      link,
      refresh().then((r) => confirmEmail(r.accessToken, link)),
    );
  return emailLinks.get(link);
}
