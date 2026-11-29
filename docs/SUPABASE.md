# Supabase: accounts and interview kits

CTRL uses Supabase for company accounts, saved company profiles, interview kits and
candidate attempts. The Next.js app is the backend: route handlers in `app/api` hold
the AI keys (Anthropic, Gemini), run hidden tests and score interviews, and talk to
Supabase. There is no separate server.

## What lives where

| Data | Where | Who can read it |
| --- | --- | --- |
| Accounts | Supabase Auth | — |
| `profiles` (name, company, position, size, website, phone, roles hiring for) | Supabase | the member |
| `company_profiles` (what Claude learned on `/live/setup`) | Supabase | the member who saved it |
| `interview_kits` (one candidate link, its parts in order) | Supabase | the kit's owner |
| `kit_attempts` (candidate name/email, simulation results) | Supabase, written by the server | the kit's owner |
| Live interviews, codebase assessments and their sessions | `.data/` files (`ASSESSMENT_STORE`) | via signed review links |

The last row still needs moving to Supabase before production traffic: file storage
doesn't survive on Netlify's serverless functions. Both stores already sit behind
async interfaces (`lib/assessment/storage/types.ts`, `lib/live-interview/server/store.ts`).

## Set up a project

1. Create a project at supabase.com.
2. Create the tables: add `SUPABASE_ACCESS_TOKEN` to `.env.local` and run `node scripts/supabase-migrate.mjs`
   (or paste `supabase/migrations/20261128000000_interview_kits.sql` into the SQL editor). Safe to re-run.
3. Auth → URL configuration: set the Site URL (`https://ctr-l.studio`) and add
   `http://localhost:3000/auth/callback` and `https://ctr-l.studio/auth/callback` to the redirect URLs.
4. Auth → Providers → Email: keep "Confirm email" on for production. For quick local
   testing you can turn it off so sign-up signs in immediately.
5. Copy Project URL, the publishable key and the secret key into `.env.local` (see `.env.example`)
   and into Netlify's environment variables. The secret key is server-only.

## Sign in with Google (production)

Supabase project callback: `https://ncvzvybbhtklzqoodlxz.supabase.co/auth/v1/callback`
Site: `https://ctr-l.studio`

All Google settings are in **Google Cloud Console → Google Auth Platform** (left menu; older
consoles call it "APIs & Services → OAuth consent screen"). Pick or create a project first.

1. **Branding** (what people see on Google's "Sign in to …" screen)
   - App name: `CTRL`; User support email; App logo (optional; adding one triggers brand verification).
   - App domain: Home page `https://ctr-l.studio`, Privacy policy and Terms of service links
     (Google needs these to publish; the site doesn't have these pages yet).
   - Authorized domains: `ctr-l.studio` (verify it in Google Search Console if asked).
   - Developer contact email. Save.
2. **Audience**: User type **External**, then **Publish app** so it is "In production". With only the
   basic scopes below, Google doesn't need to review the app.
3. **Data Access** → **Add or remove scopes**: tick
   - `.../auth/userinfo.email` (email address)
   - `.../auth/userinfo.profile` (name and picture)
   - `openid`

   They're at the top of the list; type `userinfo` or `openid` in the filter if not. Click **Update**, then **Save**.
4. **Clients** → **Create client** → Application type **Web application**, name `CTRL web`.
   - Authorized JavaScript origins: `https://ctr-l.studio` (add `http://localhost:3000` for local testing).
   - Authorized redirect URIs: `https://ncvzvybbhtklzqoodlxz.supabase.co/auth/v1/callback`
     (Google sends people back to Supabase, not to the site; Supabase then sends them to ctr-l.studio).
   - Create, then copy the **Client ID** and **Client secret** (the secret is shown once; download the JSON).
5. **Supabase → Authentication → Sign In / Providers → Google**: turn on, paste the client ID and
   secret, Save.
6. **Supabase → Authentication → URL Configuration**: Site URL `https://ctr-l.studio`; Redirect URLs
   `https://ctr-l.studio/auth/callback` and `http://localhost:3000/auth/callback`.

Google's sign-in screen will say "to continue to ncvzvybbhtklzqoodlxz.supabase.co". To show
`ctr-l.studio` instead, set up a Supabase custom domain (paid add-on) such as `auth.ctr-l.studio`,
and use its callback URL in step 4.

Google doesn't share the company or position, so `/auth/callback` sends new Google members to
`/welcome` to fill in their company profile once.

## How sign-up works

- `/live/setup` lets anyone read a company and edit a draft. Pressing **Create interview link**
  while signed out keeps the draft in the browser and opens the sign-up form.
- The sign-up form sends the profile fields as user metadata; the `on_auth_user_created`
  trigger copies them into `profiles` (this works even before the email is confirmed).
- Once signed in, the company profile is saved to `company_profiles`, then the kit is created
  and linked to it. With email confirmation on, the confirmation link returns to `/live/setup`,
  where the saved draft can be continued.
- `/login?company=1` signs existing members in; `/dashboard` lists their kits and candidates.

## Security notes

- Row-level security is on for every table. Browser code only uses the publishable key.
- Candidates never sign in. The server uses the secret key to open a kit by its signed link
  and to record attempts; links are HMAC-signed with `INTERVIEW_LINK_SECRET`.
- `proxy.ts` refreshes the session cookie on the pages that need it; pages and routes check the
  user with `supabase.auth.getUser()` before showing or changing anything.


## What's stored where

Everything lives in Supabase once its keys are set:

- Accounts, company profiles, interview kits and candidate attempts: their own tables (`supabase/migrations/20261128000000_interview_kits.sql`).
- Multiple-choice results: `kit_attempts.question_results` (`20261129000000_question_results.sql`).
- Live interviews, codebase assessments and their candidate sessions (transcripts, scores, submitted code): `interview_records` and `interview_record_sessions` (`20261130000000_interview_records.sql`). Server-only: row-level security is on with no policies, so only the secret key can read them.

Apply new migration files with:

```bash
npx supabase@3.4.0 db query --remote=ncvzvybbhtklzqoodlxz --yes -f supabase/migrations/<file>.sql
```
