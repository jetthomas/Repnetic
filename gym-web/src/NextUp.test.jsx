import { act, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getBest } from './api';
import NextUp from './NextUp';

vi.mock('./api', () => ({ getBest: vi.fn(), getLastSets: vi.fn() }));
const bench = { exerciseId: 4, name: 'Bench Press', equipment: 'barbell', sets: 3, reps: 5 };
const squat = { exerciseId: 6, name: 'Barbell Squat', equipment: 'barbell', sets: 5, reps: 5 };
const next = (first) => ({ routine: { id: 1, name: 'Day A', exercises: [first] }, last: null });
const props = {
  token: `x.${btoa(JSON.stringify({ sub: '7' }))}.y`,
  date: 'Tuesday 8 December',
  onStart: vi.fn(),
};

const plates = (container) =>
  [...container.querySelectorAll('.barbell-right .barbell-plate')].map((p) => p.textContent);

test('the weight to try is only for Plus, and only for the exercise it was worked out for', async () => {
  const last = { previous: [{ weightKg: 60, reps: 5 }] };
  getBest.mockResolvedValueOnce({ ...last, next: { up: true, topKg: 60 } });
  const { rerender, container } = render(<NextUp {...props} plus next={next(bench)} />);
  const standIn = () => container.querySelector('.skeleton-text');
  expect(standIn(), 'a stand-in holds the line while the weight loads').not.toBeNull();
  await screen.findByText('Bench Press, 62.5 kg');
  expect(screen.getByText('Up from last time: you hit every rep.')).toBeTruthy();
  expect(standIn(), 'and goes once the weight comes').toBeNull();

  getBest.mockReturnValueOnce(new Promise(() => {})); // the squat's answer hasn't come
  rerender(<NextUp {...props} plus next={next(squat)} />);
  expect(screen.queryByText(/62\.5/), "the bench's weight isn't shown on the squat").toBeNull();
  expect(standIn(), 'the stand-in holds the line again').not.toBeNull();

  getBest.mockResolvedValueOnce(last);
  rerender(<NextUp {...props} plus={false} next={next(bench)} />);
  await screen.findByText('Bench Press, 60 kg');
  expect(screen.queryByText(/from last time/), 'nor once Plus has ended').toBeNull();
});

test("the bar is loaded with the routine's weight, without asking for last time's", () => {
  getBest.mockClear();
  const { container } = render(
    <NextUp {...props} plus={false} next={next({ ...squat, weightKg: 100 })} />,
  );
  expect(screen.getByText('Barbell Squat, 100 kg')).toBeTruthy();
  expect(plates(container)).toEqual(['25', '15']);
  expect(getBest).not.toHaveBeenCalled();
});

test('no bar for a first exercise that has none; an empty one for a barbell lift never done', async () => {
  const press = { ...bench, name: 'Dumbbell Press', equipment: 'dumbbell', weightKg: 20 };
  const { container, rerender } = render(<NextUp {...props} plus={false} next={next(press)} />);
  expect(screen.getByText('Dumbbell Press, 20 kg')).toBeTruthy();
  expect(container.querySelector('.barbell')).toBeNull();

  getBest.mockResolvedValueOnce({ previous: [], next: null });
  rerender(
    <NextUp {...props} plus={false} next={next({ ...squat, exerciseId: 60, name: 'Row' })} />,
  );
  await act(async () => {});
  expect(screen.getByText('Row'), 'its name alone').toBeTruthy();
  expect(container.querySelector('.barbell')).not.toBeNull();
  expect(plates(container)).toEqual([]);
});
