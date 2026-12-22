import { useCallback, useState } from 'react';
import ClientOverview from './ClientOverview';
import ClientRoutines from './ClientRoutines';
import ClientTargets from './ClientTargets';
import ClientWorkout from './ClientWorkout';
import Count from './Count';
import ErrorMsg from './ErrorMsg';
import SegmentedNav from './SegmentedNav';
import Skeleton from './Skeleton';
import useBackView from './useBackView';
import { dateText } from './week';

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'routines', label: 'Routines' },
  { value: 'targets', label: 'Targets' },
];

// One client, for their PT: what they logged, to look at, and their routines and targets, to change.
// `id` is the link between the two (dbo.Coaching), never the client's own id. client: undefined =
// loading; null = the link isn't there any more. unread: how many of their messages are new;
// onChat(client) opens them
export default function ClientPage({
  token,
  id,
  client,
  error,
  tab,
  unread,
  onChat,
  onTab,
  onGone,
  onBack,
}) {
  // { workout: id }, or { routine: id or 'new' }: opened from a tab, a step of its own for Back
  const [part, openPart, closePart] = useBackView('clientPart', null);
  const [ended, setEnded] = useState(false);

  // Every call about the client goes through this: one who ended coaching while their page is open
  // answers each of them with the same 404
  const ask = useCallback(
    (call) =>
      call.catch((err) => {
        if (err.message === 'Client not found.') {
          setEnded(true);
          onGone();
        }
        throw err;
      }),
    [onGone],
  );

  function showTab(next) {
    // From the routine editor, its own step goes first
    if (part) closePart();
    if (next !== tab) onTab(next);
  }

  // Past the routine editor's step too, if it's open
  const back = () => (part ? window.history.go(-2) : onBack());
  const backButton = (
    <button className="ghost-btn back-btn" type="button" onClick={back}>
      Back to clients
    </button>
  );

  if (ended || client === null) {
    return (
      <main className="admin-content">
        {backButton}
        <div className="page-head">
          <h1 className="page-title">Client not found</h1>
        </div>
        <section className="card">
          <p>They ended coaching or closed their account, so you can’t see them any more.</p>
        </section>
      </main>
    );
  }
  if (!client) {
    return (
      <main className="admin-content">
        {backButton}
        {error ? <ErrorMsg>{error}</ErrorMsg> : <Skeleton cards={2} />}
      </main>
    );
  }

  const first = client.name.split(' ')[0];
  const shared = { token, id, ask, first };
  if (part?.workout) return <ClientWorkout {...shared} workout={part.workout} onBack={closePart} />;

  return (
    <main className="admin-content">
      {backButton}
      <div className="page-head">
        <div>
          <p className="eyebrow">
            Your client since {dateText(client.since, { day: 'numeric', month: 'short' })}
          </p>
          <h1 className="page-title">{client.name}</h1>
        </div>
        <button className="pill-btn" type="button" onClick={() => onChat(client)}>
          Messages
          <Count n={unread} />
        </button>
      </div>
      <SegmentedNav
        label={`${first}’s sections`}
        sections
        className="admin-tabs"
        items={TABS}
        value={tab}
        onChange={showTab}
      />
      {tab === 'overview' && (
        <ClientOverview {...shared} onOpen={(workout) => openPart({ workout })} />
      )}
      {tab === 'routines' && (
        <ClientRoutines
          {...shared}
          editId={part?.routine}
          onEdit={(routine) => openPart({ routine })}
          onClose={closePart}
        />
      )}
      {tab === 'targets' && <ClientTargets {...shared} />}
    </main>
  );
}
