// Everything about Bluesky: OAuth login, fetching the home timeline, converting posts.
import { NodeOAuthClient } from "@atproto/oauth-client-node";
import { Agent } from "@atproto/api";
import { blueskyCallback, blueskyScope, hour } from "./config.mjs";
import { secret } from "./auth.mjs";
import { ConnectionExpiredError, UserError } from "./errors.mjs";

function memoryStore(lifetime = Infinity) {
  const entries = new Map();
  return {
    async set(key, value) {
      const now = Date.now();
      for (const [id, item] of entries)
        if (item.expires < now) entries.delete(id);
      entries.set(key, { value, expires: now + lifetime });
    },
    async get(key) {
      const item = entries.get(key);
      if (item?.expires >= Date.now()) return item.value;
      entries.delete(key);
    },
    async del(key) {
      entries.delete(key);
    },
  };
}

const states = memoryStore(10 * 60 * 1000);
const client = new NodeOAuthClient({
  handleResolver: "https://public.api.bsky.app",
  clientMetadata: {
    client_id:
      "http://localhost?" +
      new URLSearchParams({
        redirect_uri: blueskyCallback,
        scope: blueskyScope,
      }),
    scope: blueskyScope,
    redirect_uris: [blueskyCallback],
    response_types: ["code"],
    grant_types: ["authorization_code", "refresh_token"],
    token_endpoint_auth_method: "none",
    application_type: "native",
    dpop_bound_access_tokens: true,
  },
  stateStore: states,
  sessionStore: memoryStore(8 * hour),
});

// Turns what the user typed into a handle like "name.bsky.social", or throws.
export function cleanHandle(raw) {
  let handle = (raw || "")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "") // hidden characters from copy/paste
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
  if (handle && !handle.includes(".")) handle += ".bsky.social";
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(handle))
    throw new UserError(
      "That does not look like a Bluesky handle. Use a handle like name.bsky.social.",
    );
  return handle;
}

// Step 1 of the login: returns the Bluesky page where the user signs in.
export async function startBluesky(session, rawHandle) {
  const handle = cleanHandle(rawHandle);
  const nonce = secret();
  session.blueskyFlow = nonce;
  const authorization = await client.authorize(handle, {
    state: nonce,
    redirect_uri: blueskyCallback,
    scope: blueskyScope,
  });
  return authorization.href;
}

// Step 2: Bluesky sends the user back; the state is checked and the login is completed.
export async function finishBluesky(session, query) {
  const nonce = session.blueskyFlow;
  const state = await states.get(query.get("state"));
  if (query.get("error") === "access_denied") {
    throw new UserError(
      "Bluesky access was not approved. Try again and allow access.",
    );
  }
  if (!nonce || state?.appState !== nonce) {
    throw new UserError("The Bluesky sign-in expired. Try connecting again.");
  }
  delete session.blueskyFlow;
  const result = await client.callback(query);
  if (result.state !== nonce) {
    throw new UserError("The Bluesky sign-in expired. Try connecting again.");
  }
  const agent = new Agent(result.session);
  const profile = await agent.getProfile(
    { actor: result.session.did },
    { signal: AbortSignal.timeout(12000) },
  );
  session.connections.Bluesky = {
    id: result.session.did,
    label: profile.data.handle,
  };
}

function normalizeBluesky({ post, reason }) {
  const embed = post.embed?.media || post.embed;
  const media =
    embed?.images?.map((image) => ({
      type: "image",
      url: image.fullsize,
      alt: image.alt,
    })) || [];
  if (embed?.playlist)
    media.push({
      type: "video",
      url: embed.playlist, // an HLS playlist (.m3u8), played with hls.js
      thumb: embed.thumbnail,
      alt: embed.alt,
    });
  return {
    provider: "Bluesky",
    id: post.uri,
    date: reason?.indexedAt || post.record.createdAt || post.indexedAt,
    author: post.author.handle,
    text: post.record.text || "",
    media,
    url:
      "https://bsky.app/profile/" +
      encodeURIComponent(post.author.did) +
      "/post/" +
      encodeURIComponent(post.uri.split("/").at(-1)),
  };
}

// The latest 20 posts of the user's home timeline (people they follow).
export async function fetchBlueskyPosts(connection) {
  let session;
  try {
    session = await client.restore(connection.id);
  } catch (error) {
    // The saved login cannot be used (expired, revoked, or the server was restarted).
    throw new ConnectionExpiredError("Bluesky", { cause: error });
  }
  const agent = new Agent(session);
  const response = await agent.getTimeline(
    { limit: 20 },
    { signal: AbortSignal.timeout(12000) },
  );
  return response.data.feed.map(normalizeBluesky);
}
