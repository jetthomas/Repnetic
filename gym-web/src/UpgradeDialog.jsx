import { useEffect, useRef, useState } from 'react';
import { getPlusPrice, startCheckout } from './api';
import ErrorMsg from './ErrorMsg';
import useLoad from './useLoad';
import useModal from './useModal';
import { money, priceText } from './plusPrice';
import { Picks } from './Steps';
import useSubmit from './useSubmit';
import { t } from './text';
import rich from './rich';

// The pop-up that sells Plus: what's in it and what it costs, then on to Stripe's payment page.
// The price, renewal and how to cancel show before paying, as Australian Consumer Law expects. With a
// yearly price in Stripe too, the member picks one after reading what they'd get
export default function UpgradeDialog({ token, onClose }) {
  const ref = useModal();
  const notNow = useRef(null);
  // After useModal's showModal, which focuses the first thing in the pop-up: now the Terms link.
  // Not now, as before the link was added
  useEffect(() => notNow.current.focus(), []);
  const { loading, message, run } = useSubmit();
  const { data: price } = useLoad(() => getPlusPrice(token), [token], 'plus-price');
  const [yearly, setYearly] = useState(false);
  const paying = yearly ? price.yearly : price;
  const every =
    { month: t('upgradeDialog.eachMonth'), year: t('upgradeDialog.eachYear') }[
      paying?.intervalCount === 1 && paying.interval
    ] ?? t('upgradeDialog.eachPeriod');
  return (
    <dialog ref={ref} className="sheet" aria-labelledby="upgrade-title" onCancel={onClose}>
      <h2 id="upgrade-title">{t('upgradeDialog.upgradeToRepneticPlus')}</h2>
      {/* Its height kept while the price loads, so the list doesn't jump down when it arrives */}
      {!price?.yearly && <p className="upgrade-price">{price && priceText(price)}</p>}
      <ul>
        <li>{t('upgradeDialog.scanABarcodeToFill')}</li>
        <li>{t('upgradeDialog.highProteinRecipesAndRecipes')}</li>
        <li>{t('upgradeDialog.howToDoEachExercise')}</li>
        <li>{t('upgradeDialog.progressChartsForEveryExercise')}</li>
        <li>{t('upgradeDialog.whatsWorkingFoodNextTo')}</li>
        <li>{t('upgradeDialog.weeklySetsPerMuscleAgainst')}</li>
        <li>{t('upgradeDialog.upToAYearOf')}</li>
        <li>{t('upgradeDialog.suggestedWeightsForEverySet')}</li>
        <li>{t('upgradeDialog.moreThan3RoutinesAnd')}</li>
      </ul>
      {price?.yearly && (
        <>
          <h3 id="upgrade-pay" className="visually-hidden">
            {t('upgradeDialog.howToPay')}
          </h3>
          <Picks
            name="upgrade-pay"
            labelledBy="upgrade-pay"
            options={[
              ['month', priceText(price), t('upgradeDialog.paidMonthly')],
              [
                'year',
                priceText(price.yearly),
                t('upgradeDialog.worksOutAtAMonth', {
                  price: money(Math.round(price.yearly.amount / 12), price.yearly.currency),
                }),
              ],
            ]}
            value={yearly ? 'year' : 'month'}
            onPick={(id) => setYearly(id === 'year')}
          />
        </>
      )}
      <p className="upgrade-terms">{t('upgradeDialog.haveADiscountCodeEnter')}</p>
      <p className="upgrade-terms">
        {rich(
          'upgradeDialog.renewsUntilYouCancelCancel',
          [<a href="/terms" target="_blank" rel="noreferrer" />],
          { every },
        )}
      </p>
      <ErrorMsg>{message}</ErrorMsg>
      <div className="sheet-actions">
        <button ref={notNow} className="pill-btn" type="button" onClick={onClose}>
          {t('upgradeDialog.notNow')}
        </button>
        <button
          className="pill-btn filled"
          type="button"
          disabled={loading}
          onClick={() =>
            run(async () => {
              const { url } = await startCheckout(token, yearly);
              // App re-checks membership on coming back to the app only while this is set
              sessionStorage.setItem('checkout', '1');
              window.location.assign(url);
            })
          }
        >
          {loading ? t('upgradeDialog.opening') : t('upgradeDialog.continueToPayment')}
        </button>
      </div>
    </dialog>
  );
}
