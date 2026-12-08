// FeedFusion's own sign-in: password hashing and login sessions kept in memory.
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { hour } from "./config.mjs";
import { createUser, findUser } from "./db.mjs";

const passwordHash = promisify(scrypt);
const loginSessions = new Map();

// A random, unguessable string (session ids, OAuth state values).
export const secret = () => randomBytes(32).toString("base64url");

function cookie(value, maxAge) {
  return {
    "Set-Cookie":
      "feedfusion_session=" +
      value +
      "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" +
      maxAge,
  };
}

function cookieId(req) {
  return /(?:^|;\s*)feedfusion_session=([\w-]{43})(?:;|$)/.exec(
    req.headers.cookie || "",
  )?.[1];
}

// The logged-in session of this request, or undefined.
export function sessionFor(req) {
  const id = cookieId(req);
  const session = loginSessions.get(id);
  if (session?.expires > Date.now()) return session;
  loginSessions.delete(id);
}

// Create a session and return the headers that set its cookie.
export function startSession(req, username) {
  const id = secret();
  loginSessions.delete(cookieId(req));
  loginSessions.set(id, {
    username,
    expires: Date.now() + 8 * hour,
    connections: {},
    messages: {},
  });
  return cookie(id, 28800);
}

// Remove the session and return the headers that clear its cookie.
export function endSession(req) {
  loginSessions.delete(cookieId(req));
  return cookie("", 0);
}

// Returns false when the username is already taken.
export async function registerUser(db, username, password) {
  const salt = secret();
  const hash = await passwordHash(password, salt, 64);
  return createUser(db, username, salt, hash);
}

export async function verifyUser(db, username, password) {
  const user = findUser(db, username);
  // Hash even for unknown users, so the response time does not reveal who is registered.
  const hash = await passwordHash(password, user?.salt || secret(), 64);
  return Boolean(user) && timingSafeEqual(hash, user.hash);
}
