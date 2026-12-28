import { LANGUAGE, t } from './text.js';

// Every call goes to .../api/..., which Vite (or the proxy in production) forwards to the Rust API.
// The phone apps aren't served by either, so VITE_API_URL gives it the full address. It must still end
// in /api: the "Stay logged in" cookie is only sent to /api/auth.
// ?. because import.meta.env only exists in Vite's builds; the tests run in plain Node
const BASE = import.meta.env?.VITE_API_URL ?? '/api';
// App sets this. Given a dead token it answers with a fresh one for the same member, or null once it
// has sent them to the login screen; it throws when there's no signal to find out
let onSessionExpired = async () => null;
export const setOnSessionExpired = (fn) => {
  onSessionExpired = fn;
};
// { token, fresh }: the renewal on its way, shared by every request that hit the same dead token
let renewal = null;
function renew(token) {
  if (renewal?.token !== token) {
    const mine = { token, fresh: onSessionExpired(token) };
    const done = () => {
      if (renewal === mine) renewal = null;
    };
    renewal = mine;
    mine.fresh.then(done, done);
  }
  return renewal.fresh;
}
async function request(path, options = {}, retried = false) {
  const { method = 'GET', body, token, timeout = 20_000, signal, keepalive } = options;
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;
  // Its messages come back in the app's language
  if (LANGUAGE !== 'en') headers['X-Language'] = LANGUAGE;

  let res, text, data;
  try {
    res = await fetch(BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      // Weak gym signal can leave a request hanging for minutes; give up so it can be tried again
      signal: signal ?? AbortSignal.timeout(timeout),
      keepalive,
    });
    // The API sends JSON on success and plain text on errors
    text = await res.text();
    const isJson = res.headers.get('content-type')?.includes('application/json');
    data = text && isJson ? JSON.parse(text) : text;
  } catch {
    // The server can't be reached at all, took too long, or its answer was cut off halfway
    throw new Error(t('api.couldntConnectCheckYourInternet'));
  }

  if (!res.ok) {
    // The token lasts an hour. A 401 comes before the API does anything, so sending it again is safe,
    // and only once: an Apple or Google sign-in that didn't work is a 401 too
    if (res.status === 401 && token && !retried) {
      const fresh = await renew(token);
      if (fresh) return request(path, { ...options, token: fresh }, true);
    }
    // The API's errors are plain text meant for the member. Anything else isn't a message: the
    // web page Cloudflare answers with when the API or its tunnel is down, or the proxy's empty 500
    const ours = text && res.headers.get('content-type')?.startsWith('text/plain');
    const error = new Error(
      ours
        ? text
        : res.status >= 500
          ? t('api.repneticsServerIsntAnsweringTry')
          : res.statusText || t('api.requestFailed'),
    );
    error.status = res.status;
    throw error;
  }

  return data;
}

// Adds something, once: the server stores each clientId once. Without it, one whose answer got lost is
// added twice, by Chrome, which sends it again by itself, or by the member's next tap. So the same thing
// sent again soon after getting no answer keeps its id; later on, it's more likely a second helping
const SAME_TRY_MS = 2 * 60_000;
const unanswered = new Map(); // what was sent -> { clientId, at }
async function addOnce(path, token, body) {
  const sent = path + JSON.stringify(body);
  const last = unanswered.get(sent);
  const clientId = last && Date.now() - last.at < SAME_TRY_MS ? last.clientId : crypto.randomUUID();
  try {
    // An outbox food comes with its own
    const answer = await request(path, { method: 'POST', token, body: { clientId, ...body } });
    unanswered.delete(sent);
    return answer;
  } catch (err) {
    // Refused = not added, so there's nothing to add twice
    if (err.status < 500) unanswered.delete(sent);
    else unanswered.set(sent, { clientId, at: Date.now() });
    throw err;
  }
}

// Only mails a link to `email`: the change happens when it's opened (confirmEmail).
// confirmation as for deleteAccount
export const changeEmail = (token, email, confirmation) =>
  request('/account/email', { method: 'POST', token, body: { email, ...confirmation } });

export const confirmEmail = (token) => request('/auth/email', { method: 'POST', body: { token } });

export const changePassword = (token, current, next) =>
  request('/auth/password', { method: 'POST', token, body: { current, new: next } });

export const confirm2fa = (token, code) =>
  request('/auth/2fa/confirm', { method: 'POST', token, body: { code } });

export const createExercise = (token, exercise) =>
  request('/admin/exercises', { method: 'POST', token, body: exercise });

