import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import ImportCard from './ImportCard';
import { EXAMPLE_CSV, LAYOUTS } from './importCsv';

vi.mock('./api', () => ({ getExercises: vi.fn(), importWorkout: vi.fn() }));

test('the help lists every column each file layout reads', () => {
  render(<ImportCard token="t" />);
  const help = screen.getByText('What the file should look like').closest('details').textContent;
  for (const layout of LAYOUTS) {
    const read = new Set();
    layout.read((column) => {
      read.add(column);
      return '';
    });
    for (const column of read) expect(help.toLowerCase()).toContain(column);
  }
});

test('the example file shows exactly the text that importCsv.test.js imports', () => {
  render(<ImportCard token="t" />);
  expect(screen.getByLabelText('Example CSV file').textContent).toBe(EXAMPLE_CSV);
});
