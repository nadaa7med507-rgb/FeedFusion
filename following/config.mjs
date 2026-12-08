// Settings shared by the whole app.
export const port = Number(process.env.FEEDFUSION_PORT || 3000);
export const origin = "http://127.0.0.1:" + port;
export const hour = 60 * 60 * 1000;

export const mastodon = new URL(
  process.env.MASTODON_SERVER || "https://mastodon.social",
);
if (
  mastodon.protocol !== "https:" ||
  mastodon.username ||
  mastodon.password ||
  mastodon.href !== mastodon.origin + "/"
) {
  throw new Error("MASTODON_SERVER must be an HTTPS server origin.");
}
export const mastodonCallback = origin + "/callback/mastodon";
export const mastodonScope = "read:accounts read:statuses";

export const blueskyCallback = origin + "/callback/bluesky";
export const blueskyScope = "atproto transition:generic";
