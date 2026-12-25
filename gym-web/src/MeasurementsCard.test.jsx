import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

// A part's line: its name, then its latest number in bold, so matched on the line's whole text
const part = (text) => (_, el) => el.tagName === 'SPAN' && el.textContent === text;

test('logs a part for the day in cm, and lists each part with its change since the first', async () => {
  getMeasurements.mockResolvedValue([
    m('2026-11-01', 'waist', 84),
    m('2026-11-01', 'arm', 37),
    m('2026-12-01', 'waist', 82.5),
  ]);
  card();
  expect(await screen.findByText(part('Waist 82.5 cm'))).toBeTruthy();
  expect(screen.getByText(/, down 1.5 cm since/)).toBeTruthy();
  expect(screen.getByText(part('Arm 37 cm'))).toBeTruthy();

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
  expect(await screen.findByText(part('Waist 32.5 in'))).toBeTruthy();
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

test('a log and a remove show at once, and a log that fails goes back with its number in the box', async () => {
  let fail;
  logMeasurement.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  getMeasurements.mockResolvedValue([m('2026-11-01', 'waist', 84)]);
  card();
  await screen.findByText(part('Waist 84 cm'));
  type('Waist today (cm)', '82');
  fireEvent.click(screen.getByRole('button', { name: 'Log waist' }));
  expect(screen.getByText(part('Waist 82 cm'))).toBeTruthy();
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(screen.getByText(part('Waist 84 cm'))).toBeTruthy();
  expect(screen.getByLabelText('Waist today (cm)').value).toBe('82');
  expect(screen.getByText("Couldn't connect.")).toBeTruthy();

  deleteMeasurement.mockReturnValueOnce(new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: /^Remove waist on / }));
  expect(screen.queryByText(part('Waist 84 cm'))).toBeNull();
});

test("a failed log doesn't put its number back once another part is picked", async () => {
  let fail;
  logMeasurement.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  getMeasurements.mockResolvedValue([]);
  card();
  await screen.findByText(/^Log a measurement/);
  type('Waist today (cm)', '82');
  fireEvent.click(screen.getByRole('button', { name: 'Log waist' }));
  fireEvent.change(screen.getByLabelText('Body part'), { target: { value: 'chest' } });
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(screen.getByLabelText('Chest today (cm)').value).toBe('');
});

test('Done saves a typed measurement, then closes; a wrong one stays open', async () => {
  getMeasurements.mockResolvedValue([]);
  const onDone = vi.fn();
  render(<MeasurementsCard token="t" date={day} isToday onDone={onDone} />);
  await screen.findByText(/Log a measurement/);
  const done = () => fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  logMeasurement.mockClear();
  type('Waist today (cm)', '900');
  done();
  expect(screen.getByText('A measurement must be 10 to 300 cm.')).toBeTruthy();
  expect(onDone).not.toHaveBeenCalled();
  type('Waist today (cm)', '81.5');
  done();
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(logMeasurement.mock.calls).toEqual([['t', day, 'waist', 81.5]]);
  done();
  expect(onDone, 'nothing typed: it only closes').toHaveBeenCalledTimes(2);
  expect(logMeasurement).toHaveBeenCalledTimes(1);
});