export const sendResetLink = (token, userId) =>
  request(`/admin/users/${userId}/reset-link`, { method: 'POST', token });

export const createWorkout = (token, workout) =>
  request('/workouts', { method: 'POST', body: workout, token });

// The workout in progress, for the member's other devices (draftSync.js). have: the clientId of the one
// on this device. A short wait: the dashboard holds its place for the answer
export const getDraft = (token, have) =>
  request(`/me/draft?have=${have}`, { token, timeout: 5000 });
// keepalive: sent even as the app closes, which browsers allow up to 64 KB
export const putDraft = (token, draft, keepalive = false) =>
  request('/me/draft', {
    method: 'PUT',
    token,
    body: draft,
    keepalive: keepalive && draft.body.length < 30_000,
  });
export const deleteDraft = (token, clientId) =>
  request(`/me/draft/${clientId}`, { method: 'DELETE', token });

// Past workouts from another app's CSV (ImportCard), up to IMPORT_BATCH at once (the API's limit):
// the API gives imports their own, larger allowance
export const IMPORT_BATCH = 25;
export const importWorkouts = (token, workouts) =>
  request('/workouts/import', { method: 'POST', body: { workouts }, token });

// Only deactivates; eraseAccount deletes for good. confirmation: { password }, or for a member who
// has none, { provider, idToken } from a fresh Apple or Google sign-in
export const deleteAccount = (token, confirmation) =>
  request('/auth/delete', { method: 'DELETE', token, body: confirmation });

export const deleteAvatar = (token) => request('/account/avatar', { method: 'DELETE', token });

// The member read this version of the privacy policy (its date, YYYY-MM-DD) to the end and accepted it
export const acceptPrivacy = (token, version) =>
  request('/account/privacy', { method: 'PUT', token, body: { version } });

// The member's date of birth (YYYY-MM-DD), asked for once if they never gave one (AgeGate.jsx)
export const putBirthDate = (token, birthDate) =>
  request('/account/birth-date', { method: 'PUT', token, body: { birthDate } });

export const deleteExercise = (token, id) =>
  request(`/admin/exercises/${id}`, { method: 'DELETE', token });

export const disable2fa = (token, password, code) =>
  request('/auth/2fa/disable', { method: 'POST', token, body: { password, code } });

// Deletes the account, its workouts, food log and profile; there's no undo. confirmation as for deleteAccount
export const eraseAccount = (token, confirmation) =>
  request('/auth/erase', { method: 'DELETE', token, body: confirmation });

// How many routines hold it, every member's counted: { routines }
export const getExerciseRoutines = (token, id) =>
  request(`/admin/exercises/${id}/routines`, { token });

// Everything they've logged, oldest first, for the Account screen's Export: { workouts, food,
// bodyWeights, water, measurements }. It comes in pages, the newest first, till one has no `more`.
// onPage(done, pages) after each; pages is undefined from an API that doesn't count them yet
export async function getExport(token, onPage) {
  let all = {};
  let total;
  for (let page = 0; ; page += 1) {
    const count = page ? '' : '&count=true';
    const { more, pages, ...part } = await request(`/me/export?page=${page}${count}`, { token });
    total ??= pages;
    all = Object.fromEntries(
      Object.entries(part).map(([kind, rows]) => [kind, [...rows, ...(all[kind] ?? [])]]),
    );
    onPage?.(page + 1, total);
    if (!more) return all;
  }
}

export const forgotPassword = (email, captcha) =>
  request('/auth/forgot', { method: 'POST', body: { email, captcha } });

// The whole library; the screens search it themselves (ExerciseSearch.jsx). `timeout` in ms: shorter
// when a copy is kept on the phone to fall back on (exerciseCache.js)
export const getExercises = (token, timeout) => request('/exercises', { token, timeout });

// How to do an exercise whose `howTo` is true (Plus): { steps }, in order
export const getHowTo = (token, id) => request(`/exercises/${id}/how-to`, { token });

// The ids of the 10 exercises the member logged most recently, newest first: the picker's Recent
export const getRecentExercises = (token) => request('/me/exercises/recent', { token });

// { e1rmKg, bodyweightReps, next, previous }: the member's bests on it so far (null if never done), for PRs.
// Plus members also get `next` ({ topKg, up }, or null): what last time's sets say about today, against
// `reps`, the routine's target (none = last time's first set's). `previous`:
// last time's sets. A short wait: adding an exercise waits on it, and the workout carries on without it
export const getBest = (token, exerciseId, reps) =>
  request(`/exercises/${exerciseId}/best${reps ? `?reps=${reps}` : ''}`, { token, timeout: 4000 });

