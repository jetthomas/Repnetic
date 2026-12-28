import LegalPage, { SupportMail } from './LegalPage';
import { POLICY_VERSION } from './policyVersion';
import { t } from './text';

// What Repnetic keeps, why, and who else sees it, written to the Australian Privacy Principles.
// Shown at /privacy (the address the app stores ask for) and from Account. Keep it in step with the
// code: a new kind of data, or a new outside service the API or the app calls, belongs in here
export default function PrivacyPolicy() {
  return (
    <LegalPage title={t('app.privacyPolicy')} updated={POLICY_VERSION}>
      <p>
        Repnetic is a workout and nutrition tracker run by Jet Thomas in Australia (&quot;we&quot;).
        This policy explains what we collect, why, who else sees it, and how to get a copy or delete
        it. We follow the Australian Privacy Principles in the Privacy Act 1988.
      </p>

      <h2>The short version</h2>
      <ul>
        <li>
          We keep what you put into Repnetic so the app works. We send you marketing emails only if
          you say yes to them, and you can stop them at any time.
        </li>
        <li>
          No ads, no selling your data, and no tracking. The website&apos;s only analytics is
          Cloudflare&apos;s, which counts visits and measures page speed without cookies.
        </li>
        <li>You can export your data and delete your account at any time, from Account.</li>
      </ul>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Your account:</strong> your name, email address, password (stored only as a
          scrambled hash that can&apos;t be read back), profile photo if you add one, and two-factor
          sign-in settings.
        </li>
        <li>
          <strong>Sign in with Apple or Google:</strong> if you use it, an ID from Apple or Google
          that links your account, and the name and email address they share with us.
        </li>
        <li>
          <strong>Your training:</strong> workouts, exercises, sets (weight, reps, reps in reserve,
          set type), notes, routines, and exercises you add yourself.
        </li>
        <li>
          <strong>Your health and nutrition:</strong> body weight, body measurements (waist, chest,
          hips, arm and thigh), goal, goal weight, birth date, sex, height, activity level, calorie
          and macro targets, food log, saved meals, recipes and water intake.
        </li>
        <li>
          <strong>Plus membership:</strong> if you join, a customer number from Stripe, your
          membership status and when it ends. Your card details go straight to Stripe; we never see
          or store them.
        </li>
        <li>
          <strong>Sign-in records:</strong> when you log in, when a login fails, and when a workout
          is saved. We use these to keep accounts secure and to count how many people use Repnetic.
        </li>
        <li>
          <strong>Your acceptance of this policy:</strong> which version you accepted and when, so
          we can show you agreed to it.
        </li>
        <li>
          <strong>Marketing emails:</strong> whether you said yes to them, and when. If you
          unsubscribe, the email address and when.
        </li>
        <li>
          <strong>Your IP address:</strong> used briefly to stop password guessing and floods of
          requests, and deleted as soon as that limit runs out.
        </li>
        <li>
          <strong>Error reports:</strong> if the app hits an error, it sends us the error message,
          where in the app&apos;s code it happened, and your browser or phone type, so we can fix
          it. Reports don&apos;t name you.
        </li>
        <li>
          <strong>Help messages:</strong> if you write to us from Account, we get what you write by
          email, with your name, email address and browser or phone type, so we can reply.
        </li>
        <li>
          <strong>PT coaching:</strong> if a personal trainer on Repnetic invites you, the email
          address they typed and whether you accepted. If you have a PT, the link between your
          accounts and when it started and ended.
        </li>
        <li>
          <strong>Messages with your PT or client:</strong> what you write to each other, when it
          was sent and read, and whether it was edited.
        </li>
        <li>
          <strong>Notifications:</strong> if you turn on messages or reminders, the address your
          browser gives us to reach that device. For reminders, also the days and times you pick,
          and your time zone.
        </li>
      </ul>
      <p>
        Health details are sensitive information under the Privacy Act. We only have them because
        you choose to enter them. The calorie and weight features are optional, and you can turn the
        Calories tab off in Account.
      </p>

      <h2>What stays on your phone</h2>
      <p>
        So it works with poor gym signal, the app keeps some things on your device: the workout in
        progress, finished workouts waiting to upload, settings such as kg or lb and rest times, and
        your name, email and plan, so they show at once when the app opens. The workout in progress
        is also saved on our servers, so you can carry on with it on your other devices. Logging out
        removes your name, email and plan from the device. If you tick &quot;Stay logged in&quot;, a
        cookie keeps you signed in for 30 days. When you scan a barcode, the camera picture is read
        on your phone and never sent to us; only the barcode number is.
      </p>

      <h2>How we use it</h2>
      <ul>
        <li>
          To run the app: saving your workouts and food, showing your progress, suggesting weights
          and working out your calorie targets.
        </li>
        <li>To check you&apos;re 16 or over.</li>
        <li>
          To keep your account secure, and to send the emails you need: confirming your email
          address, resetting your password, and notices about changes to your account.
        </li>
        <li>To manage a Plus membership.</li>
        <li>
          To send you marketing emails about Repnetic, such as new features, tips and offers, but
          only if you say yes to them when you sign up or in Account. We use only your name and
          email address for these, never your workouts, food or health details.
        </li>
      </ul>
      <p>
        <strong>To stop marketing emails,</strong> turn them off in Account, Your data, use the
        unsubscribe link in any of them, or email <SupportMail />. We&apos;ll stop within 5 working
        days. You&apos;ll still get the emails your account needs, such as password resets.
      </p>
      <p>
        <strong>If you run a gym or work in one,</strong> we may call or email you about using
        Repnetic, with contact details you gave us or that your business has published. We use them
        only for that, and you can stop the emails the same way, without an account.
      </p>
      <p>
        We only look at your data in our database when you ask for help, or to fix a problem. We
        read messages between a PT and a client only if one of them reports the chat: its last 50
        messages are then emailed to us, with both names and email addresses.
      </p>

      <h2>Who else sees it</h2>
      <p>
        We don&apos;t sell your data or give it to anyone for their own use. These services handle
        parts of it for us:
      </p>
      <ul>
        <li>
          <strong>Stripe</strong> processes Plus payments. We give it your email address, and it
          gives us a customer number. On its payment page you give Stripe your card and billing
          details, and it looks at your device and connection to catch fraud. Stripe handles these
          under its own <a href="https://stripe.com/privacy">privacy policy</a>.
        </li>
        <li>
          <strong>Apple and Google</strong> handle sign-in if you choose Continue with Apple or
          Continue with Google.
        </li>
        <li>
          <strong>Google (Gmail)</strong> delivers the emails we send you, and error reports, help
          messages and reported chats to us.
        </li>
        <li>
          <strong>Cloudflare</strong> carries traffic between your device and our server, so it sees
          your IP address. When you log in, create an account, reactivate your account or reset your
          password, its Turnstile check also looks at your browser and device to tell people from
          bots. On the website, its Web Analytics counts visits and measures how fast pages load, by
          page, country, device type and browser. It uses no cookies and doesn&apos;t fingerprint
          you.
        </li>
        <li>
          <strong>Open Food Facts</strong> looks up scanned barcodes. Our server sends it the
          barcode number only, nothing about you.
        </li>
        <li>
          <strong>Apple, Google, Mozilla or Microsoft</strong> (whoever makes your browser) passes
          notifications to your device, if you turn them on. One about a message says who wrote,
          never what they wrote. They&apos;re encrypted, so the company passing one on can&apos;t
          read it.
        </li>
      </ul>
      <p>
        Repnetic admins can see members&apos; names, email addresses, account status and sign-in
        times, to help with accounts. They can&apos;t see your workouts, food or health details in
        the app.
      </p>
      <p>
        <strong>Your PT</strong>, only if you accept their invite: they see your workouts, food log
        and weigh-ins, and can change your routines and calorie targets. They don&apos;t see your
        water, body measurements, profile photo or anything else. You each see the messages between
        you, and when the other has read one. PTs are trainers Repnetic has approved. Either of you
        can end it at any time, and they lose access straight away, to the messages too.
      </p>
      <p>We would also share information if Australian law required it.</p>

      <h2>Where it&apos;s stored</h2>
      <p>
        Our database and its backups are in Australia. Stripe, Apple, Google, Mozilla, Microsoft and
        Cloudflare are based in the United States, and may handle the information above there or in
        other countries where they operate.
      </p>

      <h2>How we protect it</h2>
      <p>
        Connections to Repnetic are encrypted, passwords are stored only as hashes, two-factor
        sign-in is available, and the database keeps each member&apos;s records apart from everyone
        else&apos;s. No system is perfectly secure: if a breach could cause you serious harm, we
        will tell you as soon as we can.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>While your account is open, we keep your data so you can see your history.</li>
        <li>
          <strong>Deactivate</strong> (Account, Deactivate or delete account) hides your account and
          signs you out everywhere. Your data is kept so you can come back, until you delete it.
        </li>
        <li>
          An account whose email address is never confirmed, and that was never used, is deleted
          after 30 days.
        </li>
        <li>
          An invite from a PT that isn&apos;t answered, or is declined, is deleted after 30 days.
        </li>
        <li>
          Messages stay while you&apos;re coached. After it ends, only the client can still read
          them, until they delete them. They&apos;re also deleted if either of you deletes your
          account. If you edit or delete a message, we don&apos;t keep the old words, but the other
          person may have already seen them. A reported chat stays in our email for as long as we
          need it to deal with the report.
        </li>
        <li>
          Your browser&apos;s address for notifications is deleted when you turn them off or delete
          your account. Logging out stops them on that device.
        </li>
        <li>
          <strong>Delete</strong> erases your account, workouts, food log, health details, PT links,
          messages and invites for good, and disconnects Sign in with Apple.
        </li>
        <li>
          If you unsubscribe from marketing emails, or turn them off, we keep that email address on
          a list of addresses not to email, even after you delete your account, so they don&apos;t
          start again.
        </li>
        <li>Stripe keeps payment records for as long as tax law requires.</li>
      </ul>

      <h2>Your choices</h2>
      <ul>
        <li>
          <strong>See or copy your data:</strong> Account, Export data, for all your workouts, food,
          weigh-ins, water and measurements. Email us for anything else we hold.
        </li>
        <li>
          <strong>Correct it:</strong> edit it in the app, or email us.
        </li>
        <li>
          <strong>Delete it:</strong> Account, Deactivate or delete account, Delete.
        </li>
        <li>
          <strong>Marketing emails:</strong> turn them on or off in Account, Your data, or
          unsubscribe in any of them.
        </li>
      </ul>
      <p>We answer requests within 30 days.</p>

      <h2>Age</h2>
      <p>
        Repnetic is for people aged 16 and over. When you create an account with your email address,
        we ask for your date of birth to check this, and won&apos;t make the account if you&apos;re
        under 16. We keep it with your account until you confirm your email, then move it to your
        health details, where it&apos;s used to work out your calorie target. You can change it on
        the Calories page. Apple and Google don&apos;t share your date of birth, so if you sign in
        with one of them, or joined before we asked, the app asks once before it opens. If
        you&apos;re under 16 it won&apos;t open: email us and we&apos;ll delete the account.
      </p>

      <h2>Changes</h2>
      <p>
        If we change this policy, we&apos;ll update the date at the top, and the app will show you
        the new version to read and accept before you carry on. For big changes we&apos;ll tell you
        in the app or by email before they apply.
      </p>

      <h2>Contact and complaints</h2>
      <p>
        Email <SupportMail /> with any question, request or complaint. If you&apos;re not happy with
        our answer within 30 days, you can complain to the Office of the Australian Information
        Commissioner at <a href="https://www.oaic.gov.au">oaic.gov.au</a>.
      </p>
    </LegalPage>
  );
}
