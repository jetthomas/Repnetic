import { useState } from 'react';
import {
  createClientRoutine,
  deleteClientRoutine,
  getClientRoutines,
  updateClientRoutine,
} from './api';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import RoutineEditor from './RoutineEditor';
import RoutineText from './RoutineText';
import { SkeletonRows } from './Skeleton';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { t } from './text';

// A client's routines, for their PT to make, change and delete. editId: undefined = the list; 'new',
// or the id of the routine to edit
export default function ClientRoutines({ token, id, ask, first, editId, onEdit, onClose }) {
  const removal = useSubmit(); // a delete; its message if it failed
  const [deleting, setDeleting] = useState(null); // the routine awaiting a yes
  const [notice, setNotice] = useState('');
  // routines: undefined = still loading
  const {
    data: routines,
    error: loadError,
    setData: setRoutines,
    reload,
  } = useLoad(() => ask(getClientRoutines(token, id)), [token, id, ask], `client-${id}-routines`);

  // undefined for one deleted since: the list shows instead
  const editing = editId === 'new' ? {} : routines?.find((r) => r.id === editId);

  function edit(next) {
    setNotice('');
    onEdit(next);
  }

  function remove() {
    const r = deleting;
    setDeleting(null);
    removal.run(async () => {
      await ask(deleteClientRoutine(token, id, r.id));
      setRoutines((list) => list.filter((x) => x.id !== r.id));
      onClose();
      reload();
    });
  }

  if (editing) {
    return (
      <>
        <ErrorMsg>{removal.message}</ErrorMsg>
        <RoutineEditor
          // A new key fills the form afresh for another routine (Forward to one opened before)
          key={editId}
          token={token}
          routine={editing.id ? editing : null}
          title={
            editing.id
              ? t('clientRoutines.editRoutine')
              : t('clientRoutines.newRoutineFor', { name: first })
          }
          save={(body) =>
            ask(
              editing.id
                ? updateClientRoutine(token, id, editing.id, body)
                : createClientRoutine(token, id, body),
            )
          }
          sharedOnly
          onSaved={() => {
            setNotice(t('clientRoutines.savedHasItNow', { name: first }));
            onClose();
            reload();
          }}
          onDelete={() => setDeleting(editing)}
          onCancel={onClose}
        />
        {deleting && (
          <ConfirmDialog
            title={t('clientRoutines.delete', { name: deleting.name })}
            body={t('clientRoutines.itGoesFromSRoutines', { name: first })}
            confirmLabel={t('clientRoutines.delete2')}
            danger
            onConfirm={remove}
            onCancel={() => setDeleting(null)}
          />
        )}
      </>
    );
  }

  return (
    <section className="card hero" aria-labelledby="client-routines">
      <div className="section-head split-head">
        <div>
          <h2 id="client-routines" className="section-title">
            {t('clientRoutines.routines')}
          </h2>
          <p className="row-sub">
            {t('clientRoutines.startsTheseFromTheWorkout', { name: first })}
          </p>
        </div>
        <button
          className="outline-btn"
          type="button"
          disabled={!routines}
          onClick={() => edit('new')}
        >
          {t('clientRoutines.newRoutine')}
        </button>
      </div>
      <Notice>{notice}</Notice>
      <ErrorMsg>{loadError}</ErrorMsg>
      {!routines && !loadError && (
        <>
          <span className="visually-hidden" role="status">
            {t('clientRoutines.loading')}
          </span>
          <SkeletonRows end={<span className="outline-btn">{t('clientRoutines.edit')}</span>} />
        </>
      )}
      {routines?.length === 0 && (
        <p className="row-sub client-empty">
          {t('clientRoutines.noneYetMakeAFirst', { name: first })}
        </p>
      )}
      {routines?.map((r) => (
        <div className="row static" key={r.id}>
          <RoutineText routine={r} from={t('clientRoutines.fromYou')} />
          <button
            className="outline-btn"
            type="button"
            aria-label={t('clientRoutines.edit2', { name: r.name })}
            onClick={() => edit(r.id)}
          >
            {t('clientRoutines.edit')}
          </button>
        </div>
      ))}
    </section>
  );
}
