# Deploying

The app runs on two hosted services, both with free tiers:

- **Supabase**: the database, sign-in and row-level security.
- **Vercel**: the web app in `apps/web`.

The API in `apps/api` isn't needed yet. The web app talks to Supabase directly.

## 1. Create the Supabase project

1. Sign in at supabase.com and create a project. Pick the **Southeast Asia (Singapore)** region.
   Save the database password somewhere safe.
2. Open **Connect** at the top of the project. Under **Session pooler**, copy the connection string
   and put the database password in place of `[YOUR-PASSWORD]`.
   Use the pooler string: the direct one needs IPv6, which GitHub's runners don't have.
3. Open **Project Settings > API keys** and copy the **Project URL** and the **anon** (publishable) key.

## 2. Load the database

1. In GitHub, open the repository's **Settings > Secrets and variables > Actions** and add a secret
   named `SUPABASE_DB_URL` with the pooler connection string from step 1.2.
2. Open **Actions > Deploy database > Run workflow**. It applies every file in `supabase/migrations`.

From then on, a merge to `main` that adds a migration deploys it automatically.

## 3. Deploy the web app

1. Sign in at vercel.com with GitHub and **Add New > Project**. Import this repository.
2. Set **Root Directory** to `apps/web`. Vercel detects Next.js and pnpm.
3. Add the environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL`: the Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: the anon key
4. Deploy. Vercel redeploys on every merge to `main`.

## 4. Point sign-in at the site

In Supabase, open **Authentication > URL Configuration**:

- **Site URL**: the Vercel address, such as `https://pos-inventory-saas.vercel.app`
- **Redirect URLs**: add `https://<your-vercel-address>/**`

Email confirmation is on by default in hosted Supabase, so a new account must confirm by email
before it can sign in. The free tier's built-in mailer sends only a few emails an hour; add your
own SMTP under **Authentication > Emails** before inviting staff.

## 5. First sign-in

Open the site, sign up as the owner and follow onboarding to create the company, the commissary
and the outlets. Then add items and prices on the **Items** and **Menu** pages.

Never commit the database password, the connection string or the service role key.
