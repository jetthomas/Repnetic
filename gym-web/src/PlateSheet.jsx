import { useState } from 'react';
import { decimal, inBox } from './numberInput';
import plates, { KIT } from './plates';
import useModal, { closeOnBackdrop } from './useModal';
import { num, t } from './text';

// Shows which plates go on each side of the bar for a weight, in the workout's unit
export default function PlateSheet({ weight, unit, onClose }) {
  const ref = useModal();
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="plates-title"
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <h2 id="plates-title">{t('plateSheet.plates')}</h2>
      <PlateCalculator weight={weight} unit={unit} />
      <div className="sheet-actions">
        <button className="pill-btn filled" type="button" onClick={onClose}>
          {t('plateSheet.done')}
        </button>
      </div>
    </dialog>
  );
}

// Which bar, of the unit's usual ones
export function BarSelect({ id, unit, value, onChange }) {
  return (
    <div className="field">
      <label htmlFor={id}>{t('plateSheet.bar')}</label>
      <select
        id={id}
        className="role-select"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {KIT[unit].bars.map((b) => (
          <option key={b} value={b}>
            {b} {unit}
          </option>
        ))}
      </select>
    </div>
  );
}

// The weight and bar boxes, the plates picture and what it makes: the sheet's and the Tools page's
export function PlateCalculator({ weight = '', unit }) {
  const kit = KIT[unit];
  const [target, setTarget] = useState(weight);
  const [bar, setBar] = useState(kit.bars[0]);
  // The biggest plate to load, remembered on this device; smaller plates fill the gap
  const [top, setTop] = useState(() => Number(localStorage.getItem(kit.key)) || kit.plates[0]);
  const typed = Number(target) > 0;
  const { side, total } = plates(
    Number(target) || 0,
    bar,
    kit.plates.filter((p) => p <= top),
  );

  function pick(p) {
    setTop(p);
    localStorage.setItem(kit.key, p);
  }

  return (
    <>
      <div className="plate-inputs">
        <div className="field">
          <label htmlFor="plate-target">{t('plateSheet.weight', { unit })}</label>
          <input
            id="plate-target"
            inputMode="decimal"
            value={inBox(target)}
            onChange={decimal(setTarget)}
          />
        </div>
        <BarSelect id="plate-bar" unit={unit} value={bar} onChange={setBar} />
      </div>
      <div className="plate-have">
        <span id="plate-have">{t('plateSheet.biggestPlate')}</span>
        <div className="chips" role="group" aria-labelledby="plate-have">
          {kit.plates.map((p) => (
            <button
              key={p}
              className="chip"
              type="button"
              aria-pressed={p === top}
              onClick={() => pick(p)}
            >
              {num(p)}
            </button>
          ))}
        </div>
      </div>
      {/* The picture repeats the sentence under it, so it is hidden from screen readers */}
      <div className="plates" aria-hidden="true">
        {side.map((p, i) => (
          <span key={i} style={{ '--size': p / kit.plates[0] }}>
            {num(p)}
          </span>
        ))}
      </div>
      <p role="status" className={typed ? undefined : 'row-sub explain'}>
        {!typed
          ? t('plateSheet.typeAWeight')
          : side.length
            ? t('plateSheet.eachSide', { list: side.map(num).join(', ') })
            : t('plateSheet.justTheBar')}
        {typed &&
          total !== Number(target) &&
          t('plateSheet.thatMakesTheClosestThese', { total, unit })}
      </p>
    </>
  );
}
