import { useCallback, useEffect, useState } from 'react';
import { getUnread, waitForNews } from './api';
import { NEWS } from './messages';
import { userIdOf } from './outbox';
import { showUnread } from './push';

const NONE = [];
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// New messages from a PT or a client, for the number on the Clients and PT tabs:
// [{ id: the link, coach: true when this member is the PT, count }]. While the app is on screen it
// keeps one question open with the API, which answers as something happens in a chat; then this asks
// for the counts, and an open chat looks too (NEWS). `on`: only for a PT, or a member who has or had
// one. No signal keeps the last answer
export default function useUnread(token, on) {
  const me = token && userIdOf(token);
  const [answer, setAnswer] = useState({ who: null, chats: NONE });
  useEffect(() => {
    if (!token || !on) return;
    let run = 0; // a phone put away and picked up starts again
    let held; // the wait now with the API, given up when a new one starts
    const listen = async () => {
      const mine = ++run;
      held?.abort();
      const going = () => mine === run && document.visibilityState === 'visible';
      let seen = 0;
      while (going()) {
        let failed = false;
        const wait = (held = new AbortController());
        const late = setTimeout(() => wait.abort(), 40_000);
        try {
          ({ seen } = await waitForNews(token, seen, wait.signal));
        } catch {
          failed = true;
        }
        clearTimeout(late);
        if (!going()) return;
        // After a quiet wait or a failed one too: the API only knows of news from its own process
        window.dispatchEvent(new Event(NEWS));
        await getUnread(token).then(
          (chats) => mine === run && setAnswer({ who: userIdOf(token), chats }),
          () => {},
        );
        // A second at least, so a burst of messages is a few looks, not one each
        await pause(failed ? 10_000 : 1000);
      }
    };
    listen();
    document.addEventListener('visibilitychange', listen);
    return () => {
      run = -1;
      held?.abort();
      document.removeEventListener('visibilitychange', listen);
    };
  }, [token, on]);
  // The number on the app's icon follows, here too
  useEffect(() => {
    if (answer.who) showUnread(answer.who, answer.chats);
  }, [answer]);
  // The chat is open and read: its number goes now, not at the next answer
  const markRead = useCallback(
    (id) => setAnswer((a) => ({ ...a, chats: a.chats.filter((c) => c.id !== id) })),
    [],
  );
  // Never the last member's, while the next one's loads
  return [on && answer.who === me ? answer.chats : NONE, markRead];
}

export const unreadIn = (unread, id) => unread.find((c) => c.id === id)?.count ?? 0;
