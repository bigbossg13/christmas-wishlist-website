# Christmas wishlist

A Christmas wishlist website with a separate list for each year. Every gift has a picture, price, category and a link to where it's sold, and the list can be grouped by price range (under $25, $25–50, $50–100, $100–250, $250+) or by kind of gift.

Everyone has their own account. You can ask to see someone's wishlist, and they choose whether to say yes and which years you can see. People you approve can mark a gift **"I'm getting this"** so nobody buys it twice, and you never see those marks, so your surprises stay surprises.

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
- **Delete your account** from the account menu. This removes your login, profile, lists, pictures, requests and claims.

[`tests/privacy-tests.sql`](tests/privacy-tests.sql) checks all of this with five pretend users trying to reach each other's data (64 checks). The tests run on GitHub automatically on every push. To run them yourself with Postgres installed:

```bash
tests/run-privacy-tests.sh
```

## Setup (about 10 minutes)

1. **Create a Supabase project.** Sign up at [supabase.com](https://supabase.com) (free), click **New project**, and pick any name and region.
2. **Add the tables and privacy rules.** In the project, open **SQL Editor > New query**, paste all of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. **Tell Supabase where the site lives.** Go to **Authentication > URL Configuration**:
   - **Site URL:** `https://bigbossg13.github.io/christmas-wishlist-website/`
   - **Redirect URLs:** add the same address.
4. **Connect the site to the project.** Go to **Project Settings > API Keys** and copy the **Project URL** and the **Publishable key** (`sb_publishable_…`, or the older **anon public** key). Put both in [`config.js`](config.js).
   These two values are safe to publish, because the database rules do the protecting. **Never** use the **secret** / **service_role** key; the site refuses to start if you try.
5. **Turn on GitHub Pages.** In this repo, open **Settings > Pages**, set **Source** to **Deploy from a branch**, choose `main` and `/ (root)`, and click **Save**. After a minute, the site is live at the address in step 3.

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
| `tests/` | Privacy tests that run the schema on a local Postgres |
