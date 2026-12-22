import { useEffect, useRef } from 'react';
import { getPlusPrice, startCheckout } from './api';
import ErrorMsg from './ErrorMsg';
import useLoad from './useLoad';
import useModal from './useModal';
import { priceText } from './plusPrice';
import useSubmit from './useSubmit';

// The pop-up that sells Plus: what's in it and what it costs, then on to Stripe's payment page.
// The price, renewal and how to cancel show before paying, as Australian Consumer Law expects
export default function UpgradeDialog({ token, onClose }) {
  const ref = useModal();
  const notNow = useRef(null);
  // After useModal's showModal, which focuses the first thing in the pop-up: now the Terms link.
  // Not now, as before the link was added
  useEffect(() => notNow.current.focus(), []);
  const { loading, message, run } = useSubmit();
  const { data: price } = useLoad(() => getPlusPrice(token), [token], 'plus-price');
  const every = price?.intervalCount === 1 ? `each ${price.interval}` : 'each period';
  return (
    <dialog ref={ref} className="sheet" aria-labelledby="upgrade-title" onCancel={onClose}>
      <h2 id="upgrade-title">Upgrade to Repnetic Plus</h2>
      {/* Its height kept while the price loads, so the list doesn't jump down when it arrives */}
      <p className="upgrade-price">{price && priceText(price)}</p>
      <ul>
        <li>Scan a barcode to fill in a food, in grams</li>
        <li>High-protein recipes, and recipes of your own</li>
        <li>Progress charts for every exercise</li>
        <li>What&apos;s working: food next to your lifts</li>
        <li>Weekly sets per muscle against a target</li>
        <li>Up to a year of muscle history</li>
        <li>Suggested weights for every set</li>
        <li>More than 3 routines and 5 exercises of your own</li>
      </ul>
      <p className="upgrade-terms">Have a discount code? Enter it on the next page.</p>
      <p className="upgrade-terms">
        Renews {every} until you cancel. Cancel any time in Account, Manage membership, and Plus
        lasts to the end of what you&apos;ve paid for. By continuing, you agree to our{' '}
        <a href="/terms" target="_blank" rel="noreferrer">
          Terms
        </a>
        .
      </p>
      <ErrorMsg>{message}</ErrorMsg>
      <div className="sheet-actions">
        <button ref={notNow} className="pill-btn" type="button" onClick={onClose}>
          Not now
        </button>
        <button
          className="pill-btn filled"
          type="button"
          disabled={loading}
          onClick={() =>
            run(async () => {
              const { url } = await startCheckout(token);
              // App re-checks membership on coming back to the app only while this is set
              sessionStorage.setItem('checkout', '1');
              window.location.assign(url);
            })
          }
        >
          {loading ? 'Opening…' : 'Continue to payment'}
        </button>
      </div>
    </dialog>
  );
}
