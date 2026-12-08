import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getBest } from './api';
import NextUp from './NextUp';

vi.mock('./api', () => ({ getBest: vi.fn(), getLastSets: vi.fn() }));
const bench = { exerciseId: 4, name: 'Bench Press', equipment: 'barbell', sets: 3, reps: 5 };
const squat = { exerciseId: 6, name: 'Barbell Squat', equipment: 'barbell', sets: 5, reps: 5 };
const next = (first) => ({ routine: { id: 1, name: 'Day A', exercises: [first] }, last: null });
const props = { token: 't', date: 'Tuesday 8 December', onStart: vi.fn() };

test('the weight to try is only for Plus, and only for the exercise it was worked out for', async () => {
  getBest.mockResolvedValueOnce({ next: { up: true, topKg: 60 } });
  const { rerender, container } = render(<NextUp {...props} plus next={next(bench)} />);
  const standIn = () => container.querySelector('.skeleton-text');
  expect(standIn(), 'a stand-in holds the line while the weight loads').not.toBeNull();
  await screen.findByText('Try 62.5 kg on Bench Press: you hit every rep last time.');
  expect(standIn(), 'and goes once the weight comes').toBeNull();

  getBest.mockReturnValueOnce(new Promise(() => {})); // the squat's answer hasn't come
  rerender(<NextUp {...props} plus next={next(squat)} />);
  expect(screen.queryByText(/62\.5/), "the bench's weight isn't shown on the squat").toBeNull();
  expect(standIn(), 'the stand-in holds the line again').not.toBeNull();

  rerender(<NextUp {...props} plus={false} next={next(bench)} />);
  expect(screen.queryByText(/^Try /), 'nor once Plus has ended').toBeNull();
});
