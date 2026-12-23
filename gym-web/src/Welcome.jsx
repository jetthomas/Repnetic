import { getPlusPrice } from './api';
import Barbell from './Barbell';
import Brand from './Brand';
import CaloriesCard from './CaloriesCard';
import { Meter } from './CaloriesScreen';
import Fold from './Fold';
import { Calendar, Check, Dumbbell, Grid, Timer, Users, Utensils } from './icons';
import { money, priceText } from './plusPrice';
import { ThemeToggle } from './ThemeButton';
import useLoad from './useLoad';

// Own macros make the target 2,350 kcal; the food eaten so far leaves 914
const SAMPLE_PROFILE = { proteinTargetG: 180, carbsTargetG: 250, fatTargetG: 70 };
const SAMPLE_FOOD = [{ kcal: 1436, proteinG: 121, carbsG: 148, fatG: 40 }];
// As the What's working card has them: label, weeks, kg a week, as text
const SAMPLE_FINDING = [
  ['140 g or more', 6, 0.8, '+0.8\u00a0kg'],
  ['Under 140 g', 5, 0.2, '+0.2\u00a0kg'],
];

const FREE = [
  'Every workout, with PRs and a rest timer',
  'Food, calories and water',
  'A map of the muscles you trained',
  '3 routines and 5 exercises of your own',
  'Works with no signal',
];
const PLUS = [
  'Everything in Free',
  'Scan a barcode to add a food',
  'Progress charts for every exercise',
  'What’s working: your food next to your lifts',
  'Suggested weights for every set',
  'High-protein recipes',
  '100 routines and 200 exercises of your own',
];
const Includes = ({ list }) => (
  <ul>
    {list.map((item) => (
      <li key={item}>
        <Check size={16} />
        {item}
      </li>
    ))}
  </ul>
);

const FEATURES = [
  [
    Dumbbell,
    'Every set, every PR',
    'Log a set in a tap, and your personal bests are spotted for you as you go.',
  ],
  [
    Utensils,
    'Food and calories',
    'Pick from popular foods or add your own, and watch protein, carbs and fat add up. Plus scans barcodes.',
  ],
  [
    Grid,
    'Ready-made plans',
    'No routine yet? Start a proven split or a bodyweight plan on day one.',
  ],
  [
    Calendar,
    'Bring your history',
    'Import your old workouts from another app’s CSV export, so you keep every PR.',
  ],
  [
    Timer,
    'Works with no signal',
    'Keep logging in a basement gym. It all uploads when you’re back online.',
  ],
  [Users, 'Train with a PT', 'Your personal trainer can see your workouts and set your routines.'],
];

