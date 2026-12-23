import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createWorkout, deleteDraft, getDraft, putDraft } from './api';
import { loadDraft, saveDraft } from './Draft';
import DraftAsk from './DraftAsk';
import {
  discardDraft,
  draftChanged,
  merge,
  startDraftSync,
  startedElsewhere,
  stopDraftSync,
  syncDraft,
  useDraftNews,
} from './draftSync';
import { queue } from './outbox';

vi.mock('./api', () => ({
  addFood: vi.fn(),
  createWorkout: vi.fn(),
  deleteDraft: vi.fn(),
  getDraft: vi.fn(),
  putDraft: vi.fn(),
}));

const TOKEN = `x.${btoa(JSON.stringify({ sub: 7 }))}.x`;
// Sets ticked at the times given; 0 = not ticked. Its fields in newDraft's order, as a phone sends them:
// parseDraft puts them in another
const legs = (id, ...ticks) => ({
  clientId: id,
  name: id === 'pull' ? 'Pull day' : 'Leg day',
  startedAt: 1000,
  unit: 'kg',
  notes: '',
  exercises: [
    {
      id: 6,
      name: 'Squat',
      equipment: 'barbell',
      previous: [],
      added: 'squat',
      sets: ticks.map((at) => ({
        weight: '100',
        reps: '8',
        rir: '',
        done: at > 0,
        ...(at && { doneAt: at }),
      })),
    },
  ],
});
const ticks = (draft) => draft.exercises.flatMap((e) => e.sets).map((s) => s.doneAt ?? 0);
const mine = () => loadDraft(7);

// The server, as drafts.rs behaves: one draft, refused unless it was made from the latest
let server;
const other = (draft, version = (server.draft?.version ?? 0) + 1) => {
  server.draft = { clientId: draft.clientId, version, body: JSON.stringify(draft) };
};
const conflict = () => Object.assign(new Error('changed'), { status: 409 });
const clear = () => server.finished.includes(server.draft?.clientId) && (server.draft = null);

// Stands in for the dashboard, and the workout's toast
function News() {
  const { checked, note, toast } = useDraftNews();
  return (
    <p>
      {checked ? 'checked' : 'waiting'}. {note} {toast?.text}
    </p>
  );
}
const settle = () => act(() => vi.advanceTimersByTimeAsync(100));
const start = async () => {
  render(
    <>
      <News />
      <DraftAsk />
    </>,
  );
  startDraftSync(TOKEN);
  await settle();
};
const comeBack = async () => {
  syncDraft();
  await settle();
};
const edit = (draft) => {
  saveDraft(7, draft);
  draftChanged();
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  server = { draft: null, finished: [], discarded: [] };
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  getDraft.mockImplementation(async (_, have) => {
    clear();
    return {
      draft: server.draft && { ...server.draft },
      finished: server.finished.includes(have),
      discarded: server.discarded.includes(have),
    };
  });
  putDraft.mockImplementation(async (_, { clientId, version, body }) => {
    clear();
    const now = server.draft;
    const over = [...server.finished, ...server.discarded].includes(clientId);
    const fits = now ? now.clientId === clientId && now.version === version : version === 0;
    if (over || !fits) throw conflict();
    server.draft = { clientId, version: version + 1, body };
    return { version: version + 1 };
  });
  deleteDraft.mockImplementation(async (_, id) => {
    if (server.draft?.clientId !== id) return;
    server.draft = null;
    server.discarded.push(id);
  });
  createWorkout.mockImplementation(async (_, w) => {
    server.finished.push(w.clientId);
  });
});
afterEach(() => {
  stopDraftSync();
  vi.useRealTimers();
  vi.clearAllMocks();
});

test('a workout started here goes to the server once the member pauses', async () => {
  await start();
  edit(legs('leg', 1));
  edit(legs('leg', 1, 2));
  await settle();
  expect(putDraft).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(putDraft).toHaveBeenCalledTimes(1);
  expect(ticks(JSON.parse(server.draft.body))).toEqual([1, 2]);
  // Nothing new, nothing sent
  draftChanged();
  await act(() => vi.advanceTimersByTimeAsync(2100));
  expect(putDraft).toHaveBeenCalledTimes(1);
});

test('the phone put down sends a change at once', async () => {
  await start();
  edit(legs('leg', 1));
  const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  seen.mockRestore();
  expect(putDraft).toHaveBeenCalledWith(TOKEN, expect.anything(), true);
});

test('one started on another device is resumed here, with every set', async () => {
  other(legs('leg', 1, 2, 0));
  await start();
  expect(ticks(mine())).toEqual([1, 2, 0]);
  expect(startedElsewhere(7, mine())).toBe(true);
});

