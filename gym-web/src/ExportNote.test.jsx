import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { getExport } from './api';
import { dropExport, startExport, watchExport } from './exportJob';
import ExportNote from './ExportNote';
import saveFile from './saveFile';

vi.mock('./api', () => ({ getExport: vi.fn() }));
vi.mock('./saveFile', () => ({ default: vi.fn(() => Promise.resolve()) }));

const nothing = { workouts: [], food: [], bodyWeights: [], water: [], measurements: [] };
const start = () => act(async () => startExport('t'));
const button = (name) => screen.getByRole('button', { name });

afterEach(() => act(async () => dropExport()));

test('done after they left Account: it says so on any page, and Save saves it', async () => {
  getExport.mockResolvedValue(nothing);
  render(<ExportNote token="t" />);
  await start();
  screen.getByText('Your export is ready');
  expect(saveFile, 'not without a tap').not.toHaveBeenCalled();
  saveFile.mockRejectedValueOnce(new Error('No room on this phone.'));
  await act(async () => fireEvent.click(button('Save')));
  screen.getByText('No room on this phone.');
  await act(async () => fireEvent.click(button('Save')));
  expect(saveFile.mock.lastCall[0]).toMatch(/^repnetic-export-\d{4}-\d\d-\d\d\.csv$/);
  expect(screen.queryByText('Your export is ready')).toBeNull();
});

test('still on Account it saves at once, unless the phone wants a tap for that', async () => {
  getExport.mockResolvedValue(nothing);
  onTestFinished(watchExport());
  render(<ExportNote token="t" onAccount />);
  await start();
  expect(saveFile).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Your export is ready')).toBeNull();
  saveFile.mockRejectedValueOnce(new Error('needs a tap'));
  await start();
  screen.getByText('Your export is ready');
});

test('one that failed can be tried again; one still going at log out never shows', async () => {
  getExport.mockRejectedValueOnce(new Error("Couldn't connect."));
  render(<ExportNote token="t" />);
  await start();
  screen.getByText("Couldn't connect.");
  let answer;
  getExport.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await act(async () => fireEvent.click(button('Try again')));
  await act(async () => dropExport());
  await act(async () => answer(nothing));
  expect(screen.queryByRole('status')).toBeNull();
});

test('in another tab it is a notification, where they are allowed', async () => {
  getExport.mockResolvedValue(nothing);
  const showNotification = vi.fn(() => Promise.resolve());
  vi.stubGlobal('Notification', { permission: 'granted' });
  Object.defineProperty(navigator, 'serviceWorker', {
    value: { getRegistration: async () => ({ showNotification }) },
    configurable: true,
  });
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  onTestFinished(watchExport());
  onTestFinished(() => {
    vi.unstubAllGlobals();
    delete navigator.serviceWorker;
  });
  render(<ExportNote token="t" onAccount />);
  await start();
  expect(showNotification.mock.lastCall[0]).toBe('Your export is ready');
  expect(saveFile, 'it waits for them to come back').not.toHaveBeenCalled();
});
