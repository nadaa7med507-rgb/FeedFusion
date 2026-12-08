// FeedFusion web server: receives each request and sends it to the right module.
import { createServer } from "node:http";
import { page, signIn, connections, timeline } from "./views.mjs";
import { openDatabase } from "./db.mjs";
import { origin, port, mastodon } from "./config.mjs";
import { send, sendScript, redirect, form } from "./http.mjs";
import { hlsScript } from "./assets.mjs";
import {
  sessionFor,
  startSession,
  endSession,
  registerUser,
  verifyUser,
} from "./auth.mjs";
import { authorizeMastodon, finishMastodon } from "./mastodon.mjs";
import { startBluesky, finishBluesky } from "./bluesky.mjs";
import { refresh, savedPosts } from "./feed.mjs";
import { UserError, describeError } from "./errors.mjs";

const db = openDatabase(new URL("../work/following.sqlite3", import.meta.url));

async function handle(req, res) {
  if (req.headers.host !== new URL(origin).host)
    return send(res, page("Open " + origin), 400);
  const url = new URL(req.url, origin);
  const path = url.pathname;
  const session = sessionFor(req);
  const requestOrigin = req.headers.origin;
  const sameOriginForm =
    requestOrigin === origin ||
    ((!requestOrigin || requestOrigin === "null") &&
      req.headers["sec-fetch-site"] === "same-origin");
  if (req.method === "POST" && !sameOriginForm) {
    return send(
      res,
      page('Please open <a href="/">FeedFusion</a> and submit the form again.'),
      403,
    );
  }

  // The video player library used by the feed page.
  if (req.method === "GET" && path === "/hls.js") {
    return hlsScript
      ? sendScript(res, hlsScript)
      : send(res, page("Page not found."), 404);
  }

  // Sign in to FeedFusion itself.
  if (req.method === "POST" && ["/register", "/login"].includes(path)) {
    const values = await form(req);
    const username = (values.get("username") || "").trim().toLowerCase();
    const password = values.get("password") || "";
    if (
      !/^[a-z0-9_-]{3,32}$/.test(username) ||
      password.length < 10 ||
      password.length > 128
    ) {
      return send(
        res,
        signIn(
          "Use a 3–32 character username and a 10–128 character password.",
        ),
        400,
      );
    }
    if (path === "/register") {
      if (!(await registerUser(db, username, password)))
        return send(res, signIn("That username is already registered."), 409);
    } else if (!(await verifyUser(db, username, password))) {
      return send(res, signIn("Username or password is incorrect."), 401);
    }
    return redirect(res, "/connections", startSession(req, username));
  }
  if (!session)
    return req.method === "GET" && path === "/"
      ? send(res, signIn())
      : redirect(res, "/");

  // Pages for a signed-in user.
  if (req.method === "GET" && path === "/")
    return redirect(res, "/connections");
  if (req.method === "GET" && path === "/connections") {
    const notice = session.notice;
    delete session.notice;
    return send(res, connections(session, mastodon.host, notice));
  }
  if (req.method === "GET" && path === "/feed") {
    const posts = savedPosts(db, session);
    if (!posts.length && !Object.keys(session.connections).length) {
      session.notice = "Nothing to show yet. Connect an account first.";
      return redirect(res, "/connections");
    }
    return send(res, timeline(posts, session.messages));
  }
  if (req.method === "POST" && path === "/logout") {
    return redirect(res, "/", endSession(req));
  }
  if (req.method === "POST" && path === "/refresh") {
    await refresh(db, session);
    return redirect(res, "/feed");
  }

  // Connecting a Mastodon or Bluesky account (OAuth).
  try {
    if (req.method === "POST" && path === "/connect/mastodon") {
      return redirect(res, await authorizeMastodon(session));
    }
    if (req.method === "POST" && path === "/connect/bluesky") {
      const handle = (await form(req)).get("handle");
      return redirect(res, await startBluesky(session, handle));
    }
    if (req.method === "GET" && path === "/callback/mastodon") {
      await finishMastodon(session, url.searchParams);
      await refresh(db, session, "Mastodon");
      return redirect(res, "/connections");
    }
    if (req.method === "GET" && path === "/callback/bluesky") {
      await finishBluesky(session, url.searchParams);
      await refresh(db, session, "Bluesky");
      return redirect(res, "/connections");
    }
  } catch (error) {
    console.error("Connect failed on", path, error);
    const provider = path.includes("mastodon") ? "Mastodon" : "Bluesky";
    session.notice =
      "Could not connect the account. " +
      (error instanceof UserError
        ? error.message
        : describeError(provider, error));
    return redirect(res, "/connections");
  }
  return send(res, page("Page not found."), 404);
}

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent)
      send(res, page("FeedFusion could not complete that request."), 500);
    else res.end();
  });
});
server.listen(port, "127.0.0.1", () => console.log("Open " + origin));
