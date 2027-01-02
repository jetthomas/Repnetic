import { useEffect, useMemo, useRef, useState } from 'react';
import { getMyCoach, getProfile, syncBilling } from './api';
import { userIdOf } from './outbox';
import { POLICY_VERSION } from './policyVersion';
import { SAVED_PROFILE, savedProfile } from './session';
import { switchTo } from './text';

// Who is signed in: name, photo and membership, shared by the nav bar and the pages, and their PT link.
// membership: 'done' back from paying at Stripe
export default function useProfile(token, membership) {
  const [profile, setProfile] = useState(null);
  const [failed, setFailed] = useState(false); // the app opens without it, as with no signal
  // Until it loads, the plan and name saved on this phone last visit, so a reload draws the right
  // tabs, pages and name at once. Only this member's (another's is never shown); gone on log out
  const saved = useMemo(() => token && savedProfile(token), [token]);
  const known = profile ?? saved;
  // Something may still have to be answered before the app opens (AgeGate, PrivacyGate), and only the
  // profile says so: the logo till then, not a page the question then replaces. Not for a member who
  // had answered it all when this phone last saved them
  const opening = !profile && !failed && saved?.policy !== POLICY_VERSION;
  useEffect(() => {
    if (!profile || !token) return;
    const { plus, isCoach, hasPt, pastPt, firstName, lastName, email } = profile;
    const policy = profile.ageChecked === false ? null : profile.privacyAccepted;
    try {
      localStorage.setItem(
        SAVED_PROFILE,
        JSON.stringify({
          user: userIdOf(token),
          plus,
          isCoach,
          hasPt,
          pastPt,
          firstName,
          lastName,
          email,
          policy,
        }),
      );
    } catch {
      // Phone storage full: only next visit's quick start is lost, the live profile still shows
    }
  }, [profile, token]);

  // Goes up on each log out, so a profile still loading for the last member can't land on the next
  const login = useRef(0);
  // Whose photo the profile shows: a token renewed (each hour) checks the rest without downloading it
  const photoOf = useRef(null);
  // The last /me/coach answer (loadCoach): null until a dashboard visit asks
  const [coach, setCoach] = useState(null);
  // A profile checked without its photo keeps the one shown
  const withPhotoKept = (p) => (old) => ({ ...p, avatar: old?.avatar ?? null });

  // Right after paying, the webhook may still be on its way, so ask again every 2 s for up to 10 s
  useEffect(() => {
    if (!token) return;
    let tries = membership === 'done' ? 5 : 1;
    let timer;
    let plusNow = false;
    // The token changed (a new hour, or logged out): this load is no longer the one to show
    let stale = false;
    // sync: back from Stripe, so the API reads Stripe itself first in case the webhook failed.
    // If that fails too, the profile still shows whatever the webhook saved
    const check = (sync) => {
      clearTimeout(timer);
      const me = userIdOf(token);
      const photo = photoOf.current !== me;
      (sync ? syncBilling(token).catch(() => {}) : Promise.resolve())
        .then(() => getProfile(token, photo))
        .then((p) => {
          if (stale) return;
          if (photo) photoOf.current = me;
          setProfile(photo ? p : withPhotoKept(p));
          // Picked on another of their devices
          if (p.language) switchTo(p.language);
          plusNow = p.plus;
          tries -= 1;
          if (!p.plus && tries > 0) timer = setTimeout(() => check(sync), 2000);
        })
        .catch(() => stale || setFailed(true));
    };
    check(membership === 'done');
    // The home-screen app opens Stripe in a separate browser view, so check again when it's back on screen.
    // Only after Continue to payment (UpgradeDialog), and only until they have Plus: otherwise every
    // app switch between sets would ask Stripe and download the profile again
    const onShow = () =>
      document.visibilityState === 'visible' &&
      !plusNow &&
      sessionStorage.getItem('checkout') &&
      check(true);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      stale = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [token, membership]);

  // After a PT link changes: the tabs and the dashboard's invite card read hasPt and ptInvites from it.
  // Not if they logged out meanwhile: it's the last member's
  const reload = () => {
    const mine = login.current;
    getProfile(token, false)
      .then((p) => mine === login.current && setProfile(withPhotoKept(p)))
      .catch(() => {});
  };
  // The member ended their PT, or deleted messages from one. now: { hasPt, pastPt }; with neither the PT tab goes
  // at once, even if the profile then fails to load
  const ptChanged = (now) => {
    setProfile((p) => p && { ...p, ...now });
    reload();
  };
  // Back on the dashboard (its tab, or the back gesture): a PT's invite sent meanwhile shows, and a
  // link the PT ended goes. /me/coach, not the whole profile with its photo. The dashboard's invite
  // card shows this answer rather than asking again
  const loadCoach = () => {
    const mine = login.current;
    getMyCoach(token)
      .then((c) => {
        if (mine !== login.current) return;
        setCoach(c);
        setProfile(
          (p) =>
            p && {
              ...p,
              ptInvites: c.invites.length,
              hasPt: !!c.active,
              pastPt: c.past?.length > 0,
            },
        );
      })
      .catch(() => {});
  };
  // An invite answered on the dashboard: the card goes, and Accept brings the PT tab
  const coachChanged = () => {
    reload();
    loadCoach();
  };
  // Logged out. Refs, setters and what's saved here only, as App's logOut needs
  const forget = () => {
    login.current += 1;
    photoOf.current = null;
    setCoach(null);
    localStorage.removeItem(SAVED_PROFILE);
    setProfile(null);
    setFailed(false);
  };

  return {
    profile,
    setProfile,
    known,
    opening,
    coach,
    loadCoach,
    ptChanged,
    coachChanged,
    forget,
  };
}
