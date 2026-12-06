"""Read one FeedFusion demo post using the X API."""

import getpass
import json
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def main():
    token = getpass.getpass("X Bearer Token (hidden): ").strip()
    if not token:
        print("Paste the X app's Bearer Token at the prompt.")
        return 1

    request = Request(
        "https://api.x.com/2/tweets/2129610250592616828?tweet.fields=created_at,author_id",
        headers={"Authorization": f"Bearer {token}"},
    )
    try:
        with urlopen(request, timeout=20) as response:
            post = json.load(response)["data"]
    except HTTPError as error:
        print(f"X returned HTTP {error.code}.")
        print(error.read().decode("utf-8", errors="replace").replace(token, "[hidden]"))
        return 1
    except (URLError, TimeoutError, ValueError, KeyError) as error:
        print(f"Could not read the X post: {str(error).replace(token, '[hidden]')}")
        return 1

    print("X returned the post.")
    print(json.dumps(post, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
