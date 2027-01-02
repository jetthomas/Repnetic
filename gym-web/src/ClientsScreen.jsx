import { useState } from 'react';
import { endClient, getClients, inviteClient } from './api';
import Chat from './Chat';
import ClientPage from './ClientPage';
import ConfirmDialog from './ConfirmDialog';
import EmailField from './EmailField';
import Count from './Count';
import ErrorMsg from './ErrorMsg';
import { Speech } from './icons';
import MoreMenu from './MoreMenu';
import Notice from './Notice';
import PushCard from './PushCard';
import Skeleton from './Skeleton';
import useBackView from './useBackView';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { unreadIn } from './useUnread';
import { shortDate } from './week';
import { t } from './text';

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
  const [ending, setEnding] = useState(null); // the row whose End coaching or Cancel was pressed
  const inviting = useSubmit();
  const removing = useSubmit();

  function invite(event) {
    event.preventDefault();
    setSent('');
    inviting.run(async () => {
      await inviteClient(token, email);
      // The same words whoever it is: the API never says whether they have an account
      setSent(t('clientsScreen.inviteSentToTheyllSee', { email }));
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
        <h1 className="page-title">{t('clientsScreen.clients')}</h1>
      </div>
      <section className="card hero" aria-labelledby="invite-title">
        <h2 id="invite-title" className="section-title">
          {t('clientsScreen.inviteAClient')}
        </h2>
        <form className="weigh-in" onSubmit={invite}>
          {/* off: a password manager would offer the PT's own email, and this is someone else's.
              key: a fresh box after each invite, or the emptied one says "Enter your email address." */}
          <EmailField
            key={sent}
            id="invite-email"
            label={t('clientsScreen.clientsEmail')}
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="pill-btn filled" type="submit" disabled={inviting.loading}>
            {inviting.loading ? t('clientsScreen.sending') : t('clientsScreen.invite')}
          </button>
        </form>
        <p className="hint">{t('clientsScreen.ifTheyreNewToRepnetic')}</p>
        <Notice>{sent}</Notice>
        <ErrorMsg>{inviting.message}</ErrorMsg>
      </section>
      <section className="card" aria-labelledby="clients-title">
        <h2 id="clients-title" className="section-title">
          {t('clientsScreen.yourClients')}
        </h2>
        {clients === undefined && !error && <Skeleton cards={1} />}
        <ErrorMsg>{error || removing.message}</ErrorMsg>
        {clients?.length === 0 && (
          <p className="hint">{t('clientsScreen.noClientsYetInviteOne')}</p>
        )}
        {clients?.length > 0 && (
          <ul className="list client-list">
            {clients.map((c) => (
              <li className="food-row client-row" key={c.id}>
                {/* name is null for a waiting invite, so the list never says who has an account */}
                <span className="row-text">
                  {c.name ?? c.email}
                  {c.status !== 'active' && (
                    <span className="row-sub">
                      {t('clientsScreen.inviteSent', { date: shortDate(c.since) })}
                    </span>
                  )}
                </span>
                {c.status !== 'active' ? (
                  <button
                    className="ghost-btn danger"
                    type="button"
                    onClick={() => setEnding(c)}
                    disabled={removing.loading}
                  >
                    {t('clientsScreen.cancel')}
                  </button>
                ) : (
                  <>
                    <MoreMenu
                      name={c.name}
                      actions={[
                        [
                          t('clientsScreen.endCoaching'),
                          () => setEnding(c),
                          true,
                          removing.loading,
                        ],
                      ]}
                    >
                      <p className="row-sub">{c.email}</p>
                    </MoreMenu>
                    <button
                      className="outline-btn icon chat-btn"
                      type="button"
                      onClick={() => setChatting(c)}
                    >
                      <Speech />
                      <span className="visually-hidden">
                        {t('clientsScreen.messagesWith', { name: c.name })}
                      </span>
                      <Count n={unreadIn(unread, c.id)} />
                    </button>
                    <button
                      className="pill-btn"
                      type="button"
                      aria-label={t('clientsScreen.open2', { name: c.name })}
                      onClick={() => openClient({ id: c.id, tab: 'overview' })}
                    >
                      {t('clientsScreen.open')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {clients?.some((c) => c.status === 'active') && (
        <PushCard token={token} who={t('clientsScreen.aClient')} />
      )}
      {ending && (
        <ConfirmDialog
          title={
            ending.status === 'active'
              ? t('clientsScreen.stopCoaching', { name: ending.name })
              : t('clientsScreen.cancelThisInvite')
          }
          body={
            ending.status === 'active'
              ? t('clientsScreen.youllStopSeeingTheirWorkouts')
              : t('clientsScreen.wontSeeTheInviteAny', { email: ending.email })
          }
          confirmLabel={
            ending.status === 'active' ? t('clientsScreen.end') : t('clientsScreen.cancelInvite')
          }
          danger
          onConfirm={end}
          onCancel={() => setEnding(null)}
        />
      )}
      {chat}
    </main>
  );
}
