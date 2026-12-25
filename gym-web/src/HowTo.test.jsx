import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { getHowTo } from './api';
import HowTo from './HowTo';
import { forgetLoads } from './useLoad';

vi.mock('./api', () => ({ getHowTo: vi.fn() }));
afterEach(forgetLoads);

const press = {
  id: 1,
  name: 'Bench press',
  primaryMuscles: ['chest'],
  secondaryMuscles: ['shoulders', 'triceps'],
};

test('the steps are numbered in order, with a tip on a line of its own', async () => {
  getHowTo.mockResolvedValueOnce({
    steps: ['Lie down. Note: feet flat.', 'Press it up. Tip: go slowly.'],
  });
  render(<HowTo token="t" exercise={press} onClose={vi.fn()} />);
  const steps = await screen.findAllByRole('listitem');
  expect(steps.map((li) => li.firstChild.textContent)).toEqual([
    'Lie down. Note: feet flat.',
    'Press it up.',
  ]);
  expect(steps[1].querySelector('p').textContent).toBe('Tip: go slowly.');
  expect(screen.getByRole('dialog').textContent).toContain(
    'Works chest, and also shoulders and triceps',
  );
  expect(getHowTo).toHaveBeenCalledWith('t', 1);
});

test('steps that fail to load say why, and Close still works', async () => {
  getHowTo.mockRejectedValueOnce(new Error('No connection.'));
  const onClose = vi.fn();
  render(<HowTo token="t" exercise={{ ...press, secondaryMuscles: [] }} onClose={onClose} />);
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('No connection.'));
  expect(screen.queryByText('Loading…')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalled();
});