// The member's routines: [{ id, name, exercises: [{ exerciseId, name, equipment, sets, reps, weightKg, rir }] }]
export const getRoutines = (token) => request('/routines', { token });
// { name, exercises: [{ exerciseId, sets, reps, weightKg, rir }] }, targets null = none; free members can keep 3
export const createRoutine = (token, routine) => addOnce('/routines', token, routine);
export const updateRoutine = (token, id, routine) =>
  request(`/routines/${id}`, { method: 'PUT', token, body: routine });
export const deleteRoutine = (token, id) => request(`/routines/${id}`, { method: 'DELETE', token });

// [{ muscle, sets }] for the muscles trained in the last `days` days
export const getMuscles = (token, days = 30) => request(`/me/muscles?days=${days}`, { token });

// Food next to training for the last 16 weeks, this one last: { weeks, lifts, profile } (insights.js).
// The offset is minutes ahead of UTC, so a week starts at the member's own midnight
export const getInsights = (token) =>
  request(`/me/insights?offset=${-new Date().getTimezoneOffset()}`, { token });

// The best on every exercise ever done, newest first (RecordsCard.jsx): [{ exerciseId, name,
// equipment, at, est1rmKg or reps, beatEarlier, heaviest: { weightKg, reps, at } or null }]
export const getRecords = (token) => request('/me/records', { token });

// One year of training (YearReview.jsx), from its first midnight here to its last: { workouts and
// records: when each one, and each with a PR, began; durationSec, volumeKg, lifts, muscle }
export const getYear = (token, year) => {
  const starts = (y) => new Date(y, 0, 1).toISOString();
  return request(`/me/year?from=${starts(year)}&to=${starts(year + 1)}`, { token });
};

// photo false: all but the photo (avatar null), for a check while the one shown stays
export const getProfile = (token, photo = true) =>
  request(photo ? '/account' : '/account?photo=false', { token });

// Login counts per day from `from` to `to` (YYYY-MM-DD, both included)
export const getStats = (token, from, to) =>
  request(`/admin/stats?from=${from}&to=${to}`, { token });

export const getUsers = (token) => request('/admin/users', { token });

// The Admin Status card's database figures: { queryMs, usedMb, maxMb }, maxMb null off Azure SQL
export const getDbHealth = (token) => request('/admin/health', { token });

// Discount codes for Plus, kept by Stripe (discounts.rs). A new one: { code, percentOff, duration,
// months, maxUses, expiresAt }; the list and the answer are the codes' shape in discounts.js
export const getDiscounts = (token) => request('/admin/discounts', { token });
export const createDiscount = (token, discount) =>
  request('/admin/discounts', { method: 'POST', token, body: discount });
export const turnOffDiscount = (token, id) =>
  request(`/admin/discounts/${id}/off`, { method: 'POST', token });

// What's new and What's coming up (notices.rs): { id, title, body }. The member's unseen announcement
// comes with getProfile; the admin's live one (or null) also has postedAt
export const seeAnnouncement = (token, id) =>
  request('/account/announcement', { method: 'PUT', token, body: { id } });
export const getUpcoming = (token) => request('/upcoming', { token });
export const getAnnouncement = (token) => request('/admin/announcement', { token });
export const postAnnouncement = (token, notice) =>
  request('/admin/announcement', { method: 'POST', token, body: notice });
export const endAnnouncement = (token) =>
  request('/admin/announcement', { method: 'DELETE', token });
export const addUpcoming = (token, item) =>
  request('/admin/upcoming', { method: 'POST', token, body: item });
export const removeUpcoming = (token, id) =>
  request(`/admin/upcoming/${id}`, { method: 'DELETE', token });

// Throws a 500 or more while the server, or the database behind it, is down
export const serverReady = () => request('/ready');

// How long the API takes to answer this device, in ms. /health touches no database
export async function timeApi() {
  const started = performance.now();
  await request('/health');
  return performance.now() - started;
}

export const getWorkout = (token, id) => request(`/workouts/${id}`, { token });

// History, 200 at a time, newest first; `offset` skips that many to get older ones
export const getWorkouts = (token, offset = 0) =>
  request(offset ? `/workouts?offset=${offset}` : '/workouts', { token });

// When every one of the member's workouts started, for the streak
export const getWorkoutDays = (token) => request('/me/workout-days', { token });

