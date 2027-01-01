import { useEffect } from 'react';
import { userIdOf } from './outbox';
import { keep, readKept } from './phoneStore';

// What this member had last time on this phone: { workouts: any at all, routines: how many, target: a
// calorie target is set }. A page still loading holds its place with the shape it will have: a new
// member's pages look nothing like the rest's. A field is missing until it's known. Gone on log out
const KEY = 'page-shape';
export const forgetShape = () => localStorage.removeItem(KEY);

function kept(user) {
  const shape = readKept(KEY);
  return shape?.user === user ? shape : { user };
}

// `seen`: what the screen's own loads say, undefined for one still on its way
export default function usePageShape(token, seen) {
  const user = userIdOf(token);
  const now = JSON.stringify(seen); // leaves out what's undefined
  useEffect(() => {
    if (now !== '{}') keep(KEY, { ...kept(user), ...JSON.parse(now) });
  }, [user, now]);
  return { ...kept(user), ...JSON.parse(now) };
}
