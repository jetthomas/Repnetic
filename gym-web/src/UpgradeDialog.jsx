import { startCheckout } from './api';
import ErrorMsg from './ErrorMsg';
import useModal from './useModal';
import useSubmit from './useSubmit';

// The pop-up that sells Plus: what's in it, then on to Stripe's payment page
export default function UpgradeDialog({ token, onClose }) {
  const ref = useModal();
  const { loading, message, run } = useSubmit();
  return (
    <dialog ref={ref} className="sheet" aria-labelledby="upgrade-title" onCancel={onClose}>
      <h2 id="upgrade-title">Upgrade to BarMetric Plus</h2>
      <ul>
        <li>Scan a barcode to fill in a food, in grams</li>
        <li>High-protein recipes, and recipes of your own</li>
        <li>Progress charts for every exercise</li>
        <li>Weekly sets per muscle against a target</li>
        <li>Up to a year of muscle history</li>
        <li>Suggested weights for every set</li>
        <li>More than 3 routines and 5 exercises of your own</li>
      </ul>
      <ErrorMsg>{message}</ErrorMsg>
      <div className="sheet-actions">
        <button className="pill-btn" type="button" onClick={onClose}>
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
