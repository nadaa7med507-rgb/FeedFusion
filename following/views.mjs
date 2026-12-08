const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const httpsUrl = (value) =>
  typeof value === "string" && /^https:\/\//i.test(value) ? escape(value) : "";

export function page(content, title = "FeedFusion") {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · FeedFusion</title>
<style>
:root { color-scheme:dark; --bg:#101017; --card:#1a1924; --line:#3c354d; --text:#f8f6ff; --muted:#c1b9d0; --accent:#e1d3ff; }
* { box-sizing:border-box; } [hidden] { display:none!important; }
body { margin:0; min-height:100vh; background:radial-gradient(ellipse at top,#302143,transparent 30rem),var(--bg); color:var(--text); font:1rem/1.5 system-ui,sans-serif; }
main { width:min(39rem,calc(100% - 2rem)); margin:auto; padding:3rem 0; }
header { margin-bottom:1.5rem; } header a { color:var(--muted); text-decoration:none; font-weight:700; }
h1 { font-size:clamp(2rem,6vw,3.25rem); letter-spacing:-.055em; line-height:1.08; margin:.35rem 0 1rem; }
h2 { font-size:1.1rem; margin:0 0 .45rem; }
p { margin:.4rem 0 1rem; color:var(--muted); }
.panel, article { padding:1.2rem; background:var(--card); border:1px solid var(--line); border-radius:1rem; margin-bottom:1rem; }
label { display:grid; gap:.3rem; margin:.65rem 0; color:var(--muted); min-width:0; }
input, select, button, .button { min-height:2.7rem; padding:.5rem .8rem; border-radius:.65rem; border:1px solid var(--line); background:var(--bg); color:var(--text); font:inherit; }
button,.button { background:var(--accent); color:#211331; cursor:pointer; font-weight:700; text-decoration:none; display:inline-flex; align-items:center; }
button.secondary,.button.secondary { background:var(--card); color:var(--text); }
:focus-visible { outline:2px solid var(--accent); outline-offset:4px; }
.actions { display:flex; flex-wrap:wrap; gap:.65rem; align-items:end; }
a { color:var(--accent); } article { border-top:3px solid #aa9afb; overflow-wrap:anywhere; }
article[data-provider="Bluesky"] { border-top-color:#8bd1ff; }
article header { display:flex; justify-content:space-between; flex-wrap:wrap; gap:.5rem; margin:0; }
article p { white-space:pre-wrap; color:var(--text); margin-top:.75rem; }
.video-reason { display:block; color:var(--muted); font-size:.8rem; margin:-.5rem 0 .75rem; }
.video-fallback { display:block; padding:.75rem; margin:.75rem 0; border:1px dashed var(--line); border-radius:.55rem; }
article img, article video { display:block; width:100%; max-height:32rem; object-fit:contain; background:#0d0b13; border-radius:.55rem; margin:.75rem 0; }
time,.status { color:var(--muted); font-size:.875rem; }
.tag { font-size:.825rem; color:var(--accent); }
.filters {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: end;
  gap: 1rem;
}

.filters label {
  min-width: 0;
  margin: 0;
}

.filters input,
.filters select {
  width: 100%;
  min-width: 0;
}

.filters button {
  grid-column: 1 / -1;
  justify-self: start;
}

@media (max-width: 600px) {
  .filters {
    grid-template-columns: 1fr;
  }

  .filters button {
    grid-column: auto;
    width: 100%;
  }
}
</style></head><body><main><header><a href="/">FeedFusion</a></header>${content}</main></body></html>`;
}

export function signIn(message) {
  return page(
    `<h1>Your social feeds</h1><p>Sign in to FeedFusion or create a local account.</p>
    ${message ? `<p role="alert">${escape(message)}</p>` : ""}
    <form class="panel" method="post" action="/login">
      <label>Username <input name="username" autocomplete="username" minlength="3" maxlength="32" pattern="[a-zA-Z0-9_\\-]{3,32}" required></label>
      <label>Password <input type="password" name="password" autocomplete="current-password" minlength="10" maxlength="128" required></label>
      <div class="actions"><button>Sign in</button><button class="secondary" formaction="/register">Create account</button></div>
    </form>`,
    "Sign in",
  );
}

export function connections(session, server, notice) {
  const { Mastodon, Bluesky } = session.connections;
  return page(
    `<h1>Connect your accounts</h1><p>Signed in as ${escape(session.username)}</p>
    ${notice ? `<p role="alert">${escape(notice)}</p>` : ""}
    <section class="panel"><h2>Mastodon</h2>
      <p>${Mastodon ? "Connected as @" + escape(Mastodon.label) + " on " + escape(server) : "Sign in on " + escape(server) + " to connect your home timeline."}</p>
      <form method="post" action="/connect/mastodon"><button>${Mastodon ? "Reconnect Mastodon" : "Connect Mastodon"}</button></form>
    </section>
    <section class="panel"><h2>Bluesky</h2>
      ${Bluesky ? `<p>Connected as @${escape(Bluesky.label)}</p>` : ""}
      <form method="post" action="/connect/bluesky">
        <label>Bluesky handle <input name="handle" autocomplete="off" placeholder="name.bsky.social" required maxlength="253"></label>
        <button>${Bluesky ? "Reconnect Bluesky" : "Connect Bluesky"}</button>
      </form>
    </section>
    <div class="actions"><a class="button" href="/feed">View following feed</a>
      <form action="/logout" method="post"><button class="secondary">Sign out</button></form>
    </div>`,
    "Connections",
  );
}

export function timeline(posts, messages) {
  const authors = [...new Set(posts.map((post) => post.author))].sort();
  let hasVideo = false;
  const cards = posts
    .map((post) => {
      const link = httpsUrl(post.url);
      const date = new Date(post.date);
      const media = post.media
        .map((item) => {
          const url = httpsUrl(item.url);
          if (!url) return "";
          if (item.type === "image")
            return `<img src="${url}" alt="${escape(item.alt || "")}" loading="lazy">`;
          // Bluesky videos are HLS playlists (.m3u8): the script below plays them. Other videos use src directly.
          const hls = /\.m3u8(\?|$)/i.test(item.url);
          const poster = httpsUrl(item.thumb);
          hasVideo = hasVideo || hls;
          return `<div class="video"><video ${hls ? "data-hls" : "src"}="${url}"${poster ? ` poster="${poster}"` : ""} aria-label="${escape(item.alt || "Video")}" controls playsinline preload="metadata"></video>
        ${link ? `<a class="video-fallback" href="${link}" rel="noreferrer" hidden>This video can't play here. Watch it on ${escape(post.provider)}</a><small class="video-reason" hidden></small>` : ""}</div>`;
        })
        .join("");
      const caption = post.encoded
        ? escape(post.text).replace(
            /&amp;(#\d+|#x[\da-fA-F]+|[a-zA-Z]+);/g,
            "&$1;",
          )
        : escape(post.text);
      return `<article data-provider="${escape(post.provider)}" data-author="${escape(post.author)}" data-date="${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}">
      <header><strong>@${escape(post.author)}</strong><span class="tag">${escape(post.provider)}</span></header>
      <time datetime="${date.toISOString()}">${escape(date.toLocaleString())}</time>
      ${caption ? "<p>" + caption + "</p>" : ""}${media}
      ${link ? `<a href="${link}" rel="noreferrer">Open on ${escape(post.provider)}</a>` : ""}
    </article>`;
    })
    .join("");
  return page(
    `<h1>Following feed</h1><div class="actions">
    <form action="/refresh" method="post"><button>Refresh posts</button></form>
    <a class="button secondary" href="/connections">Manage connections</a></div>
    ${Object.values(messages)
      .map(
        (message) => `<p class="status" role="status">${escape(message)}</p>`,
      )
      .join("")}
    <form id="filters" class="panel filters">
      <label>Date <input id="date" type="date"></label>
      <label>Author <select id="author"><option value="">All authors</option>${authors.map((author) => `<option value="${escape(author)}">@${escape(author)}</option>`).join("")}</select></label>
      <label>Platform <select id="provider"><option value="">Both platforms</option><option>Mastodon</option><option>Bluesky</option></select></label>
      <button type="reset" class="secondary">Clear filters</button>
    </form>
    <section aria-label="Posts">${cards}</section><p id="empty" ${posts.length ? "hidden" : ""}>No posts to display.</p>
    ${hasVideo ? '<script src="/hls.js"></script>' : ""}
    <script>
    const filters = document.getElementById('filters');
    const cards = [...document.querySelectorAll('article')];
    const fields = [...filters.querySelectorAll('input, select')];
    function filter() {
      for (const card of cards) card.hidden = fields.some(field => field.value && card.dataset[field.id] !== field.value);
      document.getElementById('empty').hidden = cards.some(card => !card.hidden);
    }
    filters.addEventListener('submit', event => event.preventDefault());
    filters.addEventListener('input', filter);
    filters.addEventListener('reset', () => requestAnimationFrame(filter));
    // Videos: play them, or show a link to the original post (and the reason) if that is not possible.
    for (const box of document.querySelectorAll('.video')) {
      const video = box.querySelector('video');
      const fallback = box.querySelector('.video-fallback');
      const reasonLine = box.querySelector('.video-reason');
      const source = video.dataset.hls || video.src;
      const fail = reason => {
        console.warn('FeedFusion: video cannot play', source, reason);
        video.hidden = true;
        if (fallback) fallback.hidden = false;
        if (reasonLine) { reasonLine.textContent = 'Reason: ' + reason; reasonLine.hidden = false; }
      };
      if (!video.dataset.hls) {  // a normal video file
        video.addEventListener('error', () => fail('video error ' + (video.error && video.error.code)));
        continue;
      }
      // Last resort: the browser's own HLS support (Safari has it, other browsers may).
      const playNatively = reason => {
        if (!video.canPlayType('application/vnd.apple.mpegurl')) return fail(reason);
        video.addEventListener('error', () => fail(reason + '; native playback error ' + (video.error && video.error.code)), { once: true });
        video.src = source;
      };
      if (window.Hls && Hls.isSupported()) {
        const player = new Hls({ autoStartLoad: false });
        player.loadSource(source);
        player.attachMedia(video);
        video.addEventListener('play', () => player.startLoad(), { once: true });  // download only when played
        player.on(Hls.Events.ERROR, (event, data) => {
          if (!data.fatal) return;
          const code = data.response && data.response.code;
          player.destroy();
          playNatively(data.details + (code ? ' (HTTP ' + code + ')' : ''));
        });
      } else playNatively('hls.js is not available');
    }
    </script>`,
    "Following feed",
  );
}
