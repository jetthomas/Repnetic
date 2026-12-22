import { useState } from 'react';
import { endClient, getClients, inviteClient } from './api';
import Chat from './Chat';
import ClientPage from './ClientPage';
import ConfirmDialog from './ConfirmDialog';
import EmailField from './EmailField';
import Count from './Count';
import ErrorMsg from './ErrorMsg';
import { Speech } from './icons';
import Notice from './Notice';
import PushCard from './PushCard';
import Skeleton from './Skeleton';
import useBackView from './useBackView';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { unreadIn } from './useUnread';
import { shortDate } from './week';

// A PT's clients and the invites still waiting, with a box to invite someone by email. Open shows one
// client's page in its place, and the speech bubble the messages with them. unread: useUnread's.
// tapped: the chat of a notification that was tapped, open until onTapped()
export default function ClientsScreen({ token, unread = [], onRead, tapped, onTapped }) {
  const { data: clients, error, reload } = useLoad(() => getClients(token), [token], 'clients');
  // { id, tab } of the client whose page is open; the id is the link's. In history, so Back returns here
  const [open, openClient, closeClient] = useBackView('client', null);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState('');
  const [chatting, setChatting] = useState(null); // the client whose messages are open
  const [ending, setEnding] = useState(null); // the row whose End or Cancel was pressed
  const inviting = useSubmit();
  const removing = useSubmit();

  function invite(event) {
    event.preventDefault();
    setSent('');
    inviting.run(async () => {
      await inviteClient(token, email);
      // The same words whoever it is: the API never says whether they have an account
      setSent(`Invite sent to ${email}. They’ll see it next time they open Repnetic.`);
      setEmail('');
      reload();
    });
  }

  // The dialog closes first, so a failure shows on the page, not behind the dialog
  const end = () => {
    const row = ending;
    setEnding(null);
    removing.run(async () => {
      await endClient(token, row.id);
      reload();
    });
  };

  const chatWith =
    (tapped && clients?.find((c) => c.id === tapped && c.status === 'active')) || chatting;
  const chat = chatWith && (
    <Chat
      key={chatWith.id}
      token={token}
      id={chatWith.id}
      name={chatWith.name}
      onRead={onRead}
      onClose={() => {
        setChatting(null);
        if (tapped) onTapped();
        reload(); // they may have ended it while it was open
      }}
    />
  );

  if (open) {
    return (
      <>
        <ClientPage
          token={token}
          id={open.id}
          // undefined while the list loads; null when the link isn't there any more
          client={
            clients && (clients.find((c) => c.id === open.id && c.status === 'active') ?? null)
          }
          error={error}
          tab={open.tab}
          unread={unreadIn(unread, open.id)}
          onChat={setChatting}
          onTab={(tab) => openClient({ ...open, tab }, { replace: true })}
          onGone={reload}
          onBack={closeClient}
        />
        {chat}
      </>
    );
  }

  return (
    <main className="admin-content">
      <div className="page-head">
        <h1 className="page-title">Clients</h1>
      </div>
      <section className="card hero" aria-labelledby="invite-title">
        <h2 id="invite-title" className="section-title">
          Invite a client
        </h2>
        <form className="weigh-in" onSubmit={invite}>
          {/* off: a password manager would offer the PT's own email, and this is someone else's.
              key: a fresh box after each invite, or the emptied one says "Enter your email address." */}
          <EmailField
            key={sent}
            id="invite-email"
            label="Client’s email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="outline-btn" type="submit" disabled={inviting.loading}>
            {inviting.loading ? 'Sending…' : 'Invite'}
          </button>
        </form>
        <p className="hint">
          If they’re new to Repnetic, it waits until they sign up with that email.
        </p>
        <Notice>{sent}</Notice>
        <ErrorMsg>{inviting.message}</ErrorMsg>
      </section>
      <section className="card" aria-labelledby="clients-title">
        <h2 id="clients-title" className="section-title">
          Your clients
        </h2>
        {clients === undefined && !error && <Skeleton cards={1} />}
        <ErrorMsg>{error || removing.message}</ErrorMsg>
        {clients?.length === 0 && <p className="hint">No clients yet. Invite one above.</p>}
        {clients?.length > 0 && (
          <ul className="list client-list">
            {clients.map((c) => (
              <li className="food-row client-row" key={c.id}>
                {/* name is null for a waiting invite, so the list never says who has an account */}
                <span className="row-text">
                  {c.name ?? c.email}
                  <span className="row-sub">
                    {c.status === 'active' ? c.email : `Invite sent ${shortDate(c.since)}`}
                  </span>
                </span>
                <button
                  className="ghost-btn danger"
                  type="button"
                  onClick={() => setEnding(c)}
                  disabled={removing.loading}
                >
                  {c.status === 'active' ? 'End' : 'Cancel'}
                </button>
                {c.status === 'active' && (
                  <>
                    <button
                      className="outline-btn icon chat-btn"
                      type="button"
                      onClick={() => setChatting(c)}
                    >
                      <Speech />
                      <span className="visually-hidden">Messages with {c.name}</span>
                      <Count n={unreadIn(unread, c.id)} />
                    </button>
                    <button
                      className="pill-btn"
                      type="button"
                      aria-label={`Open ${c.name}`}
                      onClick={() => openClient({ id: c.id, tab: 'overview' })}
                    >
                      Open
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {clients?.some((c) => c.status === 'active') && <PushCard token={token} who="a client" />}
      {ending && (
        <ConfirmDialog
          title={
            ending.status === 'active' ? `Stop coaching ${ending.name}?` : 'Cancel this invite?'
          }
          body={
            ending.status === 'active'
              ? 'You’ll stop seeing their workouts, food and messages. Their routines stay theirs.'
              : `${ending.email} won’t see the invite any more.`
          }
          confirmLabel={ending.status === 'active' ? 'End' : 'Cancel invite'}
          danger
          onConfirm={end}
          onCancel={() => setEnding(null)}
        />
      )}
      {chat}
    </main>
  );
}
