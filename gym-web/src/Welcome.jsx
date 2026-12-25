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
import { num, PLUS as UP, t } from './text';

// Own macros make the target 2,350 kcal; the food eaten so far leaves 914
const SAMPLE_PROFILE = { proteinTargetG: 180, carbsTargetG: 250, fatTargetG: 70 };
const SAMPLE_FOOD = [{ kcal: 1436, proteinG: 121, carbsG: 148, fatG: 40 }];
// As the What's working card has them: label, weeks, kg a week, as text
const SAMPLE_FINDING = [
  [t('welcome.n140GOrMore'), 6, 0.8, `${UP}${num(0.8)}\u00a0kg`],
  [t('welcome.under140G'), 5, 0.2, `${UP}${num(0.2)}\u00a0kg`],
];

const FREE = [
  t('welcome.everyWorkoutWithPrsAnd'),
  t('welcome.foodCaloriesAndWater'),
  t('welcome.aMapOfTheMuscles'),
  t('welcome.n3RoutinesAnd5Exercises'),
  t('welcome.worksWithNoSignal'),
];
const PLUS = [
  t('welcome.everythingInFree'),
  t('welcome.scanABarcodeToAdd'),
  t('welcome.howToDoEachExercise'),
  t('welcome.progressChartsForEveryExercise'),
  t('welcome.whatsWorkingYourFoodNext'),
  t('welcome.suggestedWeightsForEverySet'),
  t('welcome.highProteinRecipes'),
  t('welcome.n100RoutinesAnd200Exercises'),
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
  [Dumbbell, t('welcome.everySetEveryPr'), t('welcome.logASetInA')],
  [Utensils, t('welcome.foodAndCalories'), t('welcome.pickFromPopularFoodsOr')],
  [Grid, t('welcome.readyMadePlans'), t('welcome.noRoutineYetStartA')],
  [Calendar, t('welcome.bringYourHistory'), t('welcome.importYourOldWorkoutsFrom')],
  [Timer, t('welcome.worksWithNoSignal'), t('welcome.keepLoggingInABasement')],
  [Users, t('welcome.trainWithAPt'), t('welcome.yourPersonalTrainerCanSee')],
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
            {t('welcome.logIn')}
          </button>
          <button className="pill-btn filled" type="button" onClick={onCreateAccount}>
            {t('welcome.signUp')}
          </button>
        </div>
      </header>
      <main className="admin-content welcome">
        <section className="welcome-hero">
          <div>
            <h1 className="welcome-title">{t('welcome.logYourLiftsAndYour')}</h1>
            <p className="welcome-lead">{t('welcome.everySetEveryPrAnd')}</p>
            <div className="welcome-actions">
              <button className="pill-btn filled" type="button" onClick={onCreateAccount}>
                {t('welcome.createAFreeAccount')}
              </button>
              <a className="outline-btn" href="/tools">
                {t('welcome.tryTheFreeCalculators')}
              </a>
            </div>
          </div>
          {/* The app's own cards with sample numbers: a picture of the app, so nothing in them can be used.
              On a phone a row to swipe, ending in the features, so the page is one screen and a bit */}
          <div
            className="welcome-preview"
            role="region"
            aria-label={t('welcome.aLookAtTheApp')}
            tabIndex={0}
          >
            <section className="card hero next-up" inert>
              <div className="next-text">
                <p className="row-sub">{t('welcome.upNext')}</p>
                <h2 className="next-title">{t('welcome.pushDay')}</h2>
              </div>
              <Barbell side={[20, 10]} unit="kg" both />
              <div className="next-text">
                <p className="next-first">
                  <strong>{t('welcome.benchPress80Kg')}</strong>
                </p>
              </div>
            </section>
            <section className="card" inert>
              <p className="row-sub">{t('welcome.whatsWorkingPartOfPlus')}</p>
              <div className="finding">
                <h3>{t('welcome.benchPressWentUpFaster')}</h3>
                <dl className="bar-list">
                  {SAMPLE_FINDING.map(([label, weeks, value, text]) => (
                    <div key={label}>
                      <dt>
                        {label}
                        <span className="bar-note">{t('welcome.weeks', { weeks })}</span>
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
                {t('welcome.alsoInRepnetic')}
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
            {t('welcome.everythingALifterTracksIn')}
          </h2>
          <div className="welcome-grid">
            {FEATURES.map(([Icon, title, body]) => (
              <div key={title} className="card">
                <Icon size={24} />
                <h3>{title}</h3>
                <p className="row-sub explain">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="welcome-plans">
          <h2 id="welcome-plans" className="welcome-heading">
            {t('welcome.freeAndWhatPlusAdds')}
          </h2>
          <div className="plans">
            <div className="card">
              <h3 className="section-title">{t('welcome.free')}</h3>
              <p className="plan-price">
                <strong>$0</strong>
              </p>
              <Includes list={FREE} />
              <button className="pill-btn filled" type="button" onClick={onCreateAccount}>
                {t('welcome.createAFreeAccount')}
              </button>
            </div>
            <div className="card hero">
              <h3 className="section-title">{t('welcome.plus')}</h3>
              <p className="plan-price">
                {price ? (
                  <>
                    <strong>{each}</strong>
                    {priceText(price).slice(each.length)}
                  </>
                ) : (
                  error && t('welcome.youllSeeThePriceBefore')
                )}
              </p>
              <Includes list={PLUS} />
              <p className="row-sub explain">{t('welcome.startFreeThenUpgradeIn')}</p>
            </div>
          </div>
        </section>

        <section className="card welcome-tools" aria-labelledby="welcome-tools">
          <div>
            <h2 id="welcome-tools" className="section-title">
              {t('welcome.freeGymCalculators')}
            </h2>
            <p className="row-sub explain">{t('welcome.platesToLoadYourOne')}</p>
          </div>
          <a className="outline-btn" href="/tools">
            {t('welcome.openTheCalculators')}
          </a>
        </section>

        {/* Folded: few visitors need it on their first look */}
        <Fold name="welcome-install" title={t('welcome.addItToYourHome')}>
          <div className="welcome-grid two">
            <div>
              <h3>{t('welcome.iphone')}</h3>
              <ol className="row-sub explain">
                <li>{t('welcome.openRepneticAppInSafari')}</li>
                <li>{t('welcome.tapTheShareButton')}</li>
                <li>{t('welcome.tapAddToHomeScreen')}</li>
              </ol>
            </div>
            <div>
              <h3>{t('welcome.android')}</h3>
              <ol className="row-sub explain">
                <li>{t('welcome.openRepneticAppInChrome')}</li>
                <li>{t('welcome.tapTheMenuAtThe')}</li>
                <li>{t('welcome.tapAddToHomeScreen2')}</li>
              </ol>
            </div>
          </div>
        </Fold>

        <section className="card welcome-end" aria-labelledby="welcome-end">
          <h2 id="welcome-end" className="welcome-heading">
            {t('welcome.startWithYourNextWorkout')}
          </h2>
          <p className="row-sub explain">{t('welcome.freeToStartNoCard')}</p>
          <button className="pill-btn filled" type="button" onClick={onCreateAccount}>
            {t('welcome.createAFreeAccount')}
          </button>
        </section>

        <footer className="welcome-foot">
          <a href="/tools">{t('welcome.freeCalculators')}</a>
          <a href="/privacy">{t('welcome.privacyPolicy')}</a>
          <a href="/terms">{t('welcome.terms')}</a>
          <ThemeToggle className="theme-foot" />
        </footer>
      </main>
    </div>
  );
}
