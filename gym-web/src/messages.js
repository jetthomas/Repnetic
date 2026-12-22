import { dateText, dayKey, shortDate } from './week.js';

// Per chat, what's half typed and what didn't send, so closing it loses neither. Until log out
export const kept = new Map();
export const forgetChats = () => kept.clear();

// Fired on the window as something happens in a chat (useUnread.js): what's on screen looks again
export const NEWS = 'chat-news';

// A deleted message keeps its place, with no words
export const DELETED = 'Message deleted';

// A fresh last page of messages put onto the ones already here. Older pages the member opened stay,
// and so does one just sent that this page, asked for a moment before, doesn't have yet
export function withPage(old, page) {
  const first = page.messages[0]?.id;
  if (!old?.messages.length || first === undefined) return old?.messages.length ? old : page;
  // More than a page came in since (the phone was away): the ones between aren't here, so start again
  if (page.more && first > old.messages.at(-1).id) return page;
  const older = old.messages.filter((m) => m.id < first);
  const newer = old.messages.filter((m) => m.id > page.messages.at(-1).id);
  return {
    ...page,
    messages: [...older, ...page.messages, ...newer],
    more: older.length ? old.more : page.more,
  };
}

// One message put in, or changed, in its place
export const withMessage = (chat, m) => ({
  ...chat,
  messages: [...chat.messages.filter((x) => x.id !== m.id), m].sort((a, b) => a.id - b.id),
});

// The line over a day's messages: "Today", "Yesterday", "Monday 21 December"
export function dayLine(date, now = new Date()) {
  const day = dayKey(new Date(date));
  if (day === dayKey(now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === dayKey(yesterday)) return 'Yesterday';
  return dateText(date, { weekday: 'long', day: 'numeric', month: 'long' });
}

export const timeText = (date) =>
  new Date(date).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

// When the newest message came, on the PT tab: "Today 9:21 am", or its day once that has passed
export const whenText = (date) =>
  dayLine(date) === 'Today' ? `Today ${timeText(date)}` : shortDate(date);
