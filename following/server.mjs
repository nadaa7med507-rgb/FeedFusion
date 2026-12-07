import { createServer } from 'node:http'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { NodeOAuthClient } from '@atproto/oauth-client-node'
import { Agent } from '@atproto/api'
import { page, signIn, connections, timeline } from './views.mjs'

const port = Number(process.env.FEEDFUSION_PORT || 3000)
const origin = 'http://127.0.0.1:' + port
const mastodon = new URL(process.env.MASTODON_SERVER || 'https://mastodon.social')
if (mastodon.protocol !== 'https:' || mastodon.username || mastodon.password || mastodon.href !== mastodon.origin + '/') {
  throw new Error('MASTODON_SERVER must be an HTTPS server origin.')
}
const mastodonCallback = origin + '/callback/mastodon'
const blueskyCallback = origin + '/callback/bluesky'
const scope = 'atproto transition:generic'
const clientId = 'http://localhost?' + new URLSearchParams({ redirect_uri: blueskyCallback, scope })
const mastodonScope = 'read:accounts read:statuses'
const passwordHash = promisify(scrypt)
const secret = () => randomBytes(32).toString('base64url')
const loginSessions = new Map()
const hour = 60 * 60 * 1000

function memoryStore(lifetime = Infinity) {
  const entries = new Map()
  return {
    async set(key, value) {
      const now = Date.now()
      for (const [id, item] of entries) if (item.expires < now) entries.delete(id)
      entries.set(key, { value, expires: now + lifetime })
    },
    async get(key) {
      const item = entries.get(key)
      if (item?.expires >= Date.now()) return item.value
      entries.delete(key)
    },
    async del(key) { entries.delete(key) },
  }
}

const blueskyStates = memoryStore(10 * 60 * 1000)
const bluesky = new NodeOAuthClient({
  clientMetadata: {
    client_id: clientId, scope, redirect_uris: [blueskyCallback], response_types: ['code'],
    grant_types: ['authorization_code', 'refresh_token'], token_endpoint_auth_method: 'none',
    application_type: 'native', dpop_bound_access_tokens: true,
  },
  stateStore: blueskyStates,
  sessionStore: memoryStore(8 * hour),
})

const work = new URL('../work/', import.meta.url)
mkdirSync(work, { recursive: true })
const db = new DatabaseSync(new URL('following.sqlite3', work))
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY, salt TEXT NOT NULL, hash BLOB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS feeds (
    username TEXT NOT NULL, provider TEXT NOT NULL, account TEXT NOT NULL, posts TEXT NOT NULL,
    PRIMARY KEY (username, provider, account)
  );
