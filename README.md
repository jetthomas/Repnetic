# Repnetic

A full-stack workout tracker. Members log workouts set by set (even with no signal), see which muscles they've trained, and work out which plates to load. Admins manage members and the shared exercise library.

- **gym-web/**: the website, React 19 + Vite
- **gym-api/**: the API, Rust + axum + Tokio
- **Database**: Microsoft SQL Server (via tiberius)

## Contents

- [Features](#features)
- [Getting started](#getting-started)
- [Moving the database to another computer](#moving-the-database-to-another-computer)
- [Automatic backups on the Windows PC](#automatic-backups-on-the-windows-pc)
- [SQL Server certificate for the live API](#sql-server-certificate-for-the-live-api)
- [Configuration](#configuration)
  - [Sign in with Apple and Google](#sign-in-with-apple-and-google)
- [Commands](#commands)
- [How it works](#how-it-works)
  - [Architecture](#architecture)
  - [Life of a request](#life-of-a-request)
  - [Signing in and tokens](#signing-in-and-tokens)
  - [Account flows](#account-flows)
  - [Security](#security)
  - [Data model](#data-model)
  - [Logging a workout](#logging-a-workout)
  - [Offline mode](#offline-mode)
  - [Muscle map, plate calculator and admin](#muscle-map-plate-calculator-and-admin)
  - [Languages](#languages)
  - [The website's structure](#the-websites-structure)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Known limitations](#known-limitations)

## Features

**Members**

- Sign up with Google or Apple, or with email confirmation; log in, "Stay logged in" for 30 days
- Two-factor authentication with an authenticator app, plus 10 one-time recovery codes
- Forgot password by email; change password; delete (deactivate) and reactivate your account
- Log a workout: search the exercise library, see last time's numbers for each exercise, tick sets as you go, optional RIR (reps in reserve), left/right sets for one-sided (unilateral) exercises, and notes
- Swap an exercise mid-workout when its machine is taken: close matches in one tap, or any other from the library
- Rest timer after each set, with a default you choose, an own rest per exercise, and −15s / +15s while resting
- PR alerts: on estimated one-rep max, or on reps for a set with no weight (pull-ups, dips)
- A streak of weeks in a row with at least one workout
- Works offline: a workout in progress survives a refresh, and a finished workout waits on the phone until there's signal
- The app, its emails and its notifications in 10 languages: English, te reo Māori, Spanish, French, German, Portuguese, Chinese, Japanese, Hindi and Arabic (Account > App)
- Carry on a workout on another device: the one in progress follows the member, and sets ticked on two devices are all kept
- Workout history and a front/back muscle map of the last 30 days
- Plate calculator: the fewest plates per side for any weight
- Up to 3 routines and 5 exercises of their own

**Plus** (paid through Stripe; admins get it free)

- Barcode scanning for food, set to the grams eaten (Open Food Facts gives it per 100 g)
- How to do each exercise in the shared library, step by step: from its ⋯ menu in a workout, or before adding it
- A progress chart of estimated one-rep max for every exercise
- Your lifts: the 5 exercises done most, week by week over 12 weeks (Progress page, from Account or the dashboard)
- Sets per muscle in the last 7 days, against the 10 to 20 a week most lifters grow best on (Progress page)
- What's working: food next to strength, from 6 or more weeks with both logged (Progress page). Free members can count their weeks up to it
- Year in review: the year in one picture to share, with every training day as a dot (Progress page; on the dashboard in December and January)
- Up to a year of muscle history, not just 30 days
- Suggested weights for each exercise, from last time's sets
- Up to 100 routines and 200 exercises of their own

Logging, import, export, saved meals and the rest stay free. Routines or exercises made beyond the free number stay usable and editable after Plus ends.

**Admins**

- List members with their login and workout counts; charts of logins and failed logins per day
- Make or remove admins, email password reset links, reactivate accounts
- Add, edit and delete exercises in the shared library

## Getting started

### Prerequisites

- [Rust](https://rustup.rs/) (stable, 2024 edition)
- [Node.js](https://nodejs.org/) 26+ and npm (CI uses 26; older versions can't run `node --test src/`)
- SQL Server: a local install, Azure SQL, or Docker:

  ```sh
  docker run -e "ACCEPT_EULA=Y" -e "MSSQL_SA_PASSWORD=<your-password>" \
    -p 127.0.0.1:1433:1433 -d mcr.microsoft.com/mssql/server:2025-latest
  ```

- A way to run SQL scripts: `sqlcmd`, Azure Data Studio, or SSMS
- For email in development, [Mailpit](https://mailpit.axllent.org/), which catches every email the app sends:

  ```sh
  docker run -d -p 127.0.0.1:8025:8025 -p 127.0.0.1:1025:1025 axllent/mailpit
  ```

  Its inbox is at http://localhost:8025. Confirmation and reset links appear there.

### 1. Clone

```sh
git clone https://github.com/jetthomas/Repnetic.git
cd Repnetic
```

### 2. Create the database and its tables

Create the database, then run [`gym-api/sql/schema.sql`](gym-api/sql/schema.sql) against it as the admin login:

```sql
CREATE DATABASE Repnetic;
```

`schema.sql` is the one place every table, column and index is defined. It skips whatever already exists, so run it again after pulling a change to it.

### 3. Configure the API

Create `gym-api/.env`. Until step 6, use an admin login such as `sa`:

```env
DB_HOST=localhost
DB_USER=sa
DB_PASSWORD=<your-password>
DB_TRUST_CERT=true
JWT_SECRET=<run: openssl rand -base64 48>
TOTP_KEY=<run: openssl rand -base64 48, a different one>
SMTP_HOST=localhost
SMTP_PORT=1025
MAIL_FROM=Repnetic <no-reply@localhost>
FRONTEND_URL=http://localhost:5173
STRIPE_KEY=<sk_test_... from the Stripe Dashboard>
STRIPE_PRICE_ID=<price_... of the Plus price>
STRIPE_WEBHOOK_SECRET=<whsec_... printed by stripe listen>
FOOD_USER_AGENT=Repnetic/1.0 (<your contact email>)
```

Never commit `.env`; it's already in `.gitignore`. Every setting is listed under [Configuration](#configuration).

**Stripe's terms URL.** Stripe's payment page makes members tick "I agree to the Terms of Service" (`consent_collection` in `billing.rs`), so the Stripe account needs a terms URL before anyone can pay. In the Stripe Dashboard, under [Settings, Public details](https://dashboard.stripe.com/settings/public), set Terms of service to the site's `/terms` page (`https://repnetic.app/terms`), and Privacy policy to `/privacy`, which Stripe then links too. When going live: put up the website with `/terms` first, then set the URL, then start the API. Keep `/terms` served from then on, including after rolling the website back: payment pages already opened, and the URL in Stripe, still point at it.

### 4. Run the API

```sh
cd gym-api
cargo run
```

It checks it can reach SQL Server and stops with an error if it can't. Check it's up:

```sh
curl http://127.0.0.1:5080/api/health   # ok
```

### 5. Load the exercise library

The library comes from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (`exercises.json`), plus 148 exercises it lacks (`scripts/extra-exercises.json`). Turn it into SQL, then run that against `Repnetic`:

```sh
node scripts/exercise-seed.mjs > seed-exercises.sql
```

It skips exercises that are already loaded, so it's safe to run again.

Then run [`gym-api/sql/exercise-steps.sql`](gym-api/sql/exercise-steps.sql), which fills in how to do each one (Plus). It needs the `Instructions` column from `schema.sql`, and is safe to run again too. Run it after loading more exercises. To change a step, edit it in `exercises.json`, or in `scripts/extra-exercise-steps.json` for the ones free-exercise-db has no steps for, then make the file again:

```sh
node scripts/exercise-steps.mjs > gym-api/sql/exercise-steps.sql
```

### 6. Lock down the database (recommended)

Run [`gym-api/sql/security.sql`](gym-api/sql/security.sql) as the admin login. It creates a `gym_app` login that can only read and write the app's tables, and turns on row-level security so a query can only see the member's own workouts.

Switch `DB_USER` and `DB_PASSWORD` in `.env` to `gym_app` and restart the API. With a live Stripe key the API refuses to start unless every row-level security rule in `security.sql` is on, so after pulling a change to it, run the parts this database is missing.

### 7. Run the website

In a second terminal:

```sh
cd gym-web
npm install
npm run dev
```

Open http://localhost:5173. Vite forwards `/api/*` to the API on port 5080, so keep both running.

To run it as an iPhone app, in the Simulator or on your own phone, see [gym-web/IOS.md](gym-web/IOS.md).

### 8. Make yourself an admin

Sign up, confirm your email from Mailpit, then:

```sql
UPDATE dbo.Users SET IsAdmin = 1 WHERE Email = 'you@example.com';
```

Log in again. After this, admins can make others admins from the Admin screen.

## Moving the database to another computer

The data lives in the `repnetic-db` container, in its `gymdb-data` volume. To run a copy on another computer, make a backup file here, copy it over, and restore it into SQL Server in Docker there. Run the commands in a macOS or Linux terminal (on Windows, in WSL). Each one asks for the `sa` password instead of taking it on the command line.

**1. Make a fresh backup, on this computer.** `COPY_ONLY` takes a one-off copy without changing anything about the database, and `CHECKSUM` checks every page as it's read.

```sh
F=Repnetic_$(date +%F).bak
docker exec -it repnetic-db /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa \
  -Q "BACKUP DATABASE Repnetic TO DISK = N'/var/opt/mssql/data/$F' WITH INIT, COPY_ONLY, CHECKSUM"
docker cp repnetic-db:/var/opt/mssql/data/$F .
```

The file holds every member's email, password hash and health data. Move it by USB drive or AirDrop, not email or a shared folder, and delete the copies once it's restored.

**2. Start SQL Server, on the other computer.** Install Docker (on a Mac, [OrbStack](https://orbstack.dev) runs SQL Server's Intel-only image as it is; in Docker Desktop, turn on Rosetta in Settings → General). Use the same image as here: a backup restores onto the same SQL Server version or a newer one, never an older one.

```sh
docker run -d --name repnetic-db --restart unless-stopped \
  -e ACCEPT_EULA=Y -e 'MSSQL_SA_PASSWORD=<a long random password>' \
  -p 127.0.0.1:1433:1433 -v gymdb-data:/var/opt/mssql \
  mcr.microsoft.com/mssql/server:2025-latest
```

Give it half a minute to start.

**3. Restore it.** `docker cp` keeps the file's permissions, which shut out SQL Server's own user, so the `chown` hands the file to it. `RESTORE` won't overwrite a `Repnetic` that's already there; add `, REPLACE` only if you mean to throw that one away.

```sh
F=Repnetic_2026-12-01.bak   # the file you copied over
docker cp $F repnetic-db:/var/opt/mssql/data/$F
docker exec -u root repnetic-db chown mssql /var/opt/mssql/data/$F
docker exec -it repnetic-db /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa \
  -Q "RESTORE DATABASE Repnetic FROM DISK = N'/var/opt/mssql/data/$F' WITH CHECKSUM, RECOVERY"
```

**4. Connect the `gym_app` login (when `gym-api/.env` has `DB_USER=gym_app`).** A backup holds the database's `gym_app` user but not the server's `gym_app` login, which lives outside the database. Make the login with the `DB_PASSWORD` the API will use, and join the two:

```sh
docker exec -it repnetic-db /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -d Repnetic \
  -Q "CREATE LOGIN gym_app WITH PASSWORD = '<DB_PASSWORD>'; ALTER USER gym_app WITH LOGIN = gym_app;"
```

Row-level security and `gym_app`'s rights come with the backup, so `security.sql` doesn't need running again.

**5. Run the API there.** Copy `gym-api/.env` over the same careful way: it's full of secrets. With a live `STRIPE_KEY`, first give this SQL Server its certificate, as in [SQL Server certificate for the live API](#sql-server-certificate-for-the-live-api), and set `DB_CA_CERT` to where `mssql.pem` is on this computer. Keep `TOTP_KEY` exactly as it is, because the 2FA secrets in the backup are sealed with it, and with another key no 2FA member can log in. Then `cargo run --release` in `gym-api`: step 4 of Getting started, built for speed, as the API should be whenever members use it.

## Automatic backups on the Windows PC

[`scripts/backup-db.ps1`](scripts/backup-db.ps1) backs up the live database every night, on the Windows PC that runs it. Each run makes a backup, restores it into a scratch database to prove it works, deletes the scratch one, and puts an encrypted copy somewhere else. It keeps the newest 30 in each place (a few MB each).

If anything fails, a message stays on the PC's screen until you close it. Everything is in `backup.log`, in the `RepneticBackups` folder of your home folder.

**1. Pick where the copies go.** It has to be something that survives this PC's disk dying: a USB drive that stays plugged in, or a shared folder on another computer at home. The copies are encrypted, so nobody who finds the drive or opens the folder can read them. Don't use OneDrive or another cloud folder: the privacy policy says backups stay in Australia.

**2. Save two passwords.** In PowerShell, as the Windows user that runs the API. Each line asks for a password, and saves it so that only this user on this PC can read it. The first is SQL Server's `sa` password. The second is a new one that locks the copies: 16 characters or more, plain letters and numbers.

```powershell
Get-Credential sa | Export-Clixml $HOME\repnetic-sa.xml
Get-Credential copies | Export-Clixml $HOME\repnetic-copies.xml
```

**Keep the second password somewhere other than this PC**, in a password manager say. If the PC dies, the copies are all that's left, and nothing opens them without it.

**3. Run it once by hand**, in PowerShell in the project's folder, with your folder from step 1:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1 -CopyTo E:\RepneticBackups
```

It should say `made …, and restored it: … members`, then `copied it to …, encrypted`. Check that the number of members is right. If the folder has copies from before they were encrypted (`.bak`, not `.bak.enc`), delete those: anyone can read them.

**4. Run it every night at 3.** Set it up from the project's folder too. If the PC was off or asleep at 3, it runs when it's next on. Docker Desktop only runs while you're logged in to Windows, and so does this:

```powershell
$run = "-NoProfile -ExecutionPolicy Bypass -File $PWD\scripts\backup-db.ps1 -CopyTo E:\RepneticBackups"
Register-ScheduledTask 'Repnetic backup' `
  -Action (New-ScheduledTaskAction -Execute powershell.exe -Argument $run) `
  -Trigger (New-ScheduledTaskTrigger -Daily -At 3am) `
  -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun)
Start-ScheduledTask 'Repnetic backup'   # try it now
```

If the project folder's path has a space in it, put the path after `-File` in `\"` quotes.

**5. Keep `gym-api/.env` safe too**, in a password manager. The 2FA secrets in a backup are sealed with its `TOTP_KEY`: without that key, no 2FA member can log in after a restore.

To stop it: `Unregister-ScheduledTask 'Repnetic backup'`.

**To restore one**, follow [Moving the database to another computer](#moving-the-database-to-another-computer) from step 2. To put it back on the same PC, stop the API and start at step 3, adding `, REPLACE` to throw away the broken `Repnetic`.

A copy (`.bak.enc`) has to be opened first, in a macOS or Linux terminal (on Windows, in WSL). It asks for the second password from step 2 above:

```sh
F=Repnetic_2026-12-01_030000.bak   # the copy's name, without .enc
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in $F.enc -out $F
```

## SQL Server certificate for the live API

With a live `STRIPE_KEY` the API refuses `DB_TRUST_CERT`, so it has to check SQL Server's certificate. The one SQL Server makes for itself is too old a type to be checked, so give it one of your own, then tell the API to trust that one. These steps are for SQL Server in Docker (the container is `repnetic-db` here) with the API on the same PC.

**1. Make the certificate.** In Git Bash, in a folder of its own such as `C:\gymdb-cert`. It's valid for `localhost` and `127.0.0.1`; if `DB_HOST` is anything else, add it to `subjectAltName` (`DNS:name` or `IP:address`):

```sh
MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
  -keyout mssql.key -out mssql.pem -subj "/CN=localhost" \
  -addext "basicConstraints=critical,CA:FALSE" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" -addext "extendedKeyUsage=serverAuth"
```

`CA:FALSE` matters: OpenSSL otherwise marks it a CA certificate, and the API refuses one of those from a server (`CaUsedAsEndEntity`). `mssql.key` is the certificate's secret: keep it in this folder only, never in the repo. It lasts 10 years; make a new one before then.

**2. Give it to SQL Server.** In PowerShell, from that folder. Copying into the running container keeps its data, so there's no need to make it again. `docker cp` makes the files root's, so the `chown` hands them to SQL Server's own user:

```powershell
docker cp mssql.pem repnetic-db:/var/opt/mssql/mssql.pem
docker cp mssql.key repnetic-db:/var/opt/mssql/mssql.key
docker exec -u root repnetic-db chown mssql /var/opt/mssql/mssql.pem /var/opt/mssql/mssql.key
docker exec repnetic-db /opt/mssql/bin/mssql-conf set network.tlscert /var/opt/mssql/mssql.pem
docker exec repnetic-db /opt/mssql/bin/mssql-conf set network.tlskey /var/opt/mssql/mssql.key
docker exec repnetic-db /opt/mssql/bin/mssql-conf set network.tlsprotocols 1.2
docker restart repnetic-db
docker logs repnetic-db | Select-String "loaded for encryption"   # the last line must name /var/opt/mssql/mssql.pem
```

Ignore the "please run systemctl restart" notes: `docker restart` does that.

**3. Tell the API.** In `gym-api/.env` on the PC, remove `DB_TRUST_CERT` and add the path, with forward slashes:

```sh
DB_CA_CERT=C:/gymdb-cert/mssql.pem
```

Start the API. If it can't connect, the error names the problem: `UnknownIssuer` or `BadSignature` means `DB_CA_CERT` is a different certificate from the one SQL Server has, and `NotValidForName` means `DB_HOST` isn't in the certificate.

## Configuration

All API settings live in `gym-api/.env`.

| Variable                     | Required | Default               | What it is                                                                                                                                                                                                                                      |
| ---------------------------- | -------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DB_HOST`                    | Yes      |                       | SQL Server's address                                                                                                                                                                                                                            |
| `DB_USER`, `DB_PASSWORD`     | Yes      |                       | An admin login until setup step 6, then `gym_app`                                                                                                                                                                                               |
| `DB_PORT`                    | No       | `1433`                |                                                                                                                                                                                                                                                 |
| `DB_NAME`                    | No       | `Repnetic`            |                                                                                                                                                                                                                                                 |
| `DB_TRUST_CERT`              | No       | `false`               | `true` accepts SQL Server's self-signed certificate. Development only: refused with a live `STRIPE_KEY`                                                                                                                                         |
| `DB_CA_CERT`                 | No       |                       | Path to the certificate file SQL Server was given (see [SQL Server certificate for the live API](#sql-server-certificate-for-the-live-api)). Use it instead of `DB_TRUST_CERT` with a live `STRIPE_KEY`                                         |
| `JWT_SECRET`                 | Yes      |                       | Signs every token. At least 32 characters, or the API refuses to start                                                                                                                                                                          |
| `TOTP_KEY`                   | Yes      |                       | Seals members' 2FA secrets in the database. At least 32 characters. Keep it: if it changes or is lost, no 2FA member can log in (not even with a recovery code) until their 2FA is turned off, with an admin reset link, or in SQL for an admin |
| `SMTP_HOST`                  | Yes      |                       | Mail server                                                                                                                                                                                                                                     |
| `SMTP_PORT`                  | No       | `587`                 | `587` uses STARTTLS, `1025` means Mailpit (no encryption), anything else uses TLS                                                                                                                                                               |
| `SMTP_USER`, `SMTP_PASSWORD` | No       |                       | For a real mail provider                                                                                                                                                                                                                        |
| `MAIL_FROM`                  | Yes      |                       | The From address, e.g. `Repnetic <no-reply@yourgym.com>`                                                                                                                                                                                        |
| `ERROR_MAIL_TO`              | No       |                       | Where crash reports from members' apps are emailed, e.g. `support@repnetic.app`. Each error once a day at most; unset, they're only logged                                                                                                      |
| `FRONTEND_URL`               | Yes      |                       | Used to build links in emails and Stripe redirects (`http://localhost:5173` in development)                                                                                                                                                     |
| `BIND_ADDR`                  | No       | `127.0.0.1:5080`      | Where the API listens. Keep it on `127.0.0.1` behind a proxy                                                                                                                                                                                    |
| `STRIPE_KEY`                 | Yes      |                       | Stripe secret key for Plus (`sk_test_...` in development). With a live key the API refuses to start unless it connects as `gym_app`. A restricted `rk_` key must also be allowed to read Prices (the Plus check)                                |
| `STRIPE_PRICE_ID`            | Yes      |                       | The Plus price (`price_...`); members can't choose their own. A subscription to any price of its product gives Plus                                                                                                                             |
| `STRIPE_YEARLY_PRICE_ID`     | No       |                       | A yearly price (`price_...`) of the same product, every 1 year. Set, the Plus pop-up offers monthly or yearly; unset, monthly only                                                                                                              |
| `STRIPE_WEBHOOK_SECRET`      | Yes      |                       | Webhook signing secret (`whsec_...`); in development `stripe listen` prints one                                                                                                                                                                 |
| `SUPPORT_MAIL_TO`            | No       | `MAIL_FROM`'s address | Where help messages, refunds and disputes are emailed                                                                                                                                                                                           |
| `FOOD_USER_AGENT`            | Yes      |                       | Names the app to Open Food Facts: `AppName/Version (ContactEmail)`                                                                                                                                                                              |
| `GOOGLE_CLIENT_IDS`          | No       |                       | Switches on Sign in with Google. Comma-separated Google client ids: the web one, plus the iOS one for the iPhone app                                                                                                                            |
| `APPLE_APP_ID`               | No       |                       | Switches on Sign in with Apple: the bundle ID, `com.barmetric.app`. Then `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY_FILE` (the `.p8` key's path) are required                                                                       |
| `APPLE_WEB_ID`               | No       |                       | The Apple Services ID the website signs in with                                                                                                                                                                                                 |
| `TURNSTILE_SECRET`           | No       |                       | Switches on the captcha on login, sign-up, forgot password and reactivate: the Cloudflare Turnstile widget's secret key. Required with a live `STRIPE_KEY`                                                                                      |

### Sign in with Apple and Google

Each button shows once its ids are in `gym-web/.env`, and the API accepts that sign-in once its ids are in `gym-api/.env`. First run the `UserLogins` parts of `schema.sql` and `security.sql` on the database.

**Google**

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), go to Credentials and create an OAuth client ID of type **Web application**. Under **Authorized redirect URIs**, add each address the site is opened from, with no trailing slash: `http://localhost:5173`, `http://localhost:4173` (`npm run preview`) and `FRONTEND_URL`. The website's popup returns there. A Cloudflare quick tunnel gets a new address each run, which needs adding too.
2. For the iPhone app, create a second client of type **iOS**, with bundle ID `com.barmetric.app`. In `gym-web/ios/App/App/Info.plist`, add its reversed id (`com.googleusercontent.apps.…`, shown on the client's page) as a URL scheme under `CFBundleURLTypes`.
   For the Android app, create a third client of type **Android**, in the same project, with package name `com.barmetric.app` and the SHA-1 of the key the APK is signed with (`apksigner verify --print-certs <the .apk>`). Debug APKs are signed with this Mac's debug key. Each Android client takes one SHA-1, so a Play Store build, signed with Google's key, needs another Android client for `com.barmetric.app` with the SHA-1 under Play Console → App integrity. Its id goes nowhere: the app sends the web id. Without it, picking an account drops back to Log in with no error.
3. While the consent screen (Audience) is in **Testing**, only the Google accounts listed under **Test users** can sign in.
4. Add the ids:

   ```sh
   # gym-web/.env
   VITE_GOOGLE_WEB_CLIENT_ID=…-web.apps.googleusercontent.com
   VITE_GOOGLE_IOS_CLIENT_ID=…-ios.apps.googleusercontent.com   # iPhone app only
   # gym-api/.env: every id the tokens can be made for
   GOOGLE_CLIENT_IDS=…-web.apps.googleusercontent.com,…-ios.apps.googleusercontent.com
   ```

5. Restart `npm run dev` and the API. For the iPhone app, run `npm run build && npx cap sync ios`. For the Android app, run `npx vite build --mode android && npx cap sync android`, then build the APK again and reinstall it.

**Apple**: set `VITE_APPLE_WEB_ID` in `gym-web/.env` to the Services ID, and the `APPLE_*` settings above in `gym-api/.env`. The button isn't shown on Android.

### Captcha

Log in, Create account, Forgot password and Reactivate account run a Cloudflare Turnstile check, so bots can't guess passwords, make accounts or send reset emails by the thousand. It runs out of sight: its box only shows, across the bottom of the form, when Cloudflare wants a click.

1. In the Cloudflare dashboard, go to **Turnstile** and select **Add widget**. Name it `Repnetic`, add the hostnames `repnetic.app` and `localhost` (the iPhone app's pages are served from `localhost`), and leave the mode on **Managed**.
2. Add its keys, then restart the API and rebuild the site:

   ```sh
   # gym-web/.env (and .env.ios for the iPhone app)
   VITE_TURNSTILE_SITE_KEY=0x…
   # gym-api/.env
   TURNSTILE_SECRET=0x…
   ```

Set both or neither: with only the secret, every log in, sign-up, reset and reactivate is refused. The same goes for an app built without the site key. A browser fixes that by reloading, but an installed iPhone app needs a new release, so set the secret only once every app build members can still run has the site key (today: before the first App Store release). With a live `STRIPE_KEY` the API won't start with Cloudflare's test secret. For development, Cloudflare's test keys always pass: site key `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`.

## Commands

| Where      | Command                                                              | What it does                                                                                                                                                                                        |
| ---------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gym-api/` | `cargo run`                                                          | Start the API for development                                                                                                                                                                       |
| `gym-api/` | `cargo run --release`                                                | Start the API for members (the live site): optimised, so each login's Argon2 hash takes a fraction of the time                                                                                      |
| `gym-api/` | `cargo test`                                                         | Run the Rust tests                                                                                                                                                                                  |
| `gym-api/` | `cargo test -- --ignored`                                            | Run the tests that need SQL Server: the API end to end (`api_tests.rs`), rate limits, the only-admin rule. Each run adds test members, so point `.env` at a spare database; CI uses a throwaway one |
| `gym-api/` | `cargo run --example check_stripe_codes`                             | Check that `.env`'s `STRIPE_KEY` can make Admin's discount codes, against the real Stripe; add `-- --live` for the live key. It cleans up after itself and names any permission the key lacks       |
| `gym-web/` | `npm run dev`                                                        | Start the dev server with the `/api` proxy                                                                                                                                                          |
| `gym-web/` | `npm test`                                                           | Run the frontend tests: the logic (`src/*.test.js`, with `node --test`), then the screens (`src/*.test.jsx`, with Vitest in a fake browser, jsdom)                                                  |
| `gym-web/` | `npm run lint`                                                       | Run ESLint                                                                                                                                                                                          |
| `gym-web/` | `npm run build`                                                      | Build for production into `dist/`                                                                                                                                                                   |
| `gym-web/` | `npm run preview`                                                    | Serve the production build (the service worker only runs here)                                                                                                                                      |
| root       | `node scripts/exercise-seed.mjs > seed-exercises.sql`                | Regenerate the exercise seed SQL                                                                                                                                                                    |

## How it works

### Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser · gym-web"]
        UI["React screens"] --> API_JS["api.js"]
        UI --> LS[("localStorage<br/>draft, outbox, settings")]
        SW["sw.js<br/>cached app files"]
    end
    API_JS -- "/api/..." --> Vite["Vite dev server :5173<br/>adds X-Forwarded-For"]
    Vite --> Rust["Rust API · axum<br/>127.0.0.1:5080"]
    Rust -- SQL --> DB[("SQL Server<br/>Repnetic")]
    Rust -- SMTP --> Mail["Mail server<br/>Mailpit in dev"]
```

- **The website** draws the screens. `api.js` is the only file that talks to the server. The server trusts nothing the browser sends: every rule is enforced in the API.
- **The API** decides who you are, what you may do and what's valid. It's the only thing with database access.
- **The database** stores everything. The API connects as the limited `gym_app` login, and row-level security filters workouts to the signed-in member.

In development, Vite passes `/api/auth/login` from the browser to Rust unchanged. Because the website and API share one origin, there's no CORS, and the login cookie can be `SameSite=Strict`. On the live site, Cloudflare serves the built site (`wrangler.jsonc`, with the security headers in `vite.config.js`), and `/api/*` skips it and goes through a Cloudflare tunnel straight to the API, so it stays one origin. The API runs with `cargo run --release`: a debug build hashes passwords many times slower.

### Life of a request

Loading your workout history (`GET /workouts`) shows the path almost every request takes:

1. **`HomeScreen.jsx`** calls `getWorkouts(token)` in `api.js`.
2. **`request()`** adds `Authorization: Bearer <token>` and calls `fetch('/api/workouts')`.
3. **axum** matches `.route("/workouts", get(list_workouts)...)` in `main.rs`.
4. **The `AuthUser` extractor** runs before the handler. `authenticate()` checks the token's signature and expiry, opens a database connection, and checks the account is active and the token's session version is current. Any failure answers 401 and the handler never runs. In the same query it tags the connection with the member's id (`sp_set_session_context`), which row-level security uses to filter `dbo.Workouts`, so no handler has to.
5. **The handler** queries the newest 200 workouts and returns them as JSON (camelCase field names).
6. **Back in `request()`**, success returns the parsed JSON. An error throws with the server's message and `.status`. A 401 first tries to renew the session with the refresh cookie.

The user id always comes from the token, never from the request body or URL, so a member can't ask for someone else's data by changing a number.

**Errors.** Handlers return `ApiResult<T>` = `Result<T, (StatusCode, String)>`, and `?` passes any error back as the response. Database errors go through `internal()`, which logs the real error on the server and sends only "server error" to the browser. Status codes are chosen for how the website reacts:

| Code | Meaning                                                  | Website                                      |
| ---- | -------------------------------------------------------- | -------------------------------------------- |
| 400  | Bad input, wrong current password, wrong 2FA code        | Shows the message                            |
| 401  | Not signed in, or the token is no longer valid           | Tries the refresh cookie, else back to login |
| 403  | Deactivated account (at login), or not an admin          | Offers Reactivate                            |
| 404  | Not found (or not yours)                                 | Shows the message                            |
| 409  | Email not confirmed; 2FA already on/off; exercise in use | Shows the message                            |
| 429  | Too many tries                                           | Shows the message                            |

A wrong _current_ password is 400, not 401, because the website treats a 401 as an expired session.

### Signing in and tokens

The API uses JWTs: signed tokens holding a user id (`sub`), an expiry (`exp`) and a session version (`ver`). Each kind is signed with its own key, derived from `JWT_SECRET`, so one kind can never pass as another:

| Token     | Lasts      | Key                             | Used for                                                              |
| --------- | ---------- | ------------------------------- | --------------------------------------------------------------------- |
| Access    | 1 hour     | `secret`                        | Every signed-in request (`Authorization` header)                      |
| Refresh   | 30 days    | `secret:refresh`                | "Stay logged in": an HttpOnly cookie that gets new access tokens      |
| Challenge | 5 minutes  | `secret:2fa`                    | Proves the password was right while waiting for the 2FA code          |
| Verify    | 24 hours   | `secret:verify`                 | Email confirmation link                                               |
| Reset     | 15 minutes | `secret:reset:` + password hash | Password reset links (`secret:reset-self:` for member-requested ones) |

Because the reset key includes the current password hash, a reset link stops working as soon as the password changes.

**SessionVersion.** A JWT can't be cancelled once issued, so access and refresh tokens carry `ver`, and every request compares it with `Users.SessionVersion`. Logout, a password change or reset, turning 2FA on or off, and reactivation all add 1, which ends every existing session on every device.

```mermaid
sequenceDiagram
    participant W as Website
    participant A as API
    participant D as Database
    W->>A: POST /auth/login {email, password, remember}
    A->>D: look up user, check Argon2 hash, count failures
    alt 2FA is on
        A-->>W: {challenge}
        W->>A: POST /auth/2fa/verify {challenge, code, remember}
        A->>D: check code, mark it used
    end
    A->>D: record login event
    A-->>W: {accessToken, isAdmin, ...} + Set-Cookie: refresh (if remember)
```

- The access token is kept only in React state, never in `localStorage`, so a script on the page can't read it.
- The refresh cookie is `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`. Logging in without "Stay logged in" clears any refresh cookie already there (and the phone's saved `user-id`), so on a shared phone, renewing that session can't sign in as the member who stayed logged in before.
- On page load, `App.jsx` calls `POST /auth/refresh`. If the cookie is valid, you're signed straight in. The same call renews the 1-hour token when a request gets a 401. Only a 401 from it signs the member out: no signal or a server error keeps them signed in, so weak gym signal can't end a workout.
- Email links use `/#verify=<token>` and `/#reset=<token>`. The part after `#` is never sent to a server, so tokens stay out of logs, and `App.jsx` removes it from the address bar after reading it.

### Account flows

**Sign up.** `POST /auth/register` checks the names, email and password strength, hashes the password, and emails a 24-hour confirmation link. It answers 200 even if the email is taken (the owner gets a warning email instead), so sign-up can't reveal who's a member. Continue with Google or Apple there is the login form's own sign-in, which makes the account; one that already exists and needs a password or a code goes to Log in. Logging in before confirming answers 409 and sends a new link.

**Forgot password.** `POST /auth/forgot` always answers 200; if the account exists, it emails a 15-minute link. `POST /auth/reset` sets the new password. On a 2FA account, a member's own reset also needs a current code (the first attempt answers 401 and the form asks for it), so access to someone's inbox isn't enough to get around 2FA. A reset signs out every session, marks the email as confirmed (the link proves the member reads that inbox) and emails the member.

**Admin reset link.** Sent from the Admin screen, after the admin confirms, by email to the member; the admin never sees it. It also turns 2FA off: it's the way back in after losing a phone. That makes 2FA only as strong as the member's inbox, so the confirm dialog asks the admin to check it's really them asking. The admin who sent it is recorded. Admins can't get one for another admin (or themselves), and neither can a former admin, so one stolen admin login can't open the other admins' accounts, even by removing their admin access first. Removing someone's admin access emails them. An admin who loses their 2FA phone uses a recovery code, which every form that asks for a code accepts (log in, reset, turn 2FA off).

**Change password.** `POST /auth/password` with the current and new passwords. Other devices are signed out; this one gets a new token (and refresh cookie) in the response.

**Change name or email.** `PUT /account/name` takes both names, checked as at sign-up. `POST /account/email` needs the password (or, with none, a fresh Apple or Google sign-in, as for deleting) and answers 409 if another account has the address. It changes nothing yet: it emails a 1-hour link to the new address, and `POST /auth/email` with that link's token makes the change. The link works once, and the old address is told.

**Turn on 2FA.** `POST /auth/2fa/setup` (password) returns a QR code and saves a secret with 2FA still off. The secret is stored sealed with `TOTP_KEY` (AES-256-GCM, bound to the member's id), so a copy of the database alone can't make anyone's codes; at start-up the API seals any secret saved before that. `POST /auth/2fa/confirm` (a code from the app) proves it was scanned, creates 10 recovery codes (stored only as hashes and shown once), turns 2FA on and signs every session out. The answer carries a new access token, so the page that's showing the codes stays signed in until the member taps "I've saved them"; then it signs out and they log in again with a code. **Turning it off** (`POST /auth/2fa/disable`) needs the password and a current code.

**Delete and reactivate.** `DELETE /auth/delete` (password) sets `Active = 0`; nothing is erased and every token stops working. Logging in then answers 403 and offers Reactivate (`POST /auth/reactivate`), which sets `Active = 1` without reviving old tokens. Admins can reactivate accounts too. A member with a live Plus subscription gets 409 until they cancel it in Manage membership, because deactivating doesn't stop Stripe billing. The only active admin gets 409 too, until they make someone else an admin, so there's always one. Deleting for good (`DELETE /auth/erase`) also clears the member's draft, waiting workouts and exercise list from the phone.

**Apple or Google on an existing account.** The first Apple or Google sign-in with an email that already has a confirmed Repnetic password asks for that password before linking (409, then the form's "Add Google and log in"). Otherwise someone who signed up with your address, if you confirmed it by mistake, would keep their password beside your Google. An account that was never confirmed is linked straight away and its password stops working. ID tokens are only taken within 10 minutes of Apple or Google making them, so a copy left behind is soon useless; the website also deletes the copy the Google plugin keeps in `localStorage`.

Every security change (password, 2FA, reset, a new Apple or Google sign-in on an existing account) emails the member.

### Security

**Passwords**

- Hashed with Argon2 (about 19 MiB per hash). Hashing runs in `spawn_blocking` so it doesn't stall other requests, and a semaphore caps how many run at once.
- At least 10 characters (at most 128) with a symbol, and [zxcvbn](https://github.com/dropbox/zxcvbn) must score it 4/4, taking the member's name and email into account.
- 10 tries at one account from one IP, then 1 every 90 seconds. It's counted per IP, so someone guessing at a member's email can't lock the member out.

**Not revealing who has an account**

- An unknown email still runs a full Argon2 check against a dummy hash, and a login over the limit still checks the password, so timing reveals nothing.
- Register and forgot password always answer 200. "Deactivated" is only reported after the right password.
- Emails are sent in the background so response time doesn't depend on whether one was sent.

**Two-factor**

- Standard TOTP (SHA-1, 6 digits, 30 seconds), accepting the step either side for clock drift.
- Each code works once: the last used step is saved with an `UPDATE ... WHERE LastTotpStep < @step`, so two requests racing with one code can't both pass.
- Each attempt spends a try before it's checked. After 10 wrong codes in a row, only a recovery code (or, for members, an admin reset link) gets in. At login there's also a per-user limit of 5 tries, then 1 a minute.

**Rate limits**

| Limit            | Applies to                                                   | Rule                           |
| ---------------- | ------------------------------------------------------------ | ------------------------------ |
| Per IP           | `/auth/*` routes that check or hash a password, or send mail | Bursts of 30, then 1 every 2 s |
| Per account + IP | Passwords at login, reactivate and linking Apple or Google   | 10, then 1 every 90 s          |
| Per user         | 2FA codes at login                                           | 5, then 1 a minute             |
| Per email + IP   | Emails anyone can trigger (forgot-password counted apart)    | 3, then 1 every 20 minutes     |
| Per IP           | The same emails, to any addresses                            | 20, then 1 every 3 minutes     |
| Everyone         | The same emails, all together (under Gmail's daily cap)      | 100, then 1 every 5 minutes    |
| Per member       | Barcode lookups not already cached (Open Food Facts calls)   | 10, then 1 every 6 s           |

Every limit is counted in SQL Server (`dbo.RateLimits`), not in memory, so it holds across restarts and across every API process. The client IP is the last `X-Forwarded-For` entry, which our proxy adds; earlier entries can be faked. IPv6 addresses are grouped by /64. Security notices and admin reset links are never rate-limited, so they can't be silenced, and they keep the rest of the mail provider's daily cap.

The API works on at most 100 requests at once, and at most 20 from one client IP, and answers 503 to the rest straight away. Each may take 30 s at most, so a client that sends slowly can't keep its place. These two are counted in memory, per API process.

**Database**

- The API connects as `gym_app`, which can't change table structure or delete users.
- Row-level security on `dbo.Workouts` filters every query to the member `authenticate()` tagged the connection with, so a missing `WHERE` clause still can't leak another member's workouts. Because that tag is read-only for the connection's life, the API opens a new connection per request rather than pooling.
- All SQL uses parameters (`@P1`, `@P2`), never values pasted into strings.

### Data model

```mermaid
erDiagram
    Users ||--o{ Workouts : logs
    Users ||--o{ Events : "has"
    Users ||--o{ RecoveryCodes : "has"
    Workouts ||--o{ WorkoutExercises : contains
    Exercises ||--o{ WorkoutExercises : "used in"
    WorkoutExercises ||--o{ Sets : has
    Exercises ||--o{ ExerciseMuscles : works
```

| Table              | Holds                                                                                                                                                                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Users`            | Login details, names, `Active`, `IsAdmin`, `EmailVerified`, `SessionVersion`, 2FA state, lockout state                                                                                                                                                                                        |
| `Workouts`         | One per finished workout: date, name, notes, duration, and `ClientId` (unique per member)                                                                                                                                                                                                     |
| `WorkoutExercises` | An exercise within a workout, with its position                                                                                                                                                                                                                                               |
| `Sets`             | One per set: position, weight in kg, reps, optional RIR, and `Side` (`L`/`R` for one side, NULL for both)                                                                                                                                                                                     |
| `Exercises`        | The shared library: name, category, equipment, and `SourceId` (NULL for exercises an admin added)                                                                                                                                                                                             |
| `ExerciseMuscles`  | The muscles an exercise works (17 names), each `primary` or `secondary`                                                                                                                                                                                                                       |
| `Events`           | An activity log: `login`, `login_failed`, `workout`, `workout_deleted`, `deactivated`, admin actions, and `admin_removed` (against the member who lost admin access). Logins and failed logins older than 13 months are deleted hourly (`dbo.PruneEvents`), except each member's latest login |
| `RecoveryCodes`    | Hashed 2FA recovery codes and when each was used                                                                                                                                                                                                                                              |
| `WorkoutDrafts`    | The workout in progress, one per member, so another device can carry on with it. `Version` goes up with each save; `Body` is NULL once it's discarded                                                                                                                                         |

- There's no route to delete a workout. If one is deleted in the database, its exercises and sets go with it (`ON DELETE CASCADE`).
- An exercise used in a logged workout can't be deleted; the API answers 409.
- Deleting an account only sets `Active = 0`, which is why it can be reactivated.

### Logging a workout

1. **Start** creates a draft with a random `clientId` (`crypto.randomUUID()`) and saves it to `localStorage` on every change, so a refresh or a flat battery doesn't lose it.
2. **Add an exercise.** The picker loads the whole library once (`GET /exercises`) and searches it on the phone as you type. Picking one fetches `GET /exercises/{id}/best`: the member's bests, and the sets from last time, which fill the grey "previous" column.
3. **Tick a set.** Blank fields take last time's numbers. The rest timer starts from the member's default (set in Account).
4. **Finish** puts the workout in the outbox (see below), clears the draft, and starts an upload.
   Until then the draft is also kept on the server (`draftSync.js`, `PUT /me/draft`): sent 2 s after a change and when the app is put away, fetched on opening the app or coming back to it. Sets ticked on two devices are merged by the time each was ticked. The app runs on its own copy, so none of this is needed offline.
5. **`POST /workouts`** validates everything (name 1–200 characters, notes up to 2000, at most 50 exercises of 50 sets and 300 sets in all, weight 0–1000 kg, reps 1–1000, RIR 0–10, side `L` or `R`, type `warmup`, `drop` or `failure`), checks every exercise still exists and is one you can use (shared, or your own), then writes the workout, its exercises and sets, and a `workout` event in one transaction.

Saving is **idempotent**: if a workout with the same `clientId` was already saved for this member, the API returns that one (200) instead of creating a duplicate (201). A phone that never heard the first answer can safely send again. The unique index on `(UserId, ClientId)` backs this up when two copies arrive at once.

### Offline mode

Logging and finishing a workout work with no signal. Everything else needs a connection.

- **Opening with no signal, or with the server down**: if the start-up refresh can't reach the server within 6 s, or gets a 500-or-above answer (Cloudflare's when the Mac or its tunnel is down), and this phone has a "Stay logged in" member (`user-id`), the app opens straight to the workout screen. Finished workouts go to the outbox and upload once the app signs in again, which it tries every 30 s and whenever the browser comes back online. Logging out removes `user-id`, so this needs "Stay logged in".
- **Outbox** (`outbox.js`): finished workouts are stored in `localStorage` with the member's user id (read from the access token). They're sent right after Finish, after login or a token refresh, and when the browser comes back online. A sent workout is removed; a network or server error leaves it for next time; a workout the server refuses (400) is kept and marked with the reason, and the dashboard offers to open it on the workout screen to fix (it's queued with its draft), or to discard it. The tick button only allows sets inside the API's limits (`setLimits.js`), so this should be rare. Only the signed-in member's workouts are sent, so a shared phone can't upload one member's workout to another's account.
- **Waiting count**: the nav bar, dashboard and Account screen show how many workouts are waiting, through `useSyncExternalStore`. Logging out keeps them on the device.
- **Service worker** (`public/sw.js`): on install it keeps the page and every file listed in `asset-manifest.json` (which `vite build` writes), so offline works from the first visit. Files under `/assets/` never change (their names carry a hash), so they're served from the cache first; the page is served from the cache too while a fresh copy downloads for the next open (so a new build shows one open late). Every address gets that one copy, kept under `/`, so `/?membership=done` can't keep an old build, and icons try the network first. That fresh page only replaces the kept one once every file of its build is kept too, so the next open works with no signal. Files from before the previous build are deleted at the same time; the previous build's stay, because the page on screen may still be that build and load a file late (the barcode scanner). It never caches `/api/` requests, and it's only registered in production builds.
- **Exercise library**: the picker keeps its copy of the full list in `localStorage` and uses it when the API can't be reached, or hasn't answered within 4 s.

### Muscle map, plate calculator and admin

**Muscle map.** `GET /me/muscles?days=30` adds up sets per muscle: 1 for a primary muscle, 0.5 for a secondary one. One side of a unilateral set counts half, so a left and a right count as one set. `musclemap.jsx` draws a front and back figure from polygons (each defined for one half and mirrored) and shades each muscle by its count. A list beside it gives the same numbers as text.

**What's working.** `GET /me/insights` gives the last 16 weeks, a row each: days with food, workouts, average calories and protein over the days logged, working sets, and the best estimated one-rep max for the 5 exercises done most, which Your lifts draws (`YourLifts.jsx`). `insights.js` turns the weeks into up to three sentences, from the first 3 of those exercises. A week counts with food on 4 days and a workout, once it's over; each side of a comparison needs 3 weeks. It says "in weeks you…", never "because", and only shows a pattern where eating or logging more went with better training. Free members get only the food days and workouts.

**Personal records.** `GET /me/records` gives the member's best on every exercise, newest first, for the card on the Progress page (`RecordsCard.jsx`). It follows the PR alert's rules (`isPr` in `progression.js`): the best estimated one-rep max from working sets, with the body weight counted in; when that best set had no weight added, the most reps instead. A record done again keeps its first day, and one that beat an earlier workout says New for 7 days. The list is free; opening an exercise shows its heaviest set and, with Plus, its chart.

**Year in review.** `GET /me/year` gives one year's workouts, hours, weight lifted, PRs, best lifts and most-trained muscle for the full-screen view and its picture (`YearReview.jsx`). The app sends the start and end of the year, so the days are the member's own. It shows on the Progress page all year and on the dashboard in December and January (January: the year just ended), once the year has 5 workouts. Free, and nothing new is stored.

**Plate calculator.** `plates.js` finds the fewest plates per side for a target weight, using dynamic programming over 1.25 kg steps so decimals add up exactly. Taking the heaviest plate first isn't always right (with only 25s and 20s, 40 kg per side needs two 20s). If the exact weight can't be made, it gives the nearest lower one. The bar weight and largest plate to use can be changed.

**Admin.** Admin routes use the `AdminUser` extractor: the same token check, plus `IsAdmin` read from the database on every request. Admins can't remove their own admin access, so there's always at least one. Admin actions are recorded in `Events`. The Admin screen also shows your previous login and any failed password attempts since.

### Languages

Every sentence is in a text file, not in the code: the website's in `gym-web/src/text/<language>.json` and the API's (errors, emails, notifications) in `gym-api/text/<language>.json`. `en.json` is the one to write in first. In the code, `t('nextUp.startWorkout')` or `t("push.lastWeight")` gives the text in the member's language, and `{n}` in it is a gap to fill. A text with a count holds a form for each: `{ "one": "{n} set", "other": "{n} sets" }`.

The language a member picks is kept on the phone, so the app opens in it with no signal, and on their account (`Users.Language`), so emails and notifications follow it. The app sends it with every request as `X-Language`. English is the default, and it stands in for any text a language doesn't have.

- **To change a text**, edit it in the language's file. **To add one**, put it in `en.json` and in every other language's file: the tests fail until each has it with the same gaps.
- **To add a language**, copy `en.json` in both folders, translate it, and add its line to `LANGUAGES` in `gym-web/src/text.js` and to `FILES` in `gym-api/src/text.rs`.
- **Dates and numbers** come from the browser, for the language and the phone's region (`dateOf` and `num` in `text.js`). Few browsers know Māori dates, so those names are in `text.js`.
- **Still English everywhere**: the Admin and discount-code screens, the privacy policy and terms (the English is the one that counts), exercise names and steps, the food library, and the log export, so a file from one language can be read back in another.

The translations haven't been checked by native speakers yet.

### The website's structure

- **`App.jsx`** holds who's signed in (`token`, `isAdmin`, `has2fa`, and `profile` from `GET /account`, which the nav bar and Account screen share) and which screen shows (`page`). There's no router; screens receive the token as a prop and report back through callbacks. Each page change pushes a history entry, so the phone's back gesture returns to the previous page.
- **`api.js`** has one `request()` function and a one-line wrapper per endpoint.
- **`useSubmit`** gives forms a loading flag and an error message.
- **Dialogs** (exercise picker, plate sheet, food sheet, confirm, upgrade) use the native `<dialog>` element, opened by `useModal`.
- **Device settings** are kept in `localStorage`:

| Key                  | Holds                                            |
| -------------------- | ------------------------------------------------ |
| `workout-draft-<id>` | The workout in progress, one per member          |
| `draft-synced-<id>`  | What the server last had of it (`draftSync.js`)  |
| `draft-gone-<id>`    | Discarded here, and the server not told yet      |
| `user-id`            | The "Stay logged in" member, for opening offline |
| `outbox`             | Finished workouts waiting to upload              |
| `exercises`          | The exercise library, for offline search         |
| `show-rir`           | Whether to show the RIR column                   |
| `rest-seconds`       | Default rest time                                |
| `rest-seconds-<id>`  | One exercise's own rest time, picked on its card |
| `top-plate`          | Largest plate to use in the calculator           |
| `show-calories`      | Whether the Calories tab and card show           |
| `show-workout`       | Whether the Workout tab and card show            |
| `show-recipes`       | Whether Recipes shows on Calories and Add food   |
| `language`           | The language picked, `en` when there's none      |

## API reference

Routes are shown without the `/api` prefix every one of them has. Bodies are JSON with camelCase fields. **Auth** means an `Authorization: Bearer <accessToken>` header is required; **Admin** means the user must also be an admin. **Limited** routes share the per-IP rate limit.

**Accounts**

| Method | Route                 | Auth          | Body                                         | Returns                                                                                                                                 |
| ------ | --------------------- | ------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/register`      | Limited       | `firstName`, `lastName`, `email`, `password` | 200 (always)                                                                                                                            |
| POST   | `/auth/verify`        | Limited       | `token`                                      | 200                                                                                                                                     |
| POST   | `/auth/login`         | Limited       | `email`, `password`, `remember`              | `accessToken` (or `challenge` if 2FA is on), `isAdmin`, `twoFactor`, `lastLogin`, `failedSince`                                         |
| POST   | `/auth/2fa/verify`    | Limited       | `challenge`, `code`, `remember`              | Same as login                                                                                                                           |
| POST   | `/auth/refresh`       |               | none (uses the refresh cookie)               | `accessToken`, `isAdmin`, `twoFactor`                                                                                                   |
| POST   | `/auth/logout`        | Auth          | none                                         | 200; signs out every session                                                                                                            |
| POST   | `/auth/forgot`        | Limited       | `email`                                      | 200 (always)                                                                                                                            |
| POST   | `/auth/reset`         | Limited       | `token`, `password`, `code` (2FA accounts)   | 200                                                                                                                                     |
| POST   | `/client-errors`      | Limited       | `kind`, `message`, `stack` (16 KB at most)   | 204; written to the API log, for crashes in the app                                                                                     |
| POST   | `/auth/password`      | Auth, Limited | `current`, `new`                             | A new `accessToken`                                                                                                                     |
| GET    | `/account`            | Auth          | `?photo=false` leaves `avatar` out (null)    | `firstName`, `lastName`, `email`, `plus`, `membershipStatus`, `membershipEndsAt`, `avatar`, `privacyAccepted`, `ageChecked`, `language` |
| PUT    | `/account/privacy`    | Auth          | `version` (the policy's date, YYYY-MM-DD)    | 200; saves which privacy policy they accepted, and when                                                                                 |
| PUT    | `/account/birth-date` | Auth          | `birthDate` (YYYY-MM-DD)                     | 204; for a member who never gave one (`ageChecked` false in `GET /account`), or 400 if they're under 16                                 |
| PUT    | `/account/avatar`     | Auth          | `image` (base64 JPEG, up to 256 KB of text)  | 200                                                                                                                                     |
| DELETE | `/account/avatar`     | Auth          |                                              | 200                                                                                                                                     |
| PUT    | `/account/language`   | Auth          | `language` (`en`, `mi`, `es`, …)             | 204; the language for emails and notifications, or 400 for one the API doesn't have                                                     |
| PUT    | `/account/name`       | Auth          | `firstName`, `lastName`                      | 200                                                                                                                                     |
| POST   | `/account/email`      | Auth, Limited | `email`, `password` (or as `/auth/delete`)   | 200; emails a link to the new address, 409 if it's taken                                                                                |
| POST   | `/auth/email`         | Limited       | `token`                                      | 200; the email changes                                                                                                                  |
| DELETE | `/auth/delete`        | Auth, Limited | `password`                                   | 200; deactivates the account                                                                                                            |
| POST   | `/auth/reactivate`    | Limited       | `email`, `password`                          | 200                                                                                                                                     |
| POST   | `/auth/2fa/setup`     | Auth, Limited | `password`                                   | `qr` (base64 PNG), `secret`                                                                                                             |
| POST   | `/auth/2fa/confirm`   | Auth          | `code`                                       | `codes` (10 recovery codes), `accessToken` (the old one stops working)                                                                  |
| POST   | `/auth/2fa/disable`   | Auth, Limited | `password`, `code`                           | 200                                                                                                                                     |

**Workouts and exercises**

| Method | Route                      | Auth | Body / query                                                                                                                   | Returns                                                                                                                                                                                                                                          |
| ------ | -------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/workouts`                | Auth | `?offset=` (default 0) skips that many for older pages                                                                         | 200 workouts, newest first, each with `sets` count                                                                                                                                                                                               |
| POST   | `/workouts`                | Auth | `name`, `date`, `notes`, `clientId`, `durationSec`, `exercises: [{ exerciseId, sets: [{ weightKg, reps, rir, side, type }] }]` | 201 with the workout, or 200 if that `clientId` was already saved                                                                                                                                                                                |
| POST   | `/workouts/import`         | Auth | `workouts`: up to 25 workouts, each as POST `/workouts` takes it                                                               | `{ saved }`; each saved as `?import=true` saves it, stopping at the first refused (those before it stay saved)                                                                                                                                   |
| GET    | `/workouts/{id}`           | Auth |                                                                                                                                | `workout` and its `exercises` (with `equipment`) and sets                                                                                                                                                                                        |
| PUT    | `/workouts/{id}`           | Auth | Same as POST, without `clientId`. Leave `notes` out to keep the saved ones; `""` clears them                                   | The workout, with its exercises and sets replaced                                                                                                                                                                                                |
| DELETE | `/workouts/{id}`           | Auth |                                                                                                                                | 204                                                                                                                                                                                                                                              |
| GET    | `/me/workout-days`         | Auth |                                                                                                                                | When every one of your workouts started, for the streak                                                                                                                                                                                          |
| GET    | `/exercises`               | Auth | `?q=` name search, `?muscle=`                                                                                                  | `[{ id, name, equipment, primaryMuscles, secondaryMuscles, mine }]`, the shared library and your own                                                                                                                                             |
| POST   | `/me/exercises`            | Auth | `name`, `equipment`, `primaryMuscles`, `secondaryMuscles`                                                                      | 201; an exercise only you see, or 403 past 5 without Plus (200 with it)                                                                                                                                                                          |
| PUT    | `/me/exercises/{id}`       | Auth | Same as POST                                                                                                                   | 200, for one of your own                                                                                                                                                                                                                         |
| DELETE | `/me/exercises/{id}`       | Auth |                                                                                                                                | 204, or 409 if it's in a logged workout                                                                                                                                                                                                          |
| GET    | `/me/draft`                | Auth | `?have=` the `clientId` this device has                                                                                        | `{ draft: { clientId, version, body } or null, finished, discarded }`; the last two are about `have`                                                                                                                                             |
| PUT    | `/me/draft`                | Auth | `clientId`, `version` it was made from (0 = new), `body`                                                                       | `{ version }`; 409 if another device changed or ended it since                                                                                                                                                                                   |
| DELETE | `/me/draft/{clientId}`     | Auth |                                                                                                                                | 204; discarded on every device                                                                                                                                                                                                                   |
| GET    | `/me/export`               | Auth | `?page=` (0 = the newest)                                                                                                      | `{ workouts, food, bodyWeights, water, measurements, more }`; ask for the next page while `more` is true                                                                                                                                         |
| GET    | `/exercises/{id}/last`     | Auth |                                                                                                                                | Your sets from the last time you did it                                                                                                                                                                                                          |
| GET    | `/me/muscles`              | Auth | `?days=` (1–30, or 1–365 with Plus; default 30)                                                                                | `[{ muscle, sets }]`                                                                                                                                                                                                                             |
| GET    | `/me/insights`             | Auth | `?offset=` (minutes the member's clock is ahead of UTC)                                                                        | 16 weeks, this one last: `{ weeks, lifts, profile }`; without Plus, only each week's `foodDays` and `workouts`                                                                                                                                   |
| GET    | `/me/records`              | Auth |                                                                                                                                | `[{ exerciseId, name, equipment, at, est1rmKg, reps, beatEarlier, heaviest }]`, one per exercise done, newest first; either `est1rmKg` or `reps`, the other null; `heaviest` is `{ weightKg, reps, at }` or null                                 |
| GET    | `/me/year`                 | Auth | `?from=&to=`, the start and end of the member's own year as ISO times                                                          | `{ workouts, records, durationSec, volumeKg, lifts, muscle }`: when each workout, and each one with a PR, started; `lifts` is the best 3                                                                                                         |
| GET    | `/exercises/{id}/how-to`   | Plus |                                                                                                                                | `{ steps }`, in order; 404 for one with none. `/exercises` says which have some (`howTo`)                                                                                                                                                        |
| GET    | `/exercises/{id}/progress` | Plus |                                                                                                                                | `[{ at, day, est1rmKg, reps }]`, one per workout, the last 50 with it, oldest first; `reps` is the most in a set with no weight added (null with none); `at` is when it began (the app shows its local day); `day` (the gym's) is for older apps |
| GET    | `/exercises/{id}/best`     | Auth | `?reps=` (the routine's target; optional)                                                                                      | `{ e1rmKg, bodyweightReps, next, previous }`: best one-rep max and most reps with no weight (null if never done); `next` (Plus): `{ topKg, up }` or null; `previous`: what `/last` gives                                                         |
| GET    | `/routines`                | Auth |                                                                                                                                | `[{ id, name, exercises: [{ exerciseId, name, equipment, sets, reps, weightKg, rir }] }]`                                                                                                                                                        |
| POST   | `/routines`                | Auth | `name`, `exercises: [{ exerciseId, sets (1–20), reps (1–1000), weightKg (0–1000), rir (0–10) }]`, targets null = none          | 201, or 403 past 3 routines without Plus (100 with it)                                                                                                                                                                                           |
| PUT    | `/routines/{id}`           | Auth | Same as POST                                                                                                                   | 200                                                                                                                                                                                                                                              |
| DELETE | `/routines/{id}`           | Auth |                                                                                                                                | 204                                                                                                                                                                                                                                              |

**Calories and Plus**

**Plus** means the member must have Repnetic Plus (admins always do); others get 403.

| Method | Route                  | Auth                      | Body / query                                                 | Returns                                                                                               |
| ------ | ---------------------- | ------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| GET    | `/me/health`           | Auth                      |                                                              | Goal, birth date, sex, height, activity, target, latest weight; or `null`                             |
| PUT    | `/me/health`           | Auth                      | Same fields, plus `weightKg` and `today` to log a weight     | 204                                                                                                   |
| DELETE | `/me/health`           | Auth                      |                                                              | 204; deletes the profile, weight log and every food entry                                             |
| GET    | `/me/food`             | Auth                      | `?date=YYYY-MM-DD`                                           | `[{ id, meal, name, kcal, proteinG, carbsG, fatG }]`                                                  |
| POST   | `/me/food`             | Auth                      | `date`, `meal`, `name`, `kcal`, `proteinG`, `carbsG`, `fatG` | 201; at most 100 entries a day, for today or the past year (weigh-ins too)                            |
| PUT    | `/me/food/{id}`        | Auth                      | Same as POST (the day and meal stay)                         | 204                                                                                                   |
| DELETE | `/me/food/{id}`        | Auth                      |                                                              | 204                                                                                                   |
| DELETE | `/me/weights/{date}`   | Auth                      |                                                              | 204, or 404 if there's no weigh-in that day                                                           |
| GET    | `/me/food/recent`      | Auth                      |                                                              | The 20 foods logged most recently, each once                                                          |
| GET    | `/food/barcode/{code}` | Plus                      |                                                              | `{ name, kcal, proteinG, carbsG, fatG }` per 100 g                                                    |
| POST   | `/billing/checkout`    | Auth                      |                                                              | `url` of Stripe's payment page                                                                        |
| POST   | `/billing/portal`      | Auth                      |                                                              | `url` of Stripe's Customer Portal                                                                     |
| POST   | `/billing/sync`        | Auth                      |                                                              | 204; reads the membership from Stripe now, in case the webhook failed                                 |
| POST   | `/stripe/webhook`      | none (Stripe's signature) | Stripe's event                                               | 200; keeps the membership in step with Stripe, and emails `SUPPORT_MAIL_TO` about a refund or dispute |

**Admin**

| Method | Route                            | Body / query                                              | Returns                                                                              |
| ------ | -------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| GET    | `/admin/users`                   |                                                           | Every user with join date, login and workout counts                                  |
| GET    | `/admin/stats`                   | `?from=&to=` (YYYY-MM-DD, up to a year apart)             | `[{ day, kind, n }]` event counts per day, in Sydney time                            |
| GET    | `/admin/health`                  |                                                           | `{ queryMs, usedMb, maxMb }` one query's time, data space, Azure SQL's limit or null |
| PUT    | `/admin/users/{id}/role`         | `role`: `admin`, `pt` or `member`                         | 200                                                                                  |
| POST   | `/admin/users/{id}/reset-link`   |                                                           | 200; emails the member a link (valid 15 minutes; turns 2FA off), or 403 for an admin |
| POST   | `/admin/users/{id}/reactivate`   |                                                           | 200                                                                                  |
| POST   | `/admin/exercises`               | `name`, `equipment`, `primaryMuscles`, `secondaryMuscles` | 201                                                                                  |
| PUT    | `/admin/exercises/{id}`          | Same as POST                                              | 200                                                                                  |
| DELETE | `/admin/exercises/{id}`          |                                                           | 204, or 409 if it's in a logged workout                                              |
| GET    | `/admin/exercises/{id}/routines` |                                                           | `{ routines }`: how many routines hold it, for the Delete question                   |

`GET /api/health` answers `ok` with no auth, or a small "running" page when a browser opens it.

## Project structure

```
Repnetic/
├── exercises.json             Exercise data from free-exercise-db
├── scripts/
│   ├── exercise-seed.mjs      Turns both exercise files into seed SQL
│   ├── exercise-steps.mjs     Turns the steps in it, and ours, into sql/exercise-steps.sql
│   ├── extra-exercises.json   The exercises free-exercise-db lacks
│   ├── extra-exercise-steps.json  Our steps, for the exercises it has none for
│   └── backup-db.ps1          Nightly database backup, on the Windows PC
├── gym-api/                   Rust API
│   ├── text/                  Every sentence the API says, a file per language
│   ├── sql/schema.sql         Every table, column and index
│   ├── sql/exercise-steps.sql How to do each exercise, made by scripts/exercise-steps.mjs
│   ├── sql/security.sql       gym_app login and row-level security
│   └── src/
│       ├── main.rs            Settings, rate limits, routes
│       ├── text.rs            Gives those sentences in the member's language
│       ├── state.rs           Shared state, DB connection and query helpers, email
│       ├── extractors.rs      AuthUser / AdminUser, password check and lockout
│       ├── tokens.rs          JWTs and the refresh cookie
│       ├── passwords.rs       Argon2, password rules, TOTP, recovery codes
│       ├── auth.rs            Sign-up, login, refresh, logout, password reset and change, delete
│       ├── two_factor.rs      2FA setup, confirm, verify, disable
│       ├── workouts.rs        Workouts, last sets, muscle totals
│       ├── drafts.rs          The workout in progress, for the member's other devices
│       ├── exercises.rs       Exercise library
│       ├── admin.rs           Users, stats, admin actions
│       ├── nutrition.rs       Calories: health profile, food log, barcode lookup
│       ├── billing.rs         Plus: Checkout, Customer Portal, Stripe webhook
│       ├── stripe.rs          Stripe API calls and webhook signature check
│       └── models.rs          JSON request and response types
└── gym-web/                   React website
    ├── public/sw.js           Service worker (offline app shell)
    ├── vite.config.js         Dev server and /api proxy
    └── src/
        ├── text/              Every word the app shows, a file per language
        ├── text.js            Gives them in the member's language, with its dates and numbers
        ├── main.jsx           Entry point; registers the service worker
        ├── App.jsx            Session state and screen switching
        ├── api.js             Every API call
        ├── outbox.js          Offline upload queue
        ├── Draft.jsx          Workout in progress
        ├── draftSync.js       The same workout on the member's other devices
        ├── HomeScreen.jsx     Dashboard and history
        ├── WorkoutScreen.jsx  Logging a workout
        ├── AccountScreen.jsx  Profile, security, training settings
        ├── AdminScreen.jsx    Admin users and charts
        ├── ProgressPage.jsx   Lifts, food next to strength, muscles
        ├── Welcome.jsx        The website's home page, signed out
        ├── plates.js          Plate calculator (tested)
        ├── setLimits.js       Which sets can be ticked (tested)
        ├── perDay.js          Chart data (tested)
        └── index.css          All styles and colour tokens
```

## Known limitations

Each is marked in the code with a `shortcut:` comment.

- A new database connection per request (no pool), because of the row-level security tag.
- History shows the newest 200 workouts.
- The exercise picker shows the first 50 matches.
