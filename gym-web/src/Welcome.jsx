import Brand from './Brand';
import CaloriesCard from './CaloriesCard';
import Fold from './Fold';
import { ArrowsSwap, Dumbbell, Grid, Timer, Users, Utensils } from './icons';

// Own macros make the target 2,350 kcal; the food eaten so far leaves 914
const SAMPLE_PROFILE = { proteinTargetG: 180, carbsTargetG: 250, fatTargetG: 70 };
const SAMPLE_FOOD = [{ kcal: 1436, proteinG: 121, carbsG: 148, fatG: 40 }];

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
    ArrowsSwap,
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
            <section className="card" inert>
              <p className="eyebrow">Saturday 19 December</p>
              <h2 className="section-title">Push day</h2>
              <dl className="share-stats">
                <div>
                  <dt>Duration</dt>
                  <dd>52 min</dd>
                </div>
                <div>
                  <dt>Sets</dt>
                  <dd>15</dd>
                </div>
                <div>
                  <dt>Volume</dt>
                  <dd>5,860 kg</dd>
                </div>
              </dl>
              <ol className="share-sections">
                <li>
                  <h3>Bench press</h3>
                  <ul className="share-sets">
                    <li>80 kg × 8</li>
                    <li>80 kg × 8</li>
                    <li>
                      85 kg × 6 <span className="badge">PR</span>
                    </li>
                  </ul>
                </li>
                <li>
                  <h3>Overhead press</h3>
                  <ul className="share-sets">
                    <li>45 kg × 8</li>
                    <li>45 kg × 7</li>
                    <li>45 kg × 6</li>
                  </ul>
                </li>
              </ol>
            </section>
            <div inert>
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
        </footer>
      </main>
    </div>
  );
}
