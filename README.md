# FeedFusion

## Mastodon and Bluesky following feeds

From the project folder, install the dependencies and start the following-feed version with Node.js 22.13+ and pnpm.

```sh
pnpm --dir following install
pnpm --dir following start
```

1. Open the printed URL, normally `http://127.0.0.1:3000`, and create a local FeedFusion account.
2. Click **Connect Mastodon** and sign in on your Mastodon server. The default server is `mastodon.social`. For a different server, start with `MASTODON_SERVER=https://your-server.example pnpm --dir following start`.
3. Enter your Bluesky handle and click **Connect Bluesky**. Approve access on Bluesky's authorization page.
4. Click **View following feed**. Refresh both connected feeds or filter by date, author, and platform.

Keep the exact loopback address shown in the terminal so the authorization callbacks match. This demo runs locally. Local accounts and the latest successful feed snapshots are stored in `work/following.sqlite3`. Provider connections are held in memory and must be reconnected after signing out or stopping the server.

## Instagram and Threads version

FeedFusion combines the latest posts from authorized Instagram and Threads accounts in a single feed. It supports text, photos, and videos, with filters by date, author, and account.

## Run locally on macOS

1. Clone or download this repository and open the project folder in VS Code.
2. Open the integrated terminal and run the command below with Python 3.
3. Enter valid Instagram and Threads access tokens at the hidden prompts.
4. Open the localhost URL printed in the terminal. Keep the terminal running while using the site.

```sh
SSL_CERT_FILE=/etc/ssl/cert.pem python3 outputs/feedfusion.py
```

The Instagram token must have access to the Instagram account configured in `outputs/feedfusion.py`. The Threads token determines which Threads account the app reads.

Click **Refresh posts** to fetch updates from both accounts. The app creates `work/feedfusion.sqlite3` automatically. Press **Control+C** to stop the server.