test('the dashboard waits for the answer, and not for ever when there is none', async () => {
  getDraft.mockRejectedValue(new Error('no signal'));
  render(<News />);
  act(() => {
    startDraftSync(TOKEN);
  });
  expect(screen.getByText(/waiting/)).toBeTruthy();
  await settle();
  expect(screen.getByText(/checked/)).toBeTruthy();
});

test('sets ticked on another device are here on coming back', async () => {
  saveDraft(7, legs('leg', 1, 0, 0));
  await start();
  other(legs('leg', 1, 2, 3));
  await comeBack();
  expect(ticks(mine())).toEqual([1, 2, 3]);
  expect(screen.getByText(/2 sets added from another device/)).toBeTruthy();
  expect(startedElsewhere(7, mine())).toBe(false);
});

test('ticked on both with no signal: both are kept, here and on the server', async () => {
  saveDraft(7, legs('leg', 1, 0, 0));
  await start();
  other(legs('leg', 1, 0, 3));
  edit(legs('leg', 1, 2, 0));
  // The save is refused, as the other device got in first, and that sorts it out
  await act(() => vi.advanceTimersByTimeAsync(2100));
  expect(ticks(mine())).toEqual([1, 2, 3]);
  expect(ticks(JSON.parse(server.draft.body))).toEqual([1, 2, 3]);
});

test('merging keeps new sets and exercises, and respects one unticked here', () => {
  const base = legs('leg', 1, 2);
  const theirs = legs('leg', 1, 2, 5);
  theirs.exercises.push({ ...legs('leg', 6).exercises[0], added: 'curl' });
  theirs.exercises.push({ ...legs('leg', 0).exercises[0], added: 'untouched' });
  const merged = merge(legs('leg', 1, 0), theirs, base);
  expect(ticks(merged)).toEqual([1, 0, 5, 6]);
  expect(merged.exercises.map((e) => e.added)).toEqual(['squat', 'curl']);
  // The same set done on both devices is one set
  expect(ticks(merge(legs('leg', 1, 3), legs('leg', 1, 4), legs('leg', 1, 0)))).toEqual([1, 3]);
});

test.each([
  ['finished', 'Leg day was finished on another device. It’s in History.'],
  ['discarded', 'Leg day was discarded on another device.'],
])('%s on another device: it ends here too', async (how, words) => {
  saveDraft(7, legs('leg', 1));
  await start();
  server.draft = null;
  server[how].push('leg');
  await comeBack();
  expect(mine()).toBe(null);
  expect(screen.getByText(new RegExp(words.replaceAll('.', '\\.')))).toBeTruthy();
});

test('one the server lost is kept, and sent again', async () => {
  saveDraft(7, legs('leg', 1));
  await start();
  server.draft = null; // a database put back from last night's backup
  await comeBack();
  expect(ticks(mine())).toEqual([1]);
  expect(server.draft.clientId).toBe('leg');
});

test.each([
  ['Keep it', 1],
  ['Leave it out', 0],
])('finished elsewhere with a set ticked here that missed it: %s', async (button, saved) => {
  saveDraft(7, legs('leg', 1, 0));
  await start();
  server.finished.push('leg');
  edit(legs('leg', 1, 2));
  await comeBack();
  expect(mine()).not.toBe(null);
  expect(screen.getByText(/1 set ticked here isn’t in it/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: button, hidden: true }));
  await settle();
  expect(mine()).toBe(null);
  expect(createWorkout).toHaveBeenCalledTimes(saved);
  if (!saved) return;
  const [, workout] = createWorkout.mock.calls[0];
  expect(workout.clientId).not.toBe('leg');
  expect(workout.exercises[0].sets).toHaveLength(1);
  expect(screen.getByText(/1 set saved to History/)).toBeTruthy();
});

test.each([
  ['Leg day, on this device', 'leg', 'pull'],
  ['Pull day, on another device', 'pull', 'leg'],
])('two different workouts: carry on with %s, the other is saved', async (name, kept, saved) => {
  other(legs('pull', 5, 0));
  saveDraft(7, legs('leg', 1, 0));
  await start();
  expect(screen.getByText('Two workouts in progress')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: `Carry on with ${name}`, hidden: true }));
  await settle();
  expect(createWorkout.mock.calls.map(([, w]) => w.clientId)).toEqual([saved]);
  expect(mine().clientId).toBe(kept);
  expect(server.draft.clientId).toBe(kept);
  expect(screen.queryByText('Two workouts in progress')).toBe(null);
});

