import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { deleteMeasurement, getMeasurements, logMeasurement } from './api';
import MeasurementsCard from './MeasurementsCard';

vi.mock('./api', () => ({
  getMeasurements: vi.fn(),
  logMeasurement: vi.fn(() => Promise.resolve()),
  deleteMeasurement: vi.fn(() => Promise.resolve()),
}));

afterEach(() => localStorage.clear());

const day = '2026-12-08';
const m = (date, part, cm) => ({ date, part, cm });
const card = () => render(<MeasurementsCard token="t" date={day} isToday />);
const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

test('logs a part for the day in cm, and lists each part with its change since the first', async () => {
  getMeasurements.mockResolvedValue([
    m('2026-11-01', 'waist', 84),
    m('2026-11-01', 'arm', 37),
    m('2026-12-01', 'waist', 82.5),
  ]);
  card();
  expect(await screen.findByText('Waist · 82.5 cm')).toBeTruthy();
  expect(screen.getByText(/Down 1.5 cm since/)).toBeTruthy();
  expect(screen.getByText('Arm · 37 cm')).toBeTruthy();

  fireEvent.change(screen.getByLabelText('Body part'), { target: { value: 'chest' } });
  type('Chest today (cm)', '101.5');
  fireEvent.click(screen.getByRole('button', { name: 'Log chest' }));
  await waitFor(() => expect(logMeasurement).toHaveBeenCalledWith('t', day, 'chest', 101.5));
  await waitFor(() => expect(getMeasurements).toHaveBeenCalledTimes(2));
});

test("the day's value is the placeholder, and typing a new one updates it", async () => {
  getMeasurements.mockResolvedValue([m(day, 'waist', 82)]);
  card();
  const box = await screen.findByLabelText('Waist today (cm)');
  await waitFor(() => expect(box.placeholder).toBe('82'));
  expect(screen.getByRole('button', { name: 'Update waist' })).toBeTruthy();
});

test("Remove deletes the part's latest measurement", async () => {
  getMeasurements.mockResolvedValue([m('2026-11-01', 'waist', 84), m('2026-12-01', 'waist', 82)]);
  card();
  fireEvent.click(await screen.findByRole('button', { name: /^Remove waist on / }));
  await waitFor(() => expect(deleteMeasurement).toHaveBeenCalledWith('t', '2026-12-01', 'waist'));
});

test('a member who weighs in lb sees and types inches, sent as cm', async () => {
  localStorage.setItem('weight-unit', 'lb');
  getMeasurements.mockResolvedValue([m('2026-12-01', 'waist', 82.55)]);
  card();
  expect(await screen.findByText('Waist · 32.5 in')).toBeTruthy();
  type('Waist today (in)', '32');
  fireEvent.click(screen.getByRole('button', { name: 'Log waist' }));
  await waitFor(() => expect(logMeasurement).toHaveBeenCalledWith('t', day, 'waist', 81.28));
});

test("a value the API won't take shows why, and can't be logged", async () => {
  getMeasurements.mockResolvedValue([]);
  card();
  await screen.findByText(/Log a measurement/);
  type('Waist today (cm)', '301');
  fireEvent.blur(screen.getByLabelText('Waist today (cm)'));
  expect(screen.getByText('A measurement must be 10 to 300 cm.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Log waist' }).disabled).toBe(true);
});