// What a signed-out visitor to the website sees at '/': what the app is, before being asked to log in.
// The phone apps open on Log in (App.jsx)
export default function Welcome({ onCreateAccount, onLogIn }) {
  // From Stripe, so it's what they'd pay
  const { data: price, error } = useLoad(() => getPlusPrice(), [], 'plus-price');
  const each = price && money(price.amount, price.currency);
  return (
    <div className="admin-page">
      <header className="welcome-head">
        <Brand />
        <div className="head-actions">
          <button className="ghost-btn" type="button" onClick={onLogIn}>
            Log in
          </button>
          <button className="pill-btn filled" type="button" onClick={onCreateAccount}>
            Sign up
          </button>
        </div>
      </header>
      <main className="admin-content welcome">
        <section className="welcome-hero">
          <div>
            <h1 className="welcome-title">Log your lifts and your food in one app.</h1>
            <p className="welcome-lead">
              Every set, every PR and every meal, side by side. Free to start, and it keeps working
              when the gym has no signal.
            </p>
            <div className="welcome-actions">
              <button className="pill-btn filled" type="button" onClick={onCreateAccount}>
                Create a free account
              </button>
              <a className="outline-btn" href="/tools">
                Try the free calculators
              </a>
            </div>
          </div>
          {/* The app's own cards with sample numbers: a picture of the app, so nothing in them can be used.
              On a phone a row to swipe, ending in the features, so the page is one screen and a bit */}
          <div
            className="welcome-preview"
            role="region"
            aria-label="A look at the app"
            tabIndex={0}
          >
            <section className="card hero next-up" inert>
              <div className="next-text">
                <p className="row-sub">Up next</p>
                <h2 className="next-title">Push day</h2>
              </div>
              <Barbell side={[20, 10]} unit="kg" both />
              <div className="next-text">
                <p className="next-first">
                  <strong>Bench press, 80 kg</strong>
                </p>
              </div>
            </section>
            <section className="card" inert>
              <p className="row-sub">What’s working, part of Plus</p>
              <div className="finding">
                <h3>Bench press went up faster in weeks you averaged 140 g or more protein</h3>
                <dl className="bar-list">
                  {SAMPLE_FINDING.map(([label, weeks, value, text]) => (
                    <div key={label}>
                      <dt>
                        {label}
                        <span className="bar-note">{weeks} weeks</span>
                      </dt>
                      <dd>
                        <Meter value={value} max={0.8} />
                      </dd>
                      <dd>{text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>
            <div className="welcome-cals" inert>
              <CaloriesCard profile={SAMPLE_PROFILE} entries={SAMPLE_FOOD} />
            </div>
            <section className="card welcome-more" aria-labelledby="welcome-more">
              <h2 id="welcome-more" className="section-title">
                Also in Repnetic
              </h2>
              <ul>
                {FEATURES.map(([Icon, title]) => (
                  <li key={title}>
                    <Icon size={20} />
                    {title}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </section>

        <section className="welcome-features" aria-labelledby="welcome-features">
          <h2 id="welcome-features" className="welcome-heading">
            Everything a lifter tracks, in one place
          </h2>
          <div className="welcome-grid">
            {FEATURES.map(([Icon, title, body]) => (
              <div key={title} className="card">
                <Icon size={24} />
                <h3>{title}</h3>
                <p className="row-sub">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="welcome-plans">
          <h2 id="welcome-plans" className="welcome-heading">
            Free, and what Plus adds
          </h2>
          <div className="plans">
            <div className="card">
              <h3 className="section-title">Free</h3>
              <p className="plan-price">
                <strong>$0</strong>
              </p>
              <Includes list={FREE} />
              <button className="pill-btn filled" type="button" onClick={onCreateAccount}>
                Create a free account
              </button>
            </div>
            <div className="card hero">
              <h3 className="section-title">Plus</h3>
              <p className="plan-price">
                {price ? (
                  <>
                    <strong>{each}</strong>
                    {priceText(price).slice(each.length)}
                  </>
                ) : (
                  error && 'You’ll see the price before you pay.'
                )}
              </p>
              <Includes list={PLUS} />
              <p className="row-sub">Start free, then upgrade in Account. Cancel any time.</p>
            </div>
          </div>
        </section>

        <section className="card welcome-tools" aria-labelledby="welcome-tools">
          <div>
            <h2 id="welcome-tools" className="section-title">
              Free gym calculators
            </h2>
            <p className="row-sub">
              Plates to load, your one-rep max, warm-up sets and daily calories. No account needed.
            </p>
          </div>
          <a className="outline-btn" href="/tools">
            Open the calculators
          </a>
        </section>

        {/* Folded: few visitors need it on their first look */}
        <Fold name="welcome-install" title="Add it to your home screen">
          <div className="welcome-grid two">
            <div>
              <h3>iPhone</h3>
              <ol className="row-sub">
                <li>Open repnetic.app in Safari.</li>
                <li>Tap the Share button.</li>
                <li>Tap Add to Home Screen.</li>
              </ol>
            </div>
            <div>
              <h3>Android</h3>
              <ol className="row-sub">
                <li>Open repnetic.app in Chrome.</li>
                <li>Tap the menu at the top right.</li>
                <li>Tap Add to Home screen.</li>
              </ol>
            </div>
          </div>
        </Fold>

        <section className="card welcome-end" aria-labelledby="welcome-end">
          <h2 id="welcome-end" className="welcome-heading">
            Start with your next workout
          </h2>
          <p className="row-sub">Free to start. No card needed.</p>
          <button className="pill-btn filled" type="button" onClick={onCreateAccount}>
            Create a free account
          </button>
        </section>

        <footer className="welcome-foot">
          <a href="/tools">Free calculators</a>
          <a href="/privacy">Privacy policy</a>
          <a href="/terms">Terms</a>
          <ThemeToggle className="theme-foot" />
        </footer>
      </main>
    </div>
  );
}
