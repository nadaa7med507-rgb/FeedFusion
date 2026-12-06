"""Check that Meta can return posts for the authorized Threads profile."""

import getpass
import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


def main():
    token = getpass.getpass("Threads access token (hidden): ").strip()
    if not token:
        print("A Threads access token is required.")
        return 1

    query = urlencode({
        "fields": "id,username,text,timestamp,permalink,media_type,media_url,thumbnail_url",
        "limit": 5,
    })
    request = Request(
        f"https://graph.threads.com/v1.0/me/threads?{query}",
        headers={"Authorization": f"Bearer {token}"},
    )
    try:
        with urlopen(request, timeout=20) as response:
            posts = json.load(response)["data"]
    except HTTPError as error:
        print(f"Threads returned HTTP {error.code}.")
        print(error.read().decode("utf-8", errors="replace").replace(token, "[hidden]"))
        return 1
    except (URLError, TimeoutError, ValueError, KeyError) as error:
        print(f"Could not read Threads posts: {str(error).replace(token, '[hidden]')}")
        return 1

    print(f"Threads returned {len(posts)} post(s).")
    print(json.dumps(posts, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
