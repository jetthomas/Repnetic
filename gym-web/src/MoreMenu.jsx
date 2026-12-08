import { useId, useState } from 'react';
import { More } from './icons';
import useModal, { closeOnBackdrop } from './useModal';

// A ⋯ button that lists the less-used actions for one thing in a pop-up, so they don't crowd its
// name. actions: [label, onClick, danger?, disabled?]; a false entry is left out
export default function MoreMenu({ name, actions }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="ghost-btn icon"
        type="button"
        aria-label={`More for ${name}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <More />
      </button>
      {open && (
        <MenuSheet name={name} actions={actions.filter(Boolean)} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function MenuSheet({ name, actions, onClose }) {
  const ref = useModal();
  const id = useId();
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={id}
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <h2 id={id}>{name}</h2>
      <div className="menu-list">
        {actions.map(([label, run, danger, disabled]) => (
          <button
            key={label}
            className={danger ? 'menu-item danger' : 'menu-item'}
            type="button"
            disabled={disabled}
            // Closed first, so an action that opens its own pop-up isn't stacked on this one
            onClick={() => {
              onClose();
              run();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="sheet-actions">
        <button className="pill-btn" type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}
