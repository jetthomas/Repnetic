import { useState } from 'react';
import { endClient, getClients, inviteClient } from './api';
import ConfirmDialog from './ConfirmDialog';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import Skeleton from './Skeleton';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { shortDate } from './week';

// A PT's clients and the invites still waiting, with a box to invite someone by email
export default function ClientsScreen({ token }) {
  const { data: clients, error, reload } = useLoad(() => getClients(token), [token], 'clients');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState('');
  const [ending, setEnding] = useState(null); // the row whose End or Cancel was pressed
  const inviting = useSubmit();
  const removing = useSubmit();

  function invite(event) {
    event.preventDefault();
    setSent('');
    inviting.run(async () => {
      await inviteClient(token, email);
      // The same words whoever it is: the API never says whether they have an account
      setSent(`Invite sent to ${email}. They’ll see it next time they open BarMetric.`);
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
          If they’re new to BarMetric, it waits until they sign up with that email.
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
              <li className="food-row" key={c.id}>
                {/* name is null for a waiting invite, so the list never says who has an account */}
                <span className="row-text">
                  {c.name ?? c.email}
                  <span className="row-sub">
                    {c.status === 'active'
                      ? `${c.email}, since ${shortDate(c.since)}`
                      : `Invite sent ${shortDate(c.since)}`}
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
              </li>
            ))}
          </ul>
        )}
      </section>
      {ending && (
        <ConfirmDialog
          title={
            ending.status === 'active' ? `Stop coaching ${ending.name}?` : 'Cancel this invite?'
          }
          body={
            ending.status === 'active'
              ? 'You’ll stop seeing their workouts and food. Their routines stay theirs.'
              : `${ending.email} won’t see the invite any more.`
          }
          confirmLabel={ending.status === 'active' ? 'End' : 'Cancel invite'}
          danger
          onConfirm={end}
          onCancel={() => setEnding(null)}
        />
      )}
    </main>
  );
}
