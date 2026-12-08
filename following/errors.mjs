// Turns low-level errors into short messages that tell the user what to do.

// A platform answered with an HTTP error status (for example 401 or 503).
export class HttpError extends Error {
  constructor(provider, status) {
    super(provider + " HTTP " + status);
    this.name = "HttpError";
    this.status = status;
  }
}

// The saved login of a connected account can no longer be used.
export class ConnectionExpiredError extends Error {
  constructor(provider, options) {
    super(provider + " connection expired", options);
    this.name = "ConnectionExpiredError";
  }
}

// An error whose message is already written for the user (for example a mistyped handle).
export class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = "UserError";
  }
}

const NETWORK_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EPIPE",
  "UND_ERR_SOCKET",
]);
const TIMEOUT_CODES = new Set([
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);
// Error names that Bluesky sends when a login token is no longer valid.
const EXPIRED_TOKEN_NAMES = new Set([
  "ExpiredToken",
  "InvalidToken",
  "AuthenticationRequired",
  "AuthMissing",
]);

// The error and the errors that caused it (error.cause), outermost first.
function chain(error) {
  const list = [];
  for (let e = error; e && list.length < 6; e = e.cause) list.push(e);
  return list;
}

// Every message in the chain, for the terminal log.
export function errorSummary(error) {
  return chain(error)
    .map((e) => e.message)
    .filter(Boolean)
    .join(" <- ");
}

// One short sentence for the page. `provider` is "Mastodon" or "Bluesky".
export function describeError(provider, error) {
  const errors = chain(error);
  const has = (test) => errors.some(test);
  const status = errors
    .map((e) => e.status)
    .find((value) => Number.isInteger(value) && value >= 100);

  if (
    has(
      (e) =>
        e.name === "TimeoutError" ||
        e.name === "AbortError" ||
        TIMEOUT_CODES.has(e.code),
    )
  ) {
    return `${provider} took too long to respond. Try again in a moment.`;
  }
  if (
    has(
      (e) =>
        NETWORK_CODES.has(e.code) ||
        (e instanceof TypeError && e.message === "fetch failed"),
    )
  ) {
    return `Can't reach ${provider}. Check your internet connection.`;
  }
  if (
    provider === "Bluesky" &&
    has((e) => /Failed to resolve identity/i.test(e.message))
  ) {
    return "Bluesky could not find that handle. Check the spelling.";
  }
  if (
    has(
      (e) =>
        e instanceof ConnectionExpiredError || EXPIRED_TOKEN_NAMES.has(e.error),
    ) ||
    status === 401 ||
    status === 403
  ) {
    return `Your ${provider} connection expired. Open Manage connections and reconnect ${provider}.`;
  }
  if (status === 429)
    return `${provider} is limiting requests. Wait a minute, then refresh again.`;
  if (status >= 500)
    return `${provider} is having problems (HTTP ${status}). Try again later.`;
  if (status) return `${provider} rejected the request (HTTP ${status}).`;
  if (
    has((e) => typeof e.code === "string" && e.code.startsWith("ERR_SQLITE"))
  ) {
    return `Posts from ${provider} could not be saved to the database.`;
  }
  if (has((e) => e instanceof SyntaxError || e instanceof TypeError)) {
    return `${provider} sent data that FeedFusion could not read.`;
  }
  return `Something went wrong with ${provider}. Try again.`;
}
