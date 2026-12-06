"""Run FeedFusion with posts from the connected Instagram and Threads profiles."""

import getpass
import json
import sqlite3
from datetime import datetime
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from check_instagram import render_feed


def fetch_json(endpoint, token, **params):
    query = urlencode(params)
    request = Request(f"{endpoint}?{query}", headers={"Authorization": f"Bearer {token}"})
    with urlopen(request, timeout=12) as response:
        return json.load(response)


def missing_post_ids(db, platform, endpoint, token, page, recent_ids):
    saved = db.execute(
        "SELECT id, json_extract(body, '$.username') FROM posts WHERE platform = ?",
        (platform,),
    )
    candidates = {post_id: username for post_id, username in saved if username and post_id not in recent_ids}
    if not candidates:
        return []

    # Verify the source account before reconciling rows saved by an earlier session.
    profile = fetch_json(endpoint.rsplit("/", 1)[0], token, fields="username")
    username = profile["username"].casefold()
    missing = {post_id for post_id, owner in candidates.items() if owner.casefold() == username}

    seen_cursors = set()
    while missing and (paging := page.get("paging", {})).get("next"):
        cursor = paging["cursors"]["after"]
        if not isinstance(cursor, str) or not cursor or cursor in seen_cursors:
            raise ValueError("Invalid pagination cursor")
        seen_cursors.add(cursor)
        page = fetch_json(endpoint, token, fields="id", limit=20, after=cursor)
        if not isinstance(page["data"], list):
            raise ValueError("Invalid posts page")
        missing.difference_update(post["id"] for post in page["data"])
    return sorted(missing)


def refresh(db, sources):
    messages = []
    for platform, endpoint, token, fields in sources:
        try:
            page = fetch_json(endpoint, token, fields=fields, limit=20)
            posts = page["data"]
            if not isinstance(posts, list):
                raise ValueError("Invalid posts page")
            records = []
            for post in posts:
                datetime.fromisoformat(post["timestamp"])
                records.append((platform, post["id"], json.dumps({**post, "platform": platform})))
            removed = missing_post_ids(db, platform, endpoint, token, page, {record[1] for record in records})
            with db:
                db.executemany(
                    "INSERT INTO posts VALUES (?, ?, ?) "
                    "ON CONFLICT(platform, id) DO UPDATE SET body = excluded.body",
                    records,
                )
                db.executemany(
                    "DELETE FROM posts WHERE platform = ? AND id = ?",
                    ((platform, post_id) for post_id in removed),
                )
        except HTTPError as error:
            messages.append(f"{platform} refresh failed (HTTP {error.code}). Showing saved posts.")
        except (URLError, TimeoutError, ValueError, KeyError, TypeError, AttributeError, sqlite3.Error):
            messages.append(f"{platform} refresh failed. Showing saved posts.")
        else:
            message = f"{platform} refreshed · {len(records)} recent posts."
            if removed:
                message += f" Removed {len(removed)} unavailable posts."
            messages.append(message)
    return messages


def serve(db, sources):
    messages = refresh(db, sources)

    class FeedHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path != "/":
                self.send_error(404)
                return
            posts = [json.loads(body) for (body,) in db.execute("SELECT body FROM posts")]
            page = render_feed(posts, combined=True, messages=messages).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(page)

        def do_POST(self):
            if self.path != "/refresh":
                self.send_error(404)
                return
            if self.headers.get("Origin") != f"http://127.0.0.1:{self.server.server_port}":
                self.send_error(403)
                return
            messages[:] = refresh(db, sources)
            self.send_response(303)
            self.send_header("Location", "/")
            self.end_headers()

    with HTTPServer(("127.0.0.1", 0), FeedHandler) as server:
        print(f"Open http://127.0.0.1:{server.server_port}/ in Safari. Press Control+C to stop.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nFeedFusion stopped.")


def main():
    instagram_token = getpass.getpass("Instagram access token (hidden): ").strip()
    threads_token = getpass.getpass("Threads access token (hidden): ").strip()
    if not instagram_token or not threads_token:
        raise SystemExit("Both access tokens are required.")

    shared_fields = "id,username,timestamp,permalink,media_type,media_url"
    sources = [
        ("Instagram", "https://graph.facebook.com/v27.0/17841411612575004/media", instagram_token, f"{shared_fields},caption"),
        ("Threads", "https://graph.threads.com/v1.0/me/threads", threads_token, f"{shared_fields},text"),
    ]
    db_path = Path(__file__).resolve().parent.parent / "work" / "feedfusion.sqlite3"
    db_path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(db_path)
    try:
        with db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS posts ("
                "platform TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(platform, id))"
            )
        serve(db, sources)
    finally:
        db.close()


if __name__ == "__main__":
    main()
