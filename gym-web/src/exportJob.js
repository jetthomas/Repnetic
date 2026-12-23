import { useSyncExternalStore } from 'react';
import { getExport } from './api';
import toCsv from './exportCsv';
import saveFile from './saveFile';
import { dayKey } from './week';

// Account's export of everything they've logged. It belongs to the app, not the Account page, so it goes
// on when they leave that page: null, { state: 'working', percent }, { state: 'ready', csv, name } or
// { state: 'failed', message }. percent: null when there's only one page, or an API that doesn't count
let job = null;
const listeners = new Set();
function set(next) {
  job = next;
  for (const tell of listeners) tell();
}
const listen = (tell) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};
export const useExport = () => useSyncExternalStore(listen, () => job);

// Whether Account is showing, for its effect: the file then saves as soon as it's ready
let watched = false;
export function watchExport() {
  watched = true;
  return () => {
    watched = false;
  };
}

// Goes up on each log out, so one still on its way can't be handed to the next member
let run = 0;
export function dropExport() {
  run += 1;
  set(null);
}

export async function startExport(token) {
  if (job?.state === 'working') return;
  const mine = (run += 1);
  set({ state: 'working', percent: null });
  try {
    const data = await getExport(token, (done, pages) => {
      if (mine === run && pages > 1)
        set({ state: 'working', percent: Math.min(99, Math.round((100 * done) / pages)) });
    });
    if (mine !== run) return;
    // The byte-order mark tells Excel the file is UTF-8, so names like "Crème brûlée" stay readable
    const csv = `\uFEFF${toCsv(data)}`;
    set({ state: 'ready', csv, name: `repnetic-export-${dayKey(new Date())}.csv` });
  } catch (err) {
    if (mine === run) set({ state: 'failed', message: err.message });
    return;
  }
  if (document.visibilityState === 'hidden') ping();
  // The share sheet of the phone apps may want a fresh tap: it then waits for one, as if they'd left
  else if (watched) await saveExport().catch(() => {});
}

export async function saveExport() {
  await saveFile(job.name, 'text/csv;charset=utf-8', job.csv);
  set(null);
}

// In another app or tab: a notification, if they've allowed them (push.js). Tapping it opens the app
// (sw.js), where ExportNote has the button
async function ping() {
  if (globalThis.Notification?.permission !== 'granted') return;
  const worker = await navigator.serviceWorker?.getRegistration();
  await worker
    ?.showNotification('Your export is ready', {
      body: 'Tap to save it',
      icon: '/icon-192.png',
      tag: 'export',
      data: {},
    })
    .catch(() => {});
}