`)

function cookieId(req) {
  return /(?:^|;\s*)feedfusion_session=([\w-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1]
}

function sessionFor(req) {
  const id = cookieId(req)
  const session = loginSessions.get(id)
  if (session?.expires > Date.now()) return session
  loginSessions.delete(id)
}

function send(res, html, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(html)
}

function redirect(res, location, headers = {}) {
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', ...headers })
  res.end()
}

async function form(req) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (Buffer.byteLength(body) > 4096) throw new Error('Form too large')
  }
  return new URLSearchParams(body)
}

async function mastodonRequest(path, { params, token } = {}) {
  const response = await fetch(new URL(path, mastodon), {
    method: params ? 'POST' : 'GET',
    body: params ? new URLSearchParams(params) : undefined,
    headers: token ? { Authorization: 'Bearer ' + token } : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw new Error('Mastodon HTTP ' + response.status)
  return response.json()
}

let mastodonApp
async function authorizeMastodon(session) {
  mastodonApp ??= await mastodonRequest('/api/v1/apps', { params: {
    client_name: 'FeedFusion', redirect_uris: mastodonCallback, scopes: mastodonScope,
  } })
  const verifier = secret()
  const state = secret()
  session.mastodonFlow = { verifier, state, expires: Date.now() + 10 * 60 * 1000 }
  const url = new URL('/oauth/authorize', mastodon)
  url.search = new URLSearchParams({
    response_type: 'code', redirect_uri: mastodonCallback, client_id: mastodonApp.client_id,
    scope: mastodonScope, state, code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  })
  return url.href
}

async function finishMastodon(session, query) {
  const flow = session.mastodonFlow
  if (!flow || flow.expires < Date.now() || query.get('state') !== flow.state || !query.get('code')) {
    throw new Error('Mastodon authorization expired or was canceled.')
  }
  delete session.mastodonFlow
  const { access_token: token } = await mastodonRequest('/oauth/token', { params: {
    grant_type: 'authorization_code', client_id: mastodonApp.client_id,
    client_secret: mastodonApp.client_secret, redirect_uri: mastodonCallback,
    code: query.get('code'), code_verifier: flow.verifier,
  } })
  const account = await mastodonRequest('/api/v1/accounts/verify_credentials', { token })
  session.connections.Mastodon = { token, id: mastodon.host + '/' + account.id, label: account.acct }
}

function normalizeMastodon(status) {
  const post = status.reblog || status
  return {
    provider: 'Mastodon', id: status.id, date: status.created_at,
    author: post.account.acct, url: post.url,
    text: post.content.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, ''),
    encoded: true,
    media: post.media_attachments
      .filter(item => ['image', 'video', 'gifv'].includes(item.type))
      .map(item => ({ type: item.type === 'image' ? 'image' : 'video', url: item.url, alt: item.description })),
  }
}

function normalizeBluesky({ post, reason }) {
  const embed = post.embed?.media || post.embed
  const media = embed?.images?.map(image => ({ type: 'image', url: image.fullsize, alt: image.alt })) || []
  if (embed?.playlist) media.push({ type: 'video', url: embed.playlist, alt: embed.alt })
  return {
    provider: 'Bluesky', id: post.uri, date: reason?.indexedAt || post.record.createdAt || post.indexedAt,
    author: post.author.handle, text: post.record.text || '', media,
    url: 'https://bsky.app/profile/' + encodeURIComponent(post.author.did) + '/post/' + encodeURIComponent(post.uri.split('/').at(-1)),
  }
}

async function refresh(session, onlyProvider) {
  await Promise.all(Object.entries(session.connections).map(async ([provider, connection]) => {
    if (onlyProvider && provider !== onlyProvider) return
    try {
      let posts
      if (provider === 'Mastodon') {
        posts = (await mastodonRequest('/api/v1/timelines/home?limit=20', { token: connection.token }))
          .map(normalizeMastodon)
      } else {
        const agent = new Agent(await bluesky.restore(connection.id))
        const response = await agent.getTimeline({ limit: 20 }, { signal: AbortSignal.timeout(12000) })
        posts = response.data.feed.map(normalizeBluesky)
      }
      const snapshot = [...new Map(posts.filter(post => Number.isFinite(Date.parse(post.date)))
        .map(post => [post.id, post])).values()]
      db.prepare(`INSERT INTO feeds VALUES (?, ?, ?, ?)
        ON CONFLICT(username, provider, account) DO UPDATE SET posts=excluded.posts`)
        .run(session.username, provider, connection.id, JSON.stringify(snapshot))
      session.messages[provider] = provider + ' refreshed · ' + snapshot.length + ' posts'
    } catch {
      session.messages[provider] = provider + ' refresh failed. Showing the last successful feed.'
    }
  }))
}

function savedPosts(session) {
  const read = db.prepare('SELECT posts FROM feeds WHERE username=? AND provider=? AND account=?')
  return Object.entries(session.connections).flatMap(([provider, account]) =>
    JSON.parse(read.get(session.username, provider, account.id)?.posts || '[]')
  ).sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
}

async function handle(req, res) {
  if (req.headers.host !== new URL(origin).host) return send(res, page('Open ' + origin), 400)
  const url = new URL(req.url, origin)
  const path = url.pathname
  const session = sessionFor(req)
  const requestOrigin = req.headers.origin
  const sameOriginForm = requestOrigin === origin ||
    ((!requestOrigin || requestOrigin === 'null') && req.headers['sec-fetch-site'] === 'same-origin')
  if (req.method === 'POST' && !sameOriginForm) {
    return send(res, page('Please open <a href="/">FeedFusion</a> and submit the form again.'), 403)
  }

  if (req.method === 'POST' && ['/register', '/login'].includes(path)) {
    const values = await form(req)
    const username = (values.get('username') || '').trim().toLowerCase()
    const password = values.get('password') || ''
    if (!/^[a-z0-9_-]{3,32}$/.test(username) || password.length < 10 || password.length > 128) {
      return send(res, signIn('Use a 3–32 character username and a 10–128 character password.'), 400)
    }
    const user = db.prepare('SELECT salt, hash FROM users WHERE username=?').get(username)
    if (path === '/register') {
      const salt = secret()
      const hash = await passwordHash(password, salt, 64)
      const result = db.prepare('INSERT OR IGNORE INTO users VALUES (?, ?, ?)').run(username, salt, hash)
      if (!result.changes) return send(res, signIn('That username is already registered.'), 409)
    } else {
      const hash = await passwordHash(password, user?.salt || secret(), 64)
      if (!user || !timingSafeEqual(hash, user.hash)) return send(res, signIn('Username or password is incorrect.'), 401)
    }
    const id = secret()
    loginSessions.delete(cookieId(req))
    loginSessions.set(id, { username, expires: Date.now() + 8 * hour, connections: {}, messages: {} })
    return redirect(res, '/connections', { 'Set-Cookie': 'feedfusion_session=' + id + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800' })
  }
  if (!session) return req.method === 'GET' && path === '/' ? send(res, signIn()) : redirect(res, '/')
  if (req.method === 'GET' && path === '/') return redirect(res, '/connections')
  if (req.method === 'GET' && path === '/connections') {
    const notice = session.notice
    delete session.notice
    return send(res, connections(session, mastodon.host, notice))
  }
  if (req.method === 'GET' && path === '/feed') {
    if (!Object.keys(session.connections).length) return redirect(res, '/connections')
    return send(res, timeline(savedPosts(session), session.messages))
  }
  if (req.method === 'POST' && path === '/logout') {
    loginSessions.delete(cookieId(req))
    return redirect(res, '/', { 'Set-Cookie': 'feedfusion_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' })
  }
  if (req.method === 'POST' && path === '/refresh') {
    await refresh(session)
    return redirect(res, '/feed')
  }
  try {
    if (req.method === 'POST' && path === '/connect/mastodon') {
      return redirect(res, await authorizeMastodon(session))
    }
    if (req.method === 'POST' && path === '/connect/bluesky') {
      const handle = (await form(req)).get('handle')?.trim().replace(/^@/, '')
      if (!handle || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(handle)) throw new Error('Invalid handle')
      const nonce = secret()
      session.blueskyFlow = nonce
      const authorization = await bluesky.authorize(handle, { state: nonce, redirect_uri: blueskyCallback, scope })
      return redirect(res, authorization.href)
    }
    if (req.method === 'GET' && path === '/callback/mastodon') {
      await finishMastodon(session, url.searchParams)
      await refresh(session, 'Mastodon')
      return redirect(res, '/connections')
    }
    if (req.method === 'GET' && path === '/callback/bluesky') {
      const nonce = session.blueskyFlow
      const state = await blueskyStates.get(url.searchParams.get('state'))
      if (!nonce || state?.appState !== nonce) {
        throw new Error('Invalid OAuth state')
      }
      delete session.blueskyFlow
      const result = await bluesky.callback(url.searchParams)
      if (result.state !== nonce) throw new Error('Invalid OAuth state')
      const agent = new Agent(result.session)
      const profile = await agent.getProfile({ actor: result.session.did }, { signal: AbortSignal.timeout(12000) })
      session.connections.Bluesky = { id: result.session.did, label: profile.data.handle }
      await refresh(session, 'Bluesky')
      return redirect(res, '/connections')
    }
  } catch {
    session.notice = 'Could not connect the account. Check your handle or try authorizing again.'
    return redirect(res, '/connections')
  }
  return send(res, page('Page not found.'), 404)
}

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) send(res, page('FeedFusion could not complete that request.'), 500)
    else res.end()
  })
})
server.listen(port, '127.0.0.1', () => console.log('Open ' + origin))
