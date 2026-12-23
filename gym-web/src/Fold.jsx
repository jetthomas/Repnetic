import { useState } from 'react';

// A card that opens and closes from its title row, which also carries `note`: the one thing to know
// while it's closed; `sub` is a line under the title. Open or closed is remembered on this device by `name`; `open` is the first time
export default function Fold({ name, title, sub, note, open: first = false, hero, children }) {
  const key = `fold-${name}`;
  const [open, setOpen] = useState(() => {
    const kept = localStorage.getItem(key);
    return kept == null ? first : kept === '1';
  });
  return (
    <details
      className={`card fold${hero ? ' hero' : ''}`}
      open={open}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        localStorage.setItem(key, e.currentTarget.open ? '1' : '0');
      }}
    >
      <summary>
        <hgroup>
          <h2 className="card-title">{title}</h2>
          {sub && <p className="row-sub">{sub}</p>}
        </hgroup>
        {note}
        <span className="show-word" aria-hidden="true" />
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
