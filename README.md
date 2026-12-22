# Renter Management System

A private app (website + Android app) for managing rented flats: buildings, flats,
renters, rent and electricity bills, payments, receipts, expenses and yearly
reports. Only the owner family has access; renters never log in.

## How it is built

| Part | Choice | Why |
| --- | --- | --- |
| Database, login | [Supabase](https://supabase.com) free plan (PostgreSQL) | Free, in the cloud so laptop and phones see the same data, logins and roles built in |
| Website | React + TypeScript (Vite), in `web/` | Runs on the laptop in a browser |
| Android app | Same code packaged with [Capacitor](https://capacitorjs.com), in `web/android/` | One codebase for both; APK built automatically by GitHub |

Database tables and security rules live in `supabase/migrations/`.

## Roles

- **Master admin**: the first person to log in. Can do everything, including inviting and removing admins.
- **Admin**: invited by the master admin. Manages buildings, flats, renters, payments, expenses and settings (UPI ID / QR), but cannot add, block or remove admins.
- **Admin with full rights**: an admin the master admin (or another full-rights admin) has given full rights on the Admins page. Can also invite, block and remove admins and give or take full rights. Nobody can block or remove the master admin.
- Anyone not invited is refused at login.

## One-time setup

### 1. Create the database (about 5 minutes)

1. Sign up at <https://supabase.com> and click **New project**. Pick a name (e.g. `rentals`), a database password (save it somewhere safe) and the region **Mumbai**.
2. When the project is ready, open **SQL Editor**. For **each file in `supabase/migrations/`, oldest first**,
   click **New query**, paste the whole file, and click **Run**.
   When a later update adds a new file there, run just that new file the same way.
3. Open **Authentication -> Sign In / Providers -> Email** and make sure Email is enabled.
4. Open **Authentication -> Emails -> Magic Link** and replace the message body with:
   `<p>Your Rentals login code is <strong>{{ .Token }}</strong></p>` and save. (The app logs in with a 6-digit code, which also works inside the Android app.)
5. Open **Project Settings -> Data API** and make sure the Data API is **enabled** and `public` is listed under
   **Exposed schemas**. (If it isn't, the app stays on "Loading…" or shows a database error after login.)
6. Open **Project Settings -> API** and note the **Project URL** and the **anon public** key.

### 2. Run the website on your laptop

Install [Node.js](https://nodejs.org) (LTS version), then in a terminal:

```bash
cd web
cp .env.example .env      # then paste the Project URL and anon key into .env
npm install
npm run dev
```

Open the address it prints (usually <http://localhost:5173>). Log in with your own email first: the first login becomes the **master admin**. Then invite family members on the **Admins** page.

### 3. Get the Android app

1. On GitHub, open **Settings -> Secrets and variables -> Actions** and add two secrets:
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (same values as in `.env`).
2. Open the **Actions** tab, pick **Build Android APK**, click **Run workflow**.
3. When it finishes, download **rentals-apk** from the run page, unzip it, copy `app-debug.apk` to the phone and open it
   (allow "install unknown apps" when Android asks).

## WhatsApp reminders and receipts

Settings › Reminders and receipts has two modes:

- **One-tap WhatsApp (free, the default).** The app opens WhatsApp with the message ready and you tap Send. On the reminder day (the 5th unless changed), Bills shows **Send WhatsApp reminders**, which goes through everyone who has not paid, one tap each. After saving a payment, tap **Send receipt (WhatsApp)** on the receipt page.
- **Automatic WhatsApp.** Reminders (with your UPI QR code) go out by themselves at 8 PM on the reminder day to everyone who has not paid, and the receipt PDF goes out as soon as a payment is saved. Uses Meta's WhatsApp Business Cloud API: about ₹0.12 per message (Meta's utility rate, plus GST), so a few rupees a month for 13 renters.

### Automatic WhatsApp: one-time setup

1. You need a mobile number that is **not** on the normal WhatsApp or WhatsApp Business app (a spare SIM is easiest). Renters will get messages from this number.
2. Go to <https://business.facebook.com>, create a Meta Business account, then at <https://developers.facebook.com> create an app of type **Business** and add **WhatsApp**. Add your number under WhatsApp › API Setup and verify it. Complete Meta business verification when asked.
3. In WhatsApp Manager › Message templates, create two templates, category **Utility**, language **English** (`en`):
   - Name `rent_reminder`. Header: **Image**. Body:
     `Hello {{1}}, a reminder that {{2}} for {{3}} is pending ({{4}}). Please pay by UPI to {{5}} by scanning the QR code above, or by cash or bank transfer. Please ignore if already paid.`
   - Name `payment_receipt`. Header: **Document**. Body:
     `Hello {{1}}, we have received {{2}} for {{3}} on {{4}}. Receipt no. {{5}} is attached. Thank you.`
   Wait for both to be approved (usually minutes to a day).
4. In Business Settings › System users, create a system user, give it the WhatsApp app and account, and generate a **permanent token** with `whatsapp_business_messaging` permission.
5. Supabase › **Edge Functions › Secrets**: add `WHATSAPP_TOKEN` (that token) and `WHATSAPP_PHONE_NUMBER_ID` (from WhatsApp › API Setup). If you named the templates differently, also add `WHATSAPP_REMINDER_TEMPLATE` / `WHATSAPP_RECEIPT_TEMPLATE`.
6. In the app, Settings › Reminders and receipts › pick **Automatic WhatsApp**. Make sure your UPI ID (or QR image) is set in Settings.

Each message, and any error from Meta, shows in the renter's "Messages and alerts". If something fails, switch back to One-tap WhatsApp at any time. Advance refunds are not sent automatically.

## Automatic emails (optional)

Optional, next to WhatsApp, and off by default (Settings › Reminders and receipts › "Also send by email"). The app can email renters who have an email address on their page, free of charge, from your own Gmail:

- **Reminder**: on the 5th (changeable in Settings) at 8 PM India time, every current renter who still owes money gets an email with the amount, a "Pay by UPI" link and a UPI QR code.
- **Receipt**: as soon as a payment is saved, the renter gets the receipt PDF by email.

How it works (emails and automatic WhatsApp): `supabase/migrations/20261217020000_auto_messages.sql` and `20261217030000_whatsapp_auto.sql` queue the messages in `renter_messages` (a trigger on payments, and a daily `pg_cron` job), and the Edge Function `supabase/functions/send-messages` sends them through Gmail SMTP.

One-time setup:

1. Run the three `20261217*` migration files in the SQL Editor (like the others).
2. In the SQL Editor, store the project URL and anon key so the database can call the Edge Function:
   ```sql
   select vault.create_secret('https://<your-project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<your anon public key>', 'anon_key');
   ```
3. Deploy the function: **Edge Functions -> Deploy a new function -> Via editor**, name it `send-messages`, paste `supabase/functions/send-messages/index.ts`, deploy (keep "Verify JWT" on).
4. Create a Gmail **app password**: Google Account -> Security -> 2-Step Verification (must be on) -> App passwords -> create one named "Rentals". (Not your normal Gmail password.)
5. **Edge Functions -> Secrets**: add `SMTP_USER` = your Gmail address and `SMTP_PASS` = the 16-letter app password. (The Gmail settings under Authentication are only used for login codes; the function cannot read them.)

Until step 5 is done, the emails show as "Not sent: Email is not set up yet" in the renter's message history. Gmail allows about 500 emails a day, far more than needed.

## Renter documents

ID proofs, employment proofs, agreements and photos are uploaded on each renter's page. They are stored in the private Supabase Storage bucket `renter-docs` (created by the migration); only logged-in admins can open them, through links that expire after 10 minutes. The free plan includes 1 GB of storage.

## Is the anon key safe to put in the app?

Yes. It only lets someone reach the login screen. Every table is protected by row level security, so nothing can be read or
changed without logging in as an invited admin.

## Android APK signing (upgrades)

APKs must always be signed with the same key so a new one installs over the old one.
The key (`rentals-release.jks`) and its passwords (`keystore.properties`) are kept
outside git: copy both into `web/android/` before building. They are git-ignored, never commit them.
With them present, `web/android/gradlew assembleRelease` makes a signed APK, and the
version number goes up automatically on every build. APKs from the GitHub Actions
workflow use a throwaway debug key and will not install over the signed ones.
