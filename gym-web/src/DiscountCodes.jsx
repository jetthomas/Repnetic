import { useState } from 'react';
import { createDiscount, getDiscounts, getPlusPrice, turnOffDiscount } from './api';
import ConfirmDialog from './ConfirmDialog';
import { codeState, endOfDay, savingLine, usesLine, whatItGives } from './discounts';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import MoreMenu from './MoreMenu';
import { digits, rangeCheck } from './numberInput';
import Skeleton from './Skeleton';
import useLoad from './useLoad';
import useModal, { closeOnBackdrop } from './useModal';
import Segmented from './Segmented';
import useSubmit from './useSubmit';
import { dayKey } from './week';
import { t } from './text';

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
  const active = codes?.filter((c) => codeState(c) === t('discountCodes.active')).length;
  return (
    <>
      <button
        className="card card-link"
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span className="card-title">{t('discountCodes.discountCodes')}</span>
        {codes && (
          <span className="fold-note">
            {codes.length ? t('discountCodes.active2', { active }) : t('discountCodes.noneYet')}
          </span>
        )}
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
      () => setNote({ id: c.id, text: t('discountCodes.copied') }),
      () => setNote({ id: c.id, text: t('discountCodes.couldntCopySelectTheCode') }),
    );
  }

  function turnOff(c) {
    setConfirming(null);
    off.run(async () => {
      await turnOffDiscount(token, c.id);
      setCodes((list) => list.map((x) => (x.id === c.id ? { ...x, active: false } : x)));
      setNote({ id: c.id, text: t('discountCodes.turnedOff') });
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
              {t('discountCodes.discountCodes')}
            </h2>
            <p className="row-sub">{t('discountCodes.membersTypeOneOnThe')}</p>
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
              {t('discountCodes.newCode')}
            </button>
          )}
        </div>

        {making ? (
          <DiscountForm
            token={token}
            onMade={(c) => {
              setCodes((list) => [c, ...(list ?? [])]);
              setNote({ id: c.id, text: t('discountCodes.madeJustNow') });
              setMaking(false);
            }}
            onCancel={() => setMaking(false)}
          />
        ) : (
          <>
            <ErrorMsg>{off.message || error}</ErrorMsg>
            {codes === undefined && !error && <Skeleton lines={3} />}
            {codes?.length === 0 && (
              <p className="row-sub discount-empty">{t('discountCodes.noCodesYetMakeOne')}</p>
            )}
            {codes?.length > 0 && (
              <ul className="list discount-list">
                {codes.map((c) => {
                  const state = codeState(c);
                  const live = state === t('discountCodes.active');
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
                            [t('discountCodes.copyCode'), () => copy(c)],
                            [t('discountCodes.turnOff'), () => setConfirming(c), true, off.loading],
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
                {t('discountCodes.done')}
              </button>
            </div>
          </>
        )}
      </section>

      {confirming && (
        <ConfirmDialog
          title={t('discountCodes.turnOff2', { code: confirming.code })}
          body={t('discountCodes.nobodyNewCanUseIt')}
          confirmLabel={t('discountCodes.turnOff')}
          danger
          onConfirm={() => turnOff(confirming)}
          onCancel={() => setConfirming(null)}
        />
      )}
    </dialog>
  );
}

const DURATIONS = [
  ['once', t('discountCodes.firstPayment')],
  ['repeating', t('discountCodes.someMonths')],
  ['forever', t('discountCodes.everyPayment')],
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
    taken || (/^([A-Za-z0-9]{3,20})?$/.test(code.trim()) ? '' : t('discountCodes.use3To20Letters'));
  const percentCheck =
    percent === ''
      ? { error: t('discountCodes.enterAPercentFrom1') }
      : rangeCheck(percent, 1, 100, t('discountCodes.enterAPercentFrom1'));
  const monthsCheck =
    months === ''
      ? { error: t('discountCodes.enter1To36Months') }
      : rangeCheck(months, 1, 36, t('discountCodes.enter1To36Months'));
  const usesCheck = rangeCheck(maxUses, 1, 1_000_000, t('discountCodes.enter1OrMoreUses'));
  const dayError = lastDay && lastDay < today ? t('discountCodes.pickTodayOrALater') : '';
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
        label={t('discountCodes.code')}
        // It shows after New code is tapped: the cursor goes in, ready to type
        autoFocus
        error={codeError}
        maxLength={20}
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        placeholder={t('discountCodes.leaveEmptyToMakeOne')}
        value={code}
        onChange={(e) => {
          setCode(e.target.value.toUpperCase());
          setTaken('');
        }}
      >
        <p className="hint">{t('discountCodes.lettersAndNumbersMembersCan')}</p>
      </Field>
      <Field
        id="discount-percent"
        label={t('discountCodes.percentOff')}
        {...percentCheck}
        inputMode="numeric"
        value={percent}
        onChange={digits(setPercent)}
      />
      <Segmented
        legend={t('discountCodes.forHowLong')}
        name="discount-duration"
        options={DURATIONS}
        value={duration}
        onChange={setDuration}
      />
      {duration === 'repeating' && (
        <Field
          id="discount-months"
          label={t('discountCodes.months')}
          {...monthsCheck}
          inputMode="numeric"
          value={months}
          onChange={digits(setMonths)}
        />
      )}
      <div className="form-grid">
        <Field
          id="discount-uses"
          label={t('discountCodes.mostUsesOptional')}
          {...usesCheck}
          inputMode="numeric"
          value={maxUses}
          onChange={digits(setMaxUses)}
        />
        <Field
          id="discount-ends"
          label={t('discountCodes.lastDayOptional')}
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
        {loading ? t('discountCodes.making') : t('discountCodes.makeCode')}
      </button>
      <button className="link-btn" type="button" onClick={onCancel} disabled={loading}>
        {t('discountCodes.cancel')}
      </button>
    </form>
  );
}
