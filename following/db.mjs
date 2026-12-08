// SQLite storage for FeedFusion: local users and one row per saved post.
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export function openDatabase(file) {
  mkdirSync(new URL("./", file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      username TEXT PRIMARY KEY, salt TEXT NOT NULL, hash BLOB NOT NULL
    );

    -- Older versions stored each feed as one JSON blob in a "feeds" table. It was only a
    -- cache of what the platforms return, so it is dropped and refilled by Refresh.
    DROP TABLE IF EXISTS feeds;

    CREATE TABLE IF NOT EXISTS posts (
      username  TEXT NOT NULL,  -- FeedFusion user whose feed holds the post
      provider  TEXT NOT NULL,  -- "Mastodon" or "Bluesky"
      account   TEXT NOT NULL,  -- the connected platform account the post was fetched with
      post_id   TEXT NOT NULL,  -- the platform's own id for the post
      author    TEXT NOT NULL,  -- who published the post
      content   TEXT NOT NULL,  -- post text (may be empty)
      timestamp TEXT NOT NULL,  -- ISO 8601 in UTC
      post_url  TEXT NOT NULL,  -- link to the original post
      encoded   INTEGER NOT NULL, -- 1 when content still has HTML entities (Mastodon)
      media     TEXT NOT NULL,  -- JSON list of photos/videos: [{type, url, alt}, ...]
      PRIMARY KEY (username, provider, account, post_id)
    );
    CREATE INDEX IF NOT EXISTS posts_by_time ON posts (timestamp);
  `);
  return db;
}

// Insert new posts and update the ones already stored. The primary key means a post that
// is fetched again never creates a second row. All posts are saved in one transaction.
export function savePosts(db, username, provider, account, posts) {
  const upsert = db.prepare(`
    INSERT INTO posts (username, provider, account, post_id, author, content, timestamp, post_url, encoded, media)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(username, provider, account, post_id) DO UPDATE SET
      author = excluded.author, content = excluded.content, timestamp = excluded.timestamp,
      post_url = excluded.post_url, encoded = excluded.encoded, media = excluded.media
  `);
  db.exec("BEGIN");
  try {
    for (const post of posts) {
      upsert.run(
        username,
        provider,
        account,
        String(post.id),
        post.author || "",
        post.text || "",
        new Date(post.date).toISOString(),
        post.url || "",
        post.encoded ? 1 : 0,
        JSON.stringify(post.media || []),
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// Saved posts of one platform, newest first, in the shape views.mjs renders.
// With an account id only that account's posts are returned; without one, every saved
// account of that platform is returned (used when the platform is not connected right now).
export function loadPosts(
  db,
  username,
  provider,
  account = undefined,
  limit = 200,
) {
  const rows = account
    ? db
        .prepare(
          "SELECT * FROM posts WHERE username = ? AND provider = ? AND account = ? ORDER BY timestamp DESC LIMIT ?",
        )
        .all(username, provider, account, limit)
    : db
        .prepare(
          "SELECT * FROM posts WHERE username = ? AND provider = ? ORDER BY timestamp DESC LIMIT ?",
        )
        .all(username, provider, limit);
  return rows.map((row) => ({
    provider: row.provider,
    id: row.post_id,
    date: row.timestamp,
    author: row.author,
    url: row.post_url,
    text: row.content,
    encoded: row.encoded === 1,
    media: JSON.parse(row.media),
  }));
}

// Local FeedFusion users. Returns false when the username is already taken.
export function createUser(db, username, salt, hash) {
  const result = db
    .prepare("INSERT OR IGNORE INTO users VALUES (?, ?, ?)")
    .run(username, salt, hash);
  return Boolean(result.changes);
}

export function findUser(db, username) {
  return db
    .prepare("SELECT salt, hash FROM users WHERE username=?")
    .get(username);
}
