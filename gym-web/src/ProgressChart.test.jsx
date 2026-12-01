import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import ProgressChart from './ProgressChart';

// A member in London: their evening is already the next day in Sydney, the gym's time zone
globalThis.process.env.TZ = 'Europe/London';

vi.mock('./api', () => ({
  getProgress: vi.fn(() =>
    Promise.resolve([
      // 9 pm on 3 March in London is 8 am on 4 March in Sydney
      { at: '2026-03-03T21:00:00Z', day: '2026-03-04', est1rmKg: 100 },
      { at: '2026-03-05T21:00:00Z', day: '2026-03-06', est1rmKg: 102 },
      { at: '2026-03-07T21:00:00Z', day: '2026-03-08', est1rmKg: 105 },
    ]),
  ),
}));

test("each workout is labelled with the member's own day, not the gym's", async () => {
  render(<ProgressChart token="t" exerciseId={1} />);
  // The table under the chart lists every bar's label
  expect(await screen.findByRole('cell', { name: '03-03' })).toBeTruthy();
  expect(screen.queryByRole('cell', { name: '03-04' })).toBeNull();
});
