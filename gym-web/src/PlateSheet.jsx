import { useState } from 'react';
import Barbell from './Barbell';
import { decimal, inBox } from './numberInput';
import plates, { barFor, KIT, loadedWeight, topFor } from './plates';
import { setWeightCheck } from './setLimits';
import { maxWeight } from './units';
import useModal, { closeOnBackdrop } from './useModal';
import { num, t } from './text';

// The bar of an exercise, to load: tap a plate to take it off, or one below to add it to each side, and
// the weight follows. Typing a weight loads the plates for it. `weight` and `side` are what's on the bar
// now. onUse(weight, side) gives it to the set; false when there's none left to give it to
export default function PlateSheet({ weight, side: loaded, unit, onUse, onClose }) {
  const ref = useModal();
  const kit = KIT[unit];
  const [target, setTarget] = useState(weight);
  const [side, setSide] = useState(loaded);
  // Both remembered on this device, for the pictures of the bar everywhere
  const [bar, setBar] = useState(() => barFor(unit));
  const [top, setTop] = useState(() => topFor(unit));
  const typed = Number(target) > 0;
  const total = loadedWeight(side, bar);
  const check = setWeightCheck(String(total), unit);

  const sideOf = (text, most) =>
    plates(
      Number(text) || 0,
      bar,
      kit.plates.filter((p) => p <= most),
    ).side;
  function load(next, on = bar) {
    setSide(next);
    setTarget(String(loadedWeight(next, on)));
  }
  function pickBar(b) {
    localStorage.setItem(kit.barKey, b);
    setBar(b);
    if (typed) load(side, b);
  }
  function pickTop(p) {
    localStorage.setItem(kit.key, p);
    setTop(p);
    if (side.some((s) => s > p)) setSide(sideOf(target, p));
  }

  return (
    <dialog
      ref={ref}
      className="sheet plate-sheet"
      aria-labelledby="plates-title"
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <h2 id="plates-title">{t('plateSheet.plates')}</h2>
      <div className="plate-inputs">
        <div className="field">
          <label htmlFor="plate-target">{t('plateSheet.weight', { unit })}</label>
          <input
            id="plate-target"
            inputMode="decimal"
            value={inBox(target)}
            onChange={decimal((text) => {
              setTarget(text);
              setSide(sideOf(text, top));
            })}
          />
        </div>
        <BarSelect id="plate-bar" unit={unit} value={bar} onChange={pickBar} />
        <div className="field">
          <label htmlFor="plate-top">{t('plateSheet.biggestPlate')}</label>
          <select
            id="plate-top"
            className="role-select"
            value={top}
            onChange={(e) => pickTop(Number(e.target.value))}
          >
            {kit.plates.map((p) => (
              <option key={p} value={p}>
                {num(p)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Barbell side={side} unit={unit} onTake={(i) => load(side.filter((_, k) => k !== i))} />
      <p role="status" className={typed ? 'barbell-text' : 'row-sub barbell-text'}>
        {!typed ? t('plateSheet.typeAWeight') : check.error || eachSide(side, total, target, unit)}
      </p>
      <div className="plate-have">
        <span id="plate-add">{t('plateSheet.addToEachSide')}</span>
        <div className="chips" role="group" aria-labelledby="plate-add">
          {kit.plates
            .filter((p) => p <= top)
            .map((p) => (
              <button
                key={p}
                className="chip"
                type="button"
                disabled={total + 2 * p > maxWeight(unit)}
                onClick={() => load([...side, p].sort((a, b) => b - a))}
              >
                {num(p)}
              </button>
            ))}
        </div>
      </div>
      <div className="sheet-actions">
        <button
          className={onUse ? 'outline-btn' : 'pill-btn filled'}
          type="button"
          onClick={onClose}
        >
          {onUse ? t('plateSheet.cancel') : t('plateSheet.done')}
        </button>
        {onUse && (
          <button
            className="pill-btn filled"
            type="button"
            disabled={!typed || !!check.error}
            onClick={() => {
              onUse(total, side);
              onClose();
            }}
          >
            {t('plateSheet.use', { weight: num(total), unit })}
          </button>
        )}
      </div>
    </dialog>
  );
}

// "Each side: 25, 5", and what it makes when that isn't the weight typed
const eachSide = (side, total, target, unit) =>
  (side.length
    ? t('plateSheet.eachSide', { list: side.map(num).join(', ') })
    : t('plateSheet.justTheBar')) +
  (total === Number(target)
    ? ''
    : t('plateSheet.thatMakesTheClosestThese', { total: num(total), unit }));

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

// The Tools page's: the weight and bar boxes, the plates picture and what it makes
export function PlateCalculator({ unit }) {
  const kit = KIT[unit];
  const [target, setTarget] = useState('');
  const [bar, setBar] = useState(kit.bars[0]);
  // The biggest plate to load, remembered on this device; smaller plates fill the gap
  const [top, setTop] = useState(() => topFor(unit));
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
        {typed ? eachSide(side, total, target, unit) : t('plateSheet.typeAWeight')}
      </p>
    </>
  );
}
