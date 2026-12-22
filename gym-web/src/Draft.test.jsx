import { beforeEach, expect, test, vi } from 'vitest';
import { getBest, getLastSets } from './api';
import { lastAndBest } from './Draft';

vi.mock('./api', () => ({ getBest: vi.fn(), getLastSets: vi.fn() }));

const sets = [{ weightKg: 70, reps: 8 }];

beforeEach(() => {
  getBest.mockReset();
  getLastSets.mockReset();
});

test('one request: /best brings last time’s sets', async () => {
  getBest.mockResolvedValue({ e1rmKg: 90, bodyweightReps: null, next: null, previous: sets });
  expect(await lastAndBest('t', 7, 8)).toEqual({
    previous: sets,
    best: 90,
    bestReps: null,
    next: null,
  });
  expect(getLastSets).not.toHaveBeenCalled();
});

test('an API from before that asks /last as well', async () => {
  getBest.mockResolvedValue({ e1rmKg: 90 });
  getLastSets.mockResolvedValue(sets);
  expect((await lastAndBest('t', 7)).previous).toBe(sets);
});

test('no signal: nothing, without waiting on /last too', async () => {
  getBest.mockRejectedValue(new Error('offline'));
  expect(await lastAndBest('t', 7)).toEqual({
    previous: [],
    best: null,
    bestReps: null,
    next: null,
  });
  expect(getLastSets).not.toHaveBeenCalled();
});
