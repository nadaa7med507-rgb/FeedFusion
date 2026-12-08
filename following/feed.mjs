// Refreshing the feed (platform -> database) and reading it back (database -> page).
import { savePosts, loadPosts } from "./db.mjs";
import { fetchMastodonPosts } from "./mastodon.mjs";
import { fetchBlueskyPosts } from "./bluesky.mjs";
import { describeError, errorSummary } from "./errors.mjs";

const fetchers = { Mastodon: fetchMastodonPosts, Bluesky: fetchBlueskyPosts };

// Fetch the latest posts of every connected platform and save them. One failing
// platform never stops the other, and the result is a message per platform.
export async function refresh(db, session, onlyProvider) {
  delete session.messages.connections;
  if (!Object.keys(session.connections).length) {
    session.messages.connections =
      "No connected accounts. Use Manage connections to reconnect.";
  }
  await Promise.all(
    Object.entries(session.connections).map(async ([provider, connection]) => {
      if (onlyProvider && provider !== onlyProvider) return;
      try {
        const posts = await fetchers[provider](connection);
        const snapshot = [
          ...new Map(
            posts
              .filter((post) => Number.isFinite(Date.parse(post.date)))
              .map((post) => [post.id, post]),
          ).values(),
        ];
        savePosts(db, session.username, provider, connection.id, snapshot);
        session.messages[provider] =
          provider + " refreshed · " + snapshot.length + " posts";
      } catch (error) {
        console.warn(provider + " refresh failed:", errorSummary(error));
        session.messages[provider] =
          describeError(provider, error) + " Showing saved posts.";
      }
    }),
  );
}

// Saved posts of both platforms, newest first. A connected platform shows only its
// connected account's posts; a platform that is not connected right now shows what
// was saved earlier.
export function savedPosts(db, session) {
  return ["Mastodon", "Bluesky"]
    .flatMap((provider) =>
      loadPosts(
        db,
        session.username,
        provider,
        session.connections[provider]?.id,
      ),
    )
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}
