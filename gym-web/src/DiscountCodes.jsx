import { useState } from 'react';
import { createDiscount, getDiscounts, getPlusPrice, turnOffDiscount } from './api';
import ConfirmDialog from './ConfirmDialog';
import { codeState, endOfDay, savingLine, usesLine, whatItGives } from './discounts';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { ChevronRight } from './icons';
import MoreMenu from './MoreMenu';
import { digits, rangeCheck } from './numberInput';
import Skeleton from './Skeleton';
import useLoad from './useLoad';
import useModal, { closeOnBackdrop } from './useModal';
import useSubmit from './useSubmit';
import { dayKey } from './week';

// Overview's Discount codes card. It looks like a closed fold and opens the codes in a pop-up, so
// Admin keeps four tabs on a phone. Stripe keeps the codes (gym-api discounts.rs); members type
// one on Stripe's payment page
export default function DiscountCodes({ token }) {
  const [open, setOpen] = useState(false);
  const {
    data: codes,
    error,
    setData: setCodes,
  } = useLoad(() => getDiscounts(token), [token], 'discounts');
  const active = codes?.filter((c) => codeState(c) === 'Active').length;
  return (
    <>
      <button
        className="card card-link"
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span className="card-title">Discount codes</span>
        {codes && (
          <span className="fold-note">{codes.length ? `${active} active` : 'None yet'}</span>
        )}
        <ChevronRight size={18} />
      </button>
      {open && (
        <CodesSheet
          token={token}
          codes={codes}
          error={error}
          setCodes={setCodes}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function CodesSheet({ token, codes, error, setCodes, onClose }) {
  const ref = useModal();
  const [making, setMaking] = useState(false);
  const [note, setNote] = useState(null); // { id, text }: what just happened to one code
  const [confirming, setConfirming] = useState(null); // the code awaiting a yes to Turn off
  const off = useSubmit();

  function copy(c) {
    navigator.clipboard.writeText(c.code).then(
      () => setNote({ id: c.id, text: 'Copied.' }),
      () => setNote({ id: c.id, text: "Couldn't copy. Select the code and copy it." }),
    );
  }

  function turnOff(c) {
    setConfirming(null);
    off.run(async () => {
      await turnOffDiscount(token, c.id);
      setCodes((list) => list.map((x) => (x.id === c.id ? { ...x, active: false } : x)));
      setNote({ id: c.id, text: 'Turned off.' });
    });
  }

  return (
    <dialog
      ref={ref}
      className="card-sheet"
      aria-labelledby="discounts-title"
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <section className="card hero">
        <div className="section-head split-head">
          <div>
            <h2 id="discounts-title" className="card-title">
              Discount codes
            </h2>
            <p className="row-sub">Members type one on the payment page when they join Plus.</p>
          </div>
          {/* Only once the list is in, so a new code can't stand in for it */}
          {!making && codes && (
            <button
              className="pill-btn filled"
              type="button"
              onClick={() => {
                setNote(null);
                setMaking(true);
              }}
            >
              New code
            </button>
          )}
        </div>

        {making ? (
          <DiscountForm
            token={token}
            onMade={(c) => {
              setCodes((list) => [c, ...(list ?? [])]);
              setNote({ id: c.id, text: 'Made just now.' });
              setMaking(false);
            }}
            onCancel={() => setMaking(false)}
          />
        ) : (
          <>
            <ErrorMsg>{off.message || error}</ErrorMsg>
            {codes === undefined && !error && <Skeleton lines={3} />}
            {codes?.length === 0 && (
              <p className="row-sub discount-empty">
                No codes yet. Make one to give members money off Plus.
              </p>
            )}
            {codes?.length > 0 && (
              <ul className="list discount-list">
                {codes.map((c) => {
                  const state = codeState(c);
                  const live = state === 'Active';
                  return (
                    <li key={c.id} className={live ? 'row static' : 'row static off'}>
                      <span className="row-text">
                        <span className="code-name">
                          {c.code}
                          <span className={live ? 'badge success' : 'badge muted'}>{state}</span>
                        </span>
                        <span className="row-sub">{whatItGives(c)}</span>
                        <span className="row-sub">{usesLine(c)}</span>
                        {note?.id === c.id && (
                          <span className="row-sub" role="status">
                            {note.text}
                          </span>
                        )}
                      </span>
                      {/* Nothing to copy or turn off once members can't use it */}
                      {live && (
                        <MoreMenu
                          name={c.code}
                          actions={[
                            ['Copy code', () => copy(c)],
                            ['Turn off', () => setConfirming(c), true, off.loading],
                          ]}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="sheet-actions">
              <button className="pill-btn filled" type="button" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        )}
      </section>

      {confirming && (
        <ConfirmDialog
          title={`Turn off ${confirming.code}?`}
          body="Nobody new can use it. Members already using it keep their discount until it runs out."
          confirmLabel="Turn off"
          danger
          onConfirm={() => turnOff(confirming)}
          onCancel={() => setConfirming(null)}
        />
      )}
    </dialog>
  );
}

const DURATIONS = [
  ['once', 'First payment'],
  ['repeating', 'Some months'],
  ['forever', 'Every payment'],
];

// The API checks all of these too (check_discount)
function DiscountForm({ token, onMade, onCancel }) {
  const [code, setCode] = useState('');
  const [taken, setTaken] = useState(''); // the API's answer when the code is already in use
  const [percent, setPercent] = useState('');
  const [duration, setDuration] = useState('once');
  const [months, setMonths] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [lastDay, setLastDay] = useState('');
  const { loading, message, run } = useSubmit();
  const { data: price } = useLoad(() => getPlusPrice(token), [token], 'plus-price');
  const today = dayKey(new Date());

  const codeError =
    taken ||
    (/^([A-Za-z0-9]{3,20})?$/.test(code.trim())
      ? ''
      : 'Use 3 to 20 letters and numbers, or leave it empty.');
  const percentCheck =
    percent === ''
      ? { error: 'Enter a percent from 1 to 100.' }
      : rangeCheck(percent, 1, 100, 'Enter a percent from 1 to 100.');
  const monthsCheck =
    months === ''
      ? { error: 'Enter 1 to 36 months.' }
      : rangeCheck(months, 1, 36, 'Enter 1 to 36 months.');
  const usesCheck = rangeCheck(maxUses, 1, 1_000_000, 'Enter 1 or more uses, or leave it empty.');
  const dayError = lastDay && lastDay < today ? 'Pick today or a later day.' : '';
  const priced = price && !percentCheck.error && (duration !== 'repeating' || !monthsCheck.error);

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      try {
        onMade(
          await createDiscount(token, {
            code: code.trim(),
            percentOff: Number(percent),
            duration,
            months: duration === 'repeating' ? Number(months) : null,
            maxUses: maxUses ? Number(maxUses) : null,
            expiresAt: lastDay ? endOfDay(lastDay) : null,
          }),
        );
      } catch (err) {
        if (err.status !== 409) throw err;
        setTaken(err.message);
      }
    });
  }

  return (
    <form className="discount-form" onSubmit={handleSubmit}>
      <Field
        id="discount-code"
        label="Code"
        // It shows after New code is tapped: the cursor goes in, ready to type
        autoFocus
        error={codeError}
        maxLength={20}
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        placeholder="Leave empty to make one up"
        value={code}
        onChange={(e) => {
          setCode(e.target.value.toUpperCase());
          setTaken('');
        }}
      >
        <p className="hint">Letters and numbers. Members can type it in capitals or not.</p>
      </Field>
      <Field
        id="discount-percent"
        label="Percent off"
        {...percentCheck}
        inputMode="numeric"
        value={percent}
        onChange={digits(setPercent)}
      />
      <fieldset className="field">
        <legend>For how long</legend>
        <div className="segmented">
          {DURATIONS.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="discount-duration"
                value={value}
                checked={duration === value}
                onChange={() => setDuration(value)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {duration === 'repeating' && (
        <Field
          id="discount-months"
          label="Months"
          {...monthsCheck}
          inputMode="numeric"
          value={months}
          onChange={digits(setMonths)}
        />
      )}
      <div className="form-grid">
        <Field
          id="discount-uses"
          label="Most uses (optional)"
          {...usesCheck}
          inputMode="numeric"
          value={maxUses}
          onChange={digits(setMaxUses)}
        />
        <Field
          id="discount-ends"
          label="Last day (optional)"
          error={dayError}
          type="date"
          min={today}
          value={lastDay}
          onChange={(e) => setLastDay(e.target.value)}
        />
      </div>
      {priced && (
        <p className="hint discount-saving">
          {savingLine(price, Number(percent), duration, Number(months))}
        </p>
      )}
      <ErrorMsg>{message}</ErrorMsg>
      <button className="login-btn" type="submit" disabled={loading}>
        {loading ? 'Making…' : 'Make code'}
      </button>
      <button className="link-btn" type="button" onClick={onCancel} disabled={loading}>
        Cancel
      </button>
    </form>
  );
}