// Replaces a saved workout (same body as createWorkout, without clientId)
export const updateWorkout = (token, id, workout) =>
  request(`/workouts/${id}`, { method: 'PUT', token, body: workout });

export const deleteWorkout = (token, id) => request(`/workouts/${id}`, { method: 'DELETE', token });

// The member's own exercises, which only they see (Settings → My exercises)
export const createMyExercise = (token, exercise) =>
  request('/me/exercises', { method: 'POST', token, body: exercise });
export const updateMyExercise = (token, id, exercise) =>
  request(`/me/exercises/${id}`, { method: 'PUT', token, body: exercise });
export const deleteMyExercise = (token, id) =>
  request(`/me/exercises/${id}`, { method: 'DELETE', token });

export const login = (email, password, remember, captcha) =>
  request('/auth/login', { method: 'POST', body: { email, password, remember, captcha } });

// Signs in with what Apple's or Google's sheet gave (socialSignIn.js), plus remember and, after
// "Account is deactivated.", reactivate. Answers as login does
export const socialLogin = (body) => request('/auth/social', { method: 'POST', body });

export const logout = (token) => request('/auth/logout', { method: 'POST', token });

// The app's language on every device, and of the emails and notifications they get
export const putLanguage = (token, language) =>
  request('/account/language', { method: 'PUT', token, body: { language } });

// Marketing emails on or off
export const putMarketing = (token, on) =>
  request('/account/marketing', { method: 'PUT', token, body: { on } });

// No more marketing emails to this address, a member's or not (Unsubscribe.jsx)
export const unsubscribe = (email) => request('/unsubscribe', { method: 'POST', body: { email } });

// Who said yes to marketing emails, and who said stop: { optedIn, optedOut }, each [{ email, at }]
export const getMarketing = (token) => request('/admin/marketing', { token });

export const putName = (token, firstName, lastName) =>
  request('/account/name', { method: 'PUT', token, body: { firstName, lastName } });

export const putAvatar = (token, image) =>
  request('/account/avatar', { method: 'PUT', token, body: { image } });

// Account > Help: emailed to support, who reply to the member's email
export const sendSupport = (token, message) =>
  request('/account/support', { method: 'POST', token, body: { message } });

export const reactivateAccount = (email, password, captcha) =>
  request('/auth/reactivate', { method: 'POST', body: { email, password, captcha } });

export const reactivateUser = (token, userId) =>
  request(`/admin/users/${userId}/reactivate`, { method: 'POST', token });

// Uses the "Stay logged in" cookie; fetch sends same-origin cookies by default. 6 s, not 20: opening
// the app waits on it with only the logo showing, and offline mode is there if it gives up
export const refresh = () => request('/auth/refresh', { method: 'POST', timeout: 6000 });

export const register = (firstName, lastName, email, password, birthDate, marketing, captcha) =>
  request('/auth/register', {
    method: 'POST',
    body: { firstName, lastName, email, password, birthDate, marketing, captcha },
  });

export const resetPassword = (resetToken, password, code) =>
  request('/auth/reset', { method: 'POST', body: { token: resetToken, password, code } });

// Admin, PT or member (KAN-28): one role each
export const setRole = (token, userId, role) =>
  request(`/admin/users/${userId}/role`, { method: 'PUT', token, body: { role } });

export const setup2fa = (token, password) =>
  request('/auth/2fa/setup', { method: 'POST', token, body: { password } });

export const updateExercise = (token, id, exercise) =>
  request(`/admin/exercises/${id}`, { method: 'PUT', token, body: exercise });

export const verify2fa = (challenge, code, remember) =>
  request('/auth/2fa/verify', { method: 'POST', body: { challenge, code, remember } });

export const verifyEmail = (token) => request('/auth/verify', { method: 'POST', body: { token } });

// The member's own food, body and membership; the server never takes a user id here
export const addFood = (token, food) => addOnce('/me/food', token, food);
export const deleteFood = (token, id) => request(`/me/food/${id}`, { method: 'DELETE', token });
export const deleteHealth = (token) => request('/me/health', { method: 'DELETE', token });
export const getFood = (token, date) => request(`/me/food?date=${date}`, { token });
export const getHealth = (token) => request('/me/health', { token });
// Plus only: [{ at, est1rmKg, reps }] for an exercise, one per workout, oldest first
export const getProgress = (token, exerciseId) =>
  request(`/exercises/${exerciseId}/progress`, { token });
export const getRecentFood = (token, meal = '') =>
  request(`/me/food/recent?meal=${meal}`, { token });
