# FeedFusion

FeedFusion is a web app that merges the home timelines of a **Mastodon** account and a **Bluesky** account into one feed, sorted from newest to oldest. Every post is saved in a local SQLite database, and posts can be filtered by date, author, or platform.

Project 1 (A Social Media Integrator), NETW903, Winter 2026.

## Features

- Sign in to FeedFusion with its own username and password.
- Connect a Mastodon account and a Bluesky account. Users type their real username and password **on each platform's own login page** (OAuth), so FeedFusion never sees them.
- One combined feed with posts from both platforms. Each post has a colored top border and a platform label (Mastodon is purple, Bluesky is blue).
- Photos, videos, and animated GIFs are shown, including Bluesky videos.
- A **Refresh posts** button fetches the **latest** posts again (see [Latest posts, not popular posts](#latest-posts-not-popular-posts)).
- Filters by date, author, and platform.
- Every fetched post is stored in SQLite with its ID, platform, author, text, timestamp, link, and media URLs. Refreshing never creates duplicates.
- Failed requests, lost connections, and unavailable videos show a clear message and never crash the app.

## Requirements

- **Node.js 22.13 or newer** (check with `node --version`). It provides the built-in `node:sqlite` module.
- **pnpm** (install with `npm install -g pnpm` if you do not have it).
- A Mastodon account (the default server is mastodon.social) and a Bluesky account.
- A modern browser (Chrome, Edge, Firefox, or Safari).

## Install and run

From the repository folder:

```
pnpm --dir following install
pnpm --dir following start
```

Then open **http://127.0.0.1:3000** in your browser. Use `127.0.0.1`, not `localhost`, because the login redirects are registered for that address.

Node prints a warning that SQLite is an experimental feature. This is expected and does not affect the app.

To stop the app, press **Ctrl+C** in the terminal.

## Using the app

1. Click **Create account** and choose a username (3 to 32 letters, numbers, `_` or `-`) and a password of 10 to 128 characters. Next time, use **Sign in**.
2. On the **Connect your accounts** page, click **Connect Mastodon**. Sign in on the Mastodon page and approve read access.
3. Type your Bluesky handle (for example `name.bsky.social`) and click **Connect Bluesky**. Sign in on the Bluesky page and approve.
4. Click **View following feed** to see the combined feed.
5. Use **Refresh posts** to fetch new posts, and the filters to narrow the feed. **Manage connections** goes back to step 2.

Your saved posts are shown right after you sign in, even before you reconnect Mastodon and Bluesky. You only need to reconnect to refresh.

## Settings

Both are optional environment variables, set before starting the app.

| Variable | Default | Meaning |
|---|---|---|
| `FEEDFUSION_PORT` | `3000` | Port of the local web server |
| `MASTODON_SERVER` | `https://mastodon.social` | Mastodon server to connect to (must be an HTTPS address with no path) |

In PowerShell: `$env:MASTODON_SERVER="https://mastodon.example"`, then run the start command. If you change the port, use the new port in the browser address too.

## Latest posts, not popular posts

A refresh fetches the **latest 20 posts of the home timeline** of each connected account (the accounts that user follows). It does not fetch the most popular posts. New posts are added to the database and posts already stored are updated, so the feed grows over time. The page shows the newest 200 saved posts per platform.

## Project structure

```
FeedFusion/
├── README.md
├── .gitignore
└── following/
    ├── server.mjs     Web server: receives each request and picks the right module
    ├── config.mjs     Port, addresses, and OAuth scopes
    ├── http.mjs       Helpers to send pages and scripts, redirect, and read forms
    ├── auth.mjs       FeedFusion sign-in: password hashing, sessions, cookies
    ├── mastodon.mjs   Mastodon: login (OAuth), fetching the timeline, converting posts
    ├── bluesky.mjs    Bluesky: login (OAuth), fetching the timeline, converting posts
    ├── feed.mjs       Refresh (platform to database) and reading saved posts
    ├── db.mjs         All SQL: users table, posts table, save and load
    ├── errors.mjs     Turns errors into short messages for the user
    ├── views.mjs      The HTML pages, styles, filters, and video player script
    ├── assets.mjs     Serves the hls.js video library
    ├── check_db.mjs   Prints what is stored in the database (for testing)
    ├── package.json
    └── pnpm-lock.yaml
```

The folder `work/` (with the database file) is created on the first run and is not committed to Git.

## How the data flows

1. The browser sends a request to `server.mjs`, which checks the session in `auth.mjs`.
2. On **Refresh**, `feed.mjs` asks `mastodon.mjs` and `bluesky.mjs` for the latest posts. Each module calls its platform's API with the user's access token and converts the answer to one common post format.
3. `feed.mjs` passes the posts to `db.mjs`, which saves them in SQLite in one transaction.
4. When the feed page is requested, `feed.mjs` loads the saved posts through `db.mjs`, merges both platforms, and sorts them by time.
5. `views.mjs` builds the HTML. The filters then run in the browser with JavaScript.

## Database

The file `work/following.sqlite3` has two tables.

**`posts`**: one row per post.

| Column | Meaning |
|---|---|
| `username` | FeedFusion user whose feed holds the post |
| `provider` | `Mastodon` or `Bluesky` |
| `account` | Connected platform account the post was fetched with |
| `post_id` | The platform's own ID for the post |
| `author` | Who published the post |
| `content` | Post text |
| `timestamp` | Publication time in UTC (ISO 8601) |
| `post_url` | Link to the original post |
| `encoded` | `1` if the text still contains HTML entities (Mastodon) |
| `media` | JSON list of photos and videos (type, URL, thumbnail, description) |

The primary key is (`username`, `provider`, `account`, `post_id`). Saving a post that already exists updates its row instead of adding a second one, so refreshing never creates duplicates.

**`users`**: FeedFusion accounts (`username`, `salt`, and the scrypt password hash).

Access tokens for Mastodon and Bluesky are **not** stored in the database. They stay in the memory of the running server.

To inspect the database, run:

```
node --no-warnings following/check_db.mjs
```

## Security

- No API keys or tokens are written in the source code. Mastodon registers FeedFusion as an app when the server runs, and Bluesky uses a localhost OAuth client.
- Mastodon login uses OAuth with PKCE and a random `state` value. Bluesky login uses the official `@atproto/oauth-client-node` library.
- The apps only ask for permission to read (Mastodon: `read:accounts read:statuses`).
- FeedFusion passwords are hashed with scrypt and a random salt, and compared in constant time.
- Sessions use a random 256-bit ID in an `HttpOnly`, `SameSite=Lax` cookie and expire after 8 hours.
- Forms are accepted only from FeedFusion's own page, and requests must use the address `127.0.0.1`.
- All post text is HTML-escaped. Only HTTPS media and links are shown. Responses carry security headers.

## Error handling

Failures never crash the app, and saved posts stay visible. Examples of messages:

- "Can't reach Mastodon. Check your internet connection."
- "Your Bluesky connection expired. Open Manage connections and reconnect Bluesky."
- "Mastodon is limiting requests. Wait a minute, then refresh again."
- "This video can't play here. Watch it on Bluesky." (with a link to the original post)

## Limitations

- Mastodon and Bluesky connections are kept in memory, so after restarting the server you must reconnect before you can refresh. Saved posts remain available.
- It runs on one computer (`127.0.0.1`) and is not deployed online.
- One Mastodon server is used per run.
- Each refresh fetches the latest 20 posts per platform.
- The date filter uses UTC dates.

## Troubleshooting

| Problem | Fix |
|---|---|
| `ERR_MODULE_NOT_FOUND` | A `.mjs` file is missing or in the wrong folder. All files must be in `following/`. |
| Page says "Open http://127.0.0.1:3000" | You used `localhost`. Use the `127.0.0.1` address. |
| "Could not connect the account" | Read the sentence after it. It says what to do, for example mistyped handle or no internet. |
| Wrong Node version | Install Node.js 22.13 or newer. |
| Start fresh | Stop the app and delete `work/following.sqlite3`. |
