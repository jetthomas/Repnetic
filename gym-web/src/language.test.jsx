import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LANGUAGES } from './text';

vi.mock('./api', () => ({
  putLanguage: vi.fn(() => Promise.resolve()),
  getWeights: vi.fn(() => Promise.resolve([])),
  getGoalWeight: vi.fn(() => Promise.resolve({ kg: null })),
  getReminders: vi.fn(() => Promise.resolve({ train: null, weigh: null })),
  getMeasurements: vi.fn(() => Promise.resolve([])),
  getMessages: vi.fn(() => Promise.resolve({ messages: [], more: false, ended: false })),
  readMessages: vi.fn(() => Promise.resolve()),
  sendMessage: vi.fn(() => new Promise(() => {})),
}));

// The language is read once, as the app starts: each test starts it afresh
beforeEach(() => vi.resetModules());
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const start = (language) => {
  if (language) localStorage.setItem('language', language);
  return import('./text');
};

test('the app starts in the language kept on the phone', async () => {
  const { t, num, LANGUAGE, DIR } = await start('de');
  expect([LANGUAGE, DIR]).toEqual(['de', 'ltr']);
  expect(t('meals.breakfast')).toBe('Frühstück');
  expect(t('count.newMessages', { text: 2, n: 2 })).toBe(', 2 neue Nachrichten');
  expect(num(72.5)).toBe('72,5');
  // Not translated: only the admin sees it
  expect(t('adminScreen.members')).toBe('Members');
});

test('Arabic runs right to left, keeps the digits typed into a set, and has six plurals', async () => {
  const { t, num, DIR } = await start('ar');
  expect(DIR).toBe('rtl');
  expect(num(72.5)).toBe('72.5');
  const sets = [1, 2, 3, 11, 100].map((n) => t('exerciseCard.sets', { n }));
  expect(new Set(sets).size).toBe(5);
});

test('Māori has its own dates and lists on every phone, as few browsers do', async () => {
  const { dateOf, listOf } = await start('mi');
  const christmas = new Date(2026, 11, 25);
  expect(dateOf(christmas, { weekday: 'long' })).toBe('Paraire');
  expect(dateOf(christmas, { weekday: 'short' })).toBe('Par');
  expect(dateOf(christmas, { weekday: 'narrow' })).toBe('P');
  const day = dateOf(christmas, { weekday: 'long', day: 'numeric', month: 'long' });
  expect(day.split(/,? /).sort()).toEqual(['25', 'Paraire', 'Tīhema']);
  // Sept has four letters in English
  expect(dateOf(new Date(2026, 8, 1), { month: 'short' })).toBe('Hep');
  expect(listOf(['uma', 'tuarā', 'waewae'])).toBe('uma, tuarā me waewae');
});

test('with none kept, or one this version does not have, it is English', async () => {
  expect((await start()).LANGUAGE).toBe('en');
  vi.resetModules();
  expect((await start('xx')).t('meals.breakfast')).toBe('Breakfast');
});

// Text is read as the files load, so words a file can't take apart stop the whole app from opening
test.each(LANGUAGES.map(([code]) => code))('the app loads in %s', async (code) => {
  await start(code);
  const { default: App } = await import('./App');
  expect(App).toBeTypeOf('function');
});

// A key is called Enter whatever the language, though French keyboards print Entrée on it
test('Enter sends a chat message in every language, and Shift+Enter starts a line', async () => {
  await start('fr');
  const { default: Chat } = await import('./Chat');
  const { sendMessage } = await import('./api');
  await act(async () => {
    render(<Chat token="t" id={4} name="Ben Oka" onRead={vi.fn()} onClose={vi.fn()} />);
  });
  const box = screen.getByRole('textbox', { hidden: true });
  fireEvent.change(box, { target: { value: 'Salut' } });
  fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
  expect(sendMessage).not.toHaveBeenCalled();
  await act(async () => fireEvent.keyDown(box, { key: 'Enter' }));
  expect(sendMessage).toHaveBeenCalledTimes(1);
});

test('a day trained is read out in the language picked', async () => {
  await start('fr');
  const { default: WeekCard } = await import('./WeekCard');
  render(<WeekCard dates={[new Date().toISOString()]} any />);
  expect(screen.getByText('entraînement fait')).toBeTruthy();
});

// The export's headings are English in every language, and its set types, meals and parts with them
test('a log exported in one language reads back in another', async () => {
  const at = '2026-05-11T08:30:00.000Z';
  const log = {
    workouts: [
      {
        date: at,
        name: 'Push day',
        exercises: [{ name: 'Bench Press', sets: [{ type: 'warmup', weightKg: 60, reps: 10 }] }],
      },
    ],
    food: [{ date: '2026-05-11', meal: 'breakfast', name: 'Oats', kcal: 300 }],
    bodyWeights: [],
    measurements: [{ date: '2026-05-11', part: 'waist', cm: 84 }],
  };
  await start('de');
  const { default: toCsv } = await import('./exportCsv');
  const file = toCsv(log);
  vi.resetModules();
  await start('ja');
  const { readWorkouts } = await import('./importCsv');
  const read = readWorkouts(file);
  expect(read.workouts[0].exercises[0].sets[0].type).toBe('warmup');
  expect(read.log.food[0].meal).toBe('breakfast');
  expect(read.log.measurements[0].part).toBe('waist');
});

test('switchTo keeps the language and starts the app again, only for a new one it has', async () => {
  const { switchTo } = await start();
  const reload = vi.fn();
  vi.stubGlobal('window', { localStorage, location: { reload } });
  switchTo('en');
  switchTo('xx');
  expect(reload).not.toHaveBeenCalled();
  switchTo('mi');
  expect(localStorage.getItem('language')).toBe('mi');
  expect(reload).toHaveBeenCalledTimes(1);
});

test('picking a language in Account saves it to the account, then switches', async () => {
  const switchTo = vi.fn();
  vi.doMock('./text', async (original) => ({ ...(await original()), switchTo }));
  const { default: AccountScreen } = await import('./AccountScreen');
  const { putLanguage } = await import('./api');
  render(
    <AccountScreen
      token={`x.${btoa(JSON.stringify({ sub: '7' }))}.y`}
      profile={{ firstName: 'Ana', lastName: 'Lima', email: 'ana@x.com' }}
      tabs={{ workout: true, calories: true }}
    />,
  );
  putLanguage.mockRejectedValueOnce(new Error('No connection.'));
  const pick = () =>
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'fr' } });
  pick();
  await screen.findByText('No connection.');
  expect(switchTo).not.toHaveBeenCalled();
  pick();
  await waitFor(() => expect(switchTo).toHaveBeenCalledWith('fr'));
  expect(putLanguage).toHaveBeenLastCalledWith(expect.any(String), 'fr');
  vi.doUnmock('./text');
});