// Plus only: { name, kcal, proteinG, carbsG, fatG } per 100 g
export const lookupBarcode = (token, code) =>
  request(`/food/barcode/${encodeURIComponent(code)}`, { token });
export const openPortal = (token) => request('/billing/portal', { method: 'POST', token });
// `was`: the profile as the form opened with it (null = none yet), so targets the member's PT set since
// aren't undone. They stay if left alone here; if changed here too, it's a 409 and nothing is saved
export function saveHealth(token, profile, was) {
  const {
    goal = null,
    kcalTarget = null,
    proteinTargetG = null,
    carbsTargetG = null,
    fatTargetG = null,
  } = was ?? {};
  const targets = { goal, kcalTarget, proteinTargetG, carbsTargetG, fatTargetG };
  return request('/me/health', { method: 'PUT', token, body: { ...profile, was: targets } });
}
// What Plus costs, from Stripe: { amount (cents), currency, interval, intervalCount }
export const getPlusPrice = (token) => request('/billing/price', { token }); // no token: a visitor
export const startCheckout = (token, yearly = false) =>
  request('/billing/checkout', { method: 'POST', token, body: { yearly } });
export const syncBilling = (token) => request('/billing/sync', { method: 'POST', token });
export const updateFood = (token, id, food) =>
  request(`/me/food/${id}`, { method: 'PUT', token, body: food });
// Several foods into one meal at once: { date, meal, foods: [{ name, kcal, proteinG, carbsG, fatG }] }
export const addFoods = (token, body) => addOnce('/me/food/many', token, body);
// Saved meals, "My foods" in the food sheet: [{ id, name, foods }]. One with a single food is a custom food
export const getSavedMeals = (token) => request('/me/meals', { token });
export const saveMeal = (token, meal) => addOnce('/me/meals', token, meal);
export const deleteSavedMeal = (token, id) =>
  request(`/me/meals/${id}`, { method: 'DELETE', token });
// The member's recipes (Plus): [{ id, name, servings, method, foods }], by name
export const getRecipes = (token) => request('/me/recipes', { token });
export const createRecipe = (token, recipe) => addOnce('/me/recipes', token, recipe);
// Replaces it: name, servings, method and every food
export const updateRecipe = (token, id, recipe) =>
  request(`/me/recipes/${id}`, { method: 'PUT', token, body: recipe });
export const deleteRecipe = (token, id) =>
  request(`/me/recipes/${id}`, { method: 'DELETE', token });
// The last 90 weigh-ins, oldest first: [{ date, kg }]
export const getWeights = (token) => request('/me/weights', { token });
// The weight the member is aiming for: { kg }, null for none
export const getGoalWeight = (token) => request('/me/goal-weight', { token });
export const putGoalWeight = (token, kg) =>
  request('/me/goal-weight', { method: 'PUT', token, body: { kg } });
// One weigh-in; a second on the same day replaces the first
export const logWeight = (token, date, kg) =>
  request('/me/weights', { method: 'PUT', token, body: { date, kg } });
export const deleteWeight = (token, date) =>
  request(`/me/weights/${date}`, { method: 'DELETE', token });
// The day's water: { date, ml }, ml 0 when none is logged
export const getWater = (token, date) => request(`/me/water?date=${date}`, { token });
// Adds to the day's total, or takes off it (ml below 0), and answers with the new one, another device's
// water included
export const addWater = (token, date, ml) => addOnce('/me/water', token, { date, ml });
// Sets the day's total, for an import
export const setWater = (token, date, ml) =>
  request('/me/water', { method: 'PUT', token, body: { date, ml } });
// Body measurements, oldest first: [{ date, part, cm }]
export const getMeasurements = (token) => request('/me/measurements', { token });
// One part on one day; a second on the same day replaces the first
export const logMeasurement = (token, date, part, cm) =>
  request('/me/measurements', { method: 'PUT', token, body: { date, part, cm } });
export const deleteMeasurement = (token, date, part) =>
  request(`/me/measurements/${date}/${part}`, { method: 'DELETE', token });

// PT coaching (KAN-28). {id} is the link between a PT and a client, never a member's id
export const getClients = (token) => request('/coach/clients', { token });
export const inviteClient = (token, email) =>
  request('/coach/clients', { method: 'POST', token, body: { email } });
export const endClient = (token, id) =>
  request(`/coach/clients/${id}/end`, { method: 'POST', token });
