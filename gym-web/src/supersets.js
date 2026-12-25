// Supersets: an exercise with `withNext` is done as a superset with the one after it, so a run of
// linked exercises is one superset. Workouts, routines and drafts all store it this way

// Each exercise's superset number; linked exercises share one. [A linked, B, C] -> [0, 0, 2]
export const supersetIds = (exercises) =>
  exercises.reduce(
    (ids, _, i) => [...ids, i > 0 && exercises[i - 1].withNext ? ids[i - 1] : i],
    [],
  );

// The list as its supersets, in order; an exercise on its own is a group of one
export function groupsOf(list) {
  const ids = supersetIds(list);
  return [...new Set(ids)].map((id) => list.filter((_, k) => ids[k] === id));
}

// The list without exercise i. The one before it stays linked only if i was linked on too:
// taking B out of A+B+C leaves A+C, but out of A+B then C it leaves A on its own
export const withoutExercise = (list, i) =>
  list
    .filter((_, k) => k !== i)
    .map((e, k) => (k === i - 1 ? { ...e, withNext: e.withNext && list[i].withNext } : e));

// The list with exercise i one place up (by = -1) or down (1). Inside a superset it swaps with its
// neighbour; at a superset's edge the whole superset moves past the one next to it, so moving never
// splits one up or joins two
export function moveExercise(list, i, by) {
  const ids = supersetIds(list);
  if (ids[i] === ids[i + by]) {
    const places = list.map((_, k) => (k === i ? i + by : k === i + by ? i : k));
    // The links belong to the places, not to the exercises that swap
    return places.map((from, k) => ({ ...list[from], withNext: list[k].withNext }));
  }
  const [first, second] = [ids[i], ids[i + by]].sort((a, b) => a - b);
  const group = (id) => list.filter((_, k) => ids[k] === id);
  const moved = [...group(second), ...group(first)];
  return [...list.slice(0, first), ...moved, ...list.slice(first + moved.length)];
}
