import { beforeEach, expect, test, vi } from 'vitest';
import { getBest } from './api';
import { lastAndBest } from './Draft';

vi.mock('./api', () => ({ getBest: vi.fn() }));

const sets = [{ weightKg: 70, reps: 8 }];

beforeEach(() => {
  getBest.mockReset();
});

test('/best brings last time’s sets', async () => {
  getBest.mockResolvedValue({ e1rmKg: 90, bodyweightReps: null, next: null, previous: sets });
  expect(await lastAndBest('t', 7, 8)).toEqual({
    previous: sets,
    best: 90,
    bestReps: null,
    next: null,
  });
});

test('no signal: nothing', async () => {
  getBest.mockRejectedValue(new Error('offline'));
  expect(await lastAndBest('t', 7)).toEqual({
    previous: [],
    best: null,
    bestReps: null,
    next: null,
  });
});