// What a client logged, to look at: the same answers as their own calls give them
export const getClientWorkouts = (token, id, offset = 0) =>
  request(`/coach/clients/${id}/workouts${offset ? `?offset=${offset}` : ''}`, { token });
export const getClientWorkout = (token, id, workout) =>
  request(`/coach/clients/${id}/workouts/${workout}`, { token });
export const getClientFood = (token, id, date) =>
  request(`/coach/clients/${id}/food?date=${date}`, { token });
export const getClientWeights = (token, id) => request(`/coach/clients/${id}/weights`, { token });
// Their routines and calorie targets, which the PT can change
export const getClientRoutines = (token, id) => request(`/coach/clients/${id}/routines`, { token });
export const createClientRoutine = (token, id, routine) =>
  addOnce(`/coach/clients/${id}/routines`, token, routine);
export const updateClientRoutine = (token, id, routineId, routine) =>
  request(`/coach/clients/${id}/routines/${routineId}`, { method: 'PUT', token, body: routine });
export const deleteClientRoutine = (token, id, routineId) =>
  request(`/coach/clients/${id}/routines/${routineId}`, { method: 'DELETE', token });
// { goal, kcalTarget, proteinTargetG, carbsTargetG, fatTargetG, weightKg }, or null: never their answers
export const getClientTargets = (token, id) => request(`/coach/clients/${id}/targets`, { token });
export const saveClientTargets = (token, id, targets) =>
  request(`/coach/clients/${id}/targets`, { method: 'PUT', token, body: targets });

export const getMyCoach = (token) => request('/me/coach', { token });
// action: 'accept', 'decline' or 'end'
export const answerCoach = (token, id, action) =>
  request(`/me/coach/${id}/${action}`, { method: 'POST', token });
// Messages, the same calls for a PT and a client; {id} is the link here too
export const getUnread = (token) => request('/chats/unread', { token });
// The newest page, or the one before a message's id
export const getMessages = (token, id, before) =>
  request(`/chats/${id}/messages${before ? `?before=${before}` : ''}`, { token });
// sendId: the app's own id for it, so sending it again can't store it twice
export const sendMessage = (token, id, text, sendId) =>
  request(`/chats/${id}/messages`, { method: 'POST', token, body: { text, sendId } });
// Only their own, and until the coaching ends; each answers with the message as it now is ('' = deleted)
export const editMessage = (token, id, message, text) =>
  request(`/chats/${id}/messages/${message}`, { method: 'PUT', token, body: { text } });
export const deleteMessage = (token, id, message) =>
  request(`/chats/${id}/messages/${message}`, { method: 'DELETE', token });
// Answers { seen } once something has happened in any of the member's chats since the `seen` given
// (0 the first time), or after 25 seconds of quiet. `signal` gives up on it: there's no other time limit
export const waitForNews = (token, seen, signal) =>
  request(`/chats/wait?seen=${seen}`, { token, signal });
export const readMessages = (token, id, upTo) =>
  request(`/chats/${id}/read`, { method: 'PUT', token, body: { upTo } });
export const reportChat = (token, id, why) =>
  request(`/chats/${id}/report`, { method: 'POST', token, body: { why } });
export const deleteChat = (token, id) => request(`/chats/${id}`, { method: 'DELETE', token });
// Phone notifications (push.js). The key a browser signs up with
export const getPushKey = (token) => request('/me/push', { token });
// Reminders: { train: { days: '135', hour } or null, weigh: { hour } or null }, days 1 (Monday) to 7.
// Saving sends `zone` (the phone's time zone) and `lb` too
export const getReminders = (token) => request('/me/reminders', { token });
export const putReminders = (token, reminders) =>
  request('/me/reminders', { method: 'PUT', token, body: reminders });
// device: what the browser answers with when it signs up
export const savePush = (token, device) =>
  request('/me/push', { method: 'POST', token, body: device });
export const deletePush = (token, endpoint) =>
  request('/me/push', { method: 'DELETE', token, body: { endpoint } });

// A crash or uncaught error, for the API's log (CrashScreen.jsx, main.jsx). Never throws: a report that
// can't be sent is dropped. Each message once, and at most 5 a visit, so an error that repeats can't flood it
const reported = new Set();
export function reportError(kind, error) {
  const message = String(error?.message ?? error).slice(0, 500);
  if (reported.size >= 5 || reported.has(message)) return;
  reported.add(message);
  const stack = String(error?.stack ?? '').slice(0, 2000);
  request('/client-errors', {
    method: 'POST',
    body: { kind, message, stack },
    timeout: 5000,
  }).catch(() => {});
}
