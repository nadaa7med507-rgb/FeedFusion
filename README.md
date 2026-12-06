# FeedFusion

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

## Project documents

- [Team guide](outputs/FeedFusion_Team_Guide.pdf)
- [NETW903 project report](outputs/FeedFusion_NETW903_Report.pdf)
