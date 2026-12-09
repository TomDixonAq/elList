# elList

elList is a phone-first, installable, local-first web app that lets two people share lists and tasks. It supports private lists, assignment, due dates and repeating chores, with an autumn "Rust and spice" theme. Data lives on the device first and syncs through Supabase.

## What the app does

elList is built for a phone, with a bottom bar for Today and Lists and a round add button between them.

- **Today** greets you by name and has a Me / Everyone switch. Me shows what is yours and what anyone can do: overdue first, then today, coming up and anytime, with finished tasks tucked under a Done toggle. Everyone also shows what your partner (say, Alex) has taken on. Tick a task to finish it, and Undo appears in a toast.
- **Lists** has the two household lists (Shopping and To do) as tiles, then your private lists and the lists Alex has shared with you.
- **A list** shows its open items with an add bar at the bottom. The ⋯ menu renames the list, makes it private or shared, or deletes it (after a confirmation). Finished items sit in a collapsible Done section.
- **Sheets** slide up from the bottom: add a task (list, when, who and repeat), edit a task (tap choices for the day, who and repeat, plus a note and Delete), start a new list (private, or shared with your partner), and You, to change your display name or sign out.
- It follows the phone's light or dark setting, works offline and shows a strip at the top while offline.

## Commands

- `npm install` installs dependencies
- `npm run dev` starts the dev server
- `npm run build` type-checks and builds for production
- `npm test` runs the tests once
- `npm run test:watch` runs the tests in watch mode
- `npm run typecheck` type-checks without emitting

## Setup

elList runs on two free services: Supabase (database and sign-in) and GitHub Pages (hosting). You do the account steps by hand once. No email address, name or secret is ever committed: the app only needs two values, which go into GitHub secrets and a local `.env.local` file.

Dashboard menu names change from time to time. If one has moved, look for the setting by name.

### 1. Create the Supabase project

1. Create a free project at [supabase.com](https://supabase.com). Pick a region near you and save the database password somewhere safe.
2. Note two values for later: the **Project URL** and the **anon key** (Project Settings → API keys, or the "Connect" dialog). Newer projects call the anon key the **publishable key** (`sb_publishable_...`). Either works; it is meant to be public. Never use the `service_role` or secret key in the app.

### 2. Apply the database migrations

The files are in `supabase/migrations/`, numbered `0001` to `0006`. Apply them in order, once. Use one of these:

- **SQL editor (simplest):** in the dashboard open SQL Editor → New query. Paste the whole of `0001_schema.sql` and click Run. Then do the same with `0002`, `0003`, `0004`, `0005` and `0006`, in that order. Each one must succeed before you run the next.
- **Supabase CLI:** from the repo root run `npx supabase init` (say no to the optional extras), `npx supabase link --project-ref <your-project-ref>` (the ref is the part of the Project URL before `.supabase.co`), then `npx supabase db push`.

The migrations create the tables, the access rules, the two household lists ("Shopping" and "To do") and the live-update feed.

### 3. Lock down sign-in

elList is for exactly two people.

1. Under Authentication → Sign In / Providers, turn **off** "Allow new users to sign up" and **off** "Allow anonymous sign-ins". Leave the Email provider on.
2. In the Email provider settings, set **Email OTP Length** to **6**. The sign-in screen expects a 6-digit code.

The database also enforces this. Only the first two people added to the project become members; anyone after that, and any anonymous user, gets no profile and can see nothing. So invite the two of you (step 6) before anyone else, and don't create test users in this project.

### 4. Set up email sending (custom SMTP)

Supabase's built-in mailer only sends to members of your Supabase organisation, and only a few emails an hour. Don't work around that by adding the other person to the Supabase organisation: that would give them dashboard access to the whole database, including your private lists.

Use your own SMTP provider instead, for example the [Resend](https://resend.com) free tier:

1. Create a Resend account and verify a domain you own (Resend only emails other people from a verified domain).
2. Create an API key.
3. In Supabase, open Authentication → Emails → SMTP Settings and turn on custom SMTP. Use host `smtp.resend.com`, port `465`, username `resend`, your API key as the password, and a sender address on your verified domain.

### 5. Put the code in the emails

On iPhone, a magic link opens in Safari, not in the installed app, which has its own separate storage. So every sign-in email must also show a 6-digit code, which you type into the app.

Under Authentication → Emails → Templates, add this line to the **Magic Link**, **Confirm signup** and **Invite user** templates:

```html
<p>Your code: {{ .Token }}</p>
```

Alternatively, skip the Confirm signup and Invite templates by creating both users with "Auto Confirm User" in step 6. Then only the Magic Link template is used, and it still needs the line above.

### 6. Add the two people

Under Authentication → Users, click "Add user" and either:

- choose **Send invitation** and enter each person's email (the invite email uses the template from step 5), or
- choose **Create new user**, enter the email and a long random password (nobody will ever use it, because you sign in with an email code), and tick **Auto Confirm User**.

Do this for both of you, and for nobody else.

### 7. Allow the app's address

Under Authentication → URL Configuration:

1. Set **Site URL** to your GitHub Pages address: `https://<your-github-user>.github.io/<repo-name>/` (with the trailing slash).
2. Add these to **Redirect URLs**:
   - `https://<your-github-user>.github.io/<repo-name>/`
   - `http://localhost:5173` (for running the app locally)

### 8. Publish on GitHub Pages

GitHub Pages is free only for **public** repositories on the GitHub Free plan. That's fine for elList: the repository contains no secrets, emails or names. The anon key is public by design, and the database rules protect the data.

1. Push the repository to GitHub. Make it public, or use a paid plan.
2. Go to Settings → Secrets and variables → Actions → New repository secret, and add:
   - `VITE_SUPABASE_URL`: the Project URL from step 1
   - `VITE_SUPABASE_ANON_KEY`: the anon (publishable) key from step 1

   Paste only the value, such as `https://xyz.supabase.co`, not a whole line like `NEXT_PUBLIC_SUPABASE_URL=https://…` from the Connect dialog's code snippets. The deploy checks both and fails straight away with a clear message if either is missing, malformed, or a secret key.
3. Under Settings → Pages, set **Source** to **GitHub Actions**.
4. Push to `main` (or run the "Deploy to GitHub Pages" workflow by hand under Actions). The workflow runs the tests, builds the app and publishes it at `https://<your-github-user>.github.io/<repo-name>/`.

### 9. Run it locally (optional)

Copy `.env.example` to `.env.local`, fill in the same two values, then run `npm install` and `npm run dev`. Open `http://localhost:5173`.

### 10. Install it on your phones

Open the GitHub Pages address on each phone, sign in with the emailed code, and pick your display name.

- **iPhone:** open the address in **Safari**. Tap Share, then **Add to Home Screen**. Open elList from the home screen and sign in there, typing the code from the email (don't tap the link, which opens in Safari).
- **Android:** open the address in **Chrome**. Tap the ⋮ menu, then **Install app** (or **Add to Home screen**).

The installed app opens full screen, follows the phone's light or dark setting, and works with no signal.

### If it stops working: the project is paused

Free Supabase projects pause after about 7 days with no activity. The app then can't sync, and can't sign anyone in. To fix it, open the project in the Supabase dashboard and click **Restore project** (or "Resume"). It takes a few minutes, and no data is lost. Supabase only keeps paused projects restorable for a limited time, so don't leave it paused for months. Using the app regularly keeps the project awake.

## Licence

All rights reserved. See [LICENSE](LICENSE). The code is public only so that it can be hosted on GitHub Pages.
