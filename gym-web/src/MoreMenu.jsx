import { useEffect, useId, useState } from 'react';
import { More } from './icons';
import useModal, { closeOnBackdrop } from './useModal';
import { t } from './text';

// A ⋯ button that lists the less-used actions for one thing in a pop-up, so they don't crowd its
// name. actions: [label, onClick, danger?, disabled?, hint?], the hint at the row's end; an element is
// shown as it is, and a false entry left out. `children` go between its title and the actions
export default function MoreMenu({ name, actions, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="ghost-btn icon"
        type="button"
        aria-label={t('moreMenu.moreFor', { name })}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <More />
      </button>
      {open && (
        <MenuSheet name={name} actions={actions} onClose={() => setOpen(false)}>
          {children}
        </MenuSheet>
      )}
    </>
  );
}

// The pop-up itself
export function MenuSheet({ name, actions, onClose, children }) {
  const ref = useModal();
  const id = useId();
  // The menu itself, not its first row: a dropdown there would draw its focus ring after a mere tap
  useEffect(() => ref.current.focus(), [ref]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      tabIndex={-1}
      aria-labelledby={id}
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <h2 id={id}>{name}</h2>
      {children}
      <div className="menu-list">
        {actions.filter(Boolean).map((action) => {
          if (!Array.isArray(action)) return action;
          const [label, run, danger, disabled, hint] = action;
          return (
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
              {hint && <span className="menu-hint">{hint}</span>}
            </button>
          );
        })}
      </div>
      <div className="sheet-actions">
        <button className="pill-btn" type="button" onClick={onClose}>
          {t('moreMenu.done')}
        </button>
      </div>
    </dialog>
  );
}
