import { Grip } from './icons';
import { t } from './text';

// The handle beside an exercise's name. Held, it drags the exercise to another place (useReorder.js);
// the arrow keys on it move the exercise one place
export default function DragHandle({ name, onPickUp, onArrow }) {
  return (
    <button
      className="grip"
      type="button"
      aria-label={t('routineEditor.moveName', { name })}
      onPointerDown={onPickUp}
      onKeyDown={(e) => {
        const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!by) return;
        e.preventDefault();
        onArrow(by);
      }}
    >
      <Grip />
    </button>
  );
}
