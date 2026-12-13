# Christmas wishlist

A Christmas wishlist website with a separate list for each year. Every gift has a picture, price, category and a link to where it's sold, and the list can be grouped by price range (under $25, $25–50, $50–100, $100–250, $250+) or by kind of gift.

Everyone has their own account. You can ask to see someone's wishlist, and they choose whether to say yes and which years you can see. People you approve can mark a gift **"I'm getting this"** so nobody buys it twice, and you never see those marks, so your surprises stay surprises.

You can also make a **view-only link**: anyone who has it can see the years you pick, without an account. They can't see or mark which gifts are taken, so even opening your own link signed out won't spoil anything.

Paste a store link into the gift form and it fills in the name, price and picture for you. This works on many stores, including Amazon, Nike and Barnes & Noble. Some stores, like Walmart and Etsy, block automated lookups, and some (like Target) load their prices in a way that can't be read. You can always fill in or fix anything yourself.

The site is plain HTML, CSS and JavaScript hosted on GitHub Pages. Accounts, lists and pictures are stored in a free [Supabase](https://supabase.com) project.

## Privacy

The privacy rules live in the database ([`supabase/schema.sql`](supabase/schema.sql)), not in the web page, so they hold even if someone edits the page's code or calls the database directly:

- **Private by default.** Signed-out visitors can read nothing. Your gifts are visible only to you until you approve someone.
- **You pick the years.** An approved person sees only the years you picked for them, and you can change or remove that at any time. Their access ends immediately, pictures included.
- **No browsing people.** You find someone only by typing their exact username. Partial searches return nothing.
- **Email stays private.** Other people only ever see a username and an optional display name, and only after one of you has sent a request.
- **Claims are hidden from the owner.** People who can see a gift can see that it's taken, but not who took it. The owner can't see claims at all.
- **Declined means declined.** Someone you decline or remove can't keep sending requests unless you let them.
- **Private pictures.** Pictures are in a private storage bucket. A picture can be opened only by someone allowed to see its gift, through a link that expires after an hour. Photos are re-drawn before upload, which removes hidden data such as GPS location.
- **View-only links are opt-in.** Each person has at most one. Its code is 64 random characters made by the database, so nobody can guess one or pick a weak one. It shows only the years you chose, plus your display name, and never claims, emails, usernames, account ids or picture file names. Pictures come through short-lived links handed out by a helper that signs only the pictures the database says that link may show. Turning the link off, or making a new one, stops the old one working immediately. Anyone who has the link can pass it on, so send it only to people you trust.
- **Link lookup stays safe.** Only signed-in users can use it, only for public `https://` web pages. It refuses IP addresses, local or internal names, and anything that leads to a private network address (checked again after every redirect). It has time and size limits and sends back only the name, price and picture. Stores see the request coming from Supabase, not from your own internet connection.
- **Delete your account** from the account menu. This removes your login, profile, lists, pictures, requests and claims.

[`tests/privacy-tests.sql`](tests/privacy-tests.sql) checks all of this with five pretend users trying to reach each other's data (89 checks, including view-only links). [`tests/fetch-product.test.ts`](tests/fetch-product.test.ts) checks the link lookup's page reading and its refusal of private addresses, and [`tests/public-pictures.test.ts`](tests/public-pictures.test.ts) checks that view-only links only ever get the pictures they're allowed. All tests run on GitHub automatically on every push. To run them yourself with Postgres installed:

```bash
tests/run-privacy-tests.sh
```

## Setup (about 10 minutes)

1. **Create a Supabase project.** Sign up at [supabase.com](https://supabase.com) (free), click **New project**, and pick any name and region.
2. **Add the tables and privacy rules.** In the project, open **SQL Editor > New query**, paste all of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**. Then do the same, in order, for each file in [`supabase/updates/`](supabase/updates/).
3. **Tell Supabase where the site lives.** Go to **Authentication > URL Configuration**:
   - **Site URL:** `https://bigbossg13.github.io/christmas-wishlist-website/`
   - **Redirect URLs:** add the same address.
4. **Connect the site to the project.** Go to **Project Settings > API Keys** and copy the **Project URL** and the **Publishable key** (`sb_publishable_…`, or the older **anon public** key). Put both in [`config.js`](config.js).
   These two values are safe to publish, because the database rules do the protecting. **Never** use the **secret** / **service_role** key; the site refuses to start if you try.
5. **Turn on link lookup** (optional: fills in gifts from a store link).
   - In Supabase, open **Edge Functions > Deploy a new function > Via Editor**.
   - Name it exactly `fetch-product`, replace the sample code with all of [`supabase/functions/fetch-product/index.ts`](supabase/functions/fetch-product/index.ts), and click **Deploy function**.
   - Open the function's **Details** (or **Settings**), turn **off** "Verify JWT with legacy secret" (it may be called "Enforce JWT verification"), and save. The helper checks that the person is signed in itself.
6. **Turn on pictures for view-only links.** Deploy [`supabase/functions/public-pictures/index.ts`](supabase/functions/public-pictures/index.ts) the same way, named exactly `public-pictures`, and turn **off** "Verify JWT" for it too, because people opening a view-only link aren't signed in. Without it, view-only links still work, just without pictures.
7. **Turn on GitHub Pages.** In this repo, open **Settings > Pages**, set **Source** to **Deploy from a branch**, choose `main` and `/ (root)`, and click **Save**. After a minute, the site is live at the address in step 3.

### Good to know

- Keep **Authentication > Sign In / Providers > Email > Confirm email** turned on, so nobody can sign up with someone else's email address.
- Supabase's built-in email sender only sends a few messages an hour. That's plenty for a family, but if many people sign up at once, add your own email service under **Authentication > Emails > SMTP Settings**.
- Free Supabase projects pause after about a week with no visits. Open the Supabase dashboard and click **Restore** to wake it.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The website |
| `config.js` | Your Supabase project URL and publishable key |
| `supabase/schema.sql` | Tables, privacy rules and picture storage. Run once in Supabase. |
| `supabase/updates/` | Database updates added later. Run each once, in order, after `schema.sql`. |
| `supabase/functions/fetch-product/index.ts` | Link lookup helper (Supabase Edge Function) |
| `supabase/functions/public-pictures/index.ts` | Pictures for view-only links (Supabase Edge Function) |
| `tests/` | Privacy tests for the database, and tests for the link lookup helper |
