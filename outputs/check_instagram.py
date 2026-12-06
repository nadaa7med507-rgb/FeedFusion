"""Check whether an Instagram test account can return its published posts."""

import getpass
import json
import re
import sys
from datetime import datetime
from html import escape
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


def render_feed(posts, show_x=False, combined=False, messages=()):
    ordered = sorted(posts, key=lambda post: datetime.fromisoformat(post["timestamp"]), reverse=True)
    cards = []
    for post in ordered:
        caption = escape(post.get("caption") or post.get("text") or "")
        platform = "Threads" if post.get("platform") == "Threads" else "Instagram"
        published = datetime.fromisoformat(post["timestamp"]).astimezone()
        date = escape(published.strftime("%d %B %Y · %H:%M %Z"))
        author = escape(post.get("username") or "@feedfusionnetw", quote=True)
        account = f"{platform} · {author}"
        link = post.get("permalink", "")
        parsed_link = urlsplit(link)
        link_html = ""
        if parsed_link.scheme == "https" and parsed_link.netloc in {"www.instagram.com", "instagram.com", "www.threads.com", "threads.com", "www.threads.net", "threads.net"}:
            link_html = f'<footer><a href="{escape(link, quote=True)}">Open on {platform} <span aria-hidden="true">↗</span></a></footer>'
        media = ""
        media_url = post.get("media_url") or ""
        if urlsplit(media_url).scheme == "https":
            src = escape(media_url, quote=True)
            if post.get("media_type") == "IMAGE":
                media = f'<img src="{src}" alt="Photo from {platform}" loading="lazy">'
            elif post.get("media_type") == "VIDEO":
                media = f'<video src="{src}" controls playsinline preload="metadata"></video>'
        caption_html = f'<p class="caption">{caption}</p>' if caption else ""
        cards.append(
            f'<article class="{platform.lower()}" data-date="{published.date()}" data-author="{author}" data-account="{account}">'
            f'<header class="post-header"><div><strong>{author}</strong><time datetime="{published.isoformat()}">{date}</time></div>'
            f'<span class="platform">{platform}</span></header>'
            f'{caption_html}{media}{link_html}</article>'
        )
    content = "\n".join(cards)
    x_timeline = """
<section aria-labelledby="x-heading">
<h2 id="x-heading">X timeline</h2>
<a class="twitter-timeline" data-height="560" data-dnt="true"
   href="https://twitter.com/feedfusionnetw">View @feedfusionnetw on X</a>
</section>
<script async src="https://platform.twitter.com/widgets.js"></script>
""" if show_x else ""
    heading = "Instagram and Threads · Latest posts" if combined else "Instagram feed"
    refresh = '<form method="post" action="/refresh" class="refresh"><button type="submit"><span aria-hidden="true">↻</span> Refresh posts</button></form>' if combined else ""
    statuses = "".join(
        f'<p class="{"failure" if "failed" in message else "success"}" role="status">{escape(message)}</p>'
        for message in messages
    )
    status = f'<div class="statuses">{statuses}</div>' if statuses else ""
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FeedFusion</title>
<style>
:root {{
  color-scheme: dark;
  --page: #101017;
  --surface: #1a1924;
  --line: #353345;
  --text: #f8f6ff;
  --muted: #bdb8cb;
  --accent: #e1d3ff;
}}
* {{ box-sizing: border-box; }}
[hidden] {{ display: none !important; }}
body {{ margin: 0; background: radial-gradient(ellipse 58rem 25rem at 45% 0, #302143, transparent), var(--page);
  color: var(--text); font: 1rem/1.5 system-ui, sans-serif; }}
main {{ width: min(38rem, calc(100% - 3rem)); margin: auto; padding: 3rem 0; }}
h1 {{ margin: 0; font-size: clamp(2.5rem, 7vw, 3.75rem); line-height: 1; letter-spacing: -.075em; }}
.masthead p {{ margin: .65rem 0 1.25rem; color: var(--muted); }}
button, input, select {{ font: inherit; min-width: 0; min-height: 2.75rem; border-radius: .7rem;
  border: 1px solid var(--line); padding: .55rem .85rem; background: var(--page); color: var(--text); }}
button {{ cursor: pointer; font-weight: 650; }}
button:hover {{ border-color: var(--accent); }}
:focus-visible {{ outline: 2px solid var(--accent); outline-offset: 4px; }}
.refresh button {{ background: var(--accent); color: #211331; border-color: transparent; }}
.refresh button:hover {{ background: #f1e8ff; }}
.refresh span {{ display: inline-block; margin-right: .3rem; }}
.statuses {{ display: flex; flex-wrap: wrap; gap: .55rem; margin-top: 1.5rem; }}
.statuses p {{ margin: 0; padding: .35rem .65rem; border: 1px solid var(--line);
  border-radius: .5rem; background: var(--surface); color: var(--muted); font-size: .85rem; }}
.statuses p::before {{ content: ""; display: inline-block; width: .45rem; height: .45rem;
  margin-right: .5rem; vertical-align: .1em; border-radius: 50%; background: #8ce3b0; }}
.statuses .failure::before {{ background: #ffc27c; }}
#filters {{ display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; margin: 1.75rem 0;
  padding: 1rem; border: 1px solid var(--line); border-radius: 1rem; background: var(--surface); }}
label {{ display: grid; gap: .35rem; flex: 1 1 8rem; min-width: 0; font-size: .875rem; color: var(--muted); }}
.feed {{ display: grid; gap: 1.25rem; }}
article {{ --source: #ffa4cc; background: var(--surface); border: 1px solid var(--line);
  border-top: 3px solid var(--source); border-radius: 1rem; overflow: hidden; overflow-wrap: anywhere; }}
article.threads {{ --source: #a9bdff; }}
.post-header {{ display: flex; align-items: start; justify-content: space-between; flex-wrap: wrap;
  gap: .5rem; padding: 1rem; }}
time {{ display: block; color: var(--muted); font-size: .78rem; margin-top: .18rem; }}
.platform {{ color: var(--source); background: var(--page); border: 1px solid var(--line);
  border-radius: 999px; padding: .2rem .55rem; font-size: .75rem; font-weight: 650; }}
.caption {{ white-space: pre-wrap; margin: 0; padding: 0 1rem 1rem; }}
article img, article video {{ display: block; width: 100%; max-height: 36rem; object-fit: contain;
  background: #0c0b12; }}
article footer {{ padding: .8rem 1rem; border-top: 1px solid var(--line); font-size: .85rem; }}
a {{ color: var(--accent); text-underline-offset: .2em; }}
#empty {{ color: var(--muted); }}
@media (max-width: 38rem) {{
  main {{ width: calc(100% - 2rem); padding: 2rem 0; }}
}}
</style>
</head>
<body><main><header class="masthead"><div><h1>FeedFusion</h1><p>{heading}</p></div>{refresh}</header>{status}
<form id="filters">
<label>Date <input id="date" type="date"></label>
<label>Author <select id="author"><option value="">All authors</option></select></label>
<label>Account <select id="account"><option value="">All accounts</option></select></label>
<button type="reset">Clear filters</button>
</form>
<div class="feed">{content}</div><p id="empty" role="status" hidden>No posts match these filters.</p>
{x_timeline}
</main>
<script>
const cards = [...document.querySelectorAll("article")];
const filters = ["date", "author", "account"].map(id => document.getElementById(id));
for (const select of filters.slice(1)) {{
  const values = new Set(cards.map(card => card.dataset[select.id]));
  for (const value of values) select.add(new Option(value, value));
}}
function filterPosts() {{
  for (const card of cards) {{
    card.hidden = filters.some(field => field.value && field.value !== card.dataset[field.id]);
  }}
  document.getElementById("empty").hidden = cards.some(card => !card.hidden);
}}
const form = document.getElementById("filters");
form.addEventListener("input", filterPosts);
form.addEventListener("submit", event => event.preventDefault());
form.addEventListener("reset", () => requestAnimationFrame(filterPosts));
filterPosts();
</script></body>
</html>"""


def serve_feed(posts, show_x=False):
    page = render_feed(posts, show_x=show_x).encode("utf-8")

    class FeedHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path != "/":
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(page)))
            self.end_headers()
            self.wfile.write(page)

    with HTTPServer(("127.0.0.1", 0), FeedHandler) as server:
        print(f"Open http://127.0.0.1:{server.server_port}/ in Safari. Press Control+C to stop.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nPreview stopped.")


def main():
    version = input("Graph API version (for example, v27.0): ").strip()
    account_id = input("Instagram user ID (digits only): ").strip()
    if not re.fullmatch(r"v\d+\.\d+", version) or not account_id.isascii() or not account_id.isdecimal():
        print("Enter an API version like v27.0 and a numeric Instagram user ID.")
        return 1

    token = getpass.getpass("Meta Unified Login access token (hidden): ").strip()
    if not token:
        print("A Meta Unified Login access token is required.")
        return 1

    query = urlencode({"fields": "id,caption,media_type,media_url,permalink,timestamp", "limit": 5})
    request = Request(
        f"https://graph.facebook.com/{version}/{account_id}/media?{query}",
        headers={"Authorization": f"Bearer {token}"},
    )
    try:
        with urlopen(request, timeout=20) as response:
            posts = json.load(response)["data"]
    except HTTPError as error:
        try:
            details = json.load(error).get("error", {})
        except ValueError:
            details = {}
        print(f"Meta returned HTTP {error.code}.")
        if message := details.get("message"):
            print(message.replace(token, "[hidden]"))
        return 1
    except URLError as error:
        reason = str(error.reason).replace(token, "[hidden]")
        print(f"Connection to graph.facebook.com failed: {reason}")
        return 1
    except (TimeoutError, ValueError, KeyError) as error:
        print(f"Could not read the Instagram posts ({type(error).__name__}).")
        return 1

    print(f"Instagram returned {len(posts)} post(s).")
    show_x = "--x-timeline" in sys.argv[1:] or "--with-x" in sys.argv[1:]
    if show_x or "--page" in sys.argv[1:]:
        serve_feed(posts, show_x=show_x)
    else:
        print(json.dumps(posts, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
