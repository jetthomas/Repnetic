import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { ExerciseRows } from './ExerciseSearch';

const ex = (id, name) => ({ id, name, primaryMuscles: ['chest'], secondaryMuscles: [] });
// A–Z, as the API sends it
const library = [
  ex(1, 'Barbell Bench Press - Medium Grip'),
  ex(2, 'Bench Dips'),
  ex(3, 'Bench Press'),
  ex(4, 'Bench Press - Powerlifting'),
  ex(5, 'Squat'),
];
// Each row's name, without the muscles line under it
const names = () => screen.getAllByRole('button').map((b) => b.firstChild.firstChild.textContent);

test('the exact name comes first, then names starting with the search, then the rest', () => {
  render(<ExerciseRows library={library} q="Bench Press " muscle="" shown={50} onPick={vi.fn()} />);
  expect(names()).toEqual([
    'Bench Press',
    'Bench Press - Powerlifting',
    'Barbell Bench Press - Medium Grip',
  ]);
});

test('with no search the list stays A–Z', () => {
  render(<ExerciseRows library={library} q="" muscle="" shown={50} onPick={vi.fn()} />);
  expect(names()).toEqual(library.map((e) => e.name));
});
