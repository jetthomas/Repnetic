// The routine to do next: the first one never done, else the one done longest ago. A workout counts
// for a routine when it has the routine's name, as one started from it does. `workouts` is History,
// newest first; one not in it is older than all of them, so it's still the one to pick. Routines
// whose exercises were all deleted can't be started, so they're left out.
// Returns { routine, last } (last: that workout's date, or null), or null with none
export function nextRoutine(routines, workouts) {
  const key = (name) => name.trim().toLowerCase();
  let pick = null;
  for (const routine of routines.filter((r) => r.exercises.length > 0)) {
    const last = workouts.find((w) => key(w.name) === key(routine.name))?.date ?? null;
    if (!last) return { routine, last };
    if (!pick || new Date(last) < new Date(pick.last)) pick = { routine, last };
  }
  return pick;
}
