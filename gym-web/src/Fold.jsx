import { useState } from 'react';
import { ChevronRight } from './icons';

// A card that opens and closes from its title row, which also carries `note`: the one thing to know
// while it's closed. Open or closed is remembered on this device by `name`; `open` is the first time
export default function Fold({ name, title, note, open: first = false, hero, children }) {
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
        <h2 className="card-title">{title}</h2>
        {note}
        <ChevronRight size={18} />
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
