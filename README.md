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
- **Admin**: invited by the master admin. Manages buildings, flats, renters, payments and expenses, but cannot add, block or remove admins.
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

## Is the anon key safe to put in the app?

Yes. It only lets someone reach the login screen. Every table is protected by row level security, so nothing can be read or
changed without logging in as an invited admin.
