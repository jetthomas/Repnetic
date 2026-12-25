import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import Tools from './Tools';

beforeEach(() => localStorage.removeItem('weight-unit'));

const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const open = (name) => fireEvent.click(screen.getByRole('button', { name }));

test('the plate calculator loads each side, in kg or lb', () => {
  render(<Tools />);
  expect(screen.getByText('Type a weight to see the plates for each side.')).toBeTruthy();
  expect(screen.queryByText(/Just the bar/), 'nothing typed is not an empty bar').toBeNull();
  type('Weight (kg)', '15');
  expect(screen.getByText(/^Just the bar\. That makes 20 kg/)).toBeTruthy();
  type('Weight (kg)', '100');
  expect(screen.getByText('Each side: 25, 15')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('lb'));
  type('Weight (lb)', '225');
  expect(screen.getByText('Each side: 45, 45')).toBeTruthy();
  expect(localStorage.getItem('weight-unit'), "the app's own setting is left alone").toBeNull();
});

test('changing the unit starts each calculator afresh, never reading kg as lb', () => {
  render(<Tools />);
  open('One-rep max');
  type('Weight lifted (kg)', '100');
  type('Reps', '5');
  fireEvent.click(screen.getByLabelText('lb'));
  expect(screen.getByLabelText('Weight lifted (lb)').value).toBe('');
  expect(screen.getByText(/Type a weight you lifted/)).toBeTruthy();
  open('Calories');
  type('Weight (lb)', '176');
  fireEvent.click(screen.getByLabelText('kg'));
  expect(screen.getByLabelText('Weight (kg)').value).toBe('');
});

test('one-rep max: the estimate, and the weight for other reps', () => {
  render(<Tools />);
  open('One-rep max');
  type('Weight lifted (kg)', '100');
  type('Reps', '5');
  expect(screen.getByText('116.5')).toBeTruthy();
  expect(screen.getByText('5 reps').nextSibling.textContent).toBe('100 kg');
  type('Reps', '1');
  expect(
    screen.getByText('100', { selector: '.estimate-value' }),
    'one rep is the max',
  ).toBeTruthy();
});

test('warm-up sets: the bar, then 40, 60 and 80% made from plates', () => {
  render(<Tools />);
  open('Warm-up');
  type('Working weight (kg)', '100');
  expect(screen.getAllByText(/kg ×/).map((d) => d.textContent)).toEqual([
    '20 kg × 10',
    '40 kg × 5',
    '60 kg × 3',
    '80 kg × 2',
  ]);
  type('Working weight (kg)', '20');
  expect(screen.getByText(/the bar alone/)).toBeTruthy();
});

test('calories: the same estimate as the app, with macros', () => {
  render(<Tools />);
  open('Calories');
  expect(screen.getByText(/Fill in weight, height/)).toBeTruthy();
  type('Weight (kg)', '80');
  type('Height (cm)', '180');
  type('Day', '1');
  type('Month', '13');
  type('Year', String(new Date().getFullYear() - 30));
  fireEvent.blur(screen.getByLabelText('Year'));
  type('Sex', 'male');
  type('Activity level', '3');
  expect(screen.getByText('Enter a real date, like 17 05 1990.'), 'no month 13').toBeTruthy();
  expect(screen.getByText(/Fill in weight, height/)).toBeTruthy();
  type('Month', '1');
  expect(screen.getByText('2,760')).toBeTruthy();
  expect(screen.getByText('Protein').nextSibling.textContent).toBe('160 g');
  expect(screen.getByText('Fat').nextSibling.textContent).toBe('77 g');
  expect(screen.getByText('Carbs').nextSibling.textContent).toBe('357 g');
});

test('it asks the visitor to try the app', () => {
  render(<Tools />);
  expect(screen.getByRole('link', { name: 'Try Repnetic free' }).getAttribute('href')).toBe('/');
});

test('a member signed in on this device gets the calculators without the invitation to try the app', () => {
  const { unmount } = render(<Tools />);
  expect(screen.getByText('Try Repnetic free')).toBeTruthy();
  unmount();
  render(<Tools member />);
  expect(screen.queryByText('Try Repnetic free')).toBeNull();
});