test('a question closed waits until they come back', async () => {
  other(legs('pull', 5));
  saveDraft(7, legs('leg', 1));
  await start();
  fireEvent(screen.getByRole('dialog', { hidden: true }), new Event('cancel'));
  edit(legs('leg', 1, 2));
  await act(() => vi.advanceTimersByTimeAsync(2100));
  expect(screen.queryByText('Two workouts in progress')).toBe(null);
  expect(mine().clientId).toBe('leg');
  await comeBack();
  expect(screen.getByText('Two workouts in progress')).toBeTruthy();
});

test.each([
  ['here', legs('leg', 0), legs('pull', 5), 'pull'],
  ['there', legs('leg', 1), legs('pull', 0), 'leg'],
])('two workouts with nothing ticked %s: no need to ask', async (_, here, there, kept) => {
  other(there);
  saveDraft(7, here);
  await start();
  expect(screen.queryByRole('dialog', { hidden: true })).toBe(null);
  expect(mine().clientId).toBe(kept);
  expect(server.draft.clientId).toBe(kept);
});

test('one discarded with no signal does not come back', async () => {
  saveDraft(7, legs('leg', 1));
  await start();
  getDraft.mockRejectedValueOnce(new Error('no signal'));
  act(() => discardDraft(7));
  await settle();
  expect(server.draft.clientId).toBe('leg');
  await comeBack();
  expect(server.draft).toBe(null);
  expect(mine()).toBe(null);
});

test('one finished here and still to upload is not offered again', async () => {
  other(legs('leg', 1));
  createWorkout.mockRejectedValue(new Error('no signal'));
  queue(TOKEN, { clientId: 'leg' }, legs('leg', 1));
  await start();
  expect(mine()).toBe(null);
  expect(server.draft.clientId).toBe('leg');
});

test('one the server refused is over, and stays here to fix', async () => {
  other(legs('leg', 1));
  createWorkout.mockRejectedValue(Object.assign(new Error('no exercise'), { status: 400 }));
  queue(TOKEN, { clientId: 'leg' }, legs('leg', 1));
  await start();
  expect(mine()).toBe(null);
  expect(server.draft).toBe(null);
  expect(localStorage.getItem('outbox')).toContain('leg');
});

test('an API from before this changes nothing', async () => {
  const missing = Object.assign(new Error('Not Found'), { status: 404 });
  getDraft.mockRejectedValue(missing);
  putDraft.mockRejectedValue(missing);
  saveDraft(7, legs('leg', 1));
  await start();
  edit(legs('leg', 1, 2));
  await act(() => vi.advanceTimersByTimeAsync(2100));
  expect(ticks(mine())).toEqual([1, 2]);
});

test('changes made on the other device with nothing ticked all arrive, and nothing goes back', async () => {
  other(legs('legs', 0));
  await start();
  expect(startedElsewhere(7, mine())).toBe(true);
  expect(putDraft, 'only fetched, so nothing to send').not.toHaveBeenCalled();
  // There: an exercise, a weight, a note and the name
  const [squat] = legs('legs', 0).exercises;
  const now = {
    ...legs('legs', 0),
    name: 'Heavy legs',
    notes: 'Knee felt fine',
    exercises: [
      { ...squat, sets: [{ ...squat.sets[0], weight: '110' }] },
      { ...squat, id: 9, name: 'Leg press', added: 'press' },
    ],
  };
  other(now);
  await comeBack();
  expect(mine()).toEqual(now);
  expect(JSON.parse(server.draft.body)).toEqual(now);
  // Then an exercise taken out there
  other({ ...now, exercises: now.exercises.slice(1) });
  await comeBack();
  expect(mine().exercises.map((e) => e.name)).toEqual(['Leg press']);
  expect(putDraft).not.toHaveBeenCalled();
});

test('a workout only opened again here, not changed, still takes the other device’s changes', async () => {
  saveDraft(7, legs('legs', 0));
  await start();
  expect(server.draft.version).toBe(1);
  // The Workout screen saves what it loads as it opens (WorkoutScreen.jsx)
  edit(mine());
  other({ ...legs('legs', 0), notes: 'From the iPad' });
  await comeBack();
  expect(mine().notes).toBe('From the iPad');
  expect(JSON.parse(server.draft.body).notes).toBe('From the iPad');
});

test('changed on both: this one’s copy stays, with the sets ticked on the other', async () => {
  other(legs('legs', 0, 0));
  await start();
  saveDraft(7, { ...mine(), notes: 'Typed here' });
  other(legs('legs', 5, 0));
  await comeBack();
  expect([mine().notes, ticks(mine())]).toEqual(['Typed here', [5, 0]]);
  const { notes, exercises } = JSON.parse(server.draft.body);
  expect([notes, ticks({ exercises })]).toEqual(['Typed here', [5, 0]]);
});
