// Everything about Mastodon: OAuth login, fetching the home timeline, converting posts.
import { createHash } from "node:crypto";
import { mastodon, mastodonCallback, mastodonScope } from "./config.mjs";
import { secret } from "./auth.mjs";
import { HttpError, UserError } from "./errors.mjs";

async function mastodonRequest(path, { params, token } = {}) {
  const response = await fetch(new URL(path, mastodon), {
    method: params ? "POST" : "GET",
    body: params ? new URLSearchParams(params) : undefined,
    headers: token ? { Authorization: "Bearer " + token } : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new HttpError("Mastodon", response.status);
  return response.json();
}

let mastodonApp;

// Step 1 of the login: returns the Mastodon page where the user signs in.
export async function authorizeMastodon(session) {
  mastodonApp ??= await mastodonRequest("/api/v1/apps", {
    params: {
      client_name: "FeedFusion",
      redirect_uris: mastodonCallback,
      scopes: mastodonScope,
    },
  });
  const verifier = secret();
  const state = secret();
  session.mastodonFlow = {
    verifier,
    state,
    expires: Date.now() + 10 * 60 * 1000,
  };
  const url = new URL("/oauth/authorize", mastodon);
  url.search = new URLSearchParams({
    response_type: "code",
    redirect_uri: mastodonCallback,
    client_id: mastodonApp.client_id,
    scope: mastodonScope,
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return url.href;
}

// Step 2: Mastodon sends the user back with a code, which is exchanged for an access token.
export async function finishMastodon(session, query) {
  const flow = session.mastodonFlow;
  if (
    !flow ||
    flow.expires < Date.now() ||
    query.get("state") !== flow.state ||
    !query.get("code")
  ) {
    throw new UserError(
      "The Mastodon sign-in was canceled or expired. Try connecting again.",
    );
  }
  delete session.mastodonFlow;
  const { access_token: token } = await mastodonRequest("/oauth/token", {
    params: {
      grant_type: "authorization_code",
      client_id: mastodonApp.client_id,
      client_secret: mastodonApp.client_secret,
      redirect_uri: mastodonCallback,
      code: query.get("code"),
      code_verifier: flow.verifier,
    },
  });
  const account = await mastodonRequest("/api/v1/accounts/verify_credentials", {
    token,
  });
  session.connections.Mastodon = {
    token,
    id: mastodon.host + "/" + account.id,
    label: account.acct,
  };
}

function normalizeMastodon(status) {
  const post = status.reblog || status;
  return {
    provider: "Mastodon",
    id: status.id,
    date: status.created_at,
    author: post.account.acct,
    url: post.url,
    text: post.content
      .replace(/<br\s*\/?>|<\/p>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
    encoded: true,
    media: post.media_attachments
      .filter((item) => ["image", "video", "gifv"].includes(item.type))
      .map((item) => ({
        type: item.type === "image" ? "image" : "video",
        url: item.url,
        thumb: item.preview_url,
        alt: item.description,
      })),
  };
}

// The latest 20 posts of the user's home timeline (people they follow).
export async function fetchMastodonPosts(connection) {
  const statuses = await mastodonRequest("/api/v1/timelines/home?limit=20", {
    token: connection.token,
  });
  return statuses.map(normalizeMastodon);
}
