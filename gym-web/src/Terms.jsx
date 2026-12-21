import { useEffect } from 'react';
// The terms of using Repnetic and buying Plus, written for Australian Consumer Law: nothing here
// may take away a consumer guarantee. Shown at /terms (Stripe's payment page links to it) and from
// Account. Move UPDATED on with any change, and tell Plus members about changes that affect them
const UPDATED = new Date('2026-12-17').toLocaleDateString('en-AU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const EMAIL = 'support@repnetic.app';

export default function Terms() {
  // The tab's name, as /tools has, for a visitor with several tabs open or a search result
  useEffect(() => {
    document.title = 'Terms | Repnetic';
    return () => {
      document.title = 'Repnetic';
    };
  }, []);
  const mail = <a href={`mailto:${EMAIL}`}>{EMAIL}</a>;
  return (
    <article className="card policy">
      <p>Last updated {UPDATED}</p>
      <p>
        Repnetic is a workout and nutrition tracker run by Jet Thomas in Australia (&quot;we&quot;).
        By creating an account or using Repnetic you agree to these terms and to our{' '}
        <a href="/privacy">privacy policy</a>. If you don&apos;t agree, please don&apos;t use
        Repnetic.
      </p>

      <h2>Your health comes first</h2>
      <p>
        Repnetic is a tracker, not a doctor, dietitian or coach. Suggested weights, calorie and
        macro targets, ready-made plans, recipes and food details are general information and
        estimates. They don&apos;t know your health, and they aren&apos;t medical advice.
      </p>
      <ul>
        <li>
          Check with a doctor before starting a new training plan or diet, especially if you are
          pregnant, injured, have a medical condition, or have had an eating disorder.
        </li>
        <li>
          Lift within your ability, warm up, use good form, and use a spotter or safety bars for
          heavy lifts. Stop if you feel pain, dizziness or shortness of breath.
        </li>
        <li>
          Food details, including those from barcodes (from Open Food Facts), can be wrong. Check
          the label if it matters to you, for example with an allergy.
        </li>
      </ul>
      <p>
        <strong>Personal trainers</strong> on Repnetic are independent. They don&apos;t work for us,
        and their advice is their own.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must be 16 or over.</li>
        <li>
          Keep your password to yourself. You&apos;re responsible for what&apos;s done with your
          account.
        </li>
        <li>
          What you put into Repnetic stays yours. You let us store and show it so the app works, as
          the privacy policy explains.
        </li>
        <li>
          Don&apos;t misuse Repnetic: no breaking the law, getting into other people&apos;s
          accounts, attacking or overloading the service, or copying its data with scripts. We may
          suspend or close an account that does, and we&apos;ll tell you why.
        </li>
      </ul>

      <h2>Repnetic Plus</h2>
      <ul>
        <li>
          Plus is a subscription. The price and how often you pay are shown before you pay, and
          Stripe takes the payment.
        </li>
        <li>It renews automatically, charging the same card each period, until you cancel.</li>
        <li>
          <strong>Cancel any time</strong> in Account, Manage membership. Plus then lasts to the end
          of the period you&apos;ve paid for, and you won&apos;t be charged again.
        </li>
        <li>
          If a payment fails, we&apos;ll ask you to update your card, and Plus may stop until you
          do.
        </li>
        <li>
          If the price goes up, we&apos;ll email you at least 30 days before it applies to you, so
          you can cancel first.
        </li>
      </ul>

      <h2>Refunds</h2>
      <p>
        Our services come with guarantees that can&apos;t be excluded under the Australian Consumer
        Law. If Plus doesn&apos;t work as described, email {mail} and we&apos;ll fix it, or refund
        you. For a major failure you can cancel and get a refund for the time you haven&apos;t used.
      </p>
      <p>
        Apart from that, cancelling stops future payments but doesn&apos;t refund the period
        you&apos;re in. If you were charged by mistake, for example twice, email us and we&apos;ll
        refund it.
      </p>

      <h2>The service</h2>
      <p>
        We work to keep Repnetic running and your data safe, but it may sometimes be down, and
        features may change. Export your data from Account from time to time if it matters to you.
        If we ever close Repnetic, we&apos;ll tell you at least 30 days before, so you can export
        your data, and refund Plus for any time you&apos;ve paid for and won&apos;t get.
      </p>

      <h2>Our liability</h2>
      <p>
        Nothing in these terms limits your rights under the Australian Consumer Law. As far as the
        law allows, we aren&apos;t liable for injury, illness or loss from how you train or eat, or
        for indirect loss. Where the law lets us limit our liability for a failure of Plus, it is
        limited to supplying the service again or refunding what you paid.
      </p>

      <h2>Changes</h2>
      <p>
        We may update these terms. We&apos;ll change the date at the top, and tell you in the app or
        by email before a change that affects you applies. If you don&apos;t agree with a change,
        you can cancel Plus or delete your account.
      </p>

      <h2>Law and contact</h2>
      <p>
        These terms are governed by Australian law. For a question, a refund or a complaint, email{' '}
        {mail}. We&apos;ll answer as soon as we can, and always within 30 days.
      </p>
    </article>
  );
}
